// Cliente HTTP del API (el servidor guarda los blobs cifrados en SQLite).
// La contraseña maestra NUNCA sale del navegador.

import { setRuntimePepper } from '../shared/crypto';

export type ApiEntryRow = { id: string; payload: string; created_at: string; updated_at: string };

export type ApiUser = {
  id: string;
  username: string;
  display_name: string;
  avatar?: string;
  is_admin: boolean;
  created_at: string;
  ready: boolean;
};

export type UnlockResult = {
  ok: boolean;
  token: string;
  kdf_salt: string;
  kdf_params: string;
  created_at: string | null;
  user: ApiUser;
};

let token: string | null = null;

export function setToken(t: string | null) {
  token = t;
}

export function getToken() {
  return token;
}

// ---------- Código familiar ----------
// Se escribe una vez en el navegador y queda guardado (localStorage) para
// poder ver la lista de cuentas. El servidor lo exige en GET /api/users.
const FAMILY_CODE_KEY = 'backupsilo.familyCode';

export function getFamilyCode(): string | null {
  try {
    return localStorage.getItem(FAMILY_CODE_KEY);
  } catch {
    return null;
  }
}

export function setFamilyCode(code: string) {
  try {
    localStorage.setItem(FAMILY_CODE_KEY, code);
  } catch {
    /* modo privado: se usa solo en memoria de la sesión */
  }
}

export function clearFamilyCode() {
  try {
    localStorage.removeItem(FAMILY_CODE_KEY);
  } catch {
    /* ignorar */
  }
}

/** Error del API con status y payload para que la UI reaccione (403 → pedir código). */
export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, message: string, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const familyCode = getFamilyCode();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (familyCode) headers['X-Family-Code'] = familyCode;
  const res = await fetch(path, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error || `Error ${res.status}`, data);
  }
  return data as T;
}

export const api = {
  health: () => req<{ ok: boolean }>('/api/health'),

  // Público: pepper + info. El cliente lo usa para derivar claves igual que el servidor.
  getConfig: () => req<{ pepper: string; name: string; version: string }>('/api/config'),

  getStatus: () => req<{ exists: boolean; user_count: number; version: number }>('/api/vault'),

  // Cuentas de la familia (pública: sirve para elegir quién entra).
  listUsers: () => req<{ users: ApiUser[]; bootstrap: boolean }>('/api/users'),

  createUser: (payload: {
    username: string;
    display_name?: string;
    kdf_salt: string;
    kdf_params: string;
    enc_key_check: string;
    is_admin?: boolean;
  }) =>
    req<{ ok: boolean; user: ApiUser; users: ApiUser[] }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (id: string, patch: { username?: string; display_name?: string; avatar?: string }) =>
    req<{ ok: boolean; user: ApiUser }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteUser: (id: string) =>
    req<{ ok: boolean; deleted: string }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Meta de la cuenta autenticada (después del unlock).
  getMeta: () =>
    req<{ exists: boolean; kdf_salt: string; kdf_params: string; created_at: string | null }>(
      '/api/vault/meta'
    ),

  // Desbloqueo en DOS fases: la contraseña maestra nunca sale del navegador.
  // Fase 1: pedir los parámetros KDF de la cuenta (o ficticios si no existe).
  getUnlockParams: (username: string) =>
    req<{ need: string; kdf_salt: string; kdf_params: string }>('/api/vault/unlock', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),

  // Fase 2: enviar la CLAVE MAESTRA ya derivada (no la contraseña).
  unlock: (username: string, masterKeyB64: string) =>
    req<UnlockResult>('/api/vault/unlock', {
      method: 'POST',
      body: JSON.stringify({ username, master_key: masterKeyB64 }),
    }),

  lock: () => req<{ ok: boolean }>('/api/vault/lock', { method: 'POST' }),

  listEntries: () => req<{ entries: ApiEntryRow[] }>('/api/entries'),

  saveEntry: (row: ApiEntryRow) =>
    req<{ ok: boolean }>('/api/entries', { method: 'POST', body: JSON.stringify(row) }),

  bulkUpsert: (rows: ApiEntryRow[]) =>
    req<{ ok: boolean; count: number }>('/api/entries/bulk', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),

  replaceAll: (rows: ApiEntryRow[]) =>
    req<{ ok: boolean; count: number }>('/api/entries/replace-all', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),

  deleteEntry: (id: string) => req<{ ok: boolean }>(`/api/entries/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  changePassword: (payload: {
    /** Clave maestra ACTUAL derivada en el cliente (la contraseña no viaja). */
    current_master_key: string;
    next_salt: string;
    next_kdf_params: string;
    next_enc_key_check: string;
    rows: ApiEntryRow[];
    /** Lista de carpetas re-cifrada con la nueva clave (opcional). */
    folders_enc?: string;
  }) =>
    req<{ ok: boolean }>('/api/vault/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Lista de carpetas del vault (blob cifrada por el cliente).
  getFolders: () => req<{ folders_enc: string }>('/api/vault/folders'),

  setFolders: (folders_enc: string) =>
    req<{ ok: boolean }>('/api/vault/folders', {
      method: 'POST',
      body: JSON.stringify({ folders_enc }),
    }),

  wipe: () => req<{ ok: boolean }>('/api/vault/wipe', { method: 'POST' }),
};

let pepperReady: Promise<void> | null = null;

/**
 * Obtiene el pepper del servidor una vez (memoizado) antes de derivar claves.
 * Se llama al iniciar, crear y desbloquear el vault.
 */
export function ensureRuntimePepper(): Promise<void> {
  if (!pepperReady) {
    pepperReady = api
      .getConfig()
      .then((c) => setRuntimePepper(typeof c.pepper === 'string' ? c.pepper : ''))
      .catch((e) => {
        console.warn('[backupsilo] no se pudo leer /api/config:', e);
        setRuntimePepper('');
      });
  }
  return pepperReady;
}
