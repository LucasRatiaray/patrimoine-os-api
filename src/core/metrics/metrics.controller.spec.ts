import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

describe('MetricsController', () => {
  let controller: MetricsController;
  const mockGetMetrics = jest.fn();
  const mockGetContentType = jest.fn();

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MetricsController],
      providers: [
        { provide: ConfigService, useValue: { get: jest.fn() } },
        {
          provide: MetricsService,
          useValue: {
            getMetrics: mockGetMetrics,
            getContentType: mockGetContentType,
          },
        },
      ],
    }).compile();

    controller = module.get<MetricsController>(MetricsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('sets Content-Type and sends Prometheus metrics text', async () => {
    mockGetMetrics.mockResolvedValue(
      '# HELP patrimoine_http_requests_total\npatrimoine_http_requests_total 10\n',
    );
    mockGetContentType.mockReturnValue(
      'text/plain; version=0.0.4; charset=utf-8',
    );

    const mockSet = jest.fn().mockReturnThis();
    const mockSend = jest.fn().mockReturnThis();
    const mockResponse = {
      set: mockSet,
      send: mockSend,
    } as unknown as Response;

    await controller.getMetrics(mockResponse);

    expect(mockGetMetrics).toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith(
      'Content-Type',
      'text/plain; version=0.0.4; charset=utf-8',
    );
    expect(mockSend).toHaveBeenCalledWith(
      expect.stringContaining('patrimoine_http_requests_total'),
    );
  });
});
