import { jest } from '@jest/globals';
import request from 'supertest';
import UserRepository from '../../src/Repositories/UserRepository.js';
import { createIntegrationApp, sampleUser } from './helpers/createApp.js';

jest.mock('../../src/Repositories/UserRepository.js');
jest.mock('../../src/Repositories/SensorPointRepository.js');

describe('Integración HTTP — sensor HTB Academy', () => {
  let app;
  let htbController;

  beforeEach(() => {
    ({ app, htbController } = createIntegrationApp());
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('POST /users/htb/link → 400 sin sesión', async () => {
    const res = await request(app).post('/users/htb/link').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/sesión/i);
  });

  test('POST /users/htb/link → 200 guarda baseline con módulos mock', async () => {
    const user = sampleUser();
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();
    jest.spyOn(htbController.sensorHtbService, 'fetchModules').mockResolvedValue([
      { id: '10', name: 'Intro', progress: 40, completed: false },
      { id: '11', name: 'Done', progress: 100, completed: true },
    ]);

    const res = await request(app)
      .post('/users/htb/link')
      .send({ session: 'htb_academy_session=abc' });

    expect(res.status).toBe(200);
    expect(res.body.linked).toBe(true);
    expect(res.body.baselineSaved).toBe(true);
    expect(user.htb_academy_session).toBe('htb_academy_session=abc');
  });

  test('POST /users/htb/link → 400 si no hay usuario LSG', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([]);
    jest.spyOn(htbController.sensorHtbService, 'fetchModules').mockResolvedValue([]);

    const res = await request(app)
      .post('/users/htb/link')
      .send({ session: 'cookie' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/LSG|usuario/i);
  });

  test('GET /users/check-htb-user → estado de vínculo', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([sampleUser()]);
    let res = await request(app).get('/users/check-htb-user');
    expect(res.body.userCreated).toBe(false);

    UserRepository.getUsers = jest.fn().mockResolvedValue([
      sampleUser({ htb_academy_session: 'cookie' }),
    ]);
    res = await request(app).get('/users/check-htb-user');
    expect(res.body.userCreated).toBe(true);
  });

  test('POST /users/htb/unlink → 200 limpia sesión', async () => {
    const user = sampleUser({
      htb_academy_session: 'cookie',
      htb_progress_snapshot: '{}',
      htb_last_status: '{}',
    });
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();

    const res = await request(app).post('/users/htb/unlink').send({});
    expect(res.status).toBe(200);
    expect(user.htb_academy_session).toBeNull();
  });

  test('POST /users/htb/transfer → 400 sin puntos; 200 con puntos', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([
      sampleUser({ htb_last_status: JSON.stringify({ accumulatedPoints: 0 }) }),
    ]);
    let res = await request(app).post('/users/htb/transfer').send({});
    expect(res.status).toBe(400);

    const user = sampleUser({
      htb_last_status: JSON.stringify({ accumulatedPoints: 60 }),
    });
    UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
    UserRepository.updateUser = jest.fn().mockResolvedValue();
    htbController.sensorHtbService.lsgApiService.adjustPlayerPoints = jest
      .fn()
      .mockResolvedValue({ ok: true });

    res = await request(app).post('/users/htb/transfer').send({});
    expect(res.status).toBe(200);
    expect(res.body.data.amount).toBe(60);
  });

  test('GET /users/htb/status → 400 si HTB no está vinculado', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([sampleUser()]);
    const res = await request(app).get('/users/htb/status');
    expect(res.status).toBe(400);
  });
});
