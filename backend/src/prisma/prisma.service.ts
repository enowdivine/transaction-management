import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

/**
 * The Prisma client, as a Nest provider.
 *
 * ── WHY EXTEND PrismaClient RATHER THAN WRAP IT ───────────────────────────
 * A wrapper would have to re-export every delegate and every option, and it
 * would go stale the moment the schema grows a model. Extending keeps the
 * full generated type surface, so `prisma.transaction.updateMany(...)` is
 * exactly as type-safe in a service as it is in a script, and the only thing
 * this class adds is lifecycle.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService) {
    const connectionString = config.get<string>('DATABASE_URL');

    /* Fail at boot, not at the first request. A process that starts happily
       and then 500s on every call is harder to diagnose than one that refuses
       to start with the reason in the first log line, and in a container it is
       the difference between a crash loop the orchestrator reports and a
       "healthy" instance quietly serving errors. */
    if (!connectionString) {
      throw new Error(
        'DATABASE_URL is not set. Copy .env.example to .env before starting the API.',
      );
    }

    /* Prisma 7 removed the bundled query engine binary: a driver adapter is
       now required, and the connection string is passed to the adapter rather
       than read out of the schema. The schema's datasource block therefore
       carries no url, and prisma.config.ts supplies it to the CLI, while this
       is the runtime half of the same decision. */
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  async onModuleInit(): Promise<void> {
    /* Connecting eagerly turns a bad connection string or an unreachable
       database into a boot failure. Prisma would otherwise connect lazily on
       the first query, which moves the failure into a user's request. */
    await this.$connect();
    this.logger.log('Database connection established');
  }

  async onModuleDestroy(): Promise<void> {
    /* Prisma's own `beforeExit` event does not exist on the driver-adapter
       client, and reaching for `process.on('SIGTERM')` here would duplicate
       work Nest already does. `app.enableShutdownHooks()` in main.ts routes
       the signal into this hook, which runs after Nest has stopped accepting
       requests, so open queries finish before the pool closes. */
    await this.$disconnect();
  }
}
