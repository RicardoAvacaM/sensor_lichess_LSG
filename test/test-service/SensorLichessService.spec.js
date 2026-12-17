import { jest } from '@jest/globals';
import SensorLichessService from '../../src/Services/SensorLichessService.js';
import UserRepository from '../../src/Repositories/UserRepository.js';
import SensorPointRepository from '../../src/Repositories/SensorPointRepository.js';
import UserModel from '../../src/Models/UserModel.js';

jest.mock('../../src/Repositories/UserRepository.js');
jest.mock('../../src/Repositories/SensorPointRepository.js');

describe('SensorLichessService - Pruebas unitarias', () => {
  let service;

  beforeEach(() => {
    jest.spyOn(SensorLichessService.prototype, 'startPollingLoop').mockImplementation(() => {});
    jest.spyOn(SensorLichessService.prototype, 'tryAutoLinkFromEnv').mockImplementation(() => {});
    service = new SensorLichessService();
    service.httpClient.get = jest.fn();
    service.lsgApiService.resolveSensorEndpointId = jest.fn().mockResolvedValue(null);
    service.lsgApiService.adjustPlayerPoints = jest.fn();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('computePoints', () => {
    test('retorna 0 cuando no hay actividad nueva', () => {
      const { total, breakdown } = service.computePoints(service.emptyDelta());
      expect(total).toBe(0);
      expect(breakdown.games).toBe(0);
    });

    test('suma partidas y victorias (8 + 4 por unidad)', () => {
      const delta = service.emptyDelta();
      delta.games.blitz = { games: 2, wins: 1, eloGain: 0 };
      const { total, breakdown } = service.computePoints(delta);
      // 2*8 + 1*4 = 20
      expect(breakdown.games).toBe(16);
      expect(breakdown.wins).toBe(4);
      expect(total).toBe(20);
    });

    test('aplica tope de 30 pts al bonus de ELO por modalidad', () => {
      const delta = service.emptyDelta();
      delta.games.rapid = { games: 0, wins: 0, eloGain: 100 }; // 100*2=200 → cap 30
      const { breakdown } = service.computePoints(delta);
      expect(breakdown.elo).toBe(30);
    });

    test('calcula puzzles, practice, studies, streak y storm', () => {
      const delta = service.emptyDelta();
      delta.puzzlesWon = 2; // 20
      delta.practicePositions = 3; // 15
      delta.studiesCount = 1; // 6
      delta.streakRuns = 1; // 12
      delta.stormRuns = 1; // 15
      const { total, breakdown } = service.computePoints(delta);
      expect(breakdown.puzzles).toBe(20);
      expect(breakdown.practice).toBe(15);
      expect(breakdown.studies).toBe(6);
      expect(breakdown.puzzleStreak).toBe(12);
      expect(breakdown.storm).toBe(15);
      expect(total).toBe(68);
    });
  });

  describe('linkPersonalToken / unlinkAccount', () => {
    test('linkPersonalToken: rechaza token vacío', async () => {
      await expect(service.linkPersonalToken('   ')).rejects.toThrow('El token personal es obligatorio.');
    });

    test('linkPersonalToken: rechaza si no hay usuario LSG local', async () => {
      service.httpClient.get.mockResolvedValue({ data: { username: 'player1' } });
      UserRepository.getUsers = jest.fn().mockResolvedValue([]);

      await expect(service.linkPersonalToken('pat-token')).rejects.toThrow(
        'No hay usuario LSG registrado'
      );
    });

    test('linkPersonalToken: guarda username y limpia acumulado', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      service.httpClient.get.mockResolvedValue({ data: { username: 'lichessAna' } });
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
      UserRepository.updateUser = jest.fn().mockResolvedValue();

      const username = await service.linkPersonalToken('pat-token');

      expect(username).toBe('lichessAna');
      expect(user.lichess_username).toBe('lichessAna');
      expect(user.lichess_access_token).toBe('pat-token');
      expect(UserRepository.updateUser).toHaveBeenCalled();
    });

    test('unlinkAccount: limpia credenciales y snapshots Lichess', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      user.lichess_username = 'lichessAna';
      user.lichess_access_token = 'pat';
      user.lichess_activity_snapshot = '{}';
      user.lichess_last_status = '{}';
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
      UserRepository.updateUser = jest.fn().mockResolvedValue();

      await service.unlinkAccount();

      expect(user.lichess_username).toBeNull();
      expect(user.lichess_access_token).toBeNull();
      expect(user.lichess_activity_snapshot).toBeNull();
      expect(user.lichess_last_status).toBeNull();
    });
  });

  describe('transferAccumulatedPoints', () => {
    test('falla si no hay puntos acumulados', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      user.lichess_username = 'ana';
      user.lichess_last_status = JSON.stringify({ accumulatedPoints: 0 });
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);

      await expect(service.transferAccumulatedPoints()).rejects.toThrow(
        'No hay puntos acumulados'
      );
    });

    test('envía puntos Mental a LSG y resetea acumulado', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      user.lichess_username = 'ana';
      user.lichess_last_status = JSON.stringify({ accumulatedPoints: 40 });
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
      UserRepository.updateUser = jest.fn().mockResolvedValue();
      service.lsgApiService.adjustPlayerPoints.mockResolvedValue({ ok: true });

      const result = await service.transferAccumulatedPoints();

      expect(service.lsgApiService.adjustPlayerPoints).toHaveBeenCalledWith(
        user,
        40,
        expect.stringContaining('40 pts')
      );
      expect(result.amount).toBe(40);
    });
  });
});
