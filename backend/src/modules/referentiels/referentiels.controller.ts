import { Controller, Get, Post, Patch, Delete, Body, Param, ForbiddenException } from '@nestjs/common';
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

  @Post('business-units')
  createBusinessUnit(@Body() dto: any) { return this.svc.createBusinessUnit(dto); }

  @Patch('business-units/:id')
  updateBusinessUnit(@Param('id') id: string, @Body() dto: any) { return this.svc.updateBusinessUnit(id, dto); }

  @Delete('business-units/:id')
  deleteBusinessUnit(@Param('id') id: string) { return this.svc.deleteBusinessUnit(id); }
}
