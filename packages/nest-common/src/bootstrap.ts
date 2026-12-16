import 'reflect-metadata';
import { Logger, ValidationPipe, type INestApplication, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_PREFIX, DEFAULT_PORTS, JWKS_PATH, type ServiceName } from '@quizpub/contracts';

/** Swagger UI path (the OpenAPI JSON is served at /api/docs-json). */
export const DOCS_PATH = 'api/docs';

/**
 * Starts a QuizPub service the same way everywhere: REST API under /api/v1,
 * health endpoints at /health, request validation, OpenAPI docs at /api/docs,
 * graceful shutdown on SIGTERM (Docker, Kubernetes).
 */
export async function bootstrapService(
  service: ServiceName,
  appModule: Type<unknown>,
  /** Extra setup before listening (the gateway plugs in its Socket.IO adapter here). */
  configure?: (app: INestApplication) => Promise<void> | void,
): Promise<void> {
  const logger = new Logger(`${service}-service`);
  const app = await NestFactory.create(appModule, { bufferLogs: false });

  app.setGlobalPrefix(API_PREFIX, { exclude: ['health', 'health/live', JWKS_PATH] });
  app.enableShutdownHooks();

  // Validates every @Body/@Query/@Param typed with a DTO class (class-validator decorators):
  // unknown properties are rejected, and strings are converted to numbers where the DTO says so.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // OpenAPI document generated from the controllers and DTOs. "Authorize" in the UI
  // takes a bearer token and sends it with every request.
  const config = new DocumentBuilder()
    .setTitle(`QuizPub ${service} API`)
    .setVersion('0.2.0')
    .addBearerAuth()
    .addSecurityRequirements('bearer')
    .build();
  SwaggerModule.setup(DOCS_PATH, app, () => SwaggerModule.createDocument(app, config));

  await configure?.(app);

  const port = Number(process.env.PORT ?? DEFAULT_PORTS[service]);
  await app.listen(port, '0.0.0.0');
  logger.log(`${service} service listening on port ${port} (REST under /${API_PREFIX}, docs at /${DOCS_PATH})`);
}
