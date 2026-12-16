import 'reflect-metadata';
import { Logger, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { API_PREFIX, DEFAULT_PORTS, type ServiceName } from '@quizpub/contracts';

/**
 * Starts a QuizPub service the same way everywhere: REST API under /api/v1,
 * health endpoints at /health, graceful shutdown on SIGTERM (Docker, Kubernetes).
 */
export async function bootstrapService(service: ServiceName, appModule: Type<unknown>): Promise<void> {
  const logger = new Logger(`${service}-service`);
  const app = await NestFactory.create(appModule, { bufferLogs: false });

  app.setGlobalPrefix(API_PREFIX, { exclude: ['health', 'health/live'] });
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? DEFAULT_PORTS[service]);
  await app.listen(port, '0.0.0.0');
  logger.log(`${service} service listening on port ${port} (REST under /${API_PREFIX}, health at /health)`);
}
