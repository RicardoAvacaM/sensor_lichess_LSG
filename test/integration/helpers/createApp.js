import express from 'express';
import cors from 'cors';
import { jest } from '@jest/globals';
import { originGuard, corsOptions } from '../../../src/Middleware/originGuard.js';
import UserController from '../../../src/Controllers/UserController.js';
import SensorLichessController from '../../../src/Controllers/SensorLichessController.js';
import SensorHtbController from '../../../src/Controllers/SensorHtbController.js';
import SensorChessComController from '../../../src/Controllers/SensorChessComController.js';
import SensorLichessService from '../../../src/Services/SensorLichessService.js';
import SensorHtbAcademyService from '../../../src/Services/SensorHtbAcademyService.js';
import SensorChessComService from '../../../src/Services/SensorChessComService.js';

/**
 * App Express de prueba: mismas rutas /users que producción,
 * sin arrancar los loops de polling de los sensores.
 */
export function createIntegrationApp() {
  jest.spyOn(SensorLichessService.prototype, 'startPollingLoop').mockImplementation(() => {});
  jest.spyOn(SensorLichessService.prototype, 'tryAutoLinkFromEnv').mockImplementation(() => {});
  jest.spyOn(SensorHtbAcademyService.prototype, 'startPollingLoop').mockImplementation(() => {});
  jest.spyOn(SensorChessComService.prototype, 'startPollingLoop').mockImplementation(() => {});

  const userController = new UserController();
  const lichessController = new SensorLichessController();
  const htbController = new SensorHtbController();
  const chessController = new SensorChessComController();

  // Evitar llamadas reales a LSG Core en estos tests
  const noopResolve = jest.fn().mockResolvedValue(null);
  lichessController.sensorLichessService.lsgApiService.resolveSensorEndpointId = noopResolve;
  lichessController.sensorLichessService.lsgApiService.adjustPlayerPoints = jest.fn();
  htbController.sensorHtbService.lsgApiService.resolveHtbSensorEndpointId = noopResolve;
  htbController.sensorHtbService.lsgApiService.adjustPlayerPoints = jest.fn();
  chessController.sensorChessComService.lsgApiService.resolveChessComSensorEndpointId = noopResolve;
  chessController.sensorChessComService.lsgApiService.adjustPlayerPoints = jest.fn();

  const app = express();
  app.use(originGuard);
  app.use(cors(corsOptions));
  app.use(express.json());

  app.post('/users/create', (req, res) => userController.createUser(req, res));
  app.post('/users/login', (req, res) => userController.login(req, res));
  app.get('/users/all', (req, res) => userController.getAllUsers(req, res));
  app.get('/users/check', (req, res) => userController.userCheckDB(req, res));

  app.post('/users/lichess/link', (req, res) => lichessController.linkToken(req, res));
  app.post('/users/lichess/unlink', (req, res) => lichessController.unlink(req, res));
  app.get('/users/check-lichess-user', (req, res) => lichessController.checkLichessUser(req, res));
  app.get('/users/lichess/status', (req, res) => lichessController.getStatus(req, res));
  app.post('/users/lichess/transfer', (req, res) => lichessController.transferPoints(req, res));

  app.post('/users/htb/link', (req, res) => htbController.linkSession(req, res));
  app.post('/users/htb/unlink', (req, res) => htbController.unlink(req, res));
  app.get('/users/check-htb-user', (req, res) => htbController.checkHtbUser(req, res));
  app.get('/users/htb/status', (req, res) => htbController.getStatus(req, res));
  app.post('/users/htb/transfer', (req, res) => htbController.transferPoints(req, res));

  app.post('/users/chesscom/link', (req, res) => chessController.linkUsername(req, res));
  app.post('/users/chesscom/unlink', (req, res) => chessController.unlink(req, res));
  app.get('/users/check-chesscom-user', (req, res) => chessController.checkChessComUser(req, res));
  app.get('/users/chesscom/status', (req, res) => chessController.getStatus(req, res));
  app.post('/users/chesscom/transfer', (req, res) => chessController.transferPoints(req, res));

  return {
    app,
    userController,
    lichessController,
    htbController,
    chessController,
  };
}

export function sampleUser(overrides = {}) {
  return {
    id_players: '42',
    name: 'Ana Tester',
    email: 'ana@lsg.test',
    password: 'secret',
    lsg_access_token: 'lsg-tok',
    lsg_token_expires_at: '2030-01-01T00:00:00.000Z',
    lichess_username: null,
    lichess_access_token: null,
    lichess_last_sync_at: null,
    lichess_activity_snapshot: null,
    lichess_last_status: null,
    htb_academy_session: null,
    htb_last_sync_at: null,
    htb_progress_snapshot: null,
    htb_last_status: null,
    chesscom_username: null,
    chesscom_last_sync_at: null,
    chesscom_stats_snapshot: null,
    chesscom_last_status: null,
    ...overrides,
  };
}
