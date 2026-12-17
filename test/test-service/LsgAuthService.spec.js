import { jest } from '@jest/globals';
import LsgAuthService from '../../src/Services/LsgAuthService.js';
import { LSG_AUTH_URL } from '../../src/config/api.js';

describe('LsgAuthService - Pruebas unitarias', () => {
  let authService;

  beforeEach(() => {
    authService = new LsgAuthService();
    authService.httpClient.post = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('login: envía credenciales form-urlencoded a LSG Auth', async () => {
    authService.httpClient.post.mockResolvedValue({
      data: { access_token: 'abc', player: { id_players: 1 } },
    });

    const result = await authService.login('user@test.com', 'pass');

    expect(authService.httpClient.post).toHaveBeenCalledWith(
      `${LSG_AUTH_URL}/login`,
      expect.any(URLSearchParams),
      expect.objectContaining({
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      })
    );
    const params = authService.httpClient.post.mock.calls[0][1];
    expect(params.get('username')).toBe('user@test.com');
    expect(params.get('password')).toBe('pass');
    expect(result.access_token).toBe('abc');
  });

  test('login: propaga el error cuando la API LSG falla', async () => {
    authService.httpClient.post.mockRejectedValue(new Error('Network'));
    await expect(authService.login('a', 'b')).rejects.toThrow('Network');
  });

  test('getValidToken: lanza error si no hay token', async () => {
    await expect(authService.getValidToken({})).rejects.toThrow('No hay token LSG');
  });

  test('getValidToken: reutiliza el token si aún no está por expirar', async () => {
    const user = {
      lsg_access_token: 'valid-tok',
      lsg_token_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
    authService.refreshToken = jest.fn();

    const token = await authService.getValidToken(user);

    expect(token).toBe('valid-tok');
    expect(authService.refreshToken).not.toHaveBeenCalled();
  });

  test('getValidToken: refresca el token si expirará en menos de 5 minutos', async () => {
    const user = {
      lsg_access_token: 'old-tok',
      lsg_token_expires_at: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
    };
    authService.refreshToken = jest.fn().mockResolvedValue({ access_token: 'fresh-tok' });

    const token = await authService.getValidToken(user);

    expect(authService.refreshToken).toHaveBeenCalledWith('old-tok');
    expect(token).toBe('fresh-tok');
  });
});
