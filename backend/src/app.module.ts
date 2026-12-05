import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { TransactionsModule } from './transactions/transactions.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      /* Global so no feature module has to import ConfigModule to read an
         environment variable. Configuration is ambient, like the database. */
      isGlobal: true,
      /* Reading process.env is a syscall-free but still measurable lookup, and
         configuration does not change while the process runs. */
      cache: true,
    }),
    PrismaModule,
    HealthModule,
    TransactionsModule,
  ],
  providers: [
    {
      /* ── WHY APP_FILTER AND NOT app.useGlobalFilters() ─────────────────
         Registered as a provider, so the filter participates in dependency
         injection and can take a ConfigService. A filter instantiated by hand
         in main.ts cannot, which is how filters end up reading process.env
         directly and drifting from the rest of the configuration. */
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
