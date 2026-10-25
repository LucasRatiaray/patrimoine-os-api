import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  let service: MetricsService;

  beforeEach(() => {
    service = new MetricsService();
    service.onModuleInit();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('records http request metric and increases counter', async () => {
    service.recordHttpRequest('GET', '/api/v1/health', 200, 0.042);

    const metrics = await service.getMetrics();
    expect(metrics).toContain('patrimoine_http_requests_total');
    expect(metrics).toContain('method="GET"');
    expect(metrics).toContain('route="/api/v1/health"');
    expect(metrics).toContain('status_code="200"');
  });

  it('records auth event metric', async () => {
    service.recordAuthEvent('login', 'success');
    service.recordAuthEvent('login', 'failure');

    const metrics = await service.getMetrics();
    expect(metrics).toContain('patrimoine_auth_events_total');
    expect(metrics).toContain('event="login",status="success"');
    expect(metrics).toContain('event="login",status="failure"');
  });

  it('returns valid prometheus contentType', () => {
    const contentType = service.getContentType();
    expect(contentType).toContain('text/plain');
  });
});
