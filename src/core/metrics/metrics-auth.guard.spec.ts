import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { MetricsAuthGuard } from './metrics-auth.guard';

const TOKEN = 'a'.repeat(20);

function build(env: { NODE_ENV: string; METRICS_TOKEN?: string }) {
  const config = { get: (key: keyof typeof env) => env[key] };
  return new MetricsAuthGuard(config as unknown as ConfigService<never, true>);
}

function ctx(authorization?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers: { authorization } }),
    }),
  } as unknown as ExecutionContext;
}

describe('MetricsAuthGuard', () => {
  it('ferme l’endpoint (404) en production sans jeton configuré', () => {
    expect(() => build({ NODE_ENV: 'production' }).canActivate(ctx())).toThrow(
      NotFoundException,
    );
  });

  it('reste ouvert en développement sans jeton configuré', () => {
    expect(build({ NODE_ENV: 'development' }).canActivate(ctx())).toBe(true);
  });

  it('exige le jeton quand il est configuré', () => {
    const guard = build({ NODE_ENV: 'production', METRICS_TOKEN: TOKEN });
    expect(() => guard.canActivate(ctx())).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(ctx('Bearer faux'))).toThrow(
      UnauthorizedException,
    );
    expect(guard.canActivate(ctx(`Bearer ${TOKEN}`))).toBe(true);
  });
});
