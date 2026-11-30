import { Module } from '@nestjs/common';
import { ProprietaireRequestsController } from './proprietaire-requests.controller';
import { ProprietaireRequestsService } from './proprietaire-requests.service';

@Module({
  controllers: [ProprietaireRequestsController],
  providers: [ProprietaireRequestsService],
})
export class ProprietaireRequestsModule {}
