import { Controller, Get, Inject } from '@nestjs/common';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import type { ServiceInfo } from '@quizpub/contracts';
import { Public } from '../auth/decorators';
import { HEALTH_OPTIONS } from './health.constants';
import type { HealthModuleOptions } from './health.module';
import { probeHttp, probeTcp, type DependencyCheck } from './dependency-check';

/** Public: Docker healthchecks and Kubernetes probes have no token. */
@Public()
@Controller('health')
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    @Inject(HEALTH_OPTIONS) private readonly options: HealthModuleOptions,
  ) {}

  /** Readiness: the service and every dependency it needs are reachable. */
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.indicators.check('self').up({ ...this.info() }),
      ...this.options.checks.map((dep) => () => this.checkDependency(dep)),
    ]);
  }

  /** Liveness: the process is up and serving HTTP, dependencies are not checked. */
  @Get('live')
  live(): ServiceInfo & { status: 'ok' } {
    return { status: 'ok', ...this.info() };
  }

  private async checkDependency(dep: DependencyCheck) {
    const indicator = this.indicators.check(dep.name);
    const result = dep.kind === 'tcp' ? await probeTcp(dep.host, dep.port) : await probeHttp(dep.url);
    const target = dep.kind === 'tcp' ? `${dep.host}:${dep.port}` : dep.url;
    return result.ok
      ? indicator.up({ target, latencyMs: result.latencyMs })
      : indicator.down({ target, message: result.message });
  }

  private info(): ServiceInfo {
    return {
      service: this.options.service,
      version: this.options.version ?? '0.1.0',
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
    };
  }
}
