import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/**
 * Global because the alternative is importing PrismaModule into every feature
 * module that touches the database, which is noise rather than a boundary: the
 * database is infrastructure, not a feature's dependency to be swapped.
 *
 * The connection pool is a process-level resource, so there is exactly one
 * PrismaService instance and `@Global()` makes that obvious at a glance.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
