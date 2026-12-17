/**
 * Cifrado de secretos en reposo (tokens y cookies de sesión).
 *
 * Dos modos:
 * - Electron (app empaquetada): safeStorage. En Windows usa DPAPI, así que la clave
 *   queda ligada al usuario de Windows y no está en el código ni en el .env.
 *   Prefijo "enc:v1:".
 * - Desarrollo (npm run server, Node sin Electron): clave local AES-256-GCM en
 *   .dev-secret-key (ignorado por git). Solo para desarrollo, no para distribuir.
 *   Prefijo "enc:dev:".
 *
 * Los valores sin prefijo son texto plano heredado y se migran al arrancar
 * (ver UserRepository).
 */
import crypto from 'crypto';
import fs from 'fs';
import { fileURLToPath } from 'url';

const ELECTRON_PREFIX = 'enc:v1:';
const DEV_PREFIX = 'enc:dev:';
const DEFAULT_DEV_KEY_PATH = fileURLToPath(new URL('../../.dev-secret-key', import.meta.url));

let electronStorage = null;
let devKey = null;

/** Lo llama el proceso principal de Electron antes de cargar el backend. */
export function setSecretStorage(safeStorageImpl) {
  electronStorage = safeStorageImpl;
}

export function isVaultReady() {
  if (electronStorage) return electronStorage.isEncryptionAvailable();
  return true;
}

export function isEncrypted(value) {
  return typeof value === 'string' && (value.startsWith(ELECTRON_PREFIX) || value.startsWith(DEV_PREFIX));
}

function getDevKey() {
  if (!devKey) {
    const keyPath = process.env.SECRET_VAULT_DEV_KEY_FILE || DEFAULT_DEV_KEY_PATH;
    if (!fs.existsSync(keyPath)) {
      fs.writeFileSync(keyPath, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    }
    devKey = Buffer.from(fs.readFileSync(keyPath, 'utf8').trim(), 'base64');
  }
  return devKey;
}

export function encryptSecret(value) {
  if (value === null || value === undefined || value === '') return null;
  if (isEncrypted(value)) return value;
  const text = String(value);

  if (electronStorage) {
    if (!electronStorage.isEncryptionAvailable()) {
      throw new Error('El cifrado del sistema operativo no está disponible.');
    }
    return ELECTRON_PREFIX + electronStorage.encryptString(text).toString('base64');
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getDevKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return DEV_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

/**
 * Devuelve el texto plano. Si el valor no se puede descifrar (por ejemplo, la base
 * se copió a otro usuario de Windows), devuelve null: el usuario debe volver a vincular.
 */
export function decryptSecret(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!isEncrypted(value)) return value;

  try {
    if (value.startsWith(ELECTRON_PREFIX)) {
      if (!electronStorage || !electronStorage.isEncryptionAvailable()) {
        throw new Error('Cifrado de Electron no disponible.');
      }
      return electronStorage.decryptString(Buffer.from(value.slice(ELECTRON_PREFIX.length), 'base64'));
    }

    if (electronStorage) {
      throw new Error('Valor cifrado en modo desarrollo; no se puede leer desde Electron.');
    }
    const data = Buffer.from(value.slice(DEV_PREFIX.length), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getDevKey(), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  } catch (error) {
    console.warn('[SecretVault] No se pudo descifrar un secreto:', error.message);
    return null;
  }
}
