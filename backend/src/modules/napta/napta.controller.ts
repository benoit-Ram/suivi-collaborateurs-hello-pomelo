import { Controller, Get, Post, Delete, Body, Param, Query, HttpCode, BadRequestException } from '@nestjs/common';
import { NaptaService } from './napta.service';

@Controller('api/napta')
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
}
