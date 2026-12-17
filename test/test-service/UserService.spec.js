import { jest } from '@jest/globals';
import UserService from '../../src/Services/UserService.js';
import UserRepository from '../../src/Repositories/UserRepository.js';
import UserModel from '../../src/Models/UserModel.js';

jest.mock('../../src/Repositories/UserRepository.js');

describe('UserService - Pruebas unitarias (LSG)', () => {
  let userService;

  beforeEach(() => {
    userService = new UserService(UserRepository);
    userService.lsgAuthService.login = jest.fn();
    jest.clearAllMocks();
  });

  test('createUser: crea sesión LSG y retorna 1 cuando las credenciales son válidas', async () => {
    userService.lsgAuthService.login.mockResolvedValue({
      access_token: 'tok-abc',
      expires_at: '2030-01-01T00:00:00.000Z',
      player: { id_players: 42, name: 'Ana', email: 'ana@lsg.test' },
    });
    UserRepository.findUserById = jest.fn().mockResolvedValue(null);
    UserRepository.createUser = jest.fn().mockResolvedValue();

    const result = await userService.createUser('ana@lsg.test', 'secret');

    expect(userService.lsgAuthService.login).toHaveBeenCalledWith('ana@lsg.test', 'secret');
    expect(UserRepository.createUser).toHaveBeenCalledWith(expect.any(UserModel));
    expect(result).toBe(1);
  });

  test('createUser: retorna 0 cuando LSG no autentica (usuario inexistente / credenciales inválidas)', async () => {
    userService.lsgAuthService.login.mockRejectedValue(new Error('Unauthorized'));

    const result = await userService.createUser('noexiste@lsg.test', 'bad');

    expect(result).toBe(0);
    expect(UserRepository.createUser).not.toHaveBeenCalled();
  });

  test('loginUser: actualiza tokens si el jugador ya existe en SQLite', async () => {
    const existing = new UserModel('42', 'Ana', 'ana@lsg.test', 'old', 'old-tok', '2020-01-01T00:00:00.000Z');
    userService.lsgAuthService.login.mockResolvedValue({
      access_token: 'new-tok',
      expires_in_seconds: 3600,
      player: { id_players: 42, name: 'Ana Actualizada', email: 'ana@lsg.test' },
    });
    UserRepository.findUserById = jest.fn().mockResolvedValue(existing);
    UserRepository.updateUser = jest.fn().mockResolvedValue();

    const result = await userService.loginUser('ana@lsg.test', 'secret');

    expect(UserRepository.updateUser).toHaveBeenCalled();
    expect(result.lsg_access_token).toBe('new-tok');
    expect(result.name).toBe('Ana Actualizada');
  });

  test('loginUser: retorna null si la respuesta LSG no trae id_players', async () => {
    userService.lsgAuthService.login.mockResolvedValue({
      access_token: 'tok',
      player: {},
    });

    const result = await userService.loginUser('ana@lsg.test', 'secret');
    expect(result).toBeNull();
  });

  test('getAllUsers: obtiene usuarios del repositorio', async () => {
    const mockUsers = [{ id_players: '1', name: 'Ana' }];
    UserRepository.getUsers = jest.fn().mockResolvedValue(mockUsers);

    await expect(userService.getAllUsers()).resolves.toEqual(mockUsers);
  });

  test('getAllUsers: lanza error amigable si falla la BD', async () => {
    UserRepository.getUsers = jest.fn().mockRejectedValue(new Error('DB Error'));

    await expect(userService.getAllUsers()).rejects.toThrow('No se pudieron obtener los usuarios.');
  });
});
