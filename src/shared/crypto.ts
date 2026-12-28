import { argon2id } from 'hash-wasm';

export type KdfParams = {
  memorySize: number;
  iterations: number;
  parallelism: number;
  hashLength: number;
  algo: 'argon2id';
  version: number;
};

export const DEFAULT_KDF_PARAMS: KdfParams = {
  memorySize: 65536,
  iterations: 3,
  parallelism: 4,
  hashLength: 32,
  algo: 'argon2id',
  version: 1,
};

export function randomBytes(length: number): Uint8Array {
  const b = new Uint8Array(length);
  crypto.getRandomValues(b);
  return b;
}

export function toBase64(bytes: Uint8Array): string {
  if (typeof btoa !== 'undefined') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function fromBase64(b64: string): Uint8Array {
  if (typeof atob !== 'undefined') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export function utf8Encode(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

export function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function wipe(bytes: Uint8Array | null | undefined): void {
  if (bytes) bytes.fill(0);
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function deriveMasterKey(
  password: string,
  salt: Uint8Array,
  params: KdfParams = DEFAULT_KDF_PARAMS,
  pepper = ''
): Promise<Uint8Array> {
  const input = pepper ? `${password}\x00${pepper}` : password;
  const hashHex = await argon2id({
    password: input,
    salt,
    parallelism: params.parallelism,
    iterations: params.iterations,
    memorySize: params.memorySize,
    hashLength: params.hashLength,
    outputType: 'hex',
  });
  const out = new Uint8Array(hashHex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hashHex.substr(i * 2, 2), 16);
  }
  return out;
}

let runtimePepper: string | null = null;

/**
 * El cliente guarda aquí el pepper servido por /api/config para que cliente y
 * servidor usen SIEMPRE el mismo valor (evita desajustes si se rebuilda sin
 * variables de entorno).
 */
export function setRuntimePepper(p: string): void {
  runtimePepper = p;
}

export function getPepper(): string {
  // Servidor (Node): variable de entorno (stack.env via env_file)
  if (typeof process !== 'undefined' && process.env && process.env.VITE_VAULT_PEPPER !== undefined) {
    return process.env.VITE_VAULT_PEPPER || '';
  }
  // Navegador: valor servido por el API (preferido)
  if (runtimePepper !== null) return runtimePepper;
  // Fallback: valor embebido en el build (solo compatibilidad/dev)
  const meta = (import.meta as any)?.env;
  if (meta && meta.VITE_VAULT_PEPPER) return meta.VITE_VAULT_PEPPER;
  return '';
}

// --- AES-GCM / HKDF (shared between browser and Node) ---

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', toArrayBuffer(raw), { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function hkdfDerive(
  masterKey: Uint8Array,
  info: string,
  salt: Uint8Array
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(masterKey),
    'HKDF',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(utf8Encode(info)),
    },
    keyMaterial,
    256
  );
  return new Uint8Array(bits);
}

export type EncryptedPayload = { iv: string; ct: string; v: 1 };

export async function aesEncrypt(plaintext: Uint8Array, key: Uint8Array): Promise<EncryptedPayload> {
  const iv = randomBytes(12);
  const cryptoKey = await importAesKey(key);
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    toArrayBuffer(plaintext)
  );
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ctBuf)), v: 1 };
}

export async function aesDecrypt(payload: EncryptedPayload, key: Uint8Array): Promise<Uint8Array> {
  if (payload.v !== 1) throw new Error('Unsupported payload version');
  const iv = fromBase64(payload.iv);
  const ct = fromBase64(payload.ct);
  const cryptoKey = await importAesKey(key);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    toArrayBuffer(ct)
  );
  return new Uint8Array(plainBuf);
}

export async function encryptString(plain: string, key: Uint8Array): Promise<string> {
  const payload = await aesEncrypt(utf8Encode(plain), key);
  return JSON.stringify(payload);
}

export async function decryptString(packed: string, key: Uint8Array): Promise<string> {
  const payload = JSON.parse(packed) as EncryptedPayload;
  const bytes = await aesDecrypt(payload, key);
  return utf8Decode(bytes);
}

export async function createKeyCheck(encKey: Uint8Array): Promise<string> {
  const magic = utf8Encode('backupsilo:v1:key-check');
  return encryptString(toBase64(magic), encKey);
}

export async function verifyKeyCheck(encKey: Uint8Array, check: string): Promise<boolean> {
  try {
    const decoded = await decryptString(check, encKey);
    const bytes = fromBase64(decoded);
    const expected = utf8Encode('backupsilo:v1:key-check');
    return timingSafeEqual(bytes, expected);
  } catch {
    return false;
  }
}

/**
 * Derive enc/search keys from master key (used by client session).
 */
export async function deriveKeysFromMaster(
  masterKey: Uint8Array,
  salt: Uint8Array
): Promise<{ encKey: Uint8Array; searchKey: Uint8Array }> {
  const encKey = await hkdfDerive(masterKey, 'backupsilo:v1:enc', salt);
  const searchKey = await hkdfDerive(masterKey, 'backupsilo:v1:search', salt);
  return { encKey, searchKey };
}
