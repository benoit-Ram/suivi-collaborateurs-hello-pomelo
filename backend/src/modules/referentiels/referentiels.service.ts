import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService } from '../../config/database.service';

/**
 * Service transverse pour les référentiels Phase 1 :
 * - Bureaux géographiques
 * - Catégories de projet
 * - Business Units (table maître ; equipe text côté collaborateurs reste la clé fonctionnelle)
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
}
