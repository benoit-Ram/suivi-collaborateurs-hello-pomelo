import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, ForbiddenException } from '@nestjs/common';
import { ReferentielsService } from './referentiels.service';

@Controller('referentiels')
export class ReferentielsController {
  constructor(private svc: ReferentielsService) {}

  // ── Bureaux ─────────────────────────
  @Get('bureaux')
  listBureaux() { return this.svc.listBureaux(); }

  @Post('bureaux')
  createBureau(@Body() dto: any) { return this.svc.createBureau(dto); }

  @Patch('bureaux/:id')
  updateBureau(@Param('id') id: string, @Body() dto: any) { return this.svc.updateBureau(id, dto); }

  @Delete('bureaux/:id')
  deleteBureau(@Param('id') id: string) { return this.svc.deleteBureau(id); }

  // ── Catégories projet ───────────────
  // Figées en base (migration 12_categories_fixes.sql) : Projet clients / Appel d'offre /
  // Projet interne. On expose uniquement GET ; create/update/delete sont refusés.
  @Get('categories')
  listCategories() { return this.svc.listCategories(); }

  @Post('categories')
  createCategorie() {
    throw new ForbiddenException('Les catégories sont figées et ne peuvent pas être modifiées.');
  }

  @Patch('categories/:id')
  updateCategorie() {
    throw new ForbiddenException('Les catégories sont figées et ne peuvent pas être modifiées.');
  }

  @Delete('categories/:id')
  deleteCategorie() {
    throw new ForbiddenException('Les catégories sont figées et ne peuvent pas être modifiées.');
  }

  // ── Business Units ──────────────────
  @Get('business-units')
  listBusinessUnits() { return this.svc.listBusinessUnits(); }

  /**
   * BU rattachée à l'utilisateur courant — avec équipe rattachée via bu_id
   * matching nom), projets associés et KPI CA piloté agrégé sur une année.
   * Retourne null si l'utilisateur ne dirige aucune BU.
   */
  @Get('business-units/mine')
  mine(@Req() req: any, @Query('year') yearStr?: string, @Query('for_collab') forCollab?: string) {
    const year = parseInt(yearStr || '0', 10) || new Date().getFullYear();
    const u = req.user || {};
    const isAdmin = !!(u.isAdmin || u.isSuperAdmin || u.is_admin);
    // Admin peut impersonner un collab via ?for_collab=<id> (utile en vue admin).
    const targetId = isAdmin && forCollab ? forCollab : (u.sub || u.id);
    return this.svc.getMyBu(targetId, year);
  }

  @Post('business-units')
  createBusinessUnit(@Body() dto: any) { return this.svc.createBusinessUnit(dto); }

  @Patch('business-units/:id')
  updateBusinessUnit(@Param('id') id: string, @Body() dto: any) { return this.svc.updateBusinessUnit(id, dto); }

  @Delete('business-units/:id')
  deleteBusinessUnit(@Param('id') id: string) { return this.svc.deleteBusinessUnit(id); }

  // ── Équipes ─────────────────────────
  @Get('equipes')
  listEquipes() { return this.svc.listEquipes(); }

  @Post('equipes')
  createEquipe(@Body() dto: any) { return this.svc.createEquipe(dto); }

  @Patch('equipes/:id')
  updateEquipe(@Param('id') id: string, @Body() dto: any) { return this.svc.updateEquipe(id, dto); }

  @Delete('equipes/:id')
  deleteEquipe(@Param('id') id: string) { return this.svc.deleteEquipe(id); }
}
