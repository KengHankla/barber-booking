import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { clientIp, createAuthRouteHandlers, safeCallbackPath } from './route';

const ctx = (...nextauth: string[]) => ({ params: Promise.resolve({ nextauth }) });

const credentialsPost = (body: Record<string, string>, headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost:3000/api/auth/callback/credentials', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(body).toString(),
  });

function setup(limited: boolean) {
  const handler = vi.fn(async (req: Request) => {
    // proves the body is still readable after the wrapper peeked at it
    const form = await req.formData();
    return Response.json({ passedEmail: form.get('email') });
  });
  const status = vi.fn(async () => ({ limited, count: limited ? 5 : 0, retryAfterSeconds: 61 }));
  return { handler, status, routes: createAuthRouteHandlers({ handler, loginStatus: status }) };
}

describe('createAuthRouteHandlers', () => {
  it('answers 429 RATE_LIMITED for a blocked credentials login without calling Auth.js', async () => {
    const { handler, status, routes } = setup(true);
    const res = await routes.POST(
      credentialsPost(
        { email: 'a@b.test', password: 'right-password' },
        {
          'x-forwarded-for': '203.0.113.9, 10.0.0.1',
        },
      ),
      ctx('callback', 'credentials'),
    );

    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('61');
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 61 });
    // next-auth/react signIn() reads `error` from body.url
    expect(new URL(body.url as string).searchParams.get('error')).toBe('RATE_LIMITED');
    expect(handler).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith({ email: 'a@b.test', ip: '203.0.113.9' });
  });

  it('passes the request (body intact) to Auth.js when not limited', async () => {
    const { handler, routes } = setup(false);
    const res = await routes.POST(
      credentialsPost({ email: 'a@b.test', password: 'x' }),
      ctx('callback', 'credentials'),
    );
    expect(handler).toHaveBeenCalledOnce();
    expect(await res.json()).toEqual({ passedEmail: 'a@b.test' });
  });

  it('does not check the limit for other Auth.js routes', async () => {
    const { handler, status, routes } = setup(true);
    const req = new NextRequest('http://localhost:3000/api/auth/signout', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'csrfToken=x',
    });
    await routes.POST(req, ctx('signout'));
    expect(status).not.toHaveBeenCalled();
    expect(handler).toHaveBeenCalledOnce();
  });

  it('GET goes straight to Auth.js', async () => {
    const handler = vi.fn(async () => new Response('ok'));
    const loginStatus = vi.fn();
    const routes = createAuthRouteHandlers({ handler, loginStatus });
    await routes.GET(new NextRequest('http://localhost:3000/api/auth/session'), ctx('session'));
    expect(handler).toHaveBeenCalledOnce();
    expect(loginStatus).not.toHaveBeenCalled();
  });
});

describe('clientIp', () => {
  it('takes the first X-Forwarded-For entry, then X-Real-IP, else "unknown"', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': ' 198.51.100.4 , 10.0.0.1' }))).toBe(
      '198.51.100.4',
    );
    expect(clientIp({ 'x-real-ip': '198.51.100.5' })).toBe('198.51.100.5');
    expect(clientIp({})).toBe('unknown');
  });
});

describe('safeCallbackPath', () => {
  it.each([
    ['/app/shop-a', '/app/shop-a'],
    ['/app?x=1', '/app?x=1'],
    [undefined, '/app'],
    ['', '/app'],
    ['//evil.example', '/app'],
    ['/\\evil.example', '/app'],
    ['https://evil.example/app', '/app'],
    ['javascript:alert(1)', '/app'],
  ])('%j -> %j (no open redirect)', (input, expected) => {
    expect(safeCallbackPath(input)).toBe(expected);
  });
});
