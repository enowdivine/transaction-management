import { type INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * Everything about the HTTP contract that is not a controller.
 *
 * ── WHY THIS IS NOT INLINE IN main.ts ─────────────────────────────────────
 * The end-to-end tests build the application through Nest's testing module,
 * which does not run main.ts. If the global prefix and the validation pipe
 * were configured there, the tests would exercise an application with no /api
 * prefix and no validation, and they would pass while the real service
 * rejected the same requests. That is the failure mode where a suite is green
 * and the deployment is broken.
 *
 * So the request contract lives here and both callers use it. What stays in
 * main.ts is the process-level setup a test has no use for: CORS, the OpenAPI
 * document, signal handling and the listening port.
 */
export function configureApp(app: INestApplication): void {
  /* `health` is excluded from the prefix so the probe URL is /health rather
     than /api/health. Load balancers, Kubernetes and uptime monitors are
     configured once per organisation at a conventional path, and a service
     that hides its check behind a versioning prefix is the one that silently
     stops being monitored. */
  app.setGlobalPrefix('api', { exclude: ['health'] });

  app.useGlobalPipes(
    new ValidationPipe({
      /* Drop properties with no decorator on the DTO. Without this, anything a
         client sends reaches the service, and `Object.assign`-shaped code
         downstream will happily persist it. */
      whitelist: true,
      /* And say so, rather than dropping silently. A client that sends
         `{ status: 'APPROVED' }` to the create endpoint has misunderstood the
         API, and a 400 naming the field teaches it; a 201 that ignored the
         field teaches it that the field works. */
      forbidNonWhitelisted: true,
      /* Turn the plain body into the DTO class, which is what makes
         `@Type(() => Number)` on query parameters and `@Transform` on the
         reason field run at all. */
      transform: true,
    }),
  );
}
