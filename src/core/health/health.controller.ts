import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  TypeOrmHealthIndicator,
  MemoryHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../shared/decorators/public.decorator';
import { MetricsAuthGuard } from '../metrics/metrics-auth.guard';

@ApiTags('Observabilité')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'Vérifier l’état de santé global du service' })
  @ApiResponse({
    status: 200,
    description: 'Service, base de données et mémoire opérationnels',
  })
  check() {
    return this.health.check([
      () => this.db.pingCheck('database'),
      () => this.memory.checkHeap('memory_heap', 300 * 1024 * 1024),
    ]);
  }

  /**
   * Détails du runtime (version de Node, mémoire) : protégés comme `/metrics`,
   * car inutiles au public et utiles à un attaquant. `/health` reste public
   * pour les sondes de disponibilité.
   */
  @Get('detailed')
  @UseGuards(MetricsAuthGuard)
  @ApiOperation({
    summary: 'Obtenir des détails sur le runtime et le système',
    description:
      'Même protection que /metrics : `Authorization: Bearer <METRICS_TOKEN>`, ou 404 en production si METRICS_TOKEN est absent.',
  })
  getDetailed() {
    const memoryUsage = process.memoryUsage();
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      memory: {
        heapUsedMb: Math.round(memoryUsage.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(memoryUsage.heapTotal / 1024 / 1024),
        rssMb: Math.round(memoryUsage.rss / 1024 / 1024),
      },
    };
  }
}
