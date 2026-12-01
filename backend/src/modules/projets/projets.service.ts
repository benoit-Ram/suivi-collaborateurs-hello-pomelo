import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { DatabaseService } from '../../config/database.service';

/**
 * Service Projets Phase 2.
 *
 * Utilise la table `missions` existante (nom technique legacy, UI parle de "Projet")
 * et la table `mission_proprietaires` pour la relation 1..N.
 *
 * Règles métier :
 * - Seul un admin OU un directeur de la BU rattachée au projet peut créer un projet
 *   dans cette BU (vérifié dans create()).
 * - responsable_id (legacy) reste synchronisé avec le propriétaire primary.
 */
@Injectable()
export class ProjetsService {
  constructor(private dbSvc: DatabaseService) {}

  // ─── Listing enrichi (projets + proprietaires + client/BU/category/bureau) ────
  async findAll(filters: { bu_id?: string; bureau_id?: string; category_id?: string; statut?: string } = {}) {
    let q = this.dbSvc.db
      .selectFrom('missions as m')
      .leftJoin('clients as c', 'c.id', 'm.client_id')
      .leftJoin('business_units as bu', 'bu.id', 'm.bu_id')
      .leftJoin('project_categories as pc', 'pc.id', 'm.category_id')
      .leftJoin('bureaux_geographiques as bg', 'bg.id', 'm.bureau_id')
      .select(eb => [
        'm.id', 'm.nom', 'm.client', 'm.description', 'm.categorie', 'm.statut',
        'm.date_debut', 'm.date_fin', 'm.tjm', 'm.budget_vendu', 'm.methode_facturation',
        'm.responsable_id', 'm.client_id', 'm.bu_id', 'm.category_id', 'm.bureau_id',
        'm.ao_reference', 'm.projet_parent_id',
        'm.created_at',
        'c.nom as client_nom',
        'bu.nom as bu_nom',
        'pc.nom as category_nom', 'pc.couleur as category_couleur',
        'bg.nom as bureau_nom',
        jsonArrayFrom(
          eb.selectFrom('mission_proprietaires as mp')
            .innerJoin('collaborateurs as co', 'co.id', 'mp.collaborateur_id')
            .select([
              'mp.id as pairing_id', 'mp.collaborateur_id', 'mp.is_primary',
              'co.prenom', 'co.nom',
            ])
            .whereRef('mp.mission_id', '=', 'm.id')
            .orderBy('mp.is_primary', 'desc')
            .orderBy('co.nom', 'asc'),
        ).as('proprietaires'),
      ]);

    if (filters.bu_id) q = q.where('m.bu_id', '=', filters.bu_id);
    if (filters.bureau_id) q = q.where('m.bureau_id', '=', filters.bureau_id);
    if (filters.category_id) q = q.where('m.category_id', '=', filters.category_id);
    if (filters.statut) q = q.where('m.statut', '=', filters.statut);

    return q.orderBy('m.created_at', 'desc').execute();
  }

  async findOne(id: string) {
    const rows = await this.findAll();
    const match = rows.find(r => r.id === id);
    if (!match) throw new NotFoundException('Projet introuvable');
    return match;
  }

  /**
   * Assigne automatiquement les owners manquants sur les projets natifs.
   *
   * Règle :
   *  - owner primaire = directeur de la BU du projet (si projet.bu_id est set)
   *  - co-owner       = directeur BU de collabs staffés sur le même client (hors primary)
   * Idempotent : ignore les projets qui ont déjà un propriétaire.
   * Si apply=false, retourne seulement le plan.
   */
  async autoAssignOwners(apply: boolean, performedBy: string | undefined) {
    const db = this.dbSvc.db;

    // 1) Projets sans propriétaire
    const projets: any[] = await db
      .selectFrom('missions as m')
      .leftJoin('business_units as bu', 'bu.id', 'm.bu_id')
      .select(['m.id', 'm.nom', 'm.client_id', 'm.client', 'm.bu_id', 'm.id_externe', 'bu.directeur_id as bu_directeur_id'])
      .where((eb) => eb.not(eb.exists(
        eb.selectFrom('mission_proprietaires as mp').select('mp.id').whereRef('mp.mission_id', '=', 'm.id'),
      )))
      .execute();

    // 2) Référentiels : collabs + BU directeurs
    const collabs: any[] = await db.selectFrom('collaborateurs').select(['id', 'bu_id']).execute();
    const bus: any[] = await db.selectFrom('business_units').select(['id', 'nom', 'directeur_id']).execute();
    const buDirByBuId = new Map(bus.map(b => [b.id, b.directeur_id]));
    const buIdByCollab = new Map(collabs.map(c => [c.id, c.bu_id]));
    const buIdByName = new Map(bus.map(b => [b.nom.toLowerCase(), b.id]));

    // 3) Assignments natifs par mission (pour déduire la BU dominante)
    const allAssignments: any[] = await db
      .selectFrom('assignments')
      .select(['mission_id', 'collaborateur_id'])
      .where('statut', '=', 'actif')
      .execute();
    const assignByMission = new Map<string, string[]>();
    for (const a of allAssignments) {
      if (!a.mission_id) continue;
      const list = assignByMission.get(a.mission_id) || [];
      list.push(a.collaborateur_id);
      assignByMission.set(a.mission_id, list);
    }

    // 4) Lignes Napta par projet (pour fallback BU via business_unit_project)
    const naptaRows: any[] = await db
      .selectFrom('napta_staffing')
      .select(['napta_project_id', 'business_unit_project'])
      .where('business_unit_project', 'is not', null)
      .execute();
    const naptaBuByProjectId = new Map<string, string>();
    for (const r of naptaRows) {
      if (r.napta_project_id && !naptaBuByProjectId.has(r.napta_project_id)) {
        naptaBuByProjectId.set(r.napta_project_id, r.business_unit_project);
      }
    }

    /** Déduit la BU d'un projet quand mission.bu_id est null :
     *  1) via le napta_project_id (business_unit_project)
     *  2) via la BU la plus fréquente des collabs staffés
     */
    const inferBuId = (p: any): string | null => {
      if (p.bu_id) return p.bu_id;
      // Fallback 1 : Napta
      if (p.id_externe && naptaBuByProjectId.has(p.id_externe)) {
        const bname = naptaBuByProjectId.get(p.id_externe)!;
        const bid = buIdByName.get(bname.toLowerCase());
        if (bid) return bid;
      }
      // Fallback 2 : BU dominante des collabs staffés
      const collabIds = assignByMission.get(p.id) || [];
      const counts = new Map<string, number>();
      for (const cid of collabIds) {
        const bid = buIdByCollab.get(cid);
        if (bid) counts.set(bid, (counts.get(bid) || 0) + 1);
      }
      if (counts.size > 0) {
        return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      }
      return null;
    };

    const plan: { mission_id: string; nom: string; primary: string | null; co_owners: string[]; inferred_bu: string | null }[] = [];
    const missionsToUpdateBu: { id: string; bu_id: string }[] = [];

    for (const p of projets) {
      const effectiveBuId = inferBuId(p);
      if (!p.bu_id && effectiveBuId) missionsToUpdateBu.push({ id: p.id, bu_id: effectiveBuId });

      const primary = effectiveBuId ? buDirByBuId.get(effectiveBuId) || null : null;
      const coOwners = new Set<string>();

      // Co-owners : directeurs BU des collabs staffés sur le même client
      if (p.client_id) {
        const otherAssignments: any[] = await db
          .selectFrom('assignments as a')
          .innerJoin('missions as m2', 'm2.id', 'a.mission_id')
          .select(['a.collaborateur_id'])
          .where('m2.client_id', '=', p.client_id)
          .where('a.statut', '=', 'actif')
          .execute();
        for (const row of otherAssignments) {
          const bu = buIdByCollab.get(row.collaborateur_id);
          const dir = bu ? buDirByBuId.get(bu) : null;
          if (dir && dir !== primary) coOwners.add(dir);
        }
      }

      plan.push({
        mission_id: p.id,
        nom: p.nom,
        primary,
        co_owners: [...coOwners],
        inferred_bu: !p.bu_id && effectiveBuId ? effectiveBuId : null,
      });
    }

    const summary = {
      projets_sans_owner: projets.length,
      avec_primary: plan.filter(p => p.primary).length,
      sans_primary: plan.filter(p => !p.primary).length,
      total_co_owners: plan.reduce((s, p) => s + p.co_owners.length, 0),
      bu_backfilled: missionsToUpdateBu.length,
      apply,
    };

    if (apply) {
      // Backfill bu_id d'abord (évite d'écraser un primary pertinent par mission)
      for (const upd of missionsToUpdateBu) {
        try { await db.updateTable('missions').set({ bu_id: upd.bu_id } as any).where('id', '=', upd.id).execute(); } catch {}
      }
      for (const p of plan) {
        if (p.primary) {
          try {
            await db.insertInto('mission_proprietaires').values({
              mission_id: p.mission_id,
              collaborateur_id: p.primary,
              is_primary: true,
              created_by: performedBy || null,
            } as any).execute();
          } catch {}
        }
        for (const co of p.co_owners) {
          try {
            await db.insertInto('mission_proprietaires').values({
              mission_id: p.mission_id,
              collaborateur_id: co,
              is_primary: false,
              created_by: performedBy || null,
            } as any).execute();
          } catch {}
        }
      }
    }

    return { summary, plan };
  }

  /**
   * Retourne les ids de missions visibles pour un utilisateur donné :
   * admin → toutes ; sinon, union des missions dont il est
   * - propriétaire (mission_proprietaires)
   * - directeur de la BU
   * - responsable d'un client associé (client_responsables)
   * Retourne également client_ids et is_admin pour que le frontend élargisse
   * les filtres sans refaire de requête.
   */
  async getRapportScope(userId: string | undefined, isAdmin: boolean) {
    if (isAdmin) {
      return { is_admin: true, mission_ids: null as any, client_ids: null as any };
    }
    if (!userId) return { is_admin: false, mission_ids: [] as string[], client_ids: [] as string[] };

    const ownedMissions = await this.dbSvc.db
      .selectFrom('mission_proprietaires')
      .select('mission_id')
      .where('collaborateur_id', '=', userId)
      .execute();

    const buMissions = await this.dbSvc.db
      .selectFrom('missions as m')
      .innerJoin('business_units as bu', 'bu.id', 'm.bu_id')
      .select('m.id')
      .where('bu.directeur_id', '=', userId)
      .execute();

    const clientRows = await this.dbSvc.db
      .selectFrom('client_responsables')
      .select('client_id')
      .where('collaborateur_id', '=', userId)
      .execute();
    const clientIds = [...new Set(clientRows.map(r => r.client_id))];

    let clientMissions: { id: string }[] = [];
    if (clientIds.length > 0) {
      clientMissions = await this.dbSvc.db
        .selectFrom('missions')
        .select('id')
        .where('client_id', 'in', clientIds as any)
        .execute();
    }

    const missionIds = [...new Set([
      ...ownedMissions.map(m => m.mission_id).filter((x): x is string => !!x),
      ...buMissions.map(m => m.id),
      ...clientMissions.map(m => m.id),
    ])];
    return { is_admin: false, mission_ids: missionIds, client_ids: clientIds };
  }

  // ─── Création (vérifie droit directeur BU) ──────────────────────────────────
  async create(dto: any, userId?: string, isAdmin?: boolean) {
    if (!dto?.nom?.trim()) throw new BadRequestException('nom requis');
    if (!dto?.client) throw new BadRequestException('client requis');

    // Vérif permission : admin OK, sinon user doit être directeur de la BU cible
    if (!isAdmin && dto.bu_id) {
      const bu = await this.dbSvc.db
        .selectFrom('business_units')
        .select('directeur_id')
        .where('id', '=', dto.bu_id)
        .executeTakeFirst();
      if (!bu || bu.directeur_id !== userId) {
        throw new ForbiddenException('Seul le directeur de la BU ou un admin peut créer un projet dans cette BU');
      }
    } else if (!isAdmin && !dto.bu_id) {
      throw new ForbiddenException('bu_id requis pour un non-admin');
    }

    const row = await this.dbSvc.db.insertInto('missions').values(dto as any).returningAll().executeTakeFirstOrThrow();

    // Si un responsable_id est fourni, on crée aussi la ligne de propriétaire primary
    if (dto.responsable_id) {
      await this.dbSvc.db.insertInto('mission_proprietaires').values({
        mission_id: row.id,
        collaborateur_id: dto.responsable_id,
        is_primary: true,
        created_by: userId,
      } as any).execute();
    }
    return row;
  }

  async update(id: string, dto: any) {
    const row = await this.dbSvc.db.updateTable('missions').set(dto).where('id', '=', id).returningAll().executeTakeFirst();
    if (!row) throw new NotFoundException('Projet introuvable');
    return row;
  }

  async delete(id: string) {
    const res = await this.dbSvc.db.deleteFrom('missions').where('id', '=', id).executeTakeFirst();
    if (res.numDeletedRows === 0n) throw new NotFoundException('Projet introuvable');
    return { success: true };
  }

  // ─── Propriétaires : ajout / promotion primary / retrait ─────────────────────
  listProprietaires(missionId: string) {
    return this.dbSvc.db
      .selectFrom('mission_proprietaires as mp')
      .innerJoin('collaborateurs as c', 'c.id', 'mp.collaborateur_id')
      .select([
        'mp.id', 'mp.mission_id', 'mp.collaborateur_id', 'mp.is_primary', 'mp.created_at',
        'c.prenom', 'c.nom', 'c.email', 'c.photo_url', 'c.poste',
      ])
      .where('mp.mission_id', '=', missionId)
      .orderBy('mp.is_primary', 'desc')
      .orderBy('c.nom', 'asc')
      .execute();
  }

  async addProprietaire(missionId: string, dto: { collaborateur_id: string; is_primary?: boolean }, userId?: string) {
    if (!dto?.collaborateur_id) throw new BadRequestException('collaborateur_id requis');
    // Si on demande primary, on démote d'abord l'ancien primary
    if (dto.is_primary) {
      await this.dbSvc.db
        .updateTable('mission_proprietaires')
        .set({ is_primary: false })
        .where('mission_id', '=', missionId)
        .where('is_primary', '=', true)
        .execute();
    }
    const row = await this.dbSvc.db.insertInto('mission_proprietaires').values({
      mission_id: missionId,
      collaborateur_id: dto.collaborateur_id,
      is_primary: !!dto.is_primary,
      created_by: userId,
    } as any).returningAll().executeTakeFirstOrThrow();

    // Sync legacy responsable_id si on vient de créer un primary
    if (dto.is_primary) {
      await this.dbSvc.db.updateTable('missions').set({ responsable_id: dto.collaborateur_id }).where('id', '=', missionId).execute();
    }
    return row;
  }

  async setPrimaryProprietaire(missionId: string, pairingId: string) {
    const pairing = await this.dbSvc.db
      .selectFrom('mission_proprietaires').selectAll()
      .where('id', '=', pairingId).where('mission_id', '=', missionId)
      .executeTakeFirst();
    if (!pairing) throw new NotFoundException('Pairing introuvable');
    await this.dbSvc.db.updateTable('mission_proprietaires').set({ is_primary: false }).where('mission_id', '=', missionId).execute();
    await this.dbSvc.db.updateTable('mission_proprietaires').set({ is_primary: true }).where('id', '=', pairingId).execute();
    await this.dbSvc.db.updateTable('missions').set({ responsable_id: pairing.collaborateur_id }).where('id', '=', missionId).execute();
    return { success: true };
  }

  async removeProprietaire(missionId: string, pairingId: string) {
    const res = await this.dbSvc.db
      .deleteFrom('mission_proprietaires')
      .where('id', '=', pairingId)
      .where('mission_id', '=', missionId)
      .executeTakeFirst();
    if (res.numDeletedRows === 0n) throw new NotFoundException('Pairing introuvable');
    return { success: true };
  }

  // ─── Postes (Napta-style) : rôles ouverts sur un projet ──────────────
  listPostes(missionId: string) {
    return this.dbSvc.db
      .selectFrom('projet_postes')
      .selectAll()
      .where('mission_id', '=', missionId)
      .orderBy('created_at', 'desc')
      .execute();
  }

  async addPoste(missionId: string, dto: any, userId?: string) {
    if (!dto?.nom_poste?.trim()) throw new BadRequestException('nom_poste requis');
    const row = await this.dbSvc.db.insertInto('projet_postes').values({
      mission_id: missionId,
      nom_poste: dto.nom_poste,
      metier: dto.metier || null,
      nb_jours: dto.nb_jours != null ? Number(dto.nb_jours) : null,
      nb_personnes: dto.nb_personnes || 1,
      skills: dto.skills || [],
      date_debut: dto.date_debut || null,
      date_fin: dto.date_fin || null,
      taux_demande: dto.taux_demande != null ? Number(dto.taux_demande) : 100,
      created_by: userId,
    } as any).returningAll().executeTakeFirstOrThrow();
    return row;
  }

  async updatePoste(missionId: string, posteId: string, dto: any) {
    const row = await this.dbSvc.db
      .updateTable('projet_postes')
      .set(dto)
      .where('id', '=', posteId)
      .where('mission_id', '=', missionId)
      .returningAll()
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Poste introuvable');
    return row;
  }

  async removePoste(missionId: string, posteId: string) {
    const res = await this.dbSvc.db
      .deleteFrom('projet_postes')
      .where('id', '=', posteId)
      .where('mission_id', '=', missionId)
      .executeTakeFirst();
    if (res.numDeletedRows === 0n) throw new NotFoundException('Poste introuvable');
    return { success: true };
  }

  // ─── Résolution "projets que je peux gérer" (owner + admin + directeur BU) ──
  async mesProjetsOwnedOrBuManaged(userId: string) {
    return this.dbSvc.db
      .selectFrom('missions as m')
      .leftJoin('business_units as bu', 'bu.id', 'm.bu_id')
      .leftJoin('mission_proprietaires as mp', 'mp.mission_id', 'm.id')
      .select(['m.id', 'm.nom', 'm.client', 'm.statut', 'm.bu_id'])
      .where(eb => eb.or([
        eb('mp.collaborateur_id', '=', userId),
        eb('bu.directeur_id', '=', userId),
      ]))
      .groupBy(['m.id', 'm.nom', 'm.client', 'm.statut', 'm.bu_id'])
      .orderBy('m.nom', 'asc')
      .execute();
  }
}
