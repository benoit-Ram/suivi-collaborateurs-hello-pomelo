import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../../config/database.service';
import { NaptaApiService, NaptaApiAssignment, NaptaApiUser } from './napta-api.service';

type CsvRow = Record<string, string>;

@Injectable()
export class NaptaService {
  private readonly logger = new Logger(NaptaService.name);

  constructor(
    private readonly dbSvc: DatabaseService,
    private readonly apiSvc: NaptaApiService,
  ) {}

  // ─── Parsing CSV Napta ───
  //
  // Trois formats supportés :
  //   A. Ancien export "Suivi individuel du staffing" mode Avancé (hebdo) :
  //      - 40 cols, Period = "2026-W01", "Util. rate (holidays excl.)"
  //   B. Export Napta intermédiaire : granularité mensuelle via "Staffed days"
  //      - 40 cols, Period = "2026-M01", "Staffed days" (jours directement),
  //        Office + "Business Unit (User)" séparés, BOM UTF-8 en tête.
  //   C. Export "finance_reporting" (déc. 2026) : golden data prévisionnelle.
  //      - 42 cols, Period = "2026-M01", "Turnover planned",
  //        "Workload planned (days)", "Daily fee planned". Le total annuel
  //        Napta se lit directement en sommant Turnover planned.
  //
  // Les trois arrivent sur le même parseur. util_rate reste rempli pour la
  // rétrocompat de l'affichage ; pour C on stocke aussi les 3 valeurs golden
  // dans turnover_planned / workload_planned_days / daily_fee_planned,
  // consommées par getSyntheticAssignments pour construire des overrides
  // mensuels exacts.
  //
  // Commun : séparateur ';', valeurs quotées, décimales FR "0,5", dates "DD-MM-YYYY".
  private parseCSV(text: string): CsvRow[] {
    // Strip BOM UTF-8 en tête (certains exports Napta l'ajoutent)
    let normalized = text.replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    const lines = normalized.split('\n');
    if (lines.length < 2) throw new BadRequestException('CSV vide ou invalide');

    const parseLine = (line: string): string[] => {
      const out: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          // Double quote escaped as ""
          if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; continue; }
          inQuotes = !inQuotes;
        } else if (ch === ';' && !inQuotes) {
          out.push(cur);
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur);
      return out;
    };

    const header = parseLine(lines[0]);
    const rows: CsvRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cells = parseLine(lines[i]);
      const row: CsvRow = {};
      header.forEach((h, j) => { row[h] = cells[j] ?? ''; });
      rows.push(row);
    }
    return rows;
  }

  private parseFrenchNumber(s: string): number | null {
    if (!s || s.trim() === '') return null;
    const n = parseFloat(s.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  private parseFrenchDate(s: string): string | null {
    if (!s || s.trim() === '') return null;
    const m = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
  }

  // Jours ouvrés (lun-ven) d'un mois donné. Fériés ignorés pour rester
  // cohérent avec workDays() du frontend (Rapport.jsx).
  private workDaysInMonth(year: number, month: number): number {
    const last = new Date(year, month, 0).getDate();
    let count = 0;
    for (let d = 1; d <= last; d++) {
      const dow = new Date(year, month - 1, d).getDay();
      if (dow !== 0 && dow !== 6) count++;
    }
    return count;
  }

  private detectYear(rows: CsvRow[]): number {
    const periods = rows.map(r => r['Period'] || '').filter(Boolean);
    if (!periods.length) throw new BadRequestException('Aucune période détectée dans le CSV');
    // On garde l'année dominante (celle qui a le plus de lignes) : l'export
    // mensuel 2026 + Q1 2027 doit s'importer entier sans être rejeté.
    const years = new Map<number, number>();
    for (const p of periods) {
      const y = parseInt(p.slice(0, 4), 10);
      if (Number.isFinite(y)) years.set(y, (years.get(y) || 0) + 1);
    }
    if (!years.size) throw new BadRequestException('Aucune année détectable dans les périodes');
    const dominant = [...years.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return dominant;
  }

  // ─── Import ───
  async importCsv(filename: string, csvText: string, uploadedBy: string | null, notes: string | null) {
    const rows = this.parseCSV(csvText);
    if (!rows.length) throw new BadRequestException('CSV sans ligne de données');
    const year = this.detectYear(rows);

    // Détecte le format finance_reporting (export Napta avec Turnover/Workload/
    // Daily fee planned par ligne mensuelle). Présence d'au moins un en-tête
    // discriminant sur la 1re ligne de data = format C.
    const isFinanceReporting = Object.prototype.hasOwnProperty.call(rows[0], 'Turnover planned')
      || Object.prototype.hasOwnProperty.call(rows[0], 'Workload planned (days)');

    // Lookup email → collaborateur_id (pour le matching local)
    const collabs = await this.dbSvc.db
      .selectFrom('collaborateurs')
      .select(['id', 'email'])
      .execute();
    const emailToId = new Map<string, string>();
    for (const c of collabs) {
      if (c.email) emailToId.set(c.email.toLowerCase(), c.id);
    }

    // Transaction : 1 import + N rows
    const result = await this.dbSvc.db.transaction().execute(async (trx) => {
      const imp = await trx
        .insertInto('napta_imports')
        .values({ filename, year, rows_count: rows.length, uploaded_by: uploadedBy, notes } as any)
        .returning(['id', 'filename', 'year', 'rows_count', 'uploaded_at'])
        .executeTakeFirstOrThrow();

      // Batch insert par chunks de 500 pour éviter les 100k+ placeholders
      const CHUNK = 500;
      let matched = 0, unmatched = 0;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK).map(r => {
          const email = (r['Email'] || '').toLowerCase().trim();
          const collabId = email ? emailToId.get(email) ?? null : null;
          if (collabId) matched++; else unmatched++;
          // Normalisation du taux util_rate (0..1) selon la granularité de la
          // ligne. L'aval (getSyntheticAssignments) fait avgUtil * 5 pour en
          // sortir des jours par semaine, puis la vue multiplie par (wd/5).
          //
          //   - Hebdo (Period = 2026-W01) : util_rate = staffed_days / 5
          //     (staffed_days = jours/semaine).
          //   - Mensuel (Period = 2026-M01) : util_rate = staffed_days /
          //     workdays_in_month (staffed_days = jours staffés dans le mois).
          //     Diviser par 5 gonflerait les totaux d'un facteur ~4.2 car
          //     avgUtil*5 serait traité comme jours/semaine au lieu de taux.
          //   - Ancien champ "Util. rate (holidays excl.)" : on le prend tel
          //     quel (déjà un taux 0..1).
          const period = r['Period'] || '';
          const mMonth = period.match(/^(\d{4})-M(\d{2})$/);

          // Golden data finance_reporting (format C) : les 3 valeurs sont
          // données directement par Napta à la granularité mois × user × projet.
          const turnoverPlanned = isFinanceReporting
            ? this.parseFrenchNumber(r['Turnover planned'])
            : null;
          const workloadPlannedDays = isFinanceReporting
            ? this.parseFrenchNumber(r['Workload planned (days)'])
            : null;
          const dailyFeePlanned = isFinanceReporting
            ? this.parseFrenchNumber(r['Daily fee planned'])
            : null;

          // util_rate reste rempli pour la rétrocompat de l'affichage.
          // Priorité : workload_planned_days (mensuel) > Util. rate (hebdo) > Staffed days.
          const utilOld = this.parseFrenchNumber(r['Util. rate (holidays excl.)']);
          const staffedDays = this.parseFrenchNumber(r['Staffed days']);
          let utilNormalized: number | null = null;
          if (workloadPlannedDays != null && mMonth) {
            const wd = this.workDaysInMonth(parseInt(mMonth[1], 10), parseInt(mMonth[2], 10));
            utilNormalized = wd > 0 ? workloadPlannedDays / wd : null;
          } else if (utilOld != null) {
            utilNormalized = utilOld;
          } else if (staffedDays != null) {
            utilNormalized = mMonth
              ? staffedDays / this.workDaysInMonth(parseInt(mMonth[1], 10), parseInt(mMonth[2], 10))
              : staffedDays / 5;
          }

          // Dans le format finance_reporting, "Business Unit" désigne la BU du
          // user (pas du projet). On retombe sur elle à défaut d'une colonne
          // dédiée projet. "Office" existe aussi dans ce format.
          const buProject = (r['Business Unit (Project)'] && r['Business Unit (Project)'] !== 'N/A' ? r['Business Unit (Project)'] : null)
            || (r['Business Unit'] && r['Business Unit'] !== 'N/A' ? r['Business Unit'] : null)
            || (r['Office'] && r['Office'] !== 'N/A' ? r['Office'] : null);

          return {
            import_id: imp.id,
            napta_user_id: r['User ID'] || null,
            email: r['Email'] || null,
            first_name: r['First Name'] || r['First name'] || null,
            last_name: r['Last Name'] || r['Last name'] || null,
            position: r['Position'] || null,
            napta_project_id: r['Project ID'] || null,
            project: r['Project'] && r['Project'] !== 'N/A' ? r['Project'] : null,
            client: r['Client'] || null,
            project_status: r['Project status'] || null,
            project_category: r['Project category'] || null,
            business_unit_project: buProject,
            assignment_title: r['Assignment Title'] || null,
            // Le format finance_reporting fournit "Export start date" / "Export end date"
            // au lieu de "Staffing period start date / end date".
            staffing_start_date: this.parseFrenchDate(r['Staffing period start date'] || r['Export start date']),
            staffing_end_date: this.parseFrenchDate(r['Staffing period end date'] || r['Export end date']),
            // daily_fee : priorité au daily_fee_planned en format C (TJM
            // vendu), fallback sur l'ancien champ "Daily fee".
            daily_fee: dailyFeePlanned ?? this.parseFrenchNumber(r['Daily fee']),
            staffing_type: r['Staffing type'] || r['Billing method'] || null,
            period: r['Period'],
            // period_start_date : la colonne existe seulement dans l'export
            // staffing_report (format A/B). Dans finance_reporting (format C)
            // on la dérive du Period : "2026-M01" → "2026-01-01" ; en secours
            // on prend Export start date. Garde-fou : la colonne est NOT NULL
            // en base, donc on retombe sur le 1er janvier de l'année détectée
            // pour que l'import ne casse pas sur une ligne mal formée.
            period_start_date: this.parseFrenchDate(r['Period start date'])
              ?? r['Period start date']
              ?? (mMonth ? `${mMonth[1]}-${mMonth[2]}-01` : null)
              ?? this.parseFrenchDate(r['Export start date'])
              ?? `${year}-01-01`,
            util_rate: utilNormalized,
            collaborateur_id: collabId,
            turnover_planned: turnoverPlanned,
            workload_planned_days: workloadPlannedDays,
            daily_fee_planned: dailyFeePlanned,
          };
        });
        await trx.insertInto('napta_staffing').values(chunk as any).execute();
      }
      this.logger.log(`Import ${imp.id} : ${rows.length} rows (${matched} matchés / ${unmatched} non matchés)`);
      return { ...imp, matched, unmatched };
    });

    // Matérialisation auto en missions + assignments natifs pour l'année
    // importée : le Rapport lit uniquement les assignments natifs, donc les
    // overrides mensuels golden doivent y être poussés immédiatement (ne pas
    // attendre le cron 3h). Idempotent : réimporter le même CSV ne duplique
    // rien, les overrides sont mis à jour en place.
    try {
      const mat = await this.materializeToNative(year, false);
      this.logger.log(`Materialize ${year} : ${mat.missions_created} missions créées, ${mat.assignments_created} nouveaux assignments, ${mat.assignments_updated} mis à jour, ${mat.overrides_written} overrides golden écrits`);
      return { ...result, materialize: mat };
    } catch (e: any) {
      this.logger.error(`Materialize ${year} échoué après import : ${e.message}`);
      return { ...result, materialize_error: e.message };
    }
  }

  async listImports() {
    return await this.dbSvc.db
      .selectFrom('napta_imports')
      .selectAll()
      .orderBy('uploaded_at', 'desc')
      .execute();
  }

  async deleteImport(id: string) {
    const r = await this.dbSvc.db
      .deleteFrom('napta_imports')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!r.numDeletedRows) throw new NotFoundException('Import introuvable');
    return { deleted: true };
  }

  // ─── Lecture staffing pour un collab ───
  async getStaffingForCollab(collabId: string, year: number) {
    return await this.dbSvc.db
      .selectFrom('napta_staffing')
      .select([
        'period', 'period_start_date',
        'project', 'client', 'project_category', 'business_unit_project',
        'assignment_title', 'util_rate', 'staffing_type',
      ])
      .where('collaborateur_id', '=', collabId)
      .where('period', 'like', `${year}-%`)
      .orderBy('period_start_date', 'asc')
      .orderBy('project', 'asc')
      .execute();
  }

  // Liste des collabs qui ont du staffing pour l'année (pour dropdown "voir le staffing de…")
  async getCollabsWithStaffing(year: number) {
    return await this.dbSvc.db
      .selectFrom('napta_staffing')
      .innerJoin('collaborateurs', 'collaborateurs.id', 'napta_staffing.collaborateur_id')
      .select(['collaborateurs.id', 'collaborateurs.prenom', 'collaborateurs.nom', 'collaborateurs.poste'])
      .where('napta_staffing.period', 'like', `${year}-%`)
      .distinct()
      .orderBy('collaborateurs.nom', 'asc')
      .execute();
  }

  // Années disponibles dans les imports (pour sélecteur UI)
  async getAvailableYears() {
    const rows = await this.dbSvc.db
      .selectFrom('napta_imports')
      .select('year')
      .distinct()
      .orderBy('year', 'desc')
      .execute();
    return rows.map(r => r.year);
  }

  // ─── Agrégation par projet ───
  // Pour l'onglet Missions : liste des projets avec total jours + nb collabs + liste collabs
  async getProjects(year: number) {
    const rows = await this.dbSvc.db
      .selectFrom('napta_staffing')
      .innerJoin('collaborateurs', 'collaborateurs.id', 'napta_staffing.collaborateur_id')
      .select([
        'napta_staffing.project',
        'napta_staffing.client',
        'napta_staffing.project_category',
        'napta_staffing.business_unit_project',
        'napta_staffing.util_rate',
        'collaborateurs.id as collab_id',
        'collaborateurs.prenom',
        'collaborateurs.nom',
        'collaborateurs.poste',
      ])
      .where('napta_staffing.period', 'like', `${year}-%`)
      .where('napta_staffing.project', 'is not', null)
      .execute();

    // Agrège côté JS : project → { client, category, bu, collabs: Map(id → {name, days}), totalDays }
    const byProject = new Map<string, any>();
    for (const r of rows) {
      const key = r.project!;
      if (!byProject.has(key)) {
        byProject.set(key, {
          project: key,
          client: r.client,
          project_category: r.project_category,
          business_unit_project: r.business_unit_project,
          collabs: new Map(),
          totalDays: 0,
        });
      }
      const p = byProject.get(key);
      const utilN = typeof r.util_rate === 'string' ? parseFloat(r.util_rate) : r.util_rate;
      const days = Number.isFinite(utilN) ? utilN! * 5 : 0;
      p.totalDays += days;
      const existing = p.collabs.get(r.collab_id);
      if (existing) {
        existing.days += days;
      } else {
        p.collabs.set(r.collab_id, { id: r.collab_id, prenom: r.prenom, nom: r.nom, poste: r.poste, days });
      }
    }
    return Array.from(byProject.values())
      .map(p => ({
        ...p,
        totalDays: Math.round(p.totalDays * 10) / 10,
        collabs: Array.from(p.collabs.values())
          .map((c: any) => ({ ...c, days: Math.round(c.days * 10) / 10 }))
          .sort((a: any, b: any) => b.days - a.days),
      }))
      .sort((a: any, b: any) => b.totalDays - a.totalDays);
  }

  // ─── Édition admin des lignes napta_staffing ───
  async updateStaffingRow(id: number, patch: Record<string, any>) {
    const allowed = ['project', 'client', 'util_rate', 'period', 'period_start_date', 'assignment_title', 'collaborateur_id', 'project_category'];
    const data: Record<string, any> = {};
    for (const k of allowed) if (k in patch) data[k] = patch[k];
    if (!Object.keys(data).length) throw new BadRequestException('Aucun champ à mettre à jour');
    const row = await this.dbSvc.db
      .updateTable('napta_staffing')
      .set(data as any)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Ligne de staffing introuvable');
    return row;
  }

  async deleteStaffingRow(id: number) {
    const r = await this.dbSvc.db.deleteFrom('napta_staffing').where('id', '=', id).executeTakeFirst();
    if (!r.numDeletedRows) throw new NotFoundException('Ligne de staffing introuvable');
    return { deleted: true };
  }

  // ─── Évaluations (Phase 2) ───
  async listEvaluations(filter: { collaborateur_id?: string; evaluator_id?: string; year?: number }) {
    const { sql } = await import('kysely');
    let q = this.dbSvc.db
      .selectFrom('project_evaluations as pe')
      .leftJoin('collaborateurs as target', 'target.id', 'pe.collaborateur_id')
      .leftJoin('collaborateurs as evaluator', 'evaluator.id', 'pe.evaluator_id')
      .select(eb => [
        'pe.id', 'pe.collaborateur_id', 'pe.project', 'pe.year',
        'pe.evaluator_id', 'pe.days_staffed',
        'pe.rating_qualite', 'pe.rating_autonomie', 'pe.rating_communication', 'pe.rating_delais',
        'pe.comment', 'pe.status', 'pe.completed_at', 'pe.created_at', 'pe.updated_at',
        sql<string>`concat(target.prenom, ' ', target.nom)`.as('target_name'),
        sql<string>`concat(evaluator.prenom, ' ', evaluator.nom)`.as('evaluator_name'),
      ]);
    if (filter.collaborateur_id) q = q.where('pe.collaborateur_id', '=', filter.collaborateur_id);
    if (filter.evaluator_id) q = q.where('pe.evaluator_id', '=', filter.evaluator_id);
    if (filter.year) q = q.where('pe.year', '=', filter.year);
    return await q.orderBy('pe.status', 'asc').orderBy('pe.created_at', 'desc').execute();
  }

  async updateEvaluation(id: string, patch: any) {
    const allowed = ['rating_qualite', 'rating_autonomie', 'rating_communication', 'rating_delais', 'comment', 'evaluator_id'];
    const data: Record<string, any> = {};
    for (const k of allowed) if (k in patch) data[k] = patch[k];
    const ratingKeys = ['rating_qualite', 'rating_autonomie', 'rating_communication', 'rating_delais'];
    // Chaque note doit être 1..4
    for (const k of ratingKeys) {
      if (k in data && data[k] != null) {
        const n = Number(data[k]);
        if (!Number.isFinite(n) || n < 1 || n > 4) {
          throw new BadRequestException(`${k} doit être un entier entre 1 et 4`);
        }
      }
    }
    const existing = await this.dbSvc.db.selectFrom('project_evaluations').selectAll().where('id', '=', id).executeTakeFirst();
    if (!existing) throw new NotFoundException('Évaluation introuvable');
    const merged = { ...existing, ...data };
    const allRated = ratingKeys.every(k => Number.isFinite(Number((merged as any)[k])) && Number((merged as any)[k]) >= 1 && Number((merged as any)[k]) <= 4);
    // Si une note extrême (1 ou 4), commentaire ≥ 10 caractères obligatoire pour valider
    const hasExtreme = ratingKeys.some(k => {
      const v = Number((merged as any)[k]);
      return v === 1 || v === 4;
    });
    const commentOk = (merged.comment || '').toString().trim().length >= 10;
    if (allRated && hasExtreme && !commentOk) {
      throw new BadRequestException('Un commentaire d\'au moins 10 caractères est obligatoire lorsqu\'une note extrême (1 ou 4) est attribuée.');
    }
    if (allRated && existing.status === 'pending') {
      data.status = 'done';
      data.completed_at = new Date();
    }
    data.updated_at = new Date();
    const row = await this.dbSvc.db.updateTable('project_evaluations').set(data as any).where('id', '=', id).returningAll().executeTakeFirst();
    return row;
  }

  // Calcul (collab × projet × année) → jours cumulés depuis napta_staffing
  private async computeEligiblePairs(year: number) {
    const rows = await this.dbSvc.db
      .selectFrom('napta_staffing')
      .select(['collaborateur_id', 'project', 'util_rate', 'business_unit_project'])
      .where('period', 'like', `${year}-%`)
      .where('collaborateur_id', 'is not', null)
      .where('project', 'is not', null)
      .execute();
    // Agrège
    const byKey = new Map<string, { collaborateur_id: string; project: string; business_unit: string | null; days: number }>();
    for (const r of rows) {
      const util = typeof r.util_rate === 'string' ? parseFloat(r.util_rate) : r.util_rate;
      const days = Number.isFinite(util) ? util! * 5 : 0;
      const key = `${r.collaborateur_id}::${r.project}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.days += days;
      } else {
        byKey.set(key, { collaborateur_id: r.collaborateur_id!, project: r.project!, business_unit: r.business_unit_project, days });
      }
    }
    // Filtre > 5 jours
    return Array.from(byKey.values()).filter(p => p.days > 5);
  }

  // Résout l'évaluateur d'une paire (collab × projet) selon : project_managers override
  // > BU director > manager hierarchique du collab
  private async resolveEvaluator(
    pair: { collaborateur_id: string; project: string; business_unit: string | null },
    overrides: Map<string, string>,
    buDirectors: Map<string, string>,
    managerById: Map<string, string | null>,
  ) {
    const override = overrides.get(pair.project);
    if (override) return override;
    if (pair.business_unit) {
      const dir = buDirectors.get(pair.business_unit);
      if (dir && dir !== pair.collaborateur_id) return dir;
    }
    const mgr = managerById.get(pair.collaborateur_id);
    if (mgr && mgr !== pair.collaborateur_id) return mgr;
    return null;
  }

  // Génère les évaluations pending pour tous les (collab × projet) éligibles de l'année
  async generateEvaluations(year: number) {
    const pairs = await this.computeEligiblePairs(year);
    if (!pairs.length) return { created: 0, updated: 0, skipped: 0, total: 0 };

    const [overrides, buDirectors, collabs] = await Promise.all([
      this.dbSvc.db.selectFrom('project_managers').select(['project_name', 'manager_id']).execute(),
      this.dbSvc.db.selectFrom('bu_directors').select(['business_unit', 'director_id']).execute(),
      this.dbSvc.db.selectFrom('collaborateurs').select(['id', 'manager_id']).execute(),
    ]);
    const overrideMap = new Map(overrides.map(o => [o.project_name, o.manager_id]));
    const buMap = new Map(buDirectors.map(b => [b.business_unit, b.director_id]));
    const mgrMap = new Map(collabs.map(c => [c.id, c.manager_id]));

    const existing = await this.dbSvc.db
      .selectFrom('project_evaluations')
      .select(['id', 'collaborateur_id', 'project', 'status'])
      .where('year', '=', year)
      .execute();
    const existingMap = new Map(existing.map(e => [`${e.collaborateur_id}::${e.project}`, e]));

    let created = 0, updated = 0, skipped = 0;
    for (const pair of pairs) {
      const key = `${pair.collaborateur_id}::${pair.project}`;
      const evaluator = await this.resolveEvaluator(pair, overrideMap, buMap, mgrMap);
      const exist = existingMap.get(key);
      if (exist) {
        // Mise à jour des jours staffés + évaluateur si l'éval est encore pending
        if (exist.status === 'pending') {
          await this.dbSvc.db
            .updateTable('project_evaluations')
            .set({ days_staffed: Math.round(pair.days * 10) / 10, evaluator_id: evaluator, updated_at: new Date() } as any)
            .where('id', '=', exist.id)
            .execute();
          updated++;
        } else {
          skipped++;
        }
      } else {
        await this.dbSvc.db
          .insertInto('project_evaluations')
          .values({
            collaborateur_id: pair.collaborateur_id,
            project: pair.project,
            year,
            evaluator_id: evaluator,
            days_staffed: Math.round(pair.days * 10) / 10,
          } as any)
          .execute();
        created++;
      }
    }
    return { created, updated, skipped, total: pairs.length };
  }

  // ─── BU Directors (admin config) ───
  async listBuDirectors() {
    return await this.dbSvc.db.selectFrom('bu_directors').selectAll().orderBy('business_unit').execute();
  }
  async upsertBuDirector(bu: string, directorId: string) {
    await this.dbSvc.db
      .insertInto('bu_directors')
      .values({ business_unit: bu, director_id: directorId } as any)
      .onConflict(oc => oc.column('business_unit').doUpdateSet({ director_id: directorId, updated_at: new Date() } as any))
      .execute();
    return { business_unit: bu, director_id: directorId };
  }
  async deleteBuDirector(bu: string) {
    await this.dbSvc.db.deleteFrom('bu_directors').where('business_unit', '=', bu).execute();
    return { deleted: true };
  }
  async listBusinessUnits() {
    const rows = await this.dbSvc.db
      .selectFrom('napta_staffing')
      .select('business_unit_project')
      .distinct()
      .where('business_unit_project', 'is not', null)
      .orderBy('business_unit_project')
      .execute();
    return rows.map(r => r.business_unit_project).filter(Boolean);
  }

  // ─── Project Managers override (admin config) ───
  async listProjectManagers() {
    return await this.dbSvc.db.selectFrom('project_managers').selectAll().orderBy('project_name').execute();
  }
  async upsertProjectManager(projectName: string, managerId: string, updatedBy: string | null) {
    await this.dbSvc.db
      .insertInto('project_managers')
      .values({ project_name: projectName, manager_id: managerId, updated_by: updatedBy } as any)
      .onConflict(oc => oc.column('project_name').doUpdateSet({ manager_id: managerId, updated_by: updatedBy, updated_at: new Date() } as any))
      .execute();
    return { project_name: projectName, manager_id: managerId };
  }
  async deleteProjectManager(projectName: string) {
    await this.dbSvc.db.deleteFrom('project_managers').where('project_name', '=', projectName).execute();
    return { deleted: true };
  }

  /**
   * Matérialise les lignes napta_staffing d'une année en missions + assignments natifs.
   * Pour chaque projet Napta rencontré :
   *   - crée la mission si absente (match par nom, fallback par id_externe = napta_project_id)
   *   - lie à une BU si le nom business_unit_project matche un business_units.nom
   *   - lie à la catégorie "Projet clients" par défaut
   * Pour chaque staffing (collab × projet × fenêtre temps) :
   *   - crée un assignment si absent (unique sur (mission_id, collaborateur_id, date_debut))
   *   - taux_staffing dérivé du util_rate max sur la période
   *   - TJM = daily_fee de la ligne Napta
   * dry_run = true : calcule et retourne le plan sans écrire.
   */
  async materializeToNative(year: number, dryRun: boolean): Promise<any> {
    const db = this.dbSvc.db;

    // 1. Charger toutes les lignes napta_staffing de l'année (projets uniquement, pas Empty)
    const naptaRows: any[] = await db
      .selectFrom('napta_staffing')
      .selectAll()
      .where('period_start_date', '>=', (`${year}-01-01`) as any)
      .where('period_start_date', '<=', (`${year}-12-31`) as any)
      .where('project', 'is not', null)
      .execute();

    // 2. Référentiels utiles
    const bus: any[] = await db.selectFrom('business_units').select(['id', 'nom']).execute();
    const cats: any[] = await db.selectFrom('project_categories').select(['id', 'nom']).execute();
    const catClientId = cats.find(c => c.nom === 'Projet clients')?.id || null;
    const buByName: Record<string, string> = Object.fromEntries(bus.map(b => [b.nom.toLowerCase(), b.id]));

    const existingMissions: any[] = await db.selectFrom('missions').select(['id', 'nom', 'id_externe']).execute();
    const missionByExtId = new Map<string, string>();
    const missionByNom = new Map<string, string>();
    existingMissions.forEach(m => {
      if (m.id_externe) missionByExtId.set(m.id_externe, m.id);
      if (m.nom) missionByNom.set(m.nom.toLowerCase().trim(), m.id);
    });

    // 3. Regrouper par (projet) pour créer/retrouver la mission.
    // Key : napta_project_id si présent, sinon nom normalisé. Un projet qui
    // existe déjà sous le même nom mais sans id_externe sera adopté (on lui
    // posera l'id_externe au moment du upsert), ce qui évite le doublon de
    // missions après un premier materialize pré-finance_reporting.
    const projectsIndex = new Map<string, any>();
    for (const r of naptaRows) {
      if (!r.collaborateur_id) continue;
      const key = r.napta_project_id ? 'e:' + r.napta_project_id : 'n:' + (r.project || '').toLowerCase().trim();
      if (!projectsIndex.has(key)) {
        projectsIndex.set(key, {
          key,
          nom: r.project,
          id_externe: r.napta_project_id || null,
          client: r.client || null,
          bu_id: r.business_unit_project ? buByName[r.business_unit_project.toLowerCase()] || null : null,
          rows: [],
        });
      }
      projectsIndex.get(key).rows.push(r);
    }

    const plan: { missions_created: number; missions_existing: number; assignments_created: number; assignments_updated: number; overrides_written: number; details: any[] } = {
      missions_created: 0, missions_existing: 0, assignments_created: 0, assignments_updated: 0, overrides_written: 0, details: [],
    };

    for (const [, p] of projectsIndex.entries()) {
      // Lookup mission : d'abord par id_externe Napta, puis par nom en
      // fallback. Si trouvée par nom sans id_externe, on écrit l'id_externe
      // pour adopter la mission existante au lieu d'en créer une doublon
      // (cas du 1er import post-finance_reporting sur une base qui avait déjà
      // des missions manuelles).
      const nomKey = (p.nom || '').toLowerCase().trim();
      let missionId: string | undefined;
      let adoptedByNom = false;
      if (p.id_externe) missionId = missionByExtId.get(p.id_externe);
      if (!missionId && nomKey) {
        const byNom = missionByNom.get(nomKey);
        if (byNom) { missionId = byNom; adoptedByNom = true; }
      }

      if (!missionId) {
        if (!dryRun) {
          const created: any = await db.insertInto('missions').values({
            nom: p.nom || 'Projet Napta sans nom',
            client: p.client || 'Napta',
            id_externe: p.id_externe,
            bu_id: p.bu_id,
            category_id: catClientId,
            statut: 'en_cours',
          } as any).returningAll().executeTakeFirstOrThrow();
          missionId = created.id;
          if (p.id_externe) missionByExtId.set(p.id_externe, missionId!);
          if (nomKey) missionByNom.set(nomKey, missionId!);
        }
        plan.missions_created++;
      } else {
        if (adoptedByNom && p.id_externe && !dryRun) {
          await db.updateTable('missions')
            .set({ id_externe: p.id_externe } as any)
            .where('id', '=', missionId)
            .execute();
          missionByExtId.set(p.id_externe, missionId);
        }
        plan.missions_existing++;
      }

      const byCollab = new Map<string, any[]>();
      for (const r of p.rows) {
        if (!byCollab.has(r.collaborateur_id)) byCollab.set(r.collaborateur_id, []);
        byCollab.get(r.collaborateur_id)!.push(r);
      }

      for (const [collabId, rows] of byCollab.entries()) {
        // Agrège les contributions mensuelles golden (jours/CA/TJM).
        // Chaque ligne napta_staffing est (collab × projet × période) ; une
        // période mensuelle "YYYY-Mnn" se mappe directement sur une clé
        // YYYY-MM dans staffing_overrides. Pour l'hebdo, on rattache au mois
        // du lundi (approximation acceptable, utilisée aussi côté synth).
        const monthly = new Map<string, { days: number; ca: number; tjm: number | null }>();
        const starts: string[] = [];
        const ends: string[] = [];
        const dailyFees: number[] = [];
        let maxUtil = 0;

        for (const r of rows) {
          const period = r.period || '';
          const mMonth = period.match(/^(\d{4})-M(\d{2})$/);
          let monthKey: string | null = null;
          if (mMonth) {
            monthKey = `${mMonth[1]}-${mMonth[2]}`;
            starts.push(`${mMonth[1]}-${mMonth[2]}-01`);
            const lastDay = new Date(parseInt(mMonth[1], 10), parseInt(mMonth[2], 10), 0).getDate();
            ends.push(`${mMonth[1]}-${mMonth[2]}-${String(lastDay).padStart(2, '0')}`);
          } else if (r.period_start_date) {
            starts.push(r.period_start_date as any);
            const d = new Date(r.period_start_date as any);
            if (!isNaN(d.getTime())) {
              monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
              const e = new Date(d); e.setDate(e.getDate() + 4);
              ends.push(e.toISOString().slice(0, 10));
            }
          }
          const util = Number(r.util_rate || 0);
          if (util > maxUtil) maxUtil = util;
          const fee = Number(r.daily_fee || 0);
          if (fee > 0) dailyFees.push(fee);

          if (!monthKey) continue;
          const existing = monthly.get(monthKey) || { days: 0, ca: 0, tjm: null as number | null };
          const turnover = (r as any).turnover_planned != null ? Number((r as any).turnover_planned) : null;
          const workload = (r as any).workload_planned_days != null ? Number((r as any).workload_planned_days) : null;
          const dailyPlanned = (r as any).daily_fee_planned != null ? Number((r as any).daily_fee_planned) : null;
          if (turnover != null || workload != null) {
            if (workload != null) existing.days += workload;
            if (turnover != null) existing.ca += turnover;
            if (dailyPlanned != null && dailyPlanned > 0) existing.tjm = dailyPlanned;
          } else {
            // Fallback legacy : jours = util × wd_période, CA = jours × daily_fee
            const wdPeriod = mMonth
              ? this.workDaysInMonth(parseInt(mMonth[1], 10), parseInt(mMonth[2], 10))
              : 5;
            const days = util * wdPeriod;
            const ca = days * fee;
            if (days > 0) existing.days += days;
            if (ca > 0) existing.ca += ca;
            if (existing.tjm == null && fee > 0) existing.tjm = fee;
          }
          monthly.set(monthKey, existing);
        }

        starts.sort();
        ends.sort();
        const dateDebut = starts[0] || null;
        const dateFin = ends[ends.length - 1] || null;
        const taux = Math.round(Math.min(maxUtil, 1) * 100);

        // TJM assignment : moyenne des daily_fee_planned pondérée par les
        // jours golden du mois. Fallback : 1er daily_fee non nul.
        let sumDays = 0, sumVal = 0;
        for (const v of monthly.values()) {
          if (v.tjm != null && v.tjm > 0 && v.days > 0) {
            sumDays += v.days;
            sumVal += v.tjm * v.days;
          }
        }
        const tjm = sumDays > 0
          ? Math.round((sumVal / sumDays) * 100) / 100
          : (dailyFees[0] ?? null);

        // Overrides mensuels golden à écrire sur l'assignment.
        const naptaOverrides: Record<string, any> = {};
        for (const [mk, v] of monthly.entries()) {
          naptaOverrides[mk] = {
            days: Math.round(v.days * 100) / 100,
            ca: Math.round(v.ca * 100) / 100,
            tjm: v.tjm != null ? Math.round(v.tjm * 100) / 100 : null,
          };
        }

        // UPSERT par (mission_id, collaborateur_id). Préserve les clés
        // manual:true (édition in-app) et les overrides hebdo historiques.
        const existing = missionId ? await db
          .selectFrom('assignments')
          .select(['id', 'staffing_overrides'])
          .where('mission_id', '=', missionId)
          .where('collaborateur_id', '=', collabId)
          .executeTakeFirst() : null;

        const mergedOverrides: Record<string, any> = { ...naptaOverrides };
        if (existing && existing.staffing_overrides && typeof existing.staffing_overrides === 'object') {
          for (const [k, v] of Object.entries(existing.staffing_overrides as any)) {
            if (v && typeof v === 'object' && (v as any).manual === true) {
              mergedOverrides[k] = v;
            } else if (/^\d{4}-W\d{2}$/.test(k)) {
              mergedOverrides[k] = v;
            }
          }
        }
        plan.overrides_written += Object.keys(naptaOverrides).length;

        if (!existing) {
          if (!dryRun && missionId) {
            await db.insertInto('assignments').values({
              mission_id: missionId,
              collaborateur_id: collabId,
              date_debut: dateDebut,
              date_fin: dateFin,
              taux_staffing: taux,
              tjm,
              statut: 'actif',
              staffing_overrides: mergedOverrides as any,
            } as any).execute();
          }
          plan.assignments_created++;
        } else {
          if (!dryRun) {
            await db.updateTable('assignments')
              .set({
                date_debut: dateDebut,
                date_fin: dateFin,
                taux_staffing: taux,
                tjm,
                staffing_overrides: mergedOverrides as any,
              } as any)
              .where('id', '=', existing.id)
              .execute();
          }
          plan.assignments_updated++;
        }
      }
    }

    return { ...plan, dry_run: dryRun, year };
  }

  /**
   * Fusionne les missions doublon créées par un ancien materialize :
   * missions au même nom normalisé où une seule a un id_externe Napta.
   * Pour chaque groupe on garde la mission avec id_externe (ou la plus
   * ancienne si aucune n'en a), et on migre les assignments des autres
   * vers elle. Si l'assignment à migrer collisionne avec un existant
   * sur (mission_id, collaborateur_id), on merge : dates min/max, taux
   * max, overrides fusionnés (priorité Napta golden : plus récente écrit),
   * puis on supprime l'orphelin et ses time_entries sont redirigées.
   */
  async dedupeDuplicateMissions(dryRun: boolean): Promise<any> {
    const db = this.dbSvc.db;

    const missions: any[] = await db.selectFrom('missions')
      .select(['id', 'nom', 'id_externe', 'created_at'])
      .execute();

    const groups = new Map<string, any[]>();
    for (const m of missions) {
      if (!m.nom) continue;
      const key = m.nom.toLowerCase().trim();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(m);
    }

    const plan: any = {
      duplicate_groups: 0,
      missions_kept: [] as any[],
      missions_removed: [] as any[],
      assignments_moved: 0,
      assignments_merged: 0,
      time_entries_redirected: 0,
    };

    for (const [key, group] of groups.entries()) {
      if (group.length < 2) continue;
      plan.duplicate_groups++;

      // Garde celle avec id_externe non null (prio), sinon la plus ancienne.
      const withExt = group.filter(m => !!m.id_externe);
      const keep = withExt.length > 0
        ? withExt.sort((a, b) => (a.created_at > b.created_at ? 1 : -1))[0]
        : group.slice().sort((a, b) => (a.created_at > b.created_at ? 1 : -1))[0];
      const toRemove = group.filter(m => m.id !== keep.id);

      plan.missions_kept.push({ id: keep.id, nom: keep.nom, id_externe: keep.id_externe });

      for (const dupe of toRemove) {
        const removed: any = { id: dupe.id, nom: dupe.nom, id_externe: dupe.id_externe, assignments_moved: 0, assignments_merged: 0, time_entries_redirected: 0 };

        const dupeAssignments: any[] = await db.selectFrom('assignments')
          .selectAll()
          .where('mission_id', '=', dupe.id)
          .execute();

        for (const a of dupeAssignments) {
          // Collision possible : un assignment existe déjà sur (keep.id, collab)
          const collision: any = await db.selectFrom('assignments')
            .selectAll()
            .where('mission_id', '=', keep.id)
            .where('collaborateur_id', '=', a.collaborateur_id)
            .executeTakeFirst();

          if (!collision) {
            // Simple déplacement
            if (!dryRun) {
              await db.updateTable('assignments')
                .set({ mission_id: keep.id } as any)
                .where('id', '=', a.id)
                .execute();
            }
            removed.assignments_moved++;
            plan.assignments_moved++;
          } else {
            // Merge : dates min/max, taux max, overrides fusionnés
            const mergedStart = a.date_debut && collision.date_debut
              ? (a.date_debut < collision.date_debut ? a.date_debut : collision.date_debut)
              : (a.date_debut || collision.date_debut);
            const mergedEnd = a.date_fin && collision.date_fin
              ? (a.date_fin > collision.date_fin ? a.date_fin : collision.date_fin)
              : (a.date_fin || collision.date_fin);
            const mergedTaux = Math.max(Number(a.taux_staffing || 0), Number(collision.taux_staffing || 0));
            const mergedTjm = collision.tjm ?? a.tjm;

            const ovA = (a.staffing_overrides && typeof a.staffing_overrides === 'object') ? a.staffing_overrides as Record<string, any> : {};
            const ovB = (collision.staffing_overrides && typeof collision.staffing_overrides === 'object') ? collision.staffing_overrides as Record<string, any> : {};
            const merged: Record<string, any> = { ...ovA };
            for (const [k, v] of Object.entries(ovB)) {
              // La valeur du gardé (post-materialize avec golden) l'emporte,
              // sauf si l'orphelin a manual:true sur cette clé.
              const prev = merged[k];
              if (prev && typeof prev === 'object' && (prev as any).manual === true) continue;
              merged[k] = v;
            }

            if (!dryRun) {
              // Redirige time_entries de l'orphelin vers le gardé.
              const teUpdate: any = await db.updateTable('time_entries' as any)
                .set({ assignment_id: collision.id } as any)
                .where('assignment_id' as any, '=', a.id)
                .executeTakeFirst();
              removed.time_entries_redirected += Number((teUpdate?.numUpdatedRows ?? 0n) || 0);

              await db.updateTable('assignments')
                .set({
                  date_debut: mergedStart,
                  date_fin: mergedEnd,
                  taux_staffing: mergedTaux,
                  tjm: mergedTjm,
                  staffing_overrides: merged as any,
                } as any)
                .where('id', '=', collision.id)
                .execute();

              await db.deleteFrom('assignments').where('id', '=', a.id).execute();
            }
            removed.assignments_merged++;
            plan.assignments_merged++;
          }
        }

        // Supprime la mission orpheline (ses assignments sont tous migrés)
        if (!dryRun) {
          await db.deleteFrom('missions').where('id', '=', dupe.id).execute();
        }
        plan.missions_removed.push(removed);
        plan.time_entries_redirected += removed.time_entries_redirected;
      }
    }

    this.logger.log(`Dedupe (${dryRun ? 'dry' : 'exec'}) : ${plan.duplicate_groups} groupes, ${plan.missions_removed.length} missions supprimées, ${plan.assignments_moved} déplacés, ${plan.assignments_merged} mergés`);
    return { ...plan, dry_run: dryRun };
  }

  /**
   * Cron de matérialisation Napta — tous les jours à 3h du matin heure Paris.
   * Ré-exécute materializeToNative() pour l'année courante : les nouveaux
   * imports CSV faits par l'admin la veille sont automatiquement convertis en
   * missions + assignments natifs, prêts à être lus par le Rapport et la fiche
   * projet, et éditables.
   * Idempotent par construction (match (mission_id, collaborateur_id, date_debut)).
   */
  @Cron('0 0 3 * * *', { timeZone: 'Europe/Paris', name: 'napta-materialize-daily' })
  async scheduledMaterialize(): Promise<void> {
    const year = new Date().getFullYear();
    try {
      const res = await this.materializeToNative(year, false);
      this.logger.log(`[cron] Napta matérialisation ${year} : ${res.missions_created} missions, ${res.assignments_created} assignments créés (${res.missions_existing + res.assignments_existing} déjà présents)`);
    } catch (e: any) {
      this.logger.error(`[cron] Napta matérialisation échouée : ${e?.message || e}`);
    }
  }

  // ─── Sync Napta IAPI (remplace progressivement l'upload CSV) ───
  //
  // Tire les assignments depuis l'IAPI Napta sur une fenêtre [start, end]
  // et upsert dans napta_staffing sur (napta_user_id, napta_project_id, period).
  // Les lignes CSV historiques (sans ces IDs) ne sont pas touchées grâce à
  // l'index unique partiel (migration 21).
  //
  // Idempotent : une relance ne crée pas de doublons.
  async syncFromApi(params: { start: string; end: string; dryRun?: boolean }): Promise<any> {
    const { start, end, dryRun = false } = params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      throw new BadRequestException('start et end doivent être au format YYYY-MM-DD');
    }
    if (!this.apiSvc.isConfigured()) {
      throw new BadRequestException('Sync Napta IAPI non configuré (NAPTA_API_BASE_URL/NAPTA_API_TOKEN manquants)');
    }

    // 1. Récupère users (pour email + position + BU) et assignments en parallèle
    const t0 = Date.now();
    const [users, assignments] = await Promise.all([
      this.apiSvc.listAllUsers(),
      this.apiSvc.listAssignments(start, end),
    ]);
    this.logger.log(`[sync] IAPI fetched ${users.length} users, ${assignments.length} assignments in ${Date.now() - t0}ms`);

    // 2. Index users par napta_id (string). L'IAPI retourne id: { napta_id, external_id }.
    const userById = new Map<string, NaptaApiUser>();
    for (const u of users) {
      if (u?.id?.napta_id != null) userById.set(String(u.id.napta_id), u);
    }

    // 3. Index email → collaborateur local
    const collabs = await this.dbSvc.db.selectFrom('collaborateurs').select(['id', 'email']).execute();
    const emailToId = new Map<string, string>();
    for (const c of collabs) if (c.email) emailToId.set(c.email.toLowerCase(), c.id);

    // 4. Déroule les assignments en lignes napta_staffing (1 ligne par semaine)
    type StaffingRow = {
      import_id: string;
      napta_user_id: string | null;
      email: string | null;
      first_name: string | null;
      last_name: string | null;
      position: string | null;
      napta_project_id: string | null;
      project: string | null;
      client: string | null;
      project_status: string | null;
      project_category: string | null;
      business_unit_project: string | null;
      assignment_title: string | null;
      staffing_start_date: string | null;
      staffing_end_date: string | null;
      daily_fee: number | null;
      staffing_type: string | null;
      period: string;
      period_start_date: string;
      util_rate: number | null;
      collaborateur_id: string | null;
    };
    const rows: Omit<StaffingRow, 'import_id'>[] = [];
    let matched = 0, unmatched = 0;

    // Résout l'ID numérique d'un objet IAPI { napta_id, external_id } ou d'un nested
    const naptaIdOf = (ref: any): string | null => {
      if (!ref) return null;
      if (typeof ref === 'object' && ref.napta_id != null) return String(ref.napta_id);
      if (typeof ref === 'number' || typeof ref === 'string') return String(ref);
      return null;
    };

    // Lundi ISO de la semaine contenant d
    const isoMondayOf = (d: Date): { iso: string; week: string } => {
      const monday = new Date(d);
      const day = (monday.getDay() + 6) % 7;
      monday.setDate(monday.getDate() - day);
      const iso = monday.toISOString().slice(0, 10);
      const year = monday.getFullYear();
      const jan4 = new Date(year, 0, 4);
      const wk = Math.ceil((((+monday - +jan4) / 86400000) + 1) / 7);
      return { iso, week: `${year}-W${String(wk).padStart(2, '0')}` };
    };

    // workload IAPI peut être en 0..1 ou 0..100 selon la version → normalisation en 0..1
    const normUtil = (v: any): number | null => {
      if (v == null) return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return n > 1.5 ? n / 100 : n; // > 1.5 → forcément en %
    };

    for (const a of assignments) {
      const userRef = (a as any).user;
      const projectRef = (a as any).project;
      const userId = naptaIdOf(userRef);
      const projectId = naptaIdOf(projectRef);
      const u = userId ? userById.get(userId) : undefined;
      const email = ((userRef?.email || u?.email) || '').toLowerCase().trim();
      const collabId = email ? emailToId.get(email) ?? null : null;
      const projectNameInline = projectRef?.name ?? null;
      const base = {
        napta_user_id: userId,
        email: userRef?.email ?? u?.email ?? null,
        first_name: u?.first_name ?? null,
        last_name: u?.last_name ?? null,
        position: u?.position ?? null,
        napta_project_id: projectId,
        project: projectNameInline,                     // résolu + hydraté plus bas
        client: null as string | null,
        project_status: null as string | null,
        project_category: null as string | null,
        business_unit_project: u?.business_unit ?? null,
        assignment_title: a.assignment_title ?? null,
        staffing_start_date: (a as any).start_date ?? null,
        staffing_end_date: (a as any).end_date ?? null,
        daily_fee: typeof a.daily_fee === 'number' ? a.daily_fee : null,
        staffing_type: a.staffing_type ?? null,
        collaborateur_id: collabId,
      };
      if (collabId) matched++; else unmatched++;

      const periods = Array.isArray(a.periods) && a.periods.length ? a.periods : null;
      if (periods) {
        for (const p of periods) {
          const startIso = (p as any).start_date || (p as any).period_start_date || null;
          const util = normUtil((p as any).workload ?? (p as any).util_rate);
          let periodStr = (p as any).period as string | undefined;
          let periodStart = startIso as string | null;
          if (startIso && (!periodStr || !/^\d{4}-W\d{2}$/.test(periodStr))) {
            const w = isoMondayOf(new Date(startIso));
            periodStr = w.week;
            periodStart = w.iso;
          }
          if (!periodStr || !periodStart) continue; // impossible à ancrer, skip
          rows.push({ ...base, period: periodStr, period_start_date: periodStart, util_rate: util });
        }
      } else if (base.staffing_start_date) {
        const w = isoMondayOf(new Date(base.staffing_start_date));
        rows.push({ ...base, period: w.week, period_start_date: w.iso, util_rate: null });
      }
    }

    // 5. Hydrate project/client/BU/category depuis l'IAPI projects (en 1 appel)
    const projectIds = new Set(rows.map(r => r.napta_project_id).filter(Boolean) as string[]);
    if (projectIds.size) {
      try {
        const projects = await this.apiSvc.listAllProjects();
        const projectById = new Map<string, any>();
        for (const p of projects) {
          const pid = p?.id?.napta_id != null ? String(p.id.napta_id) : null;
          if (pid) projectById.set(pid, p);
        }
        for (const r of rows) {
          const p = r.napta_project_id ? projectById.get(r.napta_project_id) : null;
          if (p) {
            if (!r.project) r.project = p.name ?? null;
            r.client = p.client ?? null;
            r.project_status = p.status ?? null;
            r.project_category = p.category ?? null;
            if (!r.business_unit_project) {
              // business_units est un array côté projects d'après le guide
              if (Array.isArray(p.business_units) && p.business_units.length) {
                r.business_unit_project = p.business_units[0] ?? null;
              } else if (typeof p.business_unit === 'string') {
                r.business_unit_project = p.business_unit;
              }
            }
          }
        }
      } catch (e: any) {
        this.logger.warn(`[sync] listAllProjects échoué, lignes sans project/client : ${e?.message || e}`);
      }
    }

    if (dryRun) {
      return { dry_run: true, start, end, rows_planned: rows.length, matched, unmatched };
    }

    // 6. Transaction : crée l'import + upsert les lignes
    const result = await this.dbSvc.db.transaction().execute(async (trx) => {
      const imp = await trx
        .insertInto('napta_imports')
        .values({
          filename: `api-sync-${start}_${end}-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}`,
          year: parseInt(start.slice(0, 4), 10),
          rows_count: rows.length,
          uploaded_by: 'cron/api',
          notes: `Sync IAPI ${start} → ${end}`,
          source: 'api',
        } as any)
        .returning(['id', 'filename', 'year', 'rows_count', 'uploaded_at'])
        .executeTakeFirstOrThrow();

      const CHUNK = 500;
      let upserted = 0;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK).map(r => ({ ...r, import_id: imp.id }));
        await trx
          .insertInto('napta_staffing')
          .values(chunk as any)
          .onConflict(oc => oc
            .columns(['napta_user_id', 'napta_project_id', 'period'])
            .where(eb => eb.and([
              eb('napta_user_id', 'is not', null),
              eb('napta_project_id', 'is not', null),
            ]))
            .doUpdateSet((eb: any) => ({
              import_id: eb.ref('excluded.import_id'),
              email: eb.ref('excluded.email'),
              first_name: eb.ref('excluded.first_name'),
              last_name: eb.ref('excluded.last_name'),
              position: eb.ref('excluded.position'),
              project: eb.ref('excluded.project'),
              client: eb.ref('excluded.client'),
              project_status: eb.ref('excluded.project_status'),
              project_category: eb.ref('excluded.project_category'),
              business_unit_project: eb.ref('excluded.business_unit_project'),
              assignment_title: eb.ref('excluded.assignment_title'),
              staffing_start_date: eb.ref('excluded.staffing_start_date'),
              staffing_end_date: eb.ref('excluded.staffing_end_date'),
              daily_fee: eb.ref('excluded.daily_fee'),
              staffing_type: eb.ref('excluded.staffing_type'),
              period_start_date: eb.ref('excluded.period_start_date'),
              util_rate: eb.ref('excluded.util_rate'),
              collaborateur_id: eb.ref('excluded.collaborateur_id'),
            })),
          )
          .execute();
        upserted += chunk.length;
      }
      this.logger.log(`[sync] import ${imp.id} : ${upserted} upserts (${matched} matchés / ${unmatched} non matchés)`);
      return { ...imp, source: 'api', upserted, matched, unmatched, start, end };
    });

    return result;
  }

  /**
   * Cron de sync IAPI Napta — opt-in via NAPTA_SYNC_ENABLED=true.
   * Tourne à 2h du matin heure Paris, juste avant la matérialisation (3h).
   * Fenêtre : [1er janvier année courante, +6 mois] (couvre forecast et réel).
   * Désactivé par défaut tant que les endpoints IAPI exacts ne sont pas confirmés.
   */
  @Cron('0 0 2 * * *', { timeZone: 'Europe/Paris', name: 'napta-sync-daily' })
  async scheduledSync(): Promise<void> {
    if (process.env.NAPTA_SYNC_ENABLED !== 'true') return;
    if (!this.apiSvc.isConfigured()) {
      this.logger.warn('[cron] NAPTA_SYNC_ENABLED=true mais NAPTA_API_BASE_URL/TOKEN manquants, skip');
      return;
    }
    const now = new Date();
    const start = `${now.getFullYear()}-01-01`;
    const end6m = new Date(now); end6m.setMonth(end6m.getMonth() + 6);
    const end = end6m.toISOString().slice(0, 10);
    try {
      const res = await this.syncFromApi({ start, end });
      this.logger.log(`[cron] Napta sync ${start}→${end} : ${res.upserted} upserts, ${res.matched} matchés`);
    } catch (e: any) {
      this.logger.error(`[cron] Napta sync échoué : ${e?.message || e}`);
    }
  }

  /**
   * Agrège napta_staffing en pseudo-assignments pour l'affichage dans le Rapport.
   * Chaque pseudo-assignment est groupé par (napta_project_id, user, year) et
   * porte `source: 'napta'` + un pseudo mission dérivé des champs CSV.
   *
   * Les lignes sans collaborateur_id local (users Napta non matchés sur la
   * table `collaborateurs`) sont également incluses et rattachées à un
   * "collab virtuel" synthétisé depuis les champs CSV. Elles sont retournées
   * dans `virtual_collabs` pour que le front les ajoute à sa liste de
   * collabs. Cela garantit que le total CA du Rapport égale le total Napta.
   */
  async getSyntheticAssignments(year: number): Promise<any[]> {
    const db = this.dbSvc.db;
    const rows: any[] = await db
      .selectFrom('napta_staffing')
      .selectAll()
      .where('period_start_date', '>=', (`${year}-01-01`) as any)
      .where('period_start_date', '<=', (`${year}-12-31`) as any)
      .where('project', 'is not', null)
      .execute();

    // Index BU pour résoudre business_unit_project → bu_id
    const bus: any[] = await db.selectFrom('business_units').select(['id', 'nom']).execute();
    const buByName: Record<string, string> = Object.fromEntries(bus.map(b => [b.nom.toLowerCase(), b.id]));

    // Collabs virtuels pour les users Napta non matchés (clé = napta_user_id
    // ou email à défaut). Même id que celui utilisé plus bas pour la clé de
    // group : garantit la cohérence côté front.
    const virtualCollabsMap = new Map<string, any>();
    const resolveCollabId = (r: any): string => {
      if (r.collaborateur_id) return r.collaborateur_id;
      const key = r.napta_user_id ? `napta-user:${r.napta_user_id}` : (r.email ? `napta-email:${(r.email || '').toLowerCase().trim()}` : 'napta-unknown');
      if (!virtualCollabsMap.has(key)) {
        virtualCollabsMap.set(key, {
          id: key,
          prenom: r.first_name || r.email || 'Napta',
          nom: r.last_name || '',
          email: r.email || null,
          poste: r.position || null,
          type: 'napta_virtuel',
          equipe_id: null,
          bu_id: null,
          bureau_id: null,
          manager_id: null,
          photo_url: null,
          is_virtual_napta: true,
        });
      }
      return key;
    };

    const grouped = new Map<string, any>();
    for (const r of rows) {
      const projectKey = r.napta_project_id || (r.project || '').toLowerCase().trim();
      const collabKey = resolveCollabId(r);
      const key = `${projectKey}|${collabKey}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          project_key: projectKey,
          project: r.project,
          client: r.client,
          napta_project_id: r.napta_project_id,
          business_unit_project: r.business_unit_project,
          collaborateur_id: collabKey,
          daily_fees: [] as number[],
          weeks: [] as { start: string; end: string; util: number }[],
          // Agrégats golden par mois (clé YYYY-MM alignée sur Rapport.jsx).
          // Une ligne finance_reporting arrive déjà par (user × projet × mois),
          // donc en pratique 1 row = 1 bucket mensuel.
          monthly: new Map<string, { days: number; ca: number; tjm: number | null }>(),
        });
      }
      const g = grouped.get(key);
      const fee = Number(r.daily_fee || 0);
      if (fee > 0) g.daily_fees.push(fee);

      // Calcul de la fenêtre temporelle couverte par la ligne. Pour une ligne
      // mensuelle (Period = YYYY-Mnn), la fenêtre est tout le mois (1er au
      // dernier jour), pas juste "lundi + 4 jours" comme pour l'hebdo.
      // Sans ça, un assignment synthétique mensuel se retrouve avec
      // date_fin = YYYY-MM-05 et le front le clampe au bucket mois en perdant
      // ~80% du CA. Les overrides monthly (ci-dessous) ont leur propre
      // fenêtre, mais le front filtre d'abord via a.date_debut/a.date_fin.
      const period = (r as any).period as string | undefined;
      const mm = period ? period.match(/^(\d{4})-M(\d{2})$/) : null;
      let periodEnd: string = r.period_start_date;
      if (mm) {
        const y = parseInt(mm[1], 10);
        const mo = parseInt(mm[2], 10);
        const lastDay = new Date(y, mo, 0).getDate();
        periodEnd = `${mm[1]}-${mm[2]}-${String(lastDay).padStart(2, '0')}`;
      } else if (r.period_start_date) {
        const d = new Date(r.period_start_date);
        d.setDate(d.getDate() + 4);
        periodEnd = d.toISOString().slice(0, 10);
      }
      g.weeks.push({ start: r.period_start_date, end: periodEnd, util: Number(r.util_rate || 0) });

      // Agrège les contributions mensuelles de la ligne. Deux sources :
      //   1. Golden finance_reporting : turnover_planned / workload_planned_days /
      //      daily_fee_planned renseignés, on les prend tels quels.
      //   2. Legacy (hebdo W01, mensuel sans golden, IAPI…) : on dérive une
      //      approximation jours/CA par mois depuis util_rate × workDays ×
      //      daily_fee pour que le total annuel soit cohérent dans toutes les
      //      granularités, pas seulement en bucket mensuel.
      const turnover = (r as any).turnover_planned != null ? Number((r as any).turnover_planned) : null;
      const workload = (r as any).workload_planned_days != null ? Number((r as any).workload_planned_days) : null;
      const dailyPlanned = (r as any).daily_fee_planned != null ? Number((r as any).daily_fee_planned) : null;

      // Mois rattaché à la ligne : M01…M12 pour une ligne mensuelle, sinon on
      // prend le mois du period_start_date (une semaine à cheval sur 2 mois
      // est rattachée au mois de son lundi, approximation acceptable).
      let monthKey: string | null = null;
      if (mm) monthKey = `${mm[1]}-${mm[2]}`;
      else if (r.period_start_date) {
        const d = new Date(r.period_start_date);
        if (!isNaN(d.getTime())) {
          monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        }
      }

      if (monthKey) {
        const existing = g.monthly.get(monthKey) || { days: 0, ca: 0, tjm: null as number | null };
        if (turnover != null || workload != null) {
          if (workload != null) existing.days += workload;
          if (turnover != null) existing.ca += turnover;
          if (dailyPlanned != null && dailyPlanned > 0) existing.tjm = dailyPlanned;
        } else {
          // Approximation legacy : jours = util × wd_period, CA = jours × daily_fee
          // (daily_fee peut être daily_fee_planned ou legacy selon import).
          const util = Number(r.util_rate || 0);
          const dailyFee = Number(r.daily_fee || 0);
          const wdPeriod = mm
            ? this.workDaysInMonth(parseInt(mm[1], 10), parseInt(mm[2], 10))
            : 5; // hebdo : 5 jours ouvrés
          const days = util * wdPeriod;
          const ca = days * dailyFee;
          if (days > 0) existing.days += days;
          if (ca > 0) existing.ca += ca;
          if (existing.tjm == null && dailyFee > 0) existing.tjm = dailyFee;
        }
        g.monthly.set(monthKey, existing);
      }
    }

    // Construit des assignments et missions synthétiques
    const missionByKey = new Map<string, any>();
    const assignments: any[] = [];
    for (const g of grouped.values()) {
      // Mission synthétique : identifiée par project_key.
      // id_externe + napta_project_id exposés pour que le front puisse
      // filtrer les assignments natifs matérialisés (même projet, même BU)
      // qui coexisteraient en doublon de la source synthétique.
      if (!missionByKey.has(g.project_key)) {
        missionByKey.set(g.project_key, {
          id: 'napta:' + g.project_key,
          nom: g.project,
          client: g.client,
          client_nom: g.client,
          bu_id: g.business_unit_project ? buByName[g.business_unit_project.toLowerCase()] || null : null,
          bu_nom: g.business_unit_project,
          bureau_id: null,
          category_id: null,
          category_nom: null,
          id_externe: g.napta_project_id || null,
          napta_project_id: g.napta_project_id || null,
          source: 'napta',
        });
      }
      const mission = missionByKey.get(g.project_key);
      // Si ce group porte un collab virtuel (collabKey commence par 'napta-user:'
      // ou 'napta-email:'), on le récupère pour l'attacher à l'assignment.
      const virtualCollab = (typeof g.collaborateur_id === 'string' && g.collaborateur_id.startsWith('napta-'))
        ? virtualCollabsMap.get(g.collaborateur_id) ?? null
        : null;
      // Assignment : plage = min(period.start) → max(period.end). Pour une
      // ligne mensuelle, period.end = dernier jour du mois (pas +4 jours).
      // Le front clampe les buckets sur a.date_debut/a.date_fin : une
      // date_fin trop courte efface les CA golden hors fenêtre.
      const starts = g.weeks.map((w: any) => w.start).filter(Boolean).sort();
      const ends = g.weeks.map((w: any) => w.end).filter(Boolean).sort();
      const dateDebut = starts[0] || null;
      const dateFin = ends[ends.length - 1] || null;
      // Deux familles d'overrides coexistent dans staffing_overrides :
      //   - Hebdo : clé "YYYY-Www", valeur = util% (0..100, number).
      //   - Mensuel golden : clé "YYYY-MM", valeur = { days, ca, tjm }.
      // Le front (Rapport.jsx) choisit la bonne selon la granularité du bucket.
      const overrides: Record<string, number | { days: number; ca: number; tjm: number | null }> = {};
      g.weeks.forEach((w: { start: string; end: string; util: number }) => {
        const d = new Date(w.start);
        const wn = Math.ceil(((+d - +new Date(d.getFullYear(), 0, 1)) / 86400000 + 1) / 7);
        overrides[`${d.getFullYear()}-W${String(wn).padStart(2, '0')}`] = Math.min(100, Math.round(w.util * 100));
      });
      for (const [monthKey, v] of g.monthly.entries()) {
        overrides[monthKey] = {
          days: Math.round(v.days * 100) / 100,
          ca: Math.round(v.ca * 100) / 100,
          tjm: v.tjm != null ? Math.round(v.tjm * 100) / 100 : null,
        };
      }

      const avgUtil = g.weeks.reduce((s: number, w: { start: string; end: string; util: number }) => s + w.util, 0) / Math.max(1, g.weeks.length);
      // TJM de l'assignment : priorité au daily_fee_planned moyen pondéré par
      // les jours golden (plus juste que le "premier daily_fee non nul" qui
      // tombait sur le TJM d'une seule ligne).
      let tjmAssignment: number | null = null;
      let tjmSumDays = 0;
      let tjmSumVal = 0;
      for (const v of g.monthly.values()) {
        if (v.tjm != null && v.tjm > 0 && v.days > 0) {
          tjmSumDays += v.days;
          tjmSumVal += v.tjm * v.days;
        }
      }
      if (tjmSumDays > 0) tjmAssignment = Math.round((tjmSumVal / tjmSumDays) * 100) / 100;
      if (tjmAssignment == null) tjmAssignment = g.daily_fees[0] || null;
      assignments.push({
        id: 'napta:' + g.project_key + ':' + g.collaborateur_id,
        mission_id: mission.id,
        // Peut être un UUID local OU un id virtuel 'napta-user:…' / 'napta-email:…'
        collaborateur_id: g.collaborateur_id,
        date_debut: dateDebut,
        date_fin: dateFin,
        taux_staffing: Math.round(Math.min(1, avgUtil) * 100),
        jours_par_semaine: Math.round(avgUtil * 5 * 10) / 10,
        tjm: tjmAssignment,
        statut: 'actif',
        staffing_overrides: overrides,
        source: 'napta',
        mission,
        collab_virtuel: virtualCollab,
      });
    }

    return assignments;
  }
}
