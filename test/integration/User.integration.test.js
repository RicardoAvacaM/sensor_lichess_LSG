import { jest } from '@jest/globals';
import request from 'supertest';
import UserRepository from '../../src/Repositories/UserRepository.js';
import { createIntegrationApp, sampleUser } from './helpers/createApp.js';

jest.mock('../../src/Repositories/UserRepository.js');
jest.mock('../../src/Repositories/SensorPointRepository.js');

describe('Integración HTTP — autenticación LSG (/users)', () => {
  let app;
  let userController;

  beforeEach(() => {
    ({ app, userController } = createIntegrationApp());
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('POST /users/login → 400 si faltan email o password', async () => {
    const res = await request(app).post('/users/login').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/obligatorios/i);
  });

  test('POST /users/login → 200 cuando LSG autentica y hay jugador', async () => {
    const user = sampleUser();
    userController.userService.loginUser = jest.fn().mockResolvedValue(user);

    const res = await request(app)
      .post('/users/login')
      .send({ email: 'ana@lsg.test', password: 'secret' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/Sesión iniciada/i);
    expect(res.body.user).toEqual({
      id_players: '42',
      name: 'Ana Tester',
      email: 'ana@lsg.test',
    });
    expect(userController.userService.loginUser).toHaveBeenCalledWith('ana@lsg.test', 'secret');
  });

  test('POST /users/login → 401 con credenciales LSG inválidas', async () => {
    userController.userService.loginUser = jest.fn().mockResolvedValue(null);

    const res = await request(app)
      .post('/users/login')
      .send({ email: 'bad@lsg.test', password: 'wrong' });

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/inválidas/i);
  });

  test('POST /users/create → 400 si faltan datos', async () => {
    const res = await request(app).post('/users/create').send({ email: 'a@b.com' });
    expect(res.status).toBe(400);
  });

  test('POST /users/create → 201 cuando createUser retorna éxito', async () => {
    userController.userService.createUser = jest.fn().mockResolvedValue(1);

    const res = await request(app)
      .post('/users/create')
      .send({ email: 'ana@lsg.test', password: 'secret' });

    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/creado/i);
  });

  test('POST /users/create → 400 cuando createUser retorna 0', async () => {
    userController.userService.createUser = jest.fn().mockResolvedValue(0);

    const res = await request(app)
      .post('/users/create')
      .send({ email: 'ana@lsg.test', password: 'bad' });

    expect(res.status).toBe(400);
  });

  test('GET /users/check → 404 sin usuarios; 200 si hay usuarios', async () => {
    UserRepository.getUsers = jest.fn().mockResolvedValue([]);
    userController.userService.getAllUsers = jest.fn().mockResolvedValue([]);

    let res = await request(app).get('/users/check');
    expect(res.status).toBe(404);

    userController.userService.getAllUsers = jest.fn().mockResolvedValue([sampleUser()]);
    res = await request(app).get('/users/check');
    expect(res.status).toBe(200);
  });

  test('GET /users/all → 201 con lista (sin password/tokens sensibles)', async () => {
    userController.userService.getAllUsers = jest.fn().mockResolvedValue([
      sampleUser({
        password: 'secret',
        lsg_access_token: 'tok',
        lichess_access_token: 'pat',
        htb_academy_session: 'htb-cookie',
      }),
    ]);

    const res = await request(app).get('/users/all');
    expect(res.status).toBe(201);
    expect(res.body[0].password).toBeUndefined();
    expect(res.body[0].lsg_access_token).toBeUndefined();
    expect(res.body[0].lichess_access_token).toBeUndefined();
    expect(res.body[0].htb_academy_session).toBeUndefined();
    expect(res.body[0].email).toBe('ana@lsg.test');
  });

  test('peticiones desde un origen web no permitido → 403', async () => {
    const res = await request(app).get('/users/check').set('Origin', 'https://sitio-ajeno.example');
    expect(res.status).toBe(403);
  });
});
