import { create } from 'zustand';
import type { VaultEntry, VaultMeta, ImportResult } from '../types';
import {
  api,
  setToken,
  ensureRuntimePepper,
  setFamilyCode as persistFamilyCode,
  ApiError,
  type ApiEntryRow,
  type ApiUser,
  type UnlockResult,
} from '../api/client';
import {
  DEFAULT_KDF_PARAMS,
  randomBytes,
  toBase64,
  fromBase64,
  deriveMasterKey,
  createKeyCheck,
  getPepper,
  hkdfDerive,
  encryptString,
  decryptString,
} from '../shared/crypto';
import { parseImportFile } from '../core/importers';

/**
 * loading   → consultando al servidor
 * code      → hace falta el código familiar para ver la lista de cuentas
 * bootstrap → no hay ninguna cuenta todavía (crear la primera, admin)
 * picker    → elegir cuenta de la familia
 * locked    → cuenta elegida, falta la contraseña
 * unlocked  → dentro del vault de esa cuenta
 */
export type VaultStatus = 'loading' | 'code' | 'bootstrap' | 'picker' | 'locked' | 'unlocked';

type State = {
  status: VaultStatus;
  users: ApiUser[];
  selectedUser: ApiUser | null;
  me: ApiUser | null;
  meta: VaultMeta | null;
  entries: VaultEntry[];
  /** Nombres de carpeta creados por el usuario (persistidos cifrados en el vault). */
  folders: string[];
  error: string | null;
  busy: boolean;
  busyMessage: string | null;
  lastActivity: number;

  init: () => Promise<void>;
  /** Guarda el código familiar en el navegador y vuelve a cargar la lista. */
  verifyFamilyCode: (code: string) => Promise<void>;
  refreshUsers: () => Promise<void>;
  selectUser: (user: ApiUser) => void;
  backToPicker: () => void;
  unlock: (password: string) => Promise<void>;
  bootstrapAdmin: (username: string, displayName: string, password: string) => Promise<void>;
  createAccount: (params: {
    username: string;
    displayName?: string;
    password: string;
    isAdmin?: boolean;
  }) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;
  renameAccount: (id: string, patch: { username?: string; display_name?: string; avatar?: string }) => Promise<void>;
  lock: () => void;
  refreshEntries: () => Promise<void>;
  saveEntry: (entry: VaultEntry) => Promise<void>;
  removeEntry: (id: string) => Promise<void>;
  addFolder: (name: string) => Promise<void>;
  removeFolder: (name: string) => Promise<void>;
  importFile: (file: File) => Promise<ImportResult>;
  changeMasterPassword: (current: string, next: string) => Promise<void>;
  exportEncryptedBackup: () => Promise<string>;
  exportPlainCSV: () => Promise<string>;
  touchActivity: () => void;
  wipeAll: () => Promise<void>;
};

function sortEntries(entries: VaultEntry[]): VaultEntry[] {
  return [...entries].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

function newId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `id_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function makeEmptyEntry(partial: Partial<VaultEntry> = {}): VaultEntry {
  const ts = new Date().toISOString();
  return {
    id: newId(),
    title: '',
    username: '',
    password: '',
    url: '',
    notes: '',
    folder: 'General',
    tags: [],
    favorite: false,
    createdAt: ts,
    updatedAt: ts,
    ...partial,
  };
}

// Clave de cifrado en memoria mientras está desbloqueado. Nunca viaja al servidor.
let encKey: Uint8Array | null = null;

function requireKey(): Uint8Array {
  if (!encKey) throw new Error('Vault bloqueado');
  return encKey;
}

async function deriveEncKey(password: string, saltB64: string, kdfParamsJson: string): Promise<Uint8Array> {
  const salt = fromBase64(saltB64);
  const params = { ...DEFAULT_KDF_PARAMS, ...JSON.parse(kdfParamsJson) };
  const master = await deriveMasterKey(password, salt, params, getPepper());
  try {
    return await hkdfDerive(master, 'backupsilo:v1:enc', salt);
  } finally {
    master.fill(0);
  }
}

/**
 * Deriva SOLO la clave maestra (32 bytes) desde la contraseña.
 * Es lo que viaja al servidor en el desbloqueo en dos fases: la contraseña
 * nunca sale del navegador.
 */
async function deriveMaster(password: string, saltB64: string, kdfParamsJson: string): Promise<Uint8Array> {
  const salt = fromBase64(saltB64);
  const params = { ...DEFAULT_KDF_PARAMS, ...JSON.parse(kdfParamsJson) };
  return await deriveMasterKey(password, salt, params, getPepper());
}

async function decryptRows(rows: ApiEntryRow[]): Promise<VaultEntry[]> {
  const key = requireKey();
  const out: VaultEntry[] = [];
  for (const row of rows) {
    try {
      out.push(JSON.parse(await decryptString(row.payload, key)) as VaultEntry);
    } catch (err) {
      console.error('Failed to decrypt entry', row.id, err);
    }
  }
  return out;
}

// ---------- Lista de carpetas (cifrada dentro del vault) ----------

function sortNames(names: string[]): string[] {
  return Array.from(new Set(names.map((n) => n.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

async function encryptFoldersWith(names: string[], key: Uint8Array): Promise<string> {
  return await encryptString(JSON.stringify(sortNames(names)), key);
}

async function decryptFoldersWith(blob: string, key: Uint8Array): Promise<string[]> {
  if (!blob) return [];
  try {
    const parsed: unknown = JSON.parse(await decryptString(blob, key));
    if (!Array.isArray(parsed)) return [];
    return sortNames(parsed.filter((n): n is string => typeof n === 'string'));
  } catch (err) {
    console.error('Failed to decrypt folders', err);
    return [];
  }
}

/** Genera sal + params + key-check para una contraseña (usado al crear cuentas). */
async function buildVaultCredentials(password: string) {
  await ensureRuntimePepper();
  const salt = randomBytes(16);
  const saltB64 = toBase64(salt);
  const params = { ...DEFAULT_KDF_PARAMS };
  const key = await deriveEncKey(password, saltB64, JSON.stringify(params));
  const enc_key_check = await createKeyCheck(key);
  key.fill(0);
  return {
    kdf_salt: saltB64,
    kdf_params: JSON.stringify(params),
    enc_key_check,
  };
}

export const useVaultStore = create<State>((set, get) => ({
  status: 'loading',
  users: [],
  selectedUser: null,
  me: null,
  meta: null,
  entries: [],
  folders: [],
  error: null,
  busy: false,
  busyMessage: null,
  lastActivity: Date.now(),

  init: async () => {
    set({ status: 'loading', error: null });
    try {
      await ensureRuntimePepper();
      const { users, bootstrap } = await api.listUsers();
      if (bootstrap || users.length === 0) {
        set({ users: [], selectedUser: null, me: null, status: 'bootstrap' });
        return;
      }
      set({ users, status: 'picker', selectedUser: null, me: null, error: null });
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 403 && e.data?.need_family_code) {
        // Falta el código familiar: se pide antes de mostrar los nombres.
        set({ status: 'code', users: [], error: null });
        return;
      }
      console.error(e);
      set({
        error: e?.message || 'No se pudo contactar con el servidor',
        status: 'picker',
        users: [],
      });
    }
  },

  verifyFamilyCode: async (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) throw new Error('Escribe el código familiar.');
    set({ busy: true, error: null });
    try {
      await ensureRuntimePepper();
      persistFamilyCode(trimmed); // se guarda antes de pedir (se envía como header)
      const { users, bootstrap } = await api.listUsers();
      if (bootstrap || users.length === 0) {
        set({ users: [], status: 'bootstrap', busy: false });
        return;
      }
      set({ users, status: 'picker', busy: false, error: null });
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 403) {
        set({ busy: false, error: 'El código familiar no es correcto.' });
        throw new Error('El código familiar no es correcto.');
      }
      set({ busy: false, error: e?.message || 'No se pudo verificar el código' });
      throw e;
    }
  },

  refreshUsers: async () => {
    const { users } = await api.listUsers();
    set({ users });
  },

  selectUser: (user) => {
    set({ selectedUser: user, status: 'locked', error: null });
  },

  backToPicker: () => {
    api.lock().catch(() => {});
    if (encKey) encKey.fill(0);
    encKey = null;
    setToken(null);
    set({
      status: get().users.length > 0 ? 'picker' : 'bootstrap',
      selectedUser: null,
      me: null,
      meta: null,
      entries: [],
      folders: [],
      error: null,
    });
  },

  unlock: async (password: string) => {
    const user = get().selectedUser;
    if (!user) throw new Error('Elige una cuenta primero.');
    set({ busy: true, busyMessage: 'Desbloqueando vault...', error: null });
    try {
      await ensureRuntimePepper();

      // Fase 1: el servidor manda los parámetros KDF (o ficticios si la
      // cuenta no existe, para no descubrir nombres).
      const params = await api.getUnlockParams(user.username);

      // Se deriva la clave maestra LOCALMENTE (Argon2id + pepper).
      const master = await deriveMaster(password, params.kdf_salt, params.kdf_params);

      let res: UnlockResult;
      try {
        // Fase 2: viaja solo la clave derivada, NUNCA la contraseña.
        res = await api.unlock(user.username, toBase64(master));
      } finally {
        master.fill(0);
      }
      setToken(res.token);

      // Clave de cifrado en memoria (HKDF desde la maestra, mismo proceso
      // que el servidor hizo para validar el key-check).
      const key = await deriveEncKey(password, res.kdf_salt, res.kdf_params);
      encKey = key;

      const meta: VaultMeta = {
        id: 1,
        kdf_salt: res.kdf_salt,
        kdf_params: res.kdf_params,
        enc_key_check: '',
        version: 1,
        created_at: res.created_at ?? new Date().toISOString(),
      };

      const { entries: rows } = await api.listEntries();
      const entries = await decryptRows(rows);

      let folders: string[] = [];
      try {
        folders = await decryptFoldersWith((await api.getFolders()).folders_enc, key);
      } catch (err) {
        console.warn('No se pudo leer la lista de carpetas:', err);
      }

      set({
        meta,
        status: 'unlocked',
        me: res.user,
        entries: sortEntries(entries),
        folders,
        busy: false,
        busyMessage: null,
        error: null,
        lastActivity: Date.now(),
      });
    } catch (e: any) {
      setToken(null);
      encKey = null;
      set({ busy: false, busyMessage: null, error: e?.message || 'No se pudo desbloquear' });
      throw e;
    }
  },

  /** Primera cuenta (solo cuando no existe ninguna): queda como admin. */
  bootstrapAdmin: async (username: string, displayName: string, password: string) => {
    set({ busy: true, busyMessage: 'Creando tu cuenta admin...', error: null });
    try {
      const creds = await buildVaultCredentials(password);
      const name = (displayName || username).trim().slice(0, 60);
      // El alta devuelve la lista completa: así no hace falta el código
      // familiar en el primer arranque (aún no hay nada que ocultar).
      const created = await api.createUser({ username, display_name: name, ...creds, is_admin: true });
      const users = created.users?.length ? created.users : (await api.listUsers()).users;
      set({ users, error: null });
      set({ selectedUser: users.find((u) => u.username === username) || null, status: 'locked' });
      await get().unlock(password);
    } catch (e: any) {
      set({ busy: false, busyMessage: null, error: e?.message || 'No se pudo crear la cuenta' });
      throw e;
    }
  },

  /** El admin crea cuentas para la familia (con contraseña temporal). */
  createAccount: async (params) => {
    set({ busy: true, busyMessage: 'Creando cuenta...', error: null });
    try {
      const creds = await buildVaultCredentials(params.password);
      await api.createUser({
        username: params.username,
        display_name: params.displayName || params.username,
        ...creds,
        is_admin: !!params.isAdmin,
      });
      await get().refreshUsers();
      set({ busy: false, busyMessage: null });
    } catch (e: any) {
      set({ busy: false, busyMessage: null, error: e?.message || 'No se pudo crear la cuenta' });
      throw e;
    }
  },

  deleteAccount: async (id: string) => {
    await api.deleteUser(id);
    await get().refreshUsers();
  },

  renameAccount: async (id, patch) => {
    await api.updateUser(id, patch);
    const { users } = await api.listUsers();
    const me = get().me;
    set({
      users,
      me: me && me.id === id ? users.find((u) => u.id === id) || me : me,
      selectedUser:
        get().selectedUser && get().selectedUser!.id === id
          ? users.find((u) => u.id === id) || get().selectedUser!
          : get().selectedUser,
    });
  },

  lock: () => {
    api.lock().catch(() => {});
    if (encKey) encKey.fill(0);
    encKey = null;
    setToken(null);
    set({
      status: get().selectedUser ? 'locked' : get().users.length > 0 ? 'picker' : 'bootstrap',
      entries: [],
      folders: [],
      meta: null,
      me: null,
      error: null,
    });
  },

  refreshEntries: async () => {
    if (!encKey) return;
    const { entries: rows } = await api.listEntries();
    const entries = await decryptRows(rows);
    set({ entries: sortEntries(entries) });
  },

  saveEntry: async (entry: VaultEntry) => {
    const key = requireKey();
    const next: VaultEntry = { ...entry, updatedAt: new Date().toISOString() };
    if (!next.createdAt) next.createdAt = next.updatedAt;
    const payload = await encryptString(JSON.stringify(next), key);
    const row: ApiEntryRow = {
      id: next.id,
      payload,
      created_at: next.createdAt,
      updated_at: next.updatedAt,
    };
    await api.saveEntry(row);
    const entries = get().entries.filter((e) => e.id !== next.id);
    entries.push(next);
    set({ entries: sortEntries(entries), lastActivity: Date.now() });

    // Si la entrada usa una carpeta nueva, queda registrada en el vault
    const fname = (next.folder || '').trim();
    if (fname && !get().folders.some((f) => f.toLowerCase() === fname.toLowerCase())) {
      const nextFolders = sortNames([...get().folders, fname]);
      set({ folders: nextFolders });
      api
        .setFolders(await encryptFoldersWith(nextFolders, key))
        .catch((err) => console.error('No se pudo guardar la carpeta:', err));
    }
  },

  removeEntry: async (id: string) => {
    await api.deleteEntry(id);
    set({ entries: get().entries.filter((e) => e.id !== id), lastActivity: Date.now() });
  },

  addFolder: async (name: string) => {
    const n = name.trim();
    if (!n) return;
    const current = get().folders;
    if (current.some((f) => f.toLowerCase() === n.toLowerCase())) return;
    const next = sortNames([...current, n]);
    set({ folders: next });
    try {
      await api.setFolders(await encryptFoldersWith(next, requireKey()));
    } catch (e) {
      set({ folders: current });
      throw e;
    }
  },

  removeFolder: async (name: string) => {
    const current = get().folders;
    const next = current.filter((f) => f !== name);
    if (next.length === current.length) return;
    set({ folders: next });
    try {
      await api.setFolders(await encryptFoldersWith(next, requireKey()));
    } catch (e) {
      set({ folders: current });
      throw e;
    }
  },

  importFile: async (file: File) => {
    if (!encKey) throw new Error('El vault está bloqueado.');
    set({ busy: true, busyMessage: `Importando ${file.name}...`, error: null });
    try {
      const incoming = await parseImportFile(file);
      const key = requireKey();
      const rows: ApiEntryRow[] = [];
      const existing = get().entries;
      const sig = (e: VaultEntry) => `${e.title}||${e.username}||${e.url}||${e.password}`.toLowerCase();
      const existingSigs = new Set(existing.map(sig));
      let skipped = 0;
      const toAdd: VaultEntry[] = [];
      for (const entry of incoming) {
        const s = sig(entry);
        if (existingSigs.has(s)) {
          skipped++;
          continue;
        }
        existingSigs.add(s);
        const payload = await encryptString(JSON.stringify(entry), key);
        rows.push({ id: entry.id, payload, created_at: entry.createdAt, updated_at: entry.updatedAt });
        toAdd.push(entry);
      }
      if (rows.length > 0) {
        await api.bulkUpsert(rows);
      }
      set({
        entries: sortEntries([...get().entries, ...toAdd]),
        busy: false,
        busyMessage: null,
        lastActivity: Date.now(),
      });

      // Las carpetas que traiga el import quedan registradas en el vault
      const known = get().folders;
      const extra = sortNames(toAdd.map((e) => e.folder)).filter(
        (n) => !known.some((f) => f.toLowerCase() === n.toLowerCase())
      );
      if (extra.length > 0) {
        const nextFolders = sortNames([...known, ...extra]);
        set({ folders: nextFolders });
        api
          .setFolders(await encryptFoldersWith(nextFolders, key))
          .catch((err) => console.error('No se pudieron guardar las carpetas:', err));
      }

      return { imported: toAdd.length, skipped, errors: [] };
    } catch (e: any) {
      set({ busy: false, busyMessage: null, error: e?.message || 'Error al importar' });
      throw e;
    }
  },

  changeMasterPassword: async (current: string, next: string) => {
    if (!next || next.length < 8) throw new Error('La nueva contraseña debe tener al menos 8 caracteres.');
    const meta = get().meta;
    if (!meta) throw new Error('No hay vault.');
    set({ busy: true, busyMessage: 'Re-cifrando el vault con la nueva clave...', error: null });
    try {
      await ensureRuntimePepper();
      const { entries: rows } = await api.listEntries();

      // Decrypt with old key (clave maestra derivada localmente, sin enviar la contraseña)
      const oldMaster = await deriveMaster(current, meta.kdf_salt, meta.kdf_params);
      let oldKey: Uint8Array;
      try {
        oldKey = await hkdfDerive(oldMaster, 'backupsilo:v1:enc', fromBase64(meta.kdf_salt));
      } catch (e) {
        oldMaster.fill(0);
        throw e;
      }
      const plain: VaultEntry[] = [];
      for (const row of rows) {
        plain.push(JSON.parse(await decryptString(row.payload, oldKey)) as VaultEntry);
      }
      let foldersPlain: string[] = [];
      try {
        foldersPlain = await decryptFoldersWith((await api.getFolders()).folders_enc, oldKey);
      } catch {
        /* vault sin lista de carpetas guardada */
      }
      oldKey.fill(0);

      // Derive new key
      const newSalt = randomBytes(16);
      const newSaltB64 = toBase64(newSalt);
      const newParams = { ...DEFAULT_KDF_PARAMS };
      const newKey = await deriveEncKey(next, newSaltB64, JSON.stringify(newParams));
      const newCheck = await createKeyCheck(newKey);

      const reencrypted: ApiEntryRow[] = [];
      for (const entry of plain) {
        const payload = await encryptString(JSON.stringify(entry), newKey);
        reencrypted.push({
          id: entry.id,
          payload,
          created_at: entry.createdAt,
          updated_at: entry.updatedAt,
        });
      }

      const foldersEncNew = await encryptFoldersWith(foldersPlain, newKey);

      try {
        await api.changePassword({
          // Clave maestra derivada: la contraseña actual nunca viaja.
          current_master_key: toBase64(oldMaster),
          next_salt: newSaltB64,
          next_kdf_params: JSON.stringify(newParams),
          next_enc_key_check: newCheck,
          rows: reencrypted,
          folders_enc: foldersEncNew,
        });
      } finally {
        oldMaster.fill(0);
      }

      if (encKey) encKey.fill(0);
      encKey = newKey;

      const newMeta: VaultMeta = {
        ...meta,
        kdf_salt: newSaltB64,
        kdf_params: JSON.stringify(newParams),
        enc_key_check: newCheck,
      };
      set({ meta: newMeta, busy: false, busyMessage: null });
    } catch (e: any) {
      set({ busy: false, busyMessage: null, error: e?.message || 'No se pudo cambiar la contraseña' });
      throw e;
    }
  },

  exportEncryptedBackup: async () => {
    const meta = get().meta || null;
    const me = get().me;
    const { entries: rows } = await api.listEntries();
    return JSON.stringify(
      {
        format: 'backupsilo-encrypted-v2',
        exportedAt: new Date().toISOString(),
        account: me ? { username: me.username, display_name: me.display_name } : null,
        meta,
        entries: rows,
      },
      null,
      2
    );
  },

  exportPlainCSV: async () => {
    if (!encKey) throw new Error('Desbloquea el vault para exportar en claro.');
    const entries = get().entries;
    const header = ['title', 'username', 'password', 'url', 'notes', 'folder', 'favorite', 'totp'];
    const escape = (v: string) => {
      const s = v ?? '';
      if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    const lines = [header.join(',')];
    for (const e of entries) {
      lines.push(
        [e.title, e.username, e.password, e.url, e.notes, e.folder, e.favorite ? '1' : '0', e.totp || ''].map(escape).join(',')
      );
    }
    return lines.join('\n');
  },

  touchActivity: () => set({ lastActivity: Date.now() }),

  /** Borra el contenido de MI cuenta (entradas + carpetas), conserva el acceso. */
  wipeAll: async () => {
    await api.wipe();
    set({ entries: [], folders: [], lastActivity: Date.now() });
  },
}));
