import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, ForbiddenException } from '@nestjs/common';
import { ProjetsService } from './projets.service';

@Controller('projets')
export class ProjetsController {
  constructor(private svc: ProjetsService) {}

  @Get()
  findAll(@Query() filters: any) { return this.svc.findAll(filters); }

  @Get('mine')
  mine(@Req() req: any) { return this.svc.mesProjetsOwnedOrBuManaged(req.user?.sub || req.user?.id); }

  /**
   * Scope de visibilité du rapport pour un collab non-admin : retourne la liste
   * des mission_ids qu'il peut voir (owner / co-owner, responsable d'un client,
   * directeur d'une BU). Les admins voient tout, mais l'endpoint retourne la liste
   * complète pour cohérence côté UI.
   */
  /**
   * Auto-assigne les owners manquants des projets natifs.
   *   - owner primaire : directeur de la BU du projet
   *   - co-owner       : directeur BU des collabs les plus staffés sur le même client
   *                      (hors directeur déjà primary), pour couvrir le cross-BU
   * Dry-run par défaut : passe { apply: true } pour écrire.
   */
  @Post('auto-assign-owners')
  autoAssignOwners(@Req() req: any, @Body() body: { apply?: boolean }) {
    const u = req.user || {};
    const isAdmin = !!(u.isAdmin || u.isSuperAdmin || u.is_admin);
    if (!isAdmin) throw new ForbiddenException('Admin requis');
    return this.svc.autoAssignOwners(!!body?.apply, u.sub || u.id);
  }

  @Get('scope')
  scope(@Req() req: any, @Query('for_collab') forCollab?: string) {
    const u = req.user || {};
    const isAdmin = !!(u.isAdmin || u.isSuperAdmin || u.is_admin);
    // Admin peut demander le scope d'un autre collab via ?for_collab=<id> (impersonation).
    // Si forCollab est fourni par un admin, on calcule le scope de ce collab comme s'il
    // n'était pas admin — pour refléter ce qu'il verrait vraiment.
    if (isAdmin && forCollab) {
      return this.svc.getRapportScope(forCollab, false);
    }
    return this.svc.getRapportScope(u.sub || u.id, isAdmin);
  }

  @Get(':id')
  findOne(@Param('id') id: string) { return this.svc.findOne(id); }

  @Post()
  create(@Body() dto: any, @Req() req: any) {
    const u = req.user || {};
    const isAdmin = !!(u.isAdmin || u.isSuperAdmin || u.is_admin);
    return this.svc.create(dto, u.sub || u.id, isAdmin);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: any) { return this.svc.update(id, dto); }

  @Delete(':id')
  delete(@Param('id') id: string) { return this.svc.delete(id); }

  // ─── Propriétaires ─────────────────────────────────
  @Get(':id/proprietaires')
  listProprietaires(@Param('id') id: string) { return this.svc.listProprietaires(id); }

  @Post(':id/proprietaires')
  addProprietaire(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.svc.addProprietaire(id, dto, req.user?.sub || req.user?.id);
  }

  @Patch(':id/proprietaires/:pairingId/primary')
  setPrimary(@Param('id') id: string, @Param('pairingId') pairingId: string) {
    return this.svc.setPrimaryProprietaire(id, pairingId);
  }

  @Delete(':id/proprietaires/:pairingId')
  removeProprietaire(@Param('id') id: string, @Param('pairingId') pairingId: string) {
    return this.svc.removeProprietaire(id, pairingId);
  }

  // ─── Postes ────────────────────────────────────
  @Get(':id/postes')
  listPostes(@Param('id') id: string) { return this.svc.listPostes(id); }

  @Post(':id/postes')
  addPoste(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.svc.addPoste(id, dto, req.user?.sub || req.user?.id);
  }

  @Patch(':id/postes/:posteId')
  updatePoste(@Param('id') id: string, @Param('posteId') posteId: string, @Body() dto: any) {
    return this.svc.updatePoste(id, posteId, dto);
  }

  @Delete(':id/postes/:posteId')
  removePoste(@Param('id') id: string, @Param('posteId') posteId: string) {
    return this.svc.removePoste(id, posteId);
  }
}
