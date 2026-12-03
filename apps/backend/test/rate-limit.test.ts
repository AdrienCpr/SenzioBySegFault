import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { AuthError, type Authenticate } from '../src/entrypoints/index.js';

describe('limitation de débit REST (AUTH-02)', () => {
  const refuse = () =>
    vi.fn<Authenticate>(async () => {
      throw new AuthError(401, 'invalid_token', 'Jeton invalide.');
    });

  it("renvoie 429 au-delà de la limite, sans vérifier le jeton (ni JWKS ni base)", async () => {
    const authenticate = refuse();
    const app = buildApp({ authenticate, rateLimit: { max: 3, timeWindow: '1 minute' } });
    const headers = { authorization: 'Bearer faux.jeton.ici' };

    const statuts: number[] = [];
    for (let i = 0; i < 6; i++) statuts.push((await app.inject({ url: '/conversations', headers })).statusCode);

    expect(statuts).toEqual([401, 401, 401, 429, 429, 429]);
    // Les requêtes bloquées n'ont jamais atteint la vérification du jeton.
    expect(authenticate).toHaveBeenCalledTimes(3);
    await app.close();
  });

  it('ne limite pas /health', async () => {
    const app = buildApp({ authenticate: refuse(), rateLimit: { max: 1, timeWindow: '1 minute' } });

    for (let i = 0; i < 5; i++) expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
    await app.close();
  });

  it('compte par IP : une IP bloquée ne gêne pas les autres', async () => {
    const app = buildApp({ authenticate: refuse(), rateLimit: { max: 1, timeWindow: '1 minute' }, trustProxy: true });
    const depuis = (ip: string) =>
      app.inject({ url: '/conversations', headers: { 'x-forwarded-for': ip } }).then((r) => r.statusCode);

    expect(await depuis('10.0.0.1')).toBe(401);
    expect(await depuis('10.0.0.1')).toBe(429);
    expect(await depuis('10.0.0.2')).toBe(401);
    await app.close();
  });
});
