import { Module } from '@nestjs/common';
import { NaptaController } from './napta.controller';
import { NaptaService } from './napta.service';
import { NaptaApiService } from './napta-api.service';

@Module({
  controllers: [NaptaController],
  providers: [NaptaService, NaptaApiService],
  exports: [NaptaService, NaptaApiService],
})
export class NaptaModule {}
