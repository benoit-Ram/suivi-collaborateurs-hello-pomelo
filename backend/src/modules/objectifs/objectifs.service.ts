import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { DatabaseService } from '../../config/database.service';

@Injectable()
export class ObjectifsService {
  constructor(private database: DatabaseService) {}

  private static readonly ALLOWED_FILTERS = ['collaborateur_id', 'statut', 'type'] as const;

  async findAll(filters?: Record<string, string>) {
    try {
      let query = this.database.db
        .selectFrom('objectifs')
        .selectAll()
        .orderBy('created_at', 'desc');
      if (filters) {
        for (const [col, val] of Object.entries(filters)) {
          if (val && (ObjectifsService.ALLOWED_FILTERS as readonly string[]).includes(col)) {
            query = query.where(col as any, '=', val);
          }
        }
      }
      return await query.execute();
    } catch (e: any) {
      throw new HttpException(e.message ?? 'Erreur objectifs', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  async findOne(id: string) {
    const row = await this.database.db
      .selectFrom('objectifs')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row) throw new HttpException(`Objectif ${id} introuvable`, HttpStatus.NOT_FOUND);
    return row;
  }

  /**
   * Les colonnes jsonb (historique) doivent être sérialisées en texte avant
   * passage au driver pg, sinon un tableau JS est rendu sous forme de
   * littéral array Postgres et déclenche "invalid input syntax for type json".
   */
  private static prepareJsonbFields(dto: any) {
    if (!dto || typeof dto !== 'object') return dto;
    const out: any = { ...dto };
    if ('historique' in out && out.historique != null && typeof out.historique !== 'string') {
      out.historique = JSON.stringify(out.historique);
    }
    return out;
  }

  async create(dto: any, requester?: any) {
    await this.assertCanEdit(dto?.collaborateur_id, requester);
    this.validateObjectifDto(dto);
    try {
      return await this.database.db
        .insertInto('objectifs')
        .values(ObjectifsService.prepareJsonbFields(dto) as any)
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (e: any) {
      throw new HttpException(e.message ?? 'Erreur create objectif', HttpStatus.BAD_REQUEST);
    }
  }

  async update(id: string, dto: any, requester?: any) {
    this.validateObjectifDto(dto);
    if (requester && !requester.isAdmin) {
      const existing = await this.database.db
        .selectFrom('objectifs')
        .select('collaborateur_id')
        .where('id', '=', id)
        .executeTakeFirst();
      await this.assertCanEdit(existing?.collaborateur_id, requester);
    }
    try {
      const row = await this.database.db
        .updateTable('objectifs')
        .set(ObjectifsService.prepareJsonbFields(dto))
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst();
      if (!row) throw new HttpException(`Objectif ${id} introuvable`, HttpStatus.NOT_FOUND);
      return row;
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      throw new HttpException(e.message ?? 'Erreur update objectif', HttpStatus.BAD_REQUEST);
    }
  }

  async delete(id: string, requester?: any) {
    if (requester && !requester.isAdmin) {
      const existing = await this.database.db
        .selectFrom('objectifs')
        .select('collaborateur_id')
        .where('id', '=', id)
        .executeTakeFirst();
      await this.assertCanEdit(existing?.collaborateur_id, requester);
    }
    const res = await this.database.db
      .deleteFrom('objectifs')
      .where('id', '=', id)
      .executeTakeFirst();
    if (res.numDeletedRows === 0n) {
      throw new HttpException(`Objectif ${id} introuvable`, HttpStatus.NOT_FOUND);
    }
    return { success: true };
  }

  /** Throws 403 unless requester is admin, or is the direct manager of `collabId`. */
  private async assertCanEdit(collabId: string | undefined, requester: any): Promise<void> {
    if (!requester) return;
    if (requester.isAdmin) return;
    if (!collabId) throw new HttpException('collaborateur_id requis.', HttpStatus.BAD_REQUEST);
    const collab = await this.database.db
      .selectFrom('collaborateurs')
      .select('manager_id')
      .where('id', '=', collabId)
      .executeTakeFirst();
    if (collab?.manager_id === requester.sub) return;
    throw new HttpException('Vous ne pouvez gérer que les objectifs de vos managés directs.', HttpStatus.FORBIDDEN);
  }

  private validateObjectifDto(dto: any): void {
    if (!dto) return;
    if (dto.statut && !['en-cours', 'atteint', 'non-atteint', 'en-attente'].includes(dto.statut)) {
      throw new HttpException('Statut d\'objectif invalide.', HttpStatus.BAD_REQUEST);
    }
    if (dto.date_debut && dto.date_fin && dto.date_fin < dto.date_debut) {
      throw new HttpException('Date de fin antérieure à la date de début.', HttpStatus.BAD_REQUEST);
    }
  }
}
