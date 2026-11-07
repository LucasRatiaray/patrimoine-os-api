import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../users/entities/user.entity';
import type { AuthenticatedUser } from '../types/authenticated-user';
import { RolesGuard } from './roles.guard';

function contextFor(user: AuthenticatedUser | undefined): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  it('laisse passer une route sans restriction de rôle', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    expect(guard.canActivate(contextFor(undefined))).toBe(true);
  });

  it('laisse passer un rôle autorisé', () => {
    reflector.getAllAndOverride.mockReturnValue([UserRole.Owner]);

    expect(
      guard.canActivate(contextFor({ id: 'u1', role: UserRole.Owner })),
    ).toBe(true);
  });

  it('refuse un rôle non autorisé', () => {
    reflector.getAllAndOverride.mockReturnValue([UserRole.Owner]);

    expect(() =>
      guard.canActivate(contextFor({ id: 'u1', role: UserRole.Tenant })),
    ).toThrow(ForbiddenException);
  });
});
