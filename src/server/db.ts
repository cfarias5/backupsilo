import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

export type VaultMetaRow = {
  id: number;
  kdf_salt: string;
  kdf_params: string;
  enc_key_check: string;
  version: number;
  created_at: string;
  /** Lista de carpetas cifrada con la clave del vault (JSON de string[]). */
  folders_enc: string;
};

export type EntryRow = {
  id: string;
  payload: string;
  created_at: string;
  updated_at: string;
};

/** Cuenta familiar: cada una tiene su PROPIO archivo SQLite. */
export type UserRow = {
  id: string;
  username: string;
  display_name: string;
  avatar: string;
  is_admin: number;
  created_at: string;
  /** Nombre de archivo dentro de data/vaults/ */
  db_file: string;
};

const USER_DB_SCHEMA = `
  CREATE TABLE IF NOT EXISTS vault_meta (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    kdf_salt      TEXT NOT NULL,
    kdf_params    TEXT NOT NULL,
    enc_key_check TEXT NOT NULL,
    version       INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL,
    folders_enc   TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS entries (
    id          TEXT PRIMARY KEY,
    payload     TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_entries_updated_at ON entries(updated_at DESC);
`;

// ---------- Rutas (registry + una BD por cuenta) ----------

function dataRoot(): string {
  const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  const legacy = process.env.DB_PATH || path.join(dataDir, 'vault.db');
  return path.dirname(legacy);
}

export function legacyVaultPath(): string {
  const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  return process.env.DB_PATH || path.join(dataDir, 'vault.db');
}

function registryPath(): string {
  return path.join(dataRoot(), 'registry.db');
}

function vaultsDir(): string {
  return path.join(dataRoot(), 'vaults');
}

// ---------- Registry de cuentas ----------

let registry: Database.Database | null = null;

function getRegistry(): Database.Database {
  if (registry) return registry;
  fs.mkdirSync(dataRoot(), { recursive: true });
  registry = new Database(registryPath());
  registry.pragma('journal_mode = WAL');
  registry.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id           TEXT PRIMARY KEY,
      username     TEXT NOT NULL COLLATE NOCASE UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      avatar       TEXT NOT NULL DEFAULT '',
      is_admin     INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT NOT NULL,
      db_file      TEXT NOT NULL
    );
  `);
  // Migración: registros anteriores no tenían foto de perfil.
  try {
    registry.exec(`ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''`);
  } catch {
    /* ya existe */
  }
  return registry;
}

export function listUsers(): UserRow[] {
  return getRegistry()
    .prepare('SELECT * FROM users ORDER BY is_admin DESC, username COLLATE NOCASE ASC')
    .all() as UserRow[];
}

export function countUsers(): number {
  const row = getRegistry().prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  return row.c;
}

export function getUser(id: string): UserRow | null {
  const row = getRegistry().prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  return row ?? null;
}

export function getUserByUsername(username: string): UserRow | null {
  const row = getRegistry()
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(username) as UserRow | undefined;
  return row ?? null;
}

export function createUser(params: {
  username: string;
  displayName?: string;
  isAdmin: boolean;
}): UserRow {
  const reg = getRegistry();
  const id = randomUUID();
  const dbFile = `${id}.db`;
  const now = new Date().toISOString();
  reg
    .prepare(
      `INSERT INTO users (id, username, display_name, is_admin, created_at, db_file)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      params.username,
      (params.displayName || params.username).slice(0, 40),
      params.isAdmin ? 1 : 0,
      now,
      dbFile
    );
  openUserDb(id); // crea su base de datos con el esquema
  return getUser(id)!;
}

export function updateUserRow(
  id: string,
  patch: { username?: string; displayName?: string; avatar?: string }
): void {
  const reg = getRegistry();
  if (patch.username !== undefined) {
    reg.prepare('UPDATE users SET username = ? WHERE id = ?').run(patch.username, id);
  }
  if (patch.displayName !== undefined) {
    reg.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(patch.displayName.slice(0, 60), id);
  }
  if (patch.avatar !== undefined) {
    // Data URL pequeña (PNG/JPEG redimensionado en cliente). Límite defensivo.
    const v = String(patch.avatar);
    reg.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(v.length > 300_000 ? '' : v, id);
  }
}

/** Borra la cuenta y su archivo SQLite. */
export function deleteUser(id: string): void {
  const user = getUser(id);
  if (!user) return;
  closeUserDb(id);
  const file = path.join(vaultsDir(), user.db_file);
  for (const f of [file, `${file}-wal`, `${file}-shm`]) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch (err) {
      console.error('[backupsilo] no se pudo borrar', f, err);
    }
  }
  getRegistry().prepare('DELETE FROM users WHERE id = ?').run(id);
}

/** ¿Queda un vault de la versión anterior (una sola base) sin migrar? */
export function hasLegacyVault(): boolean {
  try {
    return fs.existsSync(legacyVaultPath());
  } catch {
    return false;
  }
}

/**
 * Migra el vault antiguo (vault.db único) a la primera cuenta (admin).
 * Se ejecuta una sola vez al arrancar. Se COPIA el archivo original (nunca se
 * escribe sobre él) para no depender de permisos sobre el volumen.
 */
export function migrateLegacyVault(adminUsername: string): UserRow | null {
  const reg = getRegistry();
  if (countUsers() > 0) return null;
  const legacy = legacyVaultPath();
  if (!fs.existsSync(legacy)) return null;

  fs.mkdirSync(vaultsDir(), { recursive: true });
  const id = randomUUID();
  const dbFile = `${id}.db`;
  const target = path.join(vaultsDir(), dbFile);

  fs.copyFileSync(legacy, target);
  if (fs.existsSync(`${legacy}-wal`)) {
    try {
      fs.copyFileSync(`${legacy}-wal`, `${target}-wal`);
    } catch (err) {
      console.error('[backupsilo] no se pudo copiar el WAL legado:', err);
    }
  }

  // Migración de esquema + checkpoint sobre la COPIA
  const db = new Database(target);
  try {
    const cols = db.prepare('PRAGMA table_info(vault_meta)').all() as { name: string }[];
    if (cols.length > 0 && !cols.some((c) => c.name === 'folders_enc')) {
      db.exec(`ALTER TABLE vault_meta ADD COLUMN folders_enc TEXT NOT NULL DEFAULT ''`);
    }
    db.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
  for (const ext of ['-wal', '-shm']) {
    try {
      if (fs.existsSync(target + ext)) fs.unlinkSync(target + ext);
    } catch {
      /* noop */
    }
  }

  reg
    .prepare(
      `INSERT INTO users (id, username, display_name, is_admin, created_at, db_file)
       VALUES (?, ?, ?, 1, ?, ?)`
    )
    .run(id, adminUsername, adminUsername, new Date().toISOString(), dbFile);

  // Eliminar el archivo original (si no se puede, no pasa nada: ya está copiado)
  for (const f of [legacy, `${legacy}-wal`, `${legacy}-shm`]) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch (err) {
      console.warn('[backupsilo] no se pudo eliminar el vault legado:', f, err);
    }
  }

  console.log(`[backupsilo] vault único migrado → cuenta admin "${adminUsername}" (${dbFile})`);
  return getUser(id);
}

// ---------- Base de datos de cada cuenta ----------

const userHandles = new Map<string, Database.Database>();

function openUserDb(userId: string): Database.Database {
  const cached = userHandles.get(userId);
  if (cached) return cached;
  const user = getUser(userId);
  if (!user) throw new Error('Cuenta no encontrada');
  fs.mkdirSync(vaultsDir(), { recursive: true });
  const file = path.join(vaultsDir(), user.db_file);
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(USER_DB_SCHEMA);

  // Migración: carpetas (columna agregada en versiones anteriores)
  const cols = db.prepare('PRAGMA table_info(vault_meta)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'folders_enc')) {
    db.exec(`ALTER TABLE vault_meta ADD COLUMN folders_enc TEXT NOT NULL DEFAULT ''`);
  }

  userHandles.set(userId, db);
  return db;
}

function closeUserDb(userId: string): void {
  const db = userHandles.get(userId);
  if (db) {
    try {
      db.close();
    } catch {
      /* noop */
    }
    userHandles.delete(userId);
  }
}

// ---------- Meta de la cuenta ----------

export function getMeta(userId: string): VaultMetaRow | null {
  const row = openUserDb(userId)
    .prepare('SELECT * FROM vault_meta WHERE id = 1')
    .get() as VaultMetaRow | undefined;
  return row ?? null;
}

export function createMeta(
  userId: string,
  params: { saltB64: string; kdfParams: string; keyCheck: string; foldersEnc?: string }
): void {
  const now = new Date().toISOString();
  openUserDb(userId)
    .prepare(
      `INSERT INTO vault_meta (id, kdf_salt, kdf_params, enc_key_check, version, created_at, folders_enc)
       VALUES (1, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kdf_salt=excluded.kdf_salt,
         kdf_params=excluded.kdf_params,
         enc_key_check=excluded.enc_key_check,
         folders_enc=excluded.folders_enc`
    )
    .run(params.saltB64, params.kdfParams, params.keyCheck, now, params.foldersEnc ?? '');
}

export function updateMeta(
  userId: string,
  params: {
    saltB64: string;
    kdfParams: string;
    keyCheck: string;
    /** Si se provee, se re-cifra la lista de carpetas con la nueva clave. */
    foldersEnc?: string;
  }
): void {
  const db = openUserDb(userId);
  if (params.foldersEnc !== undefined) {
    db.prepare(
      'UPDATE vault_meta SET kdf_salt=?, kdf_params=?, enc_key_check=?, folders_enc=? WHERE id=1'
    ).run(params.saltB64, params.kdfParams, params.keyCheck, params.foldersEnc);
    return;
  }
  db.prepare('UPDATE vault_meta SET kdf_salt=?, kdf_params=?, enc_key_check=? WHERE id=1').run(
    params.saltB64,
    params.kdfParams,
    params.keyCheck
  );
}

/** Guarda la lista de carpetas (ya cifrada por el cliente). */
export function setFoldersEnc(userId: string, foldersEnc: string): void {
  openUserDb(userId).prepare('UPDATE vault_meta SET folders_enc=? WHERE id=1').run(foldersEnc);
}

// ---------- Entradas de la cuenta ----------

export function listEntryRows(userId: string): EntryRow[] {
  return openUserDb(userId)
    .prepare('SELECT id, payload, created_at, updated_at FROM entries ORDER BY updated_at DESC')
    .all() as EntryRow[];
}

export function getEntryRow(userId: string, id: string): EntryRow | null {
  const row = openUserDb(userId)
    .prepare('SELECT id, payload, created_at, updated_at FROM entries WHERE id = ?')
    .get(id) as EntryRow | undefined;
  return row ?? null;
}

export function upsertEntryRow(userId: string, row: EntryRow): void {
  openUserDb(userId)
    .prepare(
      `INSERT INTO entries (id, payload, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`
    )
    .run(row.id, row.payload, row.created_at, row.updated_at);
}

export function deleteEntryRow(userId: string, id: string): void {
  openUserDb(userId).prepare('DELETE FROM entries WHERE id = ?').run(id);
}

export function bulkUpsertEntries(userId: string, rows: EntryRow[]): void {
  const db = openUserDb(userId);
  const stmt = db.prepare(
    `INSERT INTO entries (id, payload, created_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`
  );
  const tx = db.transaction((items: EntryRow[]) => {
    for (const r of items) stmt.run(r.id, r.payload, r.created_at, r.updated_at);
  });
  tx(rows);
}

export function replaceAllEntries(userId: string, rows: EntryRow[]): void {
  const db = openUserDb(userId);
  const stmt = db.prepare(
    'INSERT INTO entries (id, payload, created_at, updated_at) VALUES (?, ?, ?, ?)'
  );
  const tx = db.transaction((items: EntryRow[]) => {
    db.prepare('DELETE FROM entries').run();
    for (const r of items) stmt.run(r.id, r.payload, r.created_at, r.updated_at);
  });
  tx(rows);
}

/**
 * Borra el contenido de la cuenta (entradas + carpetas) pero conserva
 * su usuario y contraseña maestra. El admin puede borrar la cuenta completa.
 */
export function wipeUserData(userId: string): void {
  const db = openUserDb(userId);
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM entries').run();
    db.prepare(`UPDATE vault_meta SET folders_enc = '' WHERE id = 1`).run();
  });
  tx();
}

export function closeDB(): void {
  for (const id of Array.from(userHandles.keys())) closeUserDb(id);
  if (registry) {
    try {
      registry.close();
    } catch {
      /* noop */
    }
    registry = null;
  }
}
