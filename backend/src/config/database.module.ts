import { Module, Global } from '@nestjs/common';
import { DatabaseService } from './database.service';

/** Module global exposant Kysely + pool pg à toute l'app. */
@Global()
@Module({
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
