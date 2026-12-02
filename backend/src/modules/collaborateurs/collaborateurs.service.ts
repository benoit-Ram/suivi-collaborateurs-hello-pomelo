import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { sql } from 'kysely';
import { DatabaseService } from '../../config/database.service';

// Fields that a non-admin user should never see on other collaborateurs.
// Kept for self or admins; redacted otherwise.
const SENSITIVE_FIELDS = ['notes', 'solde_conges', 'solde_rtt', 'acquisition_conges', 'solde_reference_date', 'cycle_conges_debut', 'date_fin_essai', 'is_admin', 'missions_access'] as const;

// Fields a collab cannot write on themselves (admin-only fields).
const ADMIN_ONLY_WRITE_FIELDS = ['is_admin', 'missions_access', 'objectifs_access', 'solde_conges', 'solde_rtt', 'acquisition_conges', 'solde_reference_date', 'manager_id', 'valideur_conges_id', 'date_entree', 'date_fin_essai', 'contrat', 'type_poste', 'cycle_conges_debut'] as const;

function redactCollab(collab: any, requester: any): any {
  if (!collab) return collab;
  if (requester?.isAdmin) return collab;
  if (collab.id === requester?.sub) return collab; // self sees everything
  const redacted: any = { ...collab };
  SENSITIVE_FIELDS.forEach(f => { delete redacted[f]; });
  // Les objectifs sont privés : visibles uniquement par l'admin ou le collab lui-même.
  if ('objectifs' in redacted) redacted.objectifs = [];
  return redacted;
}

@Injectable()
export class CollaborateursService {
  constructor(private database: DatabaseService) {}

  async findAll(requester?: any) {
    try {
      const rows = await this.database.db
        .selectFrom('collaborateurs')
        .selectAll()
        .select((eb) => [
          jsonArrayFrom(
            eb.selectFrom('objectifs')
              .selectAll('objectifs')
              .whereRef('objectifs.collaborateur_id', '=', 'collaborateurs.id'),
          ).as('objectifs'),
        ])
        .orderBy('nom', 'asc')
        .orderBy('prenom', 'asc')
        .execute();
      return rows.map((c) => redactCollab(c, requester));
    } catch (e: any) {
      throw new HttpException(e.message ?? 'Erreur collaborateurs', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  async findOne(id: string, requester?: any) {
    const row = await this.database.db
      .selectFrom('collaborateurs')
      .selectAll()
      .select((eb) => [
        jsonArrayFrom(
          eb.selectFrom('objectifs')
            .selectAll('objectifs')
            .whereRef('objectifs.collaborateur_id', '=', 'collaborateurs.id'),
        ).as('objectifs'),
      ])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row) throw new HttpException(`Collaborateur ${id} introuvable`, HttpStatus.NOT_FOUND);
    return redactCollab(row, requester);
  }

  async create(dto: any, requester?: any) {
    if (!dto?.prenom || !dto?.nom) throw new HttpException('prenom et nom requis', HttpStatus.BAD_REQUEST);
    // Un admin non super_admin ne peut pas créer directement un autre admin (parité avec update).
    if (!requester?.isSuperAdmin && 'is_admin' in dto) delete dto.is_admin;
    try {
      return await this.database.db
        .insertInto('collaborateurs')
        .values(dto as any)
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (e: any) {
      throw new HttpException(e.message ?? 'Erreur create collaborateur', HttpStatus.BAD_REQUEST);
    }
  }

  async update(id: string, dto: any, requester?: any) {
    if (!requester?.isAdmin) {
      // Non-admin: must be self, with restricted field set
      if (requester?.sub !== id) {
        throw new HttpException('Vous ne pouvez modifier que votre propre profil.', HttpStatus.FORBIDDEN);
      }
      // Strip admin-only fields
      ADMIN_ONLY_WRITE_FIELDS.forEach((f) => { if (f in dto) delete dto[f]; });
    } else if (!requester?.isSuperAdmin) {
      // Admin (not super): cannot grant is_admin
      if ('is_admin' in dto) delete dto.is_admin;
    }
    try {
      const row = await this.database.db
        .updateTable('collaborateurs')
        .set(dto)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst();
      if (!row) throw new HttpException(`Collaborateur ${id} introuvable`, HttpStatus.NOT_FOUND);
      return row;
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      throw new HttpException(e.message ?? 'Erreur update collaborateur', HttpStatus.BAD_REQUEST);
    }
  }

  /**
   * Supprime un collab et toutes ses traces non critiques.
   *
   * Historique : plusieurs FK vers collaborateurs(id) n'ont pas de clause
   * ON DELETE (RESTRICT par défaut), ce qui faisait échouer la suppression
   * d'un collab qui apparaît comme créateur, demandeur, référent ou qui a
   * des time_entries / objectifs / points_suivi. Résultat côté API : 500
   * silencieux. On nettoie désormais ces liens explicitement dans une
   * transaction avant de supprimer le collab.
   *
   * Règles :
   * - Historique perso (objectifs, points_suivi, objectif_requests du collab,
   *   time_entries) → supprimés.
   * - Liens d'audit/attribution (created_by, demandeur_id, traite_par,
   *   valide_par_collab_id, referent_id client, responsable_id mission,
   *   manager_id/valideur_conges_id sur d'autres collabs, directeur_id BU)
   *   → mis à NULL, on garde la ligne métier.
   *
   * Les absences, assignments, staffing_requests (collaborateur_id),
   * project_owners, client_responsables, BU directors Napta ont déjà
   * ON DELETE CASCADE / SET NULL en base, pas besoin d'y toucher.
   */
  /**
   * Liste les collaborateurs archivés (anciens, supprimés) triés par date
   * d'archivage décroissante. Admin uniquement (contrôlé côté controller).
   */
  async listArchived() {
    // Défensif : si la migration 17 n'a pas encore été appliquée, on renvoie
    // une liste vide plutôt que 500. Idem pour la snapshot d'archive dans
    // delete() ci-dessous qui est encadré par un try/catch.
    try {
      const rows = await this.database.db
        .selectFrom('collaborateurs_archive' as any)
        .selectAll()
        .orderBy('archived_at' as any, 'desc')
        .execute();
      return rows;
    } catch {
      return [];
    }
  }

  async delete(id: string, requester?: any) {
    try {
      await this.database.db.transaction().execute(async (trx) => {
        // 1) Vérifie que le collab existe (avant tout nettoyage) et snapshot
        //    l'enregistrement dans la table d'archive pour que l'admin puisse
        //    retrouver les anciens collabs supprimés.
        const full: any = await trx
          .selectFrom('collaborateurs')
          .selectAll()
          .where('id', '=', id)
          .executeTakeFirst();
        if (!full) {
          throw new HttpException(`Collaborateur ${id} introuvable`, HttpStatus.NOT_FOUND);
        }
        // Info bu + manager pour la ligne d'archive.
        const [buRow, mgrRow, byRow] = await Promise.all([
          full.bu_id
            ? trx.selectFrom('business_units').select('nom').where('id', '=', full.bu_id).executeTakeFirst()
            : Promise.resolve(null),
          full.manager_id
            ? trx.selectFrom('collaborateurs').select(['prenom', 'nom']).where('id', '=', full.manager_id).executeTakeFirst()
            : Promise.resolve(null),
          requester?.sub
            ? trx.selectFrom('collaborateurs').select(['prenom', 'nom']).where('id', '=', requester.sub).executeTakeFirst()
            : Promise.resolve(null),
        ]);
        // Snapshot dans la table archive uniquement si elle existe. Si la
        // migration 17 n'a pas été appliquée, on log et on continue — ne pas
        // bloquer la suppression.
        const archiveExists = await sql<{ exists: boolean }>`
          SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'collaborateurs_archive'
          ) AS exists
        `.execute(trx);
        if (archiveExists.rows[0]?.exists) {
          await sql`
            INSERT INTO public.collaborateurs_archive
              (original_id, prenom, nom, email, poste, bureau, bu_id, bu_nom,
               manager_id, manager_nom, date_entree, date_sortie, photo_url,
               archived_by, archived_by_nom, payload)
            VALUES (
              ${full.id}, ${full.prenom}, ${full.nom}, ${full.email},
              ${full.poste ?? null}, ${full.bureau ?? null},
              ${full.bu_id ?? null}, ${(buRow as any)?.nom ?? null},
              ${full.manager_id ?? null},
              ${mgrRow ? `${(mgrRow as any).prenom} ${(mgrRow as any).nom}` : null},
              ${full.date_entree ?? null}, ${full.date_sortie ?? null},
              ${full.photo_url ?? null},
              ${requester?.sub ?? null},
              ${byRow ? `${(byRow as any).prenom} ${(byRow as any).nom}` : null},
              ${JSON.stringify(full)}::jsonb
            )
          `.execute(trx);
        }

        // 2) Historique perso → delete. On commence par lister les colonnes
        //    disponibles en base pour éviter qu'une table legacy manquante
        //    abort toute la transaction (cf. commentaire étape 5).
        const schema = await sql<{ table_name: string; column_name: string }>`
          SELECT table_name, column_name
          FROM information_schema.columns
          WHERE table_schema = 'public'
        `.execute(trx);
        const has = new Set(
          schema.rows.map((r) => `${r.table_name}.${r.column_name}`),
        );
        const hasCol = (t: string, c: string) => has.has(`${t}.${c}`);

        await trx.deleteFrom('objectifs').where('collaborateur_id', '=', id).execute();
        await trx.deleteFrom('time_entries').where('collaborateur_id', '=', id).execute();
        if (hasCol('points_suivi', 'collaborateur_id')) {
          await sql`DELETE FROM points_suivi WHERE collaborateur_id = ${id}`.execute(trx);
        }
        if (hasCol('objectif_requests', 'manager_id')) {
          await sql`UPDATE objectif_requests SET manager_id = NULL WHERE manager_id = ${id}`.execute(trx);
        }

        // 3) Rôles manager / valideur chez d'autres collabs → NULL.
        await trx
          .updateTable('collaborateurs')
          .set({ manager_id: null })
          .where('manager_id', '=', id)
          .execute();
        await trx
          .updateTable('collaborateurs')
          .set({ valideur_conges_id: null })
          .where('valideur_conges_id', '=', id)
          .execute();

        // 4) Liens référent/responsable/demandeur dans les tables métier → NULL.
        await trx.updateTable('clients').set({ referent_id: null }).where('referent_id', '=', id).execute();
        await trx.updateTable('missions').set({ responsable_id: null }).where('responsable_id', '=', id).execute();

        // 5) Tables issues des phases 2–6 qui portent des FK RESTRICT.
        //    On utilise le snapshot information_schema chargé à l'étape 2 :
        //    en Postgres, dès qu'une commande dans une transaction lève une
        //    erreur (table manquante p.ex.), toute la transaction est marquée
        //    abortée, et un try/catch JS n'y change rien. Impossible donc de
        //    tenter des updates "best-effort" sans SAVEPOINT. On se contente de
        //    ne lancer l'UPDATE que si la colonne existe.
        const tryUpdate = async (table: string, col: string) => {
          if (!hasCol(table, col)) return;
          await sql`UPDATE ${sql.ref(table)} SET ${sql.ref(col)} = NULL WHERE ${sql.ref(col)} = ${id}`.execute(trx);
        };
        await tryUpdate('staffing_requests', 'demandeur_id');
        await tryUpdate('staffing_requests', 'traite_par');
        await tryUpdate('feuille_temps', 'valide_par_collab_id');
        await tryUpdate('project_ownership_transfers', 'demandeur_id');
        await tryUpdate('project_ownership_transfers', 'nouveau_owner_id');
        await tryUpdate('project_ownership_transfers', 'traite_par');
        await tryUpdate('postes', 'created_by');
        await tryUpdate('missions', 'created_by');
        await tryUpdate('projets', 'created_by');
        await tryUpdate('business_units', 'directeur_id');

        // 6) Suppression finale.
        const res = await trx.deleteFrom('collaborateurs').where('id', '=', id).executeTakeFirst();
        if (res.numDeletedRows === 0n) {
          throw new HttpException(`Collaborateur ${id} introuvable`, HttpStatus.NOT_FOUND);
        }
      });
      return { success: true };
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      // Erreur FK résiduelle non anticipée : on remonte un 409 avec la contrainte.
      const detail = e?.detail || e?.message || 'Erreur suppression';
      const constraint = e?.constraint ? ` (contrainte: ${e.constraint})` : '';
      throw new HttpException(
        `Suppression impossible${constraint}. Détail: ${detail}`,
        HttpStatus.CONFLICT,
      );
    }
  }
}
