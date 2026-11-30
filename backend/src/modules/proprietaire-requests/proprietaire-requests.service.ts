import { Injectable, BadRequestException, NotFoundException, ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import { jsonObjectFrom } from 'kysely/helpers/postgres';
import { DatabaseService } from '../../config/database.service';

/**
 * Phase 6 — Workflow de changement de propriétaire d'un projet.
 * Owner courant soumet une demande, admin approve/refuse.
 * Approve = met à jour mission_proprietaires (démote old primary, promote new).
 */
@Injectable()
export class ProprietaireRequestsService {
  constructor(private db: DatabaseService) {}

  listAll(filters: { statut?: string; mission_id?: string } = {}) {
    let q = this.db.db
      .selectFrom('projet_proprietaire_requests as pr')
      .select(eb => [
        'pr.id', 'pr.mission_id', 'pr.demandeur_id', 'pr.nouveau_owner_id',
        'pr.raison', 'pr.statut', 'pr.motif_refus', 'pr.traite_par', 'pr.traite_at', 'pr.created_at',
        jsonObjectFrom(eb.selectFrom('missions').select(['id', 'nom', 'client']).whereRef('missions.id', '=', 'pr.mission_id')).as('mission'),
        jsonObjectFrom(eb.selectFrom('collaborateurs').select(['id', 'prenom', 'nom']).whereRef('collaborateurs.id', '=', 'pr.demandeur_id')).as('demandeur'),
        jsonObjectFrom(eb.selectFrom('collaborateurs').select(['id', 'prenom', 'nom']).whereRef('collaborateurs.id', '=', 'pr.nouveau_owner_id')).as('nouveau_owner'),
      ])
      .orderBy('pr.created_at', 'desc');
    if (filters.statut) q = q.where('pr.statut', '=', filters.statut);
    if (filters.mission_id) q = q.where('pr.mission_id', '=', filters.mission_id);
    return q.execute();
  }

  async create(dto: { mission_id: string; nouveau_owner_id: string; raison?: string }, userId: string) {
    if (!dto?.mission_id || !dto?.nouveau_owner_id) throw new BadRequestException('mission_id et nouveau_owner_id requis');
    // userId doit être owner actuel ou admin (pas vérifié ici, laissé au guard)
    const row = await this.db.db.insertInto('projet_proprietaire_requests').values({
      mission_id: dto.mission_id,
      demandeur_id: userId,
      nouveau_owner_id: dto.nouveau_owner_id,
      raison: dto.raison || null,
    } as any).returningAll().executeTakeFirstOrThrow();
    return row;
  }

  async approve(id: string, adminId: string) {
    const req = await this.db.db
      .updateTable('projet_proprietaire_requests')
      .set({ statut: 'approuve', traite_par: adminId, traite_at: new Date() })
      .where('id', '=', id)
      .where('statut', '=', 'en_attente')
      .returningAll()
      .executeTakeFirst();
    if (!req) throw new HttpException('Demande déjà traitée ou introuvable', HttpStatus.CONFLICT);

    // Démote l'ancien primary
    await this.db.db.updateTable('mission_proprietaires')
      .set({ is_primary: false })
      .where('mission_id', '=', req.mission_id)
      .where('is_primary', '=', true)
      .execute();

    // Promeut le nouveau (insert si absent, sinon set primary)
    const existing = await this.db.db
      .selectFrom('mission_proprietaires')
      .select('id')
      .where('mission_id', '=', req.mission_id)
      .where('collaborateur_id', '=', req.nouveau_owner_id)
      .executeTakeFirst();
    if (existing) {
      await this.db.db.updateTable('mission_proprietaires').set({ is_primary: true }).where('id', '=', existing.id).execute();
    } else {
      await this.db.db.insertInto('mission_proprietaires').values({
        mission_id: req.mission_id,
        collaborateur_id: req.nouveau_owner_id,
        is_primary: true,
        created_by: adminId,
      } as any).execute();
    }

    // Sync legacy responsable_id
    await this.db.db.updateTable('missions').set({ responsable_id: req.nouveau_owner_id }).where('id', '=', req.mission_id).execute();

    return req;
  }

  async refuse(id: string, motif_refus: string, adminId: string) {
    const row = await this.db.db
      .updateTable('projet_proprietaire_requests')
      .set({ statut: 'refuse', motif_refus, traite_par: adminId, traite_at: new Date() })
      .where('id', '=', id)
      .where('statut', '=', 'en_attente')
      .returningAll()
      .executeTakeFirst();
    if (!row) throw new HttpException('Demande déjà traitée ou introuvable', HttpStatus.CONFLICT);
    return row;
  }
}
