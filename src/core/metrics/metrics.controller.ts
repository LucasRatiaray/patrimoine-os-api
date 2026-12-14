import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../../shared/decorators/public.decorator';
import { MetricsAuthGuard } from './metrics-auth.guard';
import { MetricsService } from './metrics.service';

@ApiTags('Observabilité')
@Public()
@SkipThrottle()
@UseGuards(MetricsAuthGuard)
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get()
  @ApiOperation({
    summary: 'Exposer les métriques de performance au format Prometheus',
    description:
      'Endpoint destiné au scraping périodique par Prometheus (CPU, mémoire, requêtes HTTP, métriques métier).',
  })
  @ApiResponse({
    status: 200,
    description: 'Métriques au format texte standard Prometheus',
  })
  async getMetrics(@Res() response: Response): Promise<void> {
    const metrics = await this.metricsService.getMetrics();
    response.set('Content-Type', this.metricsService.getContentType());
    response.send(metrics);
  }
}
