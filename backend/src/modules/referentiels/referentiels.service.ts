import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService } from '../../config/database.service';

/**
 * Service transverse pour les référentiels Phase 1 :
 * - Bureaux géographiques
 * - Catégories de projet
 * - Business Units (table maître ; collaborateurs.bu_id est la source de vérité unique)
 *
 * Toute opération d'écriture est réservée aux admins (vérifié dans le controller).
 */
@Injectable()
export class ReferentielsService {
  constructor(private dbSvc: DatabaseService) {}

  // ── Bureaux ─────────────────────────────────────────────────────
  listBureaux() {
    return this.dbSvc.db.selectFrom('bureaux_geographiques').selectAll().orderBy('nom', 'asc').execute();
  }

  async createBureau(dto: { nom: string; code?: string; pays?: string }) {
    if (!dto?.nom?.trim()) throw new BadRequestException('nom requis');
    return this.dbSvc.db.insertInto('bureaux_geographiques').values(dto as any).returningAll().executeTakeFirstOrThrow();
  }

  async updateBureau(id: string, dto: any) {
    const row = await this.dbSvc.db.updateTable('bureaux_geographiques').set(dto).where('id', '=', id).returningAll().executeTakeFirst();
    if (!row) throw new NotFoundException('Bureau introuvable');
    return row;
  }

  async deleteBureau(id: string) {
    const res = await this.dbSvc.db.deleteFrom('bureaux_geographiques').where('id', '=', id).executeTakeFirst();
    if (res.numDeletedRows === 0n) throw new NotFoundException('Bureau introuvable');
    return { success: true };
  }

  // ── Catégories projet ───────────────────────────────────────────
  listCategories() {
    return this.dbSvc.db.selectFrom('project_categories').selectAll().orderBy('nom', 'asc').execute();
  }

  async createCategorie(dto: { nom: string; couleur?: string }) {
    if (!dto?.nom?.trim()) throw new BadRequestException('nom requis');
    return this.dbSvc.db.insertInto('project_categories').values(dto as any).returningAll().executeTakeFirstOrThrow();
  }

  async updateCategorie(id: string, dto: any) {
    const row = await this.dbSvc.db.updateTable('project_categories').set(dto).where('id', '=', id).returningAll().executeTakeFirst();
    if (!row) throw new NotFoundException('Catégorie introuvable');
    return row;
  }

  async deleteCategorie(id: string) {
    const res = await this.dbSvc.db.deleteFrom('project_categories').where('id', '=', id).executeTakeFirst();
    if (res.numDeletedRows === 0n) throw new NotFoundException('Catégorie introuvable');
    return { success: true };
  }

  // ── Business Units ──────────────────────────────────────────────
  listBusinessUnits() {
    return this.dbSvc.db
      .selectFrom('business_units as bu')
      .leftJoin('collaborateurs as d', 'd.id', 'bu.directeur_id')
      .select([
        'bu.id', 'bu.nom', 'bu.code', 'bu.directeur_id', 'bu.actif', 'bu.created_at',
        sql<string>`concat(d.prenom, ' ', d.nom)`.as('directeur_nom'),
      ])
      .orderBy('bu.nom', 'asc')
      .execute();
  }

  async createBusinessUnit(dto: { nom: string; code?: string; directeur_id?: string }) {
    if (!dto?.nom?.trim()) throw new BadRequestException('nom requis');
    return this.dbSvc.db.insertInto('business_units').values(dto as any).returningAll().executeTakeFirstOrThrow();
  }

  async updateBusinessUnit(id: string, dto: any) {
    const row = await this.dbSvc.db.updateTable('business_units').set(dto).where('id', '=', id).returningAll().executeTakeFirst();
    if (!row) throw new NotFoundException('BU introuvable');
    return row;
  }

  async deleteBusinessUnit(id: string) {
    const res = await this.dbSvc.db.deleteFrom('business_units').where('id', '=', id).executeTakeFirst();
    if (res.numDeletedRows === 0n) throw new NotFoundException('BU introuvable');
    return { success: true };
  }

  // ── Équipes ─────────────────────────────────────────────────────
  // Dimension collab (pas mission). IRONMAN / Support / équipes partenaires.
  // Portée uniquement par collaborateurs.equipe_id (migration 23).
  listEquipes() {
    return this.dbSvc.db.selectFrom('equipes').selectAll().orderBy('nom', 'asc').execute();
  }

  async createEquipe(dto: { nom: string; code?: string; actif?: boolean }) {
    if (!dto?.nom?.trim()) throw new BadRequestException('nom requis');
    return this.dbSvc.db.insertInto('equipes').values(dto as any).returningAll().executeTakeFirstOrThrow();
  }

  async updateEquipe(id: string, dto: any) {
    const row = await this.dbSvc.db.updateTable('equipes').set(dto).where('id', '=', id).returningAll().executeTakeFirst();
    if (!row) throw new NotFoundException('Équipe introuvable');
    return row;
  }

  async deleteEquipe(id: string) {
    const res = await this.dbSvc.db.deleteFrom('equipes').where('id', '=', id).executeTakeFirst();
    if (res.numDeletedRows === 0n) throw new NotFoundException('Équipe introuvable');
    return { success: true };
  }

  /**
   * BU rattachée à l'utilisateur + équipe + projets + CA agrégé.
   * Rattachement = directeur de la BU en priorité, sinon collaborateurs.bu_id.
   * Équipe = collabs avec bu_id matching.
   * Projets = missions avec bu_id matching.
   * CA piloté = somme des (assignments.tjm × jours effectifs année) + lignes Napta
   *   agrégées avec business_unit_project = bu.nom.
   */
  async getMyBu(userId: string | undefined, year: number): Promise<any> {
    if (!userId) return null;
    // 1) Essaie d'abord : user est DIRECTEUR de la BU
    let bu: any = await this.dbSvc.db
      .selectFrom('business_units as bu')
      .leftJoin('collaborateurs as d', 'd.id', 'bu.directeur_id')
      .select([
        'bu.id', 'bu.nom', 'bu.code', 'bu.directeur_id', 'bu.actif',
        sql<string>`concat(d.prenom, ' ', d.nom)`.as('directeur_nom'),
      ])
      .where('bu.directeur_id', '=', userId)
      .executeTakeFirst();
    let isDirector = !!bu;

    // 2) Sinon : BU rattachée via collaborateurs.bu_id.
    if (!bu) {
      const me: any = await this.dbSvc.db
        .selectFrom('collaborateurs')
        .select(['id', 'bu_id'])
        .where('id', '=', userId)
        .executeTakeFirst();
      if (me?.bu_id) {
        bu = await this.dbSvc.db
          .selectFrom('business_units as bu')
          .leftJoin('collaborateurs as d', 'd.id', 'bu.directeur_id')
          .select([
            'bu.id', 'bu.nom', 'bu.code', 'bu.directeur_id', 'bu.actif',
            sql<string>`concat(d.prenom, ' ', d.nom)`.as('directeur_nom'),
          ])
          .where('bu.id', '=', me.bu_id)
          .executeTakeFirst();
      }
    }
    if (!bu) return null;

    const team: any[] = await this.dbSvc.db
      .selectFrom('collaborateurs')
      .select(['id', 'prenom', 'nom', 'poste', 'email', 'photo_url', 'bureau', 'cjm_defaut', 'date_entree', 'bu_id'])
      .where('bu_id', '=', bu.id)
      .orderBy('nom')
      .execute();

    // Projets de la BU (avec catégorie pour distinguer facturable vs interne)
    const projets: any[] = await this.dbSvc.db
      .selectFrom('missions as m')
      .leftJoin('project_categories as pc', 'pc.id', 'm.category_id')
      .select(['m.id', 'm.nom', 'm.client', 'm.statut', 'm.date_debut', 'm.date_fin', 'm.tjm', 'm.budget_vendu', 'm.category_id', 'pc.nom as category_nom'])
      .where('m.bu_id', '=', bu.id)
      .orderBy('m.nom')
      .execute();

    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    // Le staffing / CA ne compte que les projets facturables. "Projet interne" exclu.
    const billableProjets = projets.filter(p => p.category_nom !== 'Projet interne');
    const missionIds = billableProjets.map(p => p.id);

    // CA natif : assignments × plage active dans l'année × tjm × jours_par_semaine
    let caNatif = 0;
    let joursNatifs = 0;
    if (missionIds.length > 0) {
      const assignments: any[] = await this.dbSvc.db
        .selectFrom('assignments')
        .select(['tjm', 'jours_par_semaine', 'taux_staffing', 'date_debut', 'date_fin'])
        .where('mission_id', 'in', missionIds as any)
        .where('statut', '=', 'actif')
        .execute();
      for (const a of assignments) {
        const d0 = a.date_debut && String(a.date_debut) > yearStart ? String(a.date_debut) : yearStart;
        const d1 = a.date_fin && String(a.date_fin) < yearEnd ? String(a.date_fin) : yearEnd;
        if (d0 > d1) continue;
        const days = (Date.parse(d1) - Date.parse(d0)) / 86400000;
        const weeks = Math.max(0, days / 7);
        const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
        const jours = weeks * jpSem;
        joursNatifs += jours;
        caNatif += jours * Number(a.tjm || 0);
      }
    }

    // CA Napta : napta_staffing avec business_unit_project matching bu.nom
    const naptaRows: any[] = await this.dbSvc.db
      .selectFrom('napta_staffing')
      .select(['daily_fee', 'util_rate', 'period_start_date'])
      .where('period_start_date', '>=', yearStart as any)
      .where('period_start_date', '<=', yearEnd as any)
      .where('business_unit_project', 'ilike', bu.nom)
      .execute();
    let caNapta = 0;
    let joursNapta = 0;
    for (const r of naptaRows) {
      const j = Number(r.util_rate || 0) * 5;
      joursNapta += j;
      caNapta += j * Number(r.daily_fee || 0);
    }

    const kpi: any = {
      year,
      effectif: team.length,
      projets_actifs: billableProjets.filter(p => p.statut === 'en_cours').length,
      projets_total: billableProjets.length,
      projets_internes: projets.length - billableProjets.length,
      jours_prevus: Math.round(joursNatifs + joursNapta),
    };
    // Finances réservées au directeur de la BU.
    if (isDirector) {
      kpi.ca_total = Math.round(caNatif + caNapta);
      kpi.ca_natif = Math.round(caNatif);
      kpi.ca_napta = Math.round(caNapta);
    }

    // Finances masquées côté projet pour les non-directeurs (TJM, budget_vendu).
    const projetsScrubbed = isDirector
      ? projets
      : projets.map(({ tjm, budget_vendu, ...rest }) => rest);

    return {
      bu,
      is_director: isDirector,
      team,
      projets: projetsScrubbed,
      kpi,
    };
  }
}
