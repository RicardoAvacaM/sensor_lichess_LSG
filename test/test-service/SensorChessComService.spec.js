import { jest } from '@jest/globals';
import SensorChessComService from '../../src/Services/SensorChessComService.js';
import UserRepository from '../../src/Repositories/UserRepository.js';
import UserModel from '../../src/Models/UserModel.js';

jest.mock('../../src/Repositories/UserRepository.js');
jest.mock('../../src/Repositories/SensorPointRepository.js');

describe('SensorChessComService - Pruebas unitarias', () => {
  let service;

  beforeEach(() => {
    jest.spyOn(SensorChessComService.prototype, 'startPollingLoop').mockImplementation(() => {});
    service = new SensorChessComService();
    service.httpClient.get = jest.fn();
    service.lsgApiService.resolveChessComSensorEndpointId = jest.fn().mockResolvedValue(null);
    service.lsgApiService.adjustPlayerPoints = jest.fn();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const emptyGames = () => ({
    blitz: { games: 0, wins: 0 },
    bullet: { games: 0, wins: 0 },
    rapid: { games: 0, wins: 0 },
  });

  describe('computePoints / computeStatsDelta', () => {
    test('retorna 0 sin partidas ni extras', () => {
      const { total } = service.computePoints(emptyGames(), {
        eloGain: 0,
        tacticsGain: 0,
        puzzleRushGain: 0,
      });
      expect(total).toBe(0);
    });

    test('suma partidas y victorias (8 + 4)', () => {
      const games = emptyGames();
      games.blitz = { games: 3, wins: 2 };
      const { total, breakdown } = service.computePoints(games, {
        eloGain: 0,
        tacticsGain: 0,
        puzzleRushGain: 0,
      });
      expect(breakdown.games).toBe(24);
      expect(breakdown.wins).toBe(8);
      expect(total).toBe(32);
    });

    test('aplica topes de rating, tactics y puzzle rush', () => {
      const { breakdown } = service.computePoints(emptyGames(), {
        eloGain: 100, // 200 → cap 30
        tacticsGain: 50, // 100 → cap 30
        puzzleRushGain: 100, // 100 → cap 40
      });
      expect(breakdown.elo).toBe(30);
      expect(breakdown.tactics).toBe(30);
      expect(breakdown.puzzleRush).toBe(40);
    });

    test('computeStatsDelta solo cuenta subidas de rating', () => {
      const prev = {
        ratings: { blitz: 1200, bullet: 1100, rapid: 1300 },
        tacticsHighest: 800,
        puzzleRushBest: 20,
      };
      const current = {
        chess_blitz: { last: { rating: 1210 } },
        chess_bullet: { last: { rating: 1090 } },
        chess_rapid: { last: { rating: 1305 } },
        tactics: { highest: { rating: 820 } },
        puzzle_rush: { best: { score: 35 } },
      };

      const delta = service.computeStatsDelta(prev, current);
      expect(delta.eloGain).toBe(15); // +10 blitz +5 rapid
      expect(delta.tacticsGain).toBe(20);
      expect(delta.puzzleRushGain).toBe(15);
    });
  });

  describe('linkUsername / unlinkAccount', () => {
    test('linkUsername: rechaza username vacío', async () => {
      await expect(service.linkUsername('  ')).rejects.toThrow(
        'El username de Chess.com es obligatorio.'
      );
    });

    test('linkUsername: error 404 si el usuario no existe', async () => {
      service.httpClient.get.mockRejectedValue({ response: { status: 404 } });
      await expect(service.linkUsername('no_existe_xyz')).rejects.toThrow(
        'Usuario de Chess.com no encontrado.'
      );
    });

    test('linkUsername: exige usuario LSG local', async () => {
      service.httpClient.get.mockResolvedValue({ data: { username: 'hikaru' } });
      jest.spyOn(service, 'fetchStats').mockResolvedValue({});
      UserRepository.getUsers = jest.fn().mockResolvedValue([]);

      await expect(service.linkUsername('@Hikaru')).rejects.toThrow(
        'No hay usuario LSG registrado'
      );
    });

    test('linkUsername: guarda baseline y quita @ del username', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      service.httpClient.get.mockResolvedValue({ data: { username: 'PlayerOne' } });
      jest.spyOn(service, 'fetchStats').mockResolvedValue({
        chess_blitz: { last: { rating: 1000 } },
      });
      jest.spyOn(service, 'buildStatsSnapshot').mockReturnValue({
        ratings: { blitz: 1000, bullet: null, rapid: null },
        tacticsHighest: null,
        puzzleRushBest: null,
      });
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
      UserRepository.updateUser = jest.fn().mockResolvedValue();

      const name = await service.linkUsername('@PlayerOne');

      expect(name).toBe('PlayerOne');
      expect(user.chesscom_username).toBe('PlayerOne');
      const status = JSON.parse(user.chesscom_last_status);
      expect(status.baselineSavedAt).toBeTruthy();
      expect(status.accumulatedPoints).toBe(0);
    });

    test('unlinkAccount: limpia datos Chess.com', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      user.chesscom_username = 'PlayerOne';
      user.chesscom_stats_snapshot = '{}';
      user.chesscom_last_status = '{}';
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
      UserRepository.updateUser = jest.fn().mockResolvedValue();

      await service.unlinkAccount();

      expect(user.chesscom_username).toBeNull();
      expect(user.chesscom_stats_snapshot).toBeNull();
      expect(user.chesscom_last_status).toBeNull();
    });
  });

  describe('transferAccumulatedPoints', () => {
    test('falla sin puntos acumulados', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      user.chesscom_last_status = JSON.stringify({ accumulatedPoints: 0 });
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);

      await expect(service.transferAccumulatedPoints()).rejects.toThrow(
        'No hay puntos acumulados'
      );
    });
  });
});
