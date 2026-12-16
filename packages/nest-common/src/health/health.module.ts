import { DynamicModule, Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import type { ServiceName } from '@quizpub/contracts';
import { HEALTH_OPTIONS } from './health.constants';
import { HealthController } from './health.controller';
import type { DependencyCheck } from './dependency-check';

export interface HealthModuleOptions {
  service: ServiceName;
  version?: string;
  checks: DependencyCheck[];
}

/**
 * Adds GET /health (readiness, checks dependencies) and GET /health/live (liveness)
 * to a service. Used by Docker Compose healthchecks now and Kubernetes probes later.
 */
@Module({})
export class HealthModule {
  static register(options: HealthModuleOptions): DynamicModule {
    return {
      module: HealthModule,
      imports: [TerminusModule.forRoot({ logger: false })],
      controllers: [HealthController],
      providers: [{ provide: HEALTH_OPTIONS, useValue: options }],
    };
  }
}
