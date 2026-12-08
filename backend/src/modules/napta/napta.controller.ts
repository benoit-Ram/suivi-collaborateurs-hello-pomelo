import { Controller, Get, Post, Delete, Patch, Body, Param, Query, Req, HttpCode, BadRequestException, ForbiddenException, ParseIntPipe } from '@nestjs/common';
import { NaptaService } from './napta.service';

@Controller('napta')
export class NaptaController {
  constructor(private readonly svc: NaptaService) {}

  // ─── Imports (admin UI) ───
  @Post('imports')
  @HttpCode(201)
  async createImport(@Body() body: { filename: string; csv_text: string; uploaded_by?: string; notes?: string }) {
    if (!body?.csv_text) throw new BadRequestException('csv_text manquant');
    if (!body?.filename) throw new BadRequestException('filename manquant');
    // Limite défensive : 20 MB (6245 lignes 2026 ~= 2 MB)
    if (body.csv_text.length > 20 * 1024 * 1024) {
      throw new BadRequestException('Fichier trop lourd (>20 MB)');
    }
    return await this.svc.importCsv(body.filename, body.csv_text, body.uploaded_by ?? null, body.notes ?? null);
  }

  @Get('imports')
  listImports() {
    return this.svc.listImports();
  }

  @Delete('imports/:id')
  deleteImport(@Param('id') id: string) {
    return this.svc.deleteImport(id);
  }

  // ─── Matérialisation Napta → tables natives (missions + assignments) ───
  // Prend toutes les lignes napta_staffing d'une ou plusieurs années et crée
  // les missions et assignments correspondants. Idempotent sur (project, year).
  @Post('materialize')
  @HttpCode(200)
  materialize(@Body() body: { year?: number; dry_run?: boolean }) {
    const year = Number(body?.year) || new Date().getFullYear();
    return this.svc.materializeToNative(year, !!body?.dry_run);
  }

  // Nettoyage des doublons de missions crees par un ancien materialize :
  // deux missions au meme nom (une avec id_externe Napta, une sans). Fusionne
  // les assignments vers la mission avec id_externe et supprime l'autre.
  // Mode dry_run par defaut pour voir ce qui va bouger.
  @Post('dedupe-missions')
  @HttpCode(200)
  dedupeMissions(@Body() body: { dry_run?: boolean }) {
    return this.svc.dedupeDuplicateMissions(!!body?.dry_run);
  }

  // ─── Sync IAPI Napta (remplace progressivement l'upload CSV) ───
  // Appel manuel (admin uniquement) : POST /napta/sync { start, end, dry_run }
  // Le cron quotidien (opt-in via NAPTA_SYNC_ENABLED) fait la même chose
  // automatiquement à 2h du matin.
  @Post('sync')
  @HttpCode(200)
  sync(@Body() body: { start?: string; end?: string; dry_run?: boolean }, @Req() req: any) {
    if (!req.user?.isAdmin) throw new ForbiddenException('Admin only');
    const now = new Date();
    const start = body?.start || `${now.getFullYear()}-01-01`;
    const end6m = new Date(now); end6m.setMonth(end6m.getMonth() + 6);
    const end = body?.end || end6m.toISOString().slice(0, 10);
    return this.svc.syncFromApi({ start, end, dryRun: !!body?.dry_run });
  }

  // Lecture agrégée de napta_staffing au format "pseudo-assignment + mission".
  // Utilisé par le module Rapport pour afficher la data Napta sans l'avoir
  // matérialisée. Chaque ligne a `source: 'napta'`.
  @Get('synthetic-assignments')
  syntheticAssignments(@Query('year') yearStr: string) {
    const year = parseInt(yearStr || '0', 10) || new Date().getFullYear();
    return this.svc.getSyntheticAssignments(year);
  }

  // ─── Staffing (lecture) ───
  // Un non-admin ne peut lire que son propre staffing (corrige une fuite via
  // bidouille d'URL depuis le portail collab : avant, n'importe qui pouvait
  // appeler ?collab_id=<autre_uuid> et récupérer le staffing d'un collègue).
  @Get('staffing')
  async getStaffing(@Query('collab_id') collabId: string, @Query('year') yearStr: string, @Req() req: any) {
    if (!collabId) throw new BadRequestException('collab_id requis');
    const year = parseInt(yearStr || '0', 10);
    if (!year || year < 2020 || year > 2100) throw new BadRequestException('year invalide');
    if (!req.user?.isAdmin && collabId !== req.user?.sub) {
      throw new ForbiddenException('Accès refusé : vous ne pouvez voir que votre propre staffing');
    }
    return await this.svc.getStaffingForCollab(collabId, year);
  }

  @Get('collabs')
  async getCollabs(@Query('year') yearStr: string) {
    const year = parseInt(yearStr || '0', 10);
    if (!year || year < 2020 || year > 2100) throw new BadRequestException('year invalide');
    return await this.svc.getCollabsWithStaffing(year);
  }

  @Get('years')
  getYears() {
    return this.svc.getAvailableYears();
  }

  // ─── Projets (agrégation pour onglet Missions) ───
  @Get('projects')
  getProjects(@Query('year') yearStr: string) {
    const year = parseInt(yearStr || '0', 10);
    if (!year || year < 2020 || year > 2100) throw new BadRequestException('year invalide');
    return this.svc.getProjects(year);
  }

  // ─── Édition lignes staffing (admin) ───
  @Patch('staffing/:id')
  updateStaffingRow(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, any>) {
    return this.svc.updateStaffingRow(id, body || {});
  }

  @Delete('staffing/:id')
  deleteStaffingRow(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteStaffingRow(id);
  }

  // ─── Évaluations (Phase 2) ───
  @Get('evaluations')
  listEvaluations(@Query('collab_id') collabId?: string, @Query('evaluator_id') evaluatorId?: string, @Query('year') yearStr?: string) {
    const year = yearStr ? parseInt(yearStr, 10) : undefined;
    return this.svc.listEvaluations({ collaborateur_id: collabId, evaluator_id: evaluatorId, year });
  }

  @Patch('evaluations/:id')
  updateEvaluation(@Param('id') id: string, @Body() body: any) {
    return this.svc.updateEvaluation(id, body || {});
  }

  @Post('evaluations/generate')
  @HttpCode(200)
  generateEvaluations(@Query('year') yearStr: string) {
    const year = parseInt(yearStr || '0', 10);
    if (!year || year < 2020 || year > 2100) throw new BadRequestException('year invalide');
    return this.svc.generateEvaluations(year);
  }

  // ─── BU Directors (admin config) ───
  @Get('bu-directors')
  listBuDirectors() { return this.svc.listBuDirectors(); }

  @Get('business-units')
  listBusinessUnits() { return this.svc.listBusinessUnits(); }

  @Post('bu-directors')
  upsertBuDirector(@Body() body: { business_unit: string; director_id: string }) {
    if (!body?.business_unit || !body?.director_id) throw new BadRequestException('business_unit et director_id requis');
    return this.svc.upsertBuDirector(body.business_unit, body.director_id);
  }

  @Delete('bu-directors/:bu')
  deleteBuDirector(@Param('bu') bu: string) {
    return this.svc.deleteBuDirector(decodeURIComponent(bu));
  }

  // ─── Project Managers override (admin config) ───
  @Get('project-managers')
  listProjectManagers() { return this.svc.listProjectManagers(); }

  @Post('project-managers')
  upsertProjectManager(@Body() body: { project_name: string; manager_id: string; updated_by?: string }) {
    if (!body?.project_name || !body?.manager_id) throw new BadRequestException('project_name et manager_id requis');
    return this.svc.upsertProjectManager(body.project_name, body.manager_id, body.updated_by ?? null);
  }

  @Delete('project-managers/:name')
  deleteProjectManager(@Param('name') name: string) {
    return this.svc.deleteProjectManager(decodeURIComponent(name));
  }
}
