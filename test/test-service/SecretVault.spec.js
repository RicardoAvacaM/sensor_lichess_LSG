import { jest } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  setSecretStorage,
  encryptSecret,
  decryptSecret,
  isEncrypted,
  isVaultReady,
} from '../../src/Security/SecretVault.js';

/** Imita la interfaz de safeStorage de Electron sin usar DPAPI. */
const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`fake:${text}`, 'utf8'),
  decryptString: (buffer) => {
    const text = buffer.toString('utf8');
    if (!text.startsWith('fake:')) throw new Error('Datos no válidos');
    return text.slice('fake:'.length);
  },
};

const devKeyFile = path.join(os.tmpdir(), `secret-vault-test-${process.pid}.key`);

describe('SecretVault (modo Electron)', () => {
  beforeEach(() => {
    setSecretStorage(fakeSafeStorage);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('cifra y descifra un secreto (ida y vuelta)', () => {
    const encrypted = encryptSecret('lsg-token-123');

    expect(isEncrypted(encrypted)).toBe(true);
    expect(encrypted).not.toContain('lsg-token-123');
    expect(decryptSecret(encrypted)).toBe('lsg-token-123');
  });

  test('no vuelve a cifrar un valor ya cifrado', () => {
    const once = encryptSecret('pat-abc');
    expect(encryptSecret(once)).toBe(once);
  });

  test('valores vacíos se guardan como null', () => {
    expect(encryptSecret(null)).toBeNull();
    expect(encryptSecret(undefined)).toBeNull();
    expect(encryptSecret('')).toBeNull();
    expect(decryptSecret(null)).toBeNull();
  });

  test('texto plano heredado se devuelve sin cambios (se migra al arrancar)', () => {
    expect(decryptSecret('texto-plano-antiguo')).toBe('texto-plano-antiguo');
  });

  test('si el valor no se puede descifrar devuelve null en vez de romper la lectura', () => {
    const broken = 'enc:v1:' + Buffer.from('otro-usuario', 'utf8').toString('base64');
    expect(decryptSecret(broken)).toBeNull();
  });

  test('sin cifrado del sistema no guarda nada en texto plano', () => {
    setSecretStorage({ isEncryptionAvailable: () => false });
    expect(isVaultReady()).toBe(false);
    expect(() => encryptSecret('secreto')).toThrow();
  });
});

describe('SecretVault (modo desarrollo, sin Electron)', () => {
  beforeAll(() => {
    process.env.SECRET_VAULT_DEV_KEY_FILE = devKeyFile;
  });

  beforeEach(() => {
    setSecretStorage(null);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    delete process.env.SECRET_VAULT_DEV_KEY_FILE;
    if (fs.existsSync(devKeyFile)) fs.unlinkSync(devKeyFile);
  });

  test('cifra y descifra con la clave local', () => {
    expect(isVaultReady()).toBe(true);
    const encrypted = encryptSecret('htb-session-xyz');

    expect(encrypted.startsWith('enc:dev:')).toBe(true);
    expect(encrypted).not.toContain('htb-session-xyz');
    expect(decryptSecret(encrypted)).toBe('htb-session-xyz');
  });

  test('crea la clave local una sola vez', () => {
    encryptSecret('uno');
    const firstKey = fs.readFileSync(devKeyFile, 'utf8');
    encryptSecret('dos');
    expect(fs.readFileSync(devKeyFile, 'utf8')).toBe(firstKey);
  });

  test('un valor cifrado con Electron no se puede leer en modo desarrollo', () => {
    const fromElectron = 'enc:v1:' + Buffer.from('fake', 'utf8').toString('base64');
    expect(decryptSecret(fromElectron)).toBeNull();
  });
});
