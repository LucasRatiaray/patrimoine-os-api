import type { ErrorEvent } from '@sentry/node';
import { scrubEvent } from './instrument';

describe('scrubEvent', () => {
  it('retire cookies, en-têtes, corps et paramètres de la requête', () => {
    const event: ErrorEvent = {
      type: undefined,
      request: {
        url: 'https://api.example.test/api/v1/auth/verify-email?token=secret#frag',
        method: 'GET',
        query_string: 'token=secret',
        cookies: { refresh_token: 'secret' },
        headers: { authorization: 'Bearer secret' },
        data: { password: 'secret' },
      },
    };

    const scrubbed = scrubEvent(event);

    expect(scrubbed.request).toEqual({
      url: 'https://api.example.test/api/v1/auth/verify-email',
      method: 'GET',
    });
    expect(JSON.stringify(scrubbed)).not.toContain('secret');
  });

  it('retire les paramètres des URL dans les breadcrumbs', () => {
    const event: ErrorEvent = {
      type: undefined,
      breadcrumbs: [
        {
          category: 'http',
          data: {
            url: 'https://oauth2.example.test/token?code=secret',
            'http.query': '?code=secret',
            'http.fragment': '#secret',
            status_code: 200,
          },
        },
        { category: 'console', message: 'sans données' },
      ],
    };

    const scrubbed = scrubEvent(event);

    expect(scrubbed.breadcrumbs?.[0].data).toEqual({
      url: 'https://oauth2.example.test/token',
      status_code: 200,
    });
    expect(JSON.stringify(scrubbed)).not.toContain('secret');
  });

  it('laisse intact un événement sans requête', () => {
    const event: ErrorEvent = { type: undefined, message: 'Erreur' };

    expect(scrubEvent(event)).toEqual({ type: undefined, message: 'Erreur' });
  });
});
