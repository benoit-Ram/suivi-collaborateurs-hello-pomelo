import { Controller, Get, Post, Put, Delete, Body, Param, Query, Req } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { Roles } from '../auth/auth.guard';

@Controller('clients')
export class ClientsController {
  constructor(private service: ClientsService) {}

  @Get()
  findAll(@Query() filters: Record<string, string>) { return this.service.findAll(filters); }

  @Get(':id')
  findOne(@Param('id') id: string) { return this.service.findOne(id); }

  @Roles('admin')
  @Post()
  create(@Body() dto: any) { return this.service.create(dto); }

  @Roles('admin')
  @Put(':id')
  update(@Param('id') id: string, @Body() dto: any) { return this.service.update(id, dto); }

  @Roles('admin')
  @Delete(':id')
  delete(@Param('id') id: string) { return this.service.delete(id); }

  // ─── Responsables du client (m:n) ─────────────────────────────
  @Get(':id/responsables')
  listResponsables(@Param('id') id: string) { return this.service.listResponsables(id); }

  @Roles('admin')
  @Post(':id/responsables')
  addResponsable(@Param('id') id: string, @Body() dto: { collaborateur_id: string }, @Req() req: any) {
    return this.service.addResponsable(id, dto.collaborateur_id, req.user?.sub || req.user?.id || null);
  }

  @Roles('admin')
  @Delete(':id/responsables/:pairingId')
  removeResponsable(@Param('id') id: string, @Param('pairingId') pairingId: string) {
    return this.service.removeResponsable(id, pairingId);
  }
}
