import { Module } from '@nestjs/common';
import { NaptaController } from './napta.controller';
import { NaptaService } from './napta.service';

@Module({
  controllers: [NaptaController],
  providers: [NaptaService],
  exports: [NaptaService],
})
export class NaptaModule {}
