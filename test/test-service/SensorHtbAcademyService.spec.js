import { jest } from '@jest/globals';
import SensorHtbAcademyService from '../../src/Services/SensorHtbAcademyService.js';
import UserRepository from '../../src/Repositories/UserRepository.js';
import UserModel from '../../src/Models/UserModel.js';

jest.mock('../../src/Repositories/UserRepository.js');
jest.mock('../../src/Repositories/SensorPointRepository.js');

describe('SensorHtbAcademyService - Pruebas unitarias', () => {
  let service;

  beforeEach(() => {
    jest.spyOn(SensorHtbAcademyService.prototype, 'startPollingLoop').mockImplementation(() => {});
    service = new SensorHtbAcademyService();
    service.httpClient.get = jest.fn();
    service.lsgApiService.resolveHtbSensorEndpointId = jest.fn().mockResolvedValue(null);
    service.lsgApiService.adjustPlayerPoints = jest.fn();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('parseModulesResponse', () => {
    test('acepta arreglo raíz y formas anidadas', () => {
      expect(service.parseModulesResponse([{ id: 1 }])).toEqual([{ id: 1 }]);
      expect(service.parseModulesResponse({ data: [{ id: 2 }] })).toEqual([{ id: 2 }]);
      expect(service.parseModulesResponse({ modules: [{ id: 3 }] })).toEqual([{ id: 3 }]);
      expect(service.parseModulesResponse({ data: { data: [{ id: 4 }] } })).toEqual([{ id: 4 }]);
    });

    test('rechaza HTML de login (sesión inválida)', () => {
      expect(() => service.parseModulesResponse('<html>login</html>')).toThrow(
        'Sesión HTB inválida'
      );
    });

    test('retorna null ante forma desconocida', () => {
      expect(service.parseModulesResponse({ foo: 1 })).toBeNull();
    });
  });

  describe('computeDelta', () => {
    test('no otorga puntos si el progreso no cambió', () => {
      const prev = { modules: { '10': { progress: 40, completed: false, name: 'Mod A' } } };
      const current = [{ id: '10', name: 'Mod A', progress: 40, completed: false }];
      const { total, moduleDeltas } = service.computeDelta(prev, current);
      expect(total).toBe(0);
      expect(moduleDeltas).toHaveLength(0);
    });

    test('calcula puntos por avance parcial (2 pts por %)', () => {
      const prev = { modules: { '10': { progress: 20, completed: false, name: 'Mod A' } } };
      const current = [{ id: '10', name: 'Mod A', progress: 45, completed: false }];
      const { total, moduleDeltas } = service.computeDelta(prev, current);
      // (45-20)*2 = 50
      expect(total).toBe(50);
      expect(moduleDeltas[0].progressGain).toBe(25);
      expect(moduleDeltas[0].bonusPoints).toBe(0);
    });

    test('al completar un módulo suma avance restante + bonus 30', () => {
      const prev = { modules: { '10': { progress: 70, completed: false, name: 'Mod A' } } };
      const current = [{ id: '10', name: 'Mod A', progress: 100, completed: true }];
      const { total, moduleDeltas } = service.computeDelta(prev, current);
      // progressGain = 30 → 60 pts + 30 bonus = 90
      expect(moduleDeltas[0].completedNow).toBe(true);
      expect(moduleDeltas[0].progressPoints).toBe(60);
      expect(moduleDeltas[0].bonusPoints).toBe(30);
      expect(total).toBe(90);
    });

    test('ignora un módulo ya completado previamente', () => {
      const prev = { modules: { '10': { progress: 100, completed: true, name: 'Mod A' } } };
      const current = [{ id: '10', name: 'Mod A', progress: 100, completed: true }];
      const { total } = service.computeDelta(prev, current);
      expect(total).toBe(0);
    });
  });

  describe('validateAndLinkSession / unlinkAccount', () => {
    test('validateAndLinkSession: exige usuario LSG local', async () => {
      jest.spyOn(service, 'fetchModules').mockResolvedValue([]);
      UserRepository.getUsers = jest.fn().mockResolvedValue([]);

      await expect(service.validateAndLinkSession('cookie=abc')).rejects.toThrow(
        'No hay usuario LSG registrado'
      );
    });

    test('validateAndLinkSession: guarda línea base sin puntuar progreso previo', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      jest.spyOn(service, 'fetchModules').mockResolvedValue([
        { id: '10', name: 'Mod A', progress: 55, completed: false },
      ]);
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
      UserRepository.updateUser = jest.fn().mockResolvedValue();

      const result = await service.validateAndLinkSession('htb_academy_session=xyz');

      expect(result.baselineSaved).toBe(true);
      expect(user.htb_academy_session).toBe('htb_academy_session=xyz');
      const status = JSON.parse(user.htb_last_status);
      expect(status.lastCyclePoints).toBe(0);
      expect(status.baselineSavedAt).toBeTruthy();
    });

    test('unlinkAccount: limpia sesión y snapshots HTB', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      user.htb_academy_session = 'cookie';
      user.htb_progress_snapshot = '{}';
      user.htb_last_status = '{}';
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);
      UserRepository.updateUser = jest.fn().mockResolvedValue();

      await service.unlinkAccount();

      expect(user.htb_academy_session).toBeNull();
      expect(user.htb_progress_snapshot).toBeNull();
      expect(user.htb_last_status).toBeNull();
    });
  });

  describe('transferAccumulatedPoints', () => {
    test('falla sin puntos acumulados', async () => {
      const user = new UserModel('1', 'Ana', 'a@t.com', 'x', 'tok', '2030-01-01T00:00:00.000Z');
      user.htb_last_status = JSON.stringify({ accumulatedPoints: 0 });
      UserRepository.getUsers = jest.fn().mockResolvedValue([user]);

      await expect(service.transferAccumulatedPoints()).rejects.toThrow(
        'No hay puntos acumulados'
      );
    });
  });
});
