import { Controller, Get, Post, Patch, Delete, Body, Param } from '@nestjs/common';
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
  @Get('categories')
  listCategories() { return this.svc.listCategories(); }

  @Post('categories')
  createCategorie(@Body() dto: any) { return this.svc.createCategorie(dto); }

  @Patch('categories/:id')
  updateCategorie(@Param('id') id: string, @Body() dto: any) { return this.svc.updateCategorie(id, dto); }

  @Delete('categories/:id')
  deleteCategorie(@Param('id') id: string) { return this.svc.deleteCategorie(id); }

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
