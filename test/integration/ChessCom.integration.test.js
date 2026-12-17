import { jest } from '@jest/globals';
import request from 'supertest';
import UserRepository from '../../src/Repositories/UserRepository.js';
import { createIntegrationApp, sampleUser } from './helpers/createApp.js';

jest.mock('../../src/Repositories/UserRepository.js');
jest.mock('../../src/Repositories/SensorPointRepository.js');

describe('Integración HTTP — sensor Chess.com', () => {
  let app;
  let chessController;

  beforeEach(() => {
    ({ app, chessController } = createIntegrationApp());
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('POST /users/chesscom/link → 400 sin username', async () => {
    const res = await request(app).post('/users/chesscom/link').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/username/i);
  });

  test('POST /users/chesscom/link → 400 si Chess.com responde 404', async () => {
    chessController.sensorChessComService.httpClient.get = jest.fn().mockRejectedValue({
      response: { status: 404 },
    });

    const res = await request(app)
      .post('/users/chesscom/link')
      .send({ username: 'no_existe_xyz' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/no encontrado/i);
  });

  test('POST /users/chesscom/link → 200 con baseline (perfil + stats mock)', async () => {
    const user = sampleUser();
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();
    chessController.sensorChessComService.httpClient.get = jest
      .fn()
      .mockResolvedValue({ data: { username: 'PlayerOne' } });
    jest.spyOn(chessController.sensorChessComService, 'fetchStats').mockResolvedValue({
      chess_blitz: { last: { rating: 1200 } },
    });

    const res = await request(app)
      .post('/users/chesscom/link')
      .send({ username: '@PlayerOne' });

    expect(res.status).toBe(200);
    expect(res.body.username).toBe('PlayerOne');
    expect(user.chesscom_username).toBe('PlayerOne');
    expect(JSON.parse(user.chesscom_last_status).baselineSavedAt).toBeTruthy();
  });

  test('POST /users/chesscom/link → 400 sin usuario LSG local', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([]);
    chessController.sensorChessComService.httpClient.get = jest
      .fn()
      .mockResolvedValue({ data: { username: 'x' } });
    jest.spyOn(chessController.sensorChessComService, 'fetchStats').mockResolvedValue({});

    const res = await request(app)
      .post('/users/chesscom/link')
      .send({ username: 'x' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/LSG|usuario/i);
  });

  test('GET /users/check-chesscom-user → estado de vínculo', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([sampleUser()]);
    let res = await request(app).get('/users/check-chesscom-user');
    expect(res.body.userCreated).toBe(false);

    UserRepository.getUsers = jest.fn().mockResolvedValue([
      sampleUser({ chesscom_username: 'PlayerOne' }),
    ]);
    res = await request(app).get('/users/check-chesscom-user');
    expect(res.body.userCreated).toBe(true);
  });

  test('POST /users/chesscom/unlink → 200 limpia datos', async () => {
    const user = sampleUser({
      chesscom_username: 'PlayerOne',
      chesscom_stats_snapshot: '{}',
      chesscom_last_status: '{}',
    });
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();

    const res = await request(app).post('/users/chesscom/unlink').send({});
    expect(res.status).toBe(200);
    expect(user.chesscom_username).toBeNull();
  });

  test('POST /users/chesscom/transfer → 400 sin puntos; 200 con puntos', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([
      sampleUser({ chesscom_last_status: JSON.stringify({ accumulatedPoints: 0 }) }),
    ]);
    let res = await request(app).post('/users/chesscom/transfer').send({});
    expect(res.status).toBe(400);

    const user = sampleUser({
      chesscom_username: 'PlayerOne',
      chesscom_last_status: JSON.stringify({ accumulatedPoints: 16 }),
    });
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();
    chessController.sensorChessComService.lsgApiService.adjustPlayerPoints = jest
      .fn()
      .mockResolvedValue({ ok: true });

    res = await request(app).post('/users/chesscom/transfer').send({});
    expect(res.status).toBe(200);
    expect(res.body.data.amount).toBe(16);
  });

  test('GET /users/chesscom/status → 400 si no está vinculado', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([sampleUser()]);
    const res = await request(app).get('/users/chesscom/status');
    expect(res.status).toBe(400);
  });
});
