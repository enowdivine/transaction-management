import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  /* The same prefix and validation the end-to-end tests run against. */
  configureApp(app);

  /* ── WHY CORS IS REQUIRED CONFIGURATION AND NOT A DEFAULT ───────────────
     The convenient default is `origin: true`, which reflects whatever Origin
     the browser sent and therefore allows every site on the internet to make
     credentialed calls to this API. It is invisible in development, because
     everything works, and it is a finding in the first security review. The
     allowed origins are named in .env, and a missing value stops the process
     rather than quietly opening it up. */
  const corsOrigin = config.get<string>('CORS_ORIGIN');
  if (!corsOrigin) {
    throw new Error(
      'CORS_ORIGIN is not set. Copy .env.example to .env, which lists the frontend origin.',
    );
  }

  app.enableCors({
    /* Comma-separated, so one variable covers the local dev server and a
       deployed frontend without a second code path. */
    origin: corsOrigin.split(',').map((origin) => origin.trim()),
    methods: ['GET', 'POST', 'PATCH'],
    /* Idempotency-Key has to be listed: a browser will not send a
       non-simple header cross-origin unless the preflight allows it, and the
       symptom is a create that silently stops being idempotent. */
    allowedHeaders: ['Content-Type', 'Idempotency-Key'],
    /* ── WHY THE EXPORT'S HEADERS HAVE TO BE EXPOSED ────────────────────
       A cross-origin `fetch` can only read a response header named here;
       everything else is hidden from JavaScript whatever the server sent.
       Without Content-Disposition the dashboard cannot name the downloaded
       file and saves it as the fetch URL, which is the opposite of the point
       of putting the date and the filter in the name. Without
       X-Transaction-Count it cannot tell a complete export from a truncated
       one. Both headers are already on the response; this is what makes them
       visible to the browser that asked for them. */
    exposedHeaders: ['Content-Disposition', 'X-Transaction-Count'],
  });

  const openApi = new DocumentBuilder()
    .setTitle('Ejara Transactions API')
    .setDescription(
      'Transaction management with an auditable, concurrency-safe approval lifecycle.',
    )
    .setVersion('1.0')
    .build();
  SwaggerModule.setup(
    'api/docs',
    app,
    SwaggerModule.createDocument(app, openApi),
  );

  /* Wires SIGTERM and SIGINT into Nest's lifecycle hooks, which is what lets
     PrismaService.onModuleDestroy run and close the pool. Without it a
     container restart drops in-flight queries instead of draining them. */
  app.enableShutdownHooks();

  const port = config.get<number>('PORT') ?? 3000;
  await app.listen(port);
  logger.log(`API listening on http://localhost:${port}/api`);
  logger.log(`OpenAPI document at http://localhost:${port}/api/docs`);
}

await bootstrap();
