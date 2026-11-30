import { Controller, Get, Post, Delete, Patch, Body, Param, Query, HttpCode, BadRequestException, ParseIntPipe } from '@nestjs/common';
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

  // ─── Staffing (lecture, tous rôles) ───
  @Get('staffing')
  async getStaffing(@Query('collab_id') collabId: string, @Query('year') yearStr: string) {
    if (!collabId) throw new BadRequestException('collab_id requis');
    const year = parseInt(yearStr || '0', 10);
    if (!year || year < 2020 || year > 2100) throw new BadRequestException('year invalide');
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
}
