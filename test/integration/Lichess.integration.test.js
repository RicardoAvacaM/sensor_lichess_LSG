import { jest } from '@jest/globals';
import request from 'supertest';
import UserRepository from '../../src/Repositories/UserRepository.js';
import { createIntegrationApp, sampleUser } from './helpers/createApp.js';

jest.mock('../../src/Repositories/UserRepository.js');
jest.mock('../../src/Repositories/SensorPointRepository.js');

describe('Integración HTTP — sensor Lichess', () => {
  let app;
  let lichessController;

  beforeEach(() => {
    ({ app, lichessController } = createIntegrationApp());
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('POST /users/lichess/link → 400 sin token en el body', async () => {
    const res = await request(app).post('/users/lichess/link').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/token/i);
  });

  test('POST /users/lichess/link → 200 vincula con token válido (API Lichess mock)', async () => {
    const user = sampleUser();
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();
    lichessController.sensorLichessService.httpClient.get = jest
      .fn()
      .mockResolvedValue({ data: { username: 'lichessAna' } });

    const res = await request(app)
      .post('/users/lichess/link')
      .send({ token: 'lip_test_token' });

    expect(res.status).toBe(200);
    expect(res.body.username).toBe('lichessAna');
    expect(user.lichess_username).toBe('lichessAna');
    expect(UserRepository.updateUser).toHaveBeenCalled();
  });

  test('POST /users/lichess/link → 400 si el token es rechazado por Lichess', async () => {
    lichessController.sensorLichessService.httpClient.get = jest
      .fn()
      .mockRejectedValue(new Error('Unauthorized'));

    const res = await request(app)
      .post('/users/lichess/link')
      .send({ token: 'bad-token' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/inválido|vincular/i);
  });

  test('GET /users/check-lichess-user → refleja estado vinculado / no vinculado', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([sampleUser()]);
    let res = await request(app).get('/users/check-lichess-user');
    expect(res.status).toBe(200);
    expect(res.body.userCreated).toBe(false);

    UserRepository.getUsers = jest.fn().mockResolvedValue([
      sampleUser({ lichess_username: 'ana', lichess_access_token: 'pat' }),
    ]);
    res = await request(app).get('/users/check-lichess-user');
    expect(res.body.userCreated).toBe(true);
  });

  test('POST /users/lichess/unlink → 200 limpia credenciales', async () => {
    const user = sampleUser({
      lichess_username: 'ana',
      lichess_access_token: 'pat',
      lichess_last_status: '{}',
    });
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();

    const res = await request(app).post('/users/lichess/unlink').send({});
    expect(res.status).toBe(200);
    expect(user.lichess_username).toBeNull();
  });

  test('POST /users/lichess/transfer → 400 sin puntos acumulados', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([
      sampleUser({
        lichess_username: 'ana',
        lichess_last_status: JSON.stringify({ accumulatedPoints: 0 }),
      }),
    ]);

    const res = await request(app).post('/users/lichess/transfer').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/acumulados/i);
  });

  test('POST /users/lichess/transfer → 200 canjea puntos Mental en LSG', async () => {
    const user = sampleUser({
      lichess_username: 'ana',
      lichess_last_status: JSON.stringify({ accumulatedPoints: 25 }),
    });
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();
    lichessController.sensorLichessService.lsgApiService.adjustPlayerPoints = jest
      .fn()
      .mockResolvedValue({ ok: true });

    const res = await request(app).post('/users/lichess/transfer').send({});
    expect(res.status).toBe(200);
    expect(res.body.data.amount).toBe(25);
  });

  test('GET /users/lichess/status → 400 si Lichess no está vinculado', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([sampleUser()]);
    const res = await request(app).get('/users/lichess/status');
    expect(res.status).toBe(400);
  });
});
