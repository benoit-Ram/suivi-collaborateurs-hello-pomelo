import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../config/database.service';

type CsvRow = Record<string, string>;

@Injectable()
export class NaptaService {
  private readonly logger = new Logger(NaptaService.name);

  constructor(private readonly dbSvc: DatabaseService) {}

  // ─── Parsing CSV Napta ───
  //
  // Format observé (export "Suivi individuel du staffing" mode Avancé) :
  //   - Séparateur : ';'
  //   - Toutes les valeurs quotées : "..."
  //   - Décimales FR : "0,5" → 0.5
  //   - Dates : "DD-MM-YYYY" → "YYYY-MM-DD"
  //   - 40 colonnes, header en 1re ligne.
  private parseCSV(text: string): CsvRow[] {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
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

  private detectYear(rows: CsvRow[]): number {
    const periods = rows.map(r => r['Period'] || '').filter(Boolean);
    if (!periods.length) throw new BadRequestException('Aucune période détectée dans le CSV');
    const years = new Set(periods.map(p => parseInt(p.slice(0, 4), 10)));
    if (years.size !== 1) {
      throw new BadRequestException(`Le CSV mélange plusieurs années (${[...years].join(', ')}) — exporter 1 seule année à la fois`);
    }
    return [...years][0];
  }

  // ─── Import ───
  async importCsv(filename: string, csvText: string, uploadedBy: string | null, notes: string | null) {
    const rows = this.parseCSV(csvText);
    if (!rows.length) throw new BadRequestException('CSV sans ligne de données');
    const year = this.detectYear(rows);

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
          return {
            import_id: imp.id,
            napta_user_id: r['User ID'] || null,
            email: r['Email'] || null,
            first_name: r['First Name'] || null,
            last_name: r['Last Name'] || null,
            position: r['Position'] || null,
            napta_project_id: r['Project ID'] || null,
            project: r['Project'] && r['Project'] !== 'N/A' ? r['Project'] : null,
            client: r['Client'] || null,
            project_status: r['Project status'] || null,
            project_category: r['Project category'] || null,
            business_unit_project: r['Business Unit (Project)'] && r['Business Unit (Project)'] !== 'N/A' ? r['Business Unit (Project)'] : null,
            assignment_title: r['Assignment Title'] || null,
            staffing_start_date: this.parseFrenchDate(r['Staffing period start date']),
            staffing_end_date: this.parseFrenchDate(r['Staffing period end date']),
            daily_fee: this.parseFrenchNumber(r['Daily fee']),
            staffing_type: r['Staffing type'] || null,
            period: r['Period'],
            period_start_date: this.parseFrenchDate(r['Period start date']) ?? r['Period start date'],
            util_rate: this.parseFrenchNumber(r['Util. rate (holidays excl.)']),
            collaborateur_id: collabId,
          };
        });
        await trx.insertInto('napta_staffing').values(chunk as any).execute();
      }
      this.logger.log(`Import ${imp.id} : ${rows.length} rows (${matched} matchés / ${unmatched} non matchés)`);
      return { ...imp, matched, unmatched };
    });

    return result;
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
    let q = this.dbSvc.db.selectFrom('project_evaluations').selectAll();
    if (filter.collaborateur_id) q = q.where('collaborateur_id', '=', filter.collaborateur_id);
    if (filter.evaluator_id) q = q.where('evaluator_id', '=', filter.evaluator_id);
    if (filter.year) q = q.where('year', '=', filter.year);
    return await q.orderBy('created_at', 'desc').execute();
  }
}
