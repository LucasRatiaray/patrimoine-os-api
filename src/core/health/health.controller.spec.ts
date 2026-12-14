import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import {
  HealthCheckService,
  TypeOrmHealthIndicator,
  MemoryHealthIndicator,
} from '@nestjs/terminus';
import { MetricsAuthGuard } from '../metrics/metrics-auth.guard';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let controller: HealthController;
  const healthCheckService = { check: jest.fn() };
  const typeOrmIndicator = { pingCheck: jest.fn() };
  const memoryIndicator = { checkHeap: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: HealthCheckService, useValue: healthCheckService },
        { provide: TypeOrmHealthIndicator, useValue: typeOrmIndicator },
        { provide: MemoryHealthIndicator, useValue: memoryIndicator },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates to the health check service with database and memory checks', async () => {
    healthCheckService.check.mockResolvedValue({ status: 'ok' });

    await controller.check();

    expect(healthCheckService.check).toHaveBeenCalledTimes(1);
  });

  it('returns detailed runtime metrics including uptime and memory', () => {
    const detailed = controller.getDetailed();

    expect(detailed.status).toBe('ok');
    expect(typeof detailed.uptimeSeconds).toBe('number');
    expect(detailed.memory).toBeDefined();
    expect(typeof detailed.memory.heapUsedMb).toBe('number');
  });

  it('protège /health/detailed comme /metrics, mais pas /health', () => {
    const guardsOf = (method: 'check' | 'getDetailed'): unknown =>
      Reflect.getMetadata(
        GUARDS_METADATA,
        Object.getOwnPropertyDescriptor(HealthController.prototype, method)
          ?.value as object,
      );

    expect(guardsOf('getDetailed')).toEqual([MetricsAuthGuard]);
    expect(guardsOf('check')).toBeUndefined();
  });
});
