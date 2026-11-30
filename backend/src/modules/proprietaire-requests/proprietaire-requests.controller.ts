import { Controller, Get, Post, Put, Body, Param, Query, Req } from '@nestjs/common';
import { ProprietaireRequestsService } from './proprietaire-requests.service';

@Controller('proprietaire-requests')
export class ProprietaireRequestsController {
  constructor(private svc: ProprietaireRequestsService) {}

  @Get()
  list(@Query() filters: any) { return this.svc.listAll(filters); }

  @Post()
  create(@Body() dto: any, @Req() req: any) {
    return this.svc.create(dto, req.user?.sub || req.user?.id);
  }

  @Put(':id/approve')
  approve(@Param('id') id: string, @Req() req: any) {
    return this.svc.approve(id, req.user?.sub || req.user?.id);
  }

  @Put(':id/refuse')
  refuse(@Param('id') id: string, @Body() dto: { motif_refus: string }, @Req() req: any) {
    return this.svc.refuse(id, dto?.motif_refus || '', req.user?.sub || req.user?.id);
  }
}
