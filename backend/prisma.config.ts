import { defineConfig } from 'prisma/config';

/**
 * Prisma 7 no longer infers the schema location or reads `.env` on its own,
 * so both are declared here. Without the explicit `dotenv` import the CLI
 * sees no DATABASE_URL and fails with a message that points at the schema
 * rather than at the environment.
 */
import 'dotenv/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL,
  },
  migrations: {
    path: 'prisma/migrations',
    /* `prisma migrate reset` and `migrate dev` run this, so a reviewer who
       resets gets a populated dashboard back rather than an empty one. */
    seed: 'tsx prisma/seed.ts',
  },
});
