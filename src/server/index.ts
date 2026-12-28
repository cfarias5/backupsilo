import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import {
  listUsers,
  countUsers,
  getUser,
  getUserByUsername,
  createUser,
  updateUserRow,
  deleteUser,
  migrateLegacyVault,
  hasLegacyVault,
  getMeta,
  createMeta,
  updateMeta,
  setFoldersEnc,
  listEntryRows,
  upsertEntryRow,
  deleteEntryRow,
  bulkUpsertEntries,
  replaceAllEntries,
  wipeUserData,
  type UserRow,
} from './db.js';
import {
  DEFAULT_KDF_PARAMS,
  hkdfDerive,
  verifyKeyCheck,
  fromBase64,
  getPepper,
  type KdfParams,
} from '../shared/crypto.js';
import type { VaultMetaRow } from './db.js';

const app = express();
const PORT = Number(process.env.PORT || 7071);
const PEPPER = getPepper();

// ---------- IP real detrás de Cloudflare / reverse proxy ----------
// TRUST_PROXY=0 lo desactiva (si el puerto quedara expuesto directo a internet
// sería más seguro NO confiar en los headers, porque se podrían falsificar).
const TRUST_PROXY = (process.env.TRUST_PROXY ?? '1') !== '0';
app.set('trust proxy', TRUST_PROXY);

function clientIp(req: Request): string {
  if (TRUST_PROXY) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf.trim()) return cf.trim();
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  }
  return req.ip || 'desconocido';
}

// ---------- Cabeceras de seguridad ----------
app.disable('x-powered-by');
const CSP = [
  "default-src 'self'",
  // 'wasm-unsafe-eval': Argon2id (hash-wasm) necesita instanciar WebAssembly
  // para derivar la clave en el navegador. No habilita JS eval normal.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: https://icons.duckduckgo.com",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', CSP);
  // Fuerza HTTPS en los navegadores que ya visitaron el sitio por TLS
  // (en http:// lo ignoran; el cambio real lo hace Cloudflare con
  // "Always Use HTTPS", esto evita regresiones después).
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// ---------- Límites de body ----------
// Los bodies grandes solo se aceptan donde hace falta (importación/re-cifrado);
// el resto va acotado para que un desconocido no pueda mandar megas sin auth.
const bigJson = express.json({ limit: '25mb' });
app.use('/api/entries', bigJson);
app.use('/api/vault/change-password', bigJson);
app.use(express.json({ limit: '200kb' }));

// Migración del vault único antiguo → primera cuenta (admin)
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
try {
  migrateLegacyVault(ADMIN_USERNAME);
} catch (err) {
  console.error('[backupsilo] error en migración de vault único:', err);
}

// Sesiones en memoria: token -> cuenta
type Session = { userId: string; createdAt: number };
const sessions = new Map<string, Session>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function pruneSessions() {
  const now = Date.now();
  for (const [t, s] of sessions) {
    if (now - s.createdAt > SESSION_TTL_MS) sessions.delete(t);
  }
}

type AuthedRequest = Request & { userId?: string; user?: UserRow };

function requireAuth(req: Request, res: Response, next: NextFunction) {
  pruneSessions();
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = token ? sessions.get(token) : undefined;
  if (!session) {
    res.status(401).json({ error: 'No autenticado' });
    return;
  }
  const user = getUser(session.userId);
  if (!user) {
    res.status(401).json({ error: 'Cuenta no encontrada' });
    return;
  }
  (req as AuthedRequest).userId = user.id;
  (req as AuthedRequest).user = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = (req as AuthedRequest).user;
  if (!user || user.is_admin !== 1) {
    res.status(403).json({ error: 'Solo el administrador puede gestionar cuentas.' });
    return;
  }
  next();
}

function authed(req: Request): AuthedRequest {
  const r = req as AuthedRequest;
  if (!r.userId) throw new Error('No autenticado');
  return r;
}

// Rate-limit (en memoria) para endpoints sensibles.
// `key` puede ser un string fijo o una función que lo calcule por petición
// (p. ej. por IP), para que un equipo no dispare el límite de los demás.
const attempts = new Map<string, { count: number; resetAt: number }>();
function rateLimit(key: string | ((req: Request) => string), max = 20, windowMs = 5 * 60 * 1000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const k = typeof key === 'function' ? key(req) : key;
    let entry = attempts.get(k);
    if (!entry || entry.resetAt < now) {
      entry = { count: 0, resetAt: now + windowMs };
      attempts.set(k, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.status(429).json({ error: 'Demasiados intentos. Intenta más tarde.' });
      return;
    }
    next();
  };
}

function parseParams(raw: string): KdfParams {
  try {
    const p = JSON.parse(raw) as KdfParams;
    return { ...DEFAULT_KDF_PARAMS, ...p };
  } catch {
    return { ...DEFAULT_KDF_PARAMS };
  }
}

/**
 * Verifica la clave maestra DERIVADA que manda el cliente: la contraseña
 * nunca viaja por la red. Se reconstruye la clave de cifrado con HKDF y se
 * comprueba contra el key-check guardado (AES-GCM + comparación a tiempo fijo).
 */
async function verifyMasterKey(masterKeyB64: string, meta: VaultMetaRow): Promise<boolean> {
  try {
    const master = fromBase64(masterKeyB64);
    if (master.length !== 32) return false;
    const encKey = await hkdfDerive(master, 'backupsilo:v1:enc', fromBase64(meta.kdf_salt));
    try {
      return await verifyKeyCheck(encKey, meta.enc_key_check);
    } finally {
      encKey.fill(0);
    }
  } catch {
    return false;
  }
}

function publicUser(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    avatar: u.avatar || '',
    is_admin: u.is_admin === 1,
    created_at: u.created_at,
    ready: !!getMeta(u.id),
  };
}

const USERNAME_RE = /^[a-z0-9._-]{2,24}$/i;

// ---------- Límites de filas de entradas ----------
// Cada payload es un bloque cifrado; se acota el tamaño por fila y la
// cantidad de filas para que un token válido no pueda inundar la BD.
const MAX_ENTRY_ROW_BYTES = 400_000; // ~400 KB por fila
const MAX_ENTRY_ROWS = 50_000;

function cleanEntryRows(rows: any): { ok: true; rows: any[] } | { ok: false; error: string } {
  if (!Array.isArray(rows)) return { ok: true, rows: [] };
  if (rows.length > MAX_ENTRY_ROWS) {
    return { ok: false, error: `Demasiadas entradas (máximo ${MAX_ENTRY_ROWS}).` };
  }
  const out: any[] = [];
  for (const r of rows) {
    if (!r || !r.id || !r.payload) continue;
    const payload = String(r.payload);
    if (payload.length > MAX_ENTRY_ROW_BYTES) {
      return { ok: false, error: 'Una entrada es demasiado grande (máximo 400 KB).' };
    }
    out.push({
      id: String(r.id),
      payload,
      created_at: String(r.created_at || new Date().toISOString()),
      updated_at: String(r.updated_at || new Date().toISOString()),
    });
  }
  return { ok: true, rows: out };
}

// ---------- Código familiar ----------
// Protege la lista de cuentas (/api/users): sin el código no se ven los
// nombres. Se define en stack.env (FAMILY_CODE). Si no está definido, la
// lista queda como antes (pública).
const FAMILY_CODE = (process.env.FAMILY_CODE || '').trim();
if (!FAMILY_CODE) {
  console.warn(
    '[backupsilo] FAMILY_CODE no definido: la lista de cuentas (nombres) queda visible sin código.'
  );
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function familyCodeOk(req: Request): boolean {
  if (!FAMILY_CODE) return true;
  const given = String(req.headers['x-family-code'] || '');
  if (!given) return false;
  try {
    // Se comparan hashes (longitud fija) en vez del valor en claro.
    return timingSafeEqual(Buffer.from(sha256Hex(given)), Buffer.from(sha256Hex(FAMILY_CODE)));
  } catch {
    return false;
  }
}

// --- API ---

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'backupsilo', version: '2.0.0' });
});

// Público: el cliente usa el mismo pepper que el servidor para derivar claves.
app.get('/api/config', (_req, res) => {
  res.json({ pepper: PEPPER, name: 'backupsilo', version: '2.0.0' });
});

// Cuentas de la familia (para elegir quién entra). Exige el código familiar
// salvo que la petición venga con sesión válida (ya eres de la familia).
// El primer arranque (0 cuentas) no lo necesita: no hay nada que ocultar.
app.get('/api/users', (req, res) => {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
  const authedSession = !!(bearer && sessions.get(bearer));
  if (countUsers() > 0 && !authedSession && !familyCodeOk(req)) {
    res.status(403).json({
      error: 'Se requiere el código familiar para ver las cuentas.',
      need_family_code: true,
    });
    return;
  }
  res.json({ users: listUsers().map(publicUser), bootstrap: countUsers() === 0 });
});

// Crear cuenta: solo el admin (o el primer usuario, si aún no hay ninguno).
app.post('/api/users', rateLimit((req) => `create-user:${clientIp(req)}`, 15), async (req, res) => {
  try {
    const isBootstrap = countUsers() === 0;
    if (isBootstrap && hasLegacyVault()) {
      // Nunca dejar crear una cuenta vacía encima de datos existentes.
      res.status(500).json({
        error:
          'Hay un vault existente que no se pudo migrar. Revisa los permisos del volumen data/ y reinicia el servidor.',
      });
      return;
    }
    if (!isBootstrap) {
      // exige token de admin
      pruneSessions();
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      const session = token ? sessions.get(token) : undefined;
      const admin = session ? getUser(session.userId) : null;
      if (!admin || admin.is_admin !== 1) {
        res.status(403).json({ error: 'Solo el administrador puede crear cuentas.' });
        return;
      }
    }

    const { username, display_name, kdf_salt, kdf_params, enc_key_check, is_admin } = req.body ?? {};
    const name = String(username || '').trim().toLowerCase();
    if (!USERNAME_RE.test(name)) {
      res.status(400).json({
        error: 'Usuario inválido: usa 2-24 caracteres (letras, números, punto, guion o guion bajo).',
      });
      return;
    }
    if (!kdf_salt || !kdf_params || !enc_key_check) {
      res.status(400).json({ error: 'Faltan kdf_salt, kdf_params o enc_key_check.' });
      return;
    }
    if (getUserByUsername(name)) {
      res.status(409).json({ error: 'Ese usuario ya existe.' });
      return;
    }

    const user = createUser({
      username: name,
      displayName: typeof display_name === 'string' ? display_name : name,
      isAdmin: isBootstrap || (!!is_admin && !isBootstrap),
    });
    createMeta(user.id, {
      saltB64: String(kdf_salt),
      kdfParams: JSON.stringify(parseParams(String(kdf_params))),
      keyCheck: String(enc_key_check),
    });
    // Se devuelve la lista junto al alta para que el primer arranque (que
    // todavía no tiene código familiar) pueda entrar directo.
    res.json({ ok: true, user: publicUser(getUser(user.id)!), users: listUsers().map(publicUser) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al crear la cuenta' });
  }
});

// Renombrar / editar cuenta. Cualquiera puede cambiar SU nombre visible;
// el usuario (login) solo lo cambia el admin.
app.patch('/api/users/:id', requireAuth, (req, res) => {
  try {
    const me = authed(req).user!;
    const target = getUser(String(req.params.id));
    if (!target) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }
    const isSelf = target.id === me.id;
    const isAdmin = me.is_admin === 1;
    if (!isSelf && !isAdmin) {
      res.status(403).json({ error: 'Solo puedes editar tu propia cuenta.' });
      return;
    }

    const patch: { username?: string; displayName?: string; avatar?: string } = {};
    if (req.body?.username !== undefined) {
      if (!isAdmin) {
        res.status(403).json({ error: 'Solo el administrador puede cambiar el usuario de acceso.' });
        return;
      }
      const name = String(req.body.username).trim().toLowerCase();
      if (!USERNAME_RE.test(name)) {
        res.status(400).json({ error: 'Usuario inválido.' });
        return;
      }
      const taken = getUserByUsername(name);
      if (taken && taken.id !== target.id) {
        res.status(409).json({ error: 'Ese usuario ya existe.' });
        return;
      }
      patch.username = name;
    }
    if (req.body?.display_name !== undefined) {
      const dn = String(req.body.display_name).trim();
      if (dn.length > 60) {
        res.status(400).json({ error: 'El nombre es demasiado largo (máx. 60).' });
        return;
      }
      patch.displayName = dn;
    }
    if (req.body?.avatar !== undefined) {
      const av = String(req.body.avatar);
      // Se acepta '' (quitar foto) o un data URL pequeño de imagen.
      if (av && (!av.startsWith('data:image/') || av.length > 300_000)) {
        res.status(400).json({ error: 'La imagen no es válida o es demasiado grande.' });
        return;
      }
      patch.avatar = av;
    }
    if (patch.username === undefined && patch.displayName === undefined && patch.avatar === undefined) {
      res.status(400).json({ error: 'Nada que actualizar.' });
      return;
    }
    updateUserRow(target.id, patch);
    res.json({ ok: true, user: publicUser(getUser(target.id)!) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al actualizar la cuenta' });
  }
});

// Borrar cuenta + su base de datos (admin, no a sí mismo)
app.delete('/api/users/:id', requireAuth, requireAdmin, (req, res) => {
  try {
    const id = String(req.params.id);
    const me = authed(req);
    if (id === me.userId) {
      res.status(400).json({ error: 'No puedes borrar tu propia cuenta.' });
      return;
    }
    const target = getUser(id);
    if (!target) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }
    deleteUser(id);
    for (const [t, s] of sessions) {
      if (s.userId === id) sessions.delete(t);
    }
    res.json({ ok: true, deleted: target.username });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al borrar la cuenta' });
  }
});

app.get('/api/vault', (_req, res) => {
  const n = countUsers();
  res.json({ exists: n > 0, user_count: n, version: 2 });
});

// ---------- Bloqueo por intentos fallidos (fuerza bruta) ----------
// Cuenta fallos consecutivos por IP + usuario. Al llegar al límite se bloquea
// el acceso a ESA combinación durante un tiempo (aunque la contraseña sea la
// correcta). Un desbloqueo exitoso lo reinicia.
const MAX_FAILED_ATTEMPTS = Math.max(1, Number(process.env.UNLOCK_MAX_ATTEMPTS || 5));
// Por defecto 5 minutos de bloqueo; UNLOCK_LOCK_SECONDS sirve para afinar (o tests).
const LOCK_SECONDS = Number(process.env.UNLOCK_LOCK_SECONDS);
const LOCK_MS =
  LOCK_SECONDS > 0
    ? LOCK_SECONDS * 1000
    : Math.max(1, Number(process.env.UNLOCK_LOCK_MINUTES || 5)) * 60 * 1000;
const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();

function attemptKey(req: Request, username: string): string {
  return `${clientIp(req)}|${username.trim().toLowerCase()}`;
}

function lockedResponse(res: Response, lockedUntil: number) {
  const secs = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000));
  const mins = Math.ceil(secs / 60);
  res.status(429).json({
    error:
      secs > 90
        ? `Demasiados intentos fallidos. Acceso bloqueado durante ${mins} minutos.`
        : `Demasiados intentos fallidos. Acceso bloqueado durante ${secs} segundos.`,
    locked_for_seconds: secs,
  });
}

function registerFailure(req: Request, username: string): number {
  const key = attemptKey(req, username);
  const entry = failedAttempts.get(key) || { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= MAX_FAILED_ATTEMPTS) entry.lockedUntil = Date.now() + LOCK_MS;
  failedAttempts.set(key, entry);
  return MAX_FAILED_ATTEMPTS - entry.count;
}

// Desbloquear en DOS fases para que LA CONTRASEÑA NUNCA salga del navegador:
//  1) sin master_key → devuelve salt + params KDF (o ficticios si el usuario
//     no existe, así no se descubren cuentas);
//  2) el cliente deriva la clave maestra (Argon2id + pepper) y la envía;
//     el servidor solo la comprueba con el key-check (HKDF + AES, barato:
//     el costo de Argon2id lo paga el cliente, no el servidor).
app.post('/api/vault/unlock', rateLimit((req) => `unlock:${clientIp(req)}`, 60), async (req, res) => {
  try {
    const { username, master_key } = req.body ?? {};
    if (typeof username !== 'string' || !username) {
      res.status(400).json({ error: 'Usuario requerido.' });
      return;
    }

    // ¿Está bloqueado este IP + usuario?
    const key = attemptKey(req, username);
    const current = failedAttempts.get(key);
    if (current) {
      if (current.lockedUntil > Date.now()) {
        lockedResponse(res, current.lockedUntil);
        return;
      }
      if (current.lockedUntil > 0) {
        // El bloqueo venció: se limpia y vuelve a contar desde cero.
        failedAttempts.delete(key);
      }
    }

    const user = getUserByUsername(username.trim());
    const meta = user ? getMeta(user.id) : null;

    // Fase 1: pedir parámetros para derivar la clave en el cliente.
    if (master_key === undefined || master_key === null || master_key === '') {
      if (user && meta) {
        res.json({ need: 'master_key', kdf_salt: meta.kdf_salt, kdf_params: meta.kdf_params });
      } else {
        // Mismas apariencia para un usuario inexistente (anti-enumeración).
        res.json({
          need: 'master_key',
          kdf_salt: randomBytes(16).toString('base64'),
          kdf_params: JSON.stringify(DEFAULT_KDF_PARAMS),
        });
      }
      return;
    }

    const failAttempt = () => {
      const left = registerFailure(req, username);
      if (left <= 0) {
        lockedResponse(res, failedAttempts.get(key)!.lockedUntil);
        return;
      }
      res.status(401).json({
        error: `Usuario o contraseña incorrectos. ${left} intento${left === 1 ? '' : 's'} antes del bloqueo.`,
      });
    };

    if (typeof master_key !== 'string' || !user || !meta) {
      failAttempt();
      return;
    }

    const ok = await verifyMasterKey(master_key, meta);
    if (!ok) {
      failAttempt();
      return;
    }

    // Éxito: se olvidan los fallos anteriores.
    failedAttempts.delete(key);

    const token = randomBytes(32).toString('hex');
    sessions.set(token, { userId: user.id, createdAt: Date.now() });
    res.json({
      ok: true,
      token,
      kdf_salt: meta.kdf_salt,
      kdf_params: meta.kdf_params,
      created_at: meta.created_at,
      user: publicUser(user),
    });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al desbloquear' });
  }
});

app.post('/api/vault/lock', requireAuth, (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  sessions.delete(token);
  res.json({ ok: true });
});

// Meta de la cuenta autenticada
app.get('/api/vault/meta', requireAuth, (req, res) => {
  const meta = getMeta(authed(req).userId!);
  if (!meta) {
    res.json({ exists: false, kdf_salt: '', kdf_params: '', created_at: null });
    return;
  }
  res.json({
    exists: true,
    kdf_salt: meta.kdf_salt,
    kdf_params: meta.kdf_params,
    created_at: meta.created_at,
  });
});

// Lista de carpetas: el cliente la cifra, el servidor solo guarda el blob.
app.get('/api/vault/folders', requireAuth, (req, res) => {
  const meta = getMeta(authed(req).userId!);
  res.json({ folders_enc: meta?.folders_enc || '' });
});

app.post('/api/vault/folders', requireAuth, (req, res) => {
  try {
    const { folders_enc } = req.body ?? {};
    if (typeof folders_enc !== 'string') {
      res.status(400).json({ error: 'folders_enc requerido (string).' });
      return;
    }
    if (folders_enc.length > 64_000) {
      res.status(400).json({ error: 'Lista de carpetas demasiado grande.' });
      return;
    }
    setFoldersEnc(authed(req).userId!, folders_enc);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al guardar carpetas' });
  }
});

app.get('/api/entries', requireAuth, (req, res) => {
  res.json({ entries: listEntryRows(authed(req).userId!) });
});

app.post('/api/entries', requireAuth, (req, res) => {
  try {
    const { id, payload, created_at, updated_at } = req.body ?? {};
    if (!id || !payload) {
      res.status(400).json({ error: 'id y payload requeridos' });
      return;
    }
    if (String(payload).length > MAX_ENTRY_ROW_BYTES) {
      res.status(400).json({ error: 'La entrada es demasiado grande (máximo 400 KB).' });
      return;
    }
    upsertEntryRow(authed(req).userId!, {
      id: String(id),
      payload: String(payload),
      created_at: String(created_at || new Date().toISOString()),
      updated_at: String(updated_at || new Date().toISOString()),
    });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al guardar' });
  }
});

app.post('/api/entries/bulk', requireAuth, (req, res) => {
  try {
    const checked = cleanEntryRows(req.body?.rows);
    if (!checked.ok) {
      res.status(400).json({ error: checked.error });
      return;
    }
    bulkUpsertEntries(authed(req).userId!, checked.rows);
    res.json({ ok: true, count: checked.rows.length });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error en importación' });
  }
});

app.post('/api/entries/replace-all', requireAuth, (req, res) => {
  try {
    const checked = cleanEntryRows(req.body?.rows);
    if (!checked.ok) {
      res.status(400).json({ error: checked.error });
      return;
    }
    replaceAllEntries(authed(req).userId!, checked.rows);
    res.json({ ok: true, count: checked.rows.length });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al reemplazar entradas' });
  }
});

app.delete('/api/entries/:id', requireAuth, (req, res) => {
  try {
    deleteEntryRow(authed(req).userId!, String(req.params.id));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al eliminar' });
  }
});

app.post(
  '/api/vault/change-password',
  requireAuth,
  rateLimit((req) => `change:${clientIp(req)}`, 10),
  async (req, res) => {
  try {
    const userId = authed(req).userId!;
    const { current_master_key, next_salt, next_kdf_params, next_enc_key_check, rows, folders_enc } =
      req.body ?? {};
    if (!current_master_key || !next_salt || !next_kdf_params || !next_enc_key_check) {
      res.status(400).json({ error: 'Faltan datos para cambiar la contraseña.' });
      return;
    }
    const meta = getMeta(userId);
    if (!meta) {
      res.status(409).json({ error: 'Esta cuenta todavía no tiene contraseña maestra.' });
      return;
    }
    // La contraseña actual NUNCA viaja: se comprueba la clave derivada.
    const ok = await verifyMasterKey(String(current_master_key), meta);
    if (!ok) {
      res.status(401).json({ error: 'La contraseña actual es incorrecta.' });
      return;
    }
    if (Array.isArray(rows)) {
      const checked = cleanEntryRows(rows);
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      replaceAllEntries(userId, checked.rows);
    }
    updateMeta(userId, {
      saltB64: String(next_salt),
      kdfParams: JSON.stringify(parseParams(String(next_kdf_params))),
      keyCheck: String(next_enc_key_check),
      ...(typeof folders_enc === 'string' ? { foldersEnc: folders_enc } : {}),
    });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al cambiar contraseña' });
  }
  }
);

// Borra el CONTENIDO de la cuenta (entradas + carpetas), conserva el acceso.
app.post('/api/vault/wipe', requireAuth, (req, res) => {
  try {
    wipeUserData(authed(req).userId!);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Error al borrar' });
  }
});

// Static client (production)
const clientDist = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  // Errores de body-parser (413 payload too large, 400 JSON inválido, etc.)
  const status = Number(err?.status || err?.statusCode) || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err?.type === 'entity.too.large' ? 'Cuerpo de la petición demasiado grande.' : err?.message || 'Error interno' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[backupsilo] escuchando en http://0.0.0.0:${PORT}`);
  console.log(`[backupsilo] cuentas: ${countUsers()} · pepper: ${PEPPER ? 'configurado (stack.env)' : 'NO CONFIGURADO'}`);
});
