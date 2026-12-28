import * as XLSX from 'xlsx';
import type { VaultEntry, ImportResult } from '../types';

function uid(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `id_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function norm(s: unknown): string {
  return String(s ?? '').trim();
}

function pick(row: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    // try exact, lower, trimmed
    const found = Object.keys(row).find((rk) => rk.trim().toLowerCase() === k.toLowerCase());
    if (found && row[found] != null && String(row[found]).trim() !== '') return norm(row[found]);
  }
  return '';
}

function rowToEntry(row: Record<string, unknown>): VaultEntry | null {
  const title = pick(row, ['title', 'name', 'account', 'nombre', 'sitio', 'site name', 'entry', 'login_name']);
  const username = pick(row, ['username', 'user', 'login', 'login_username', 'login name', 'email', 'user name', 'usuario', 'correo']);
  const password = pick(row, ['password', 'pass', 'login_password', 'contraseña', 'clave', 'secret']);
  const url = pick(row, ['url', 'uri', 'login_uri', 'website', 'web site', 'site', 'login_url', 'direccion', 'link']);
  const notes = pick(row, ['notes', 'note', 'comments', 'comment', 'notas', 'extra', 'description']);
  const folder = pick(row, ['folder', 'group', 'grouping', 'carpeta', 'type', 'folder_name', 'category']);
  const totp = pick(row, ['totp', 'otp', 'login_totp', '2fa', 'mfa']);
  const favRaw = pick(row, ['favorite', 'fav', 'favourite', 'starred']);
  const favorite = ['1', 'true', 'yes', 'si', 'sí'].includes(favRaw.toLowerCase());

  // Skip completely empty rows
  if (!title && !username && !password && !url && !notes) return null;

  const ts = nowIso();
  return {
    id: uid(),
    title: title || url || username || 'Sin título',
    username,
    password,
    url,
    notes,
    folder: folder || 'Importados',
    tags: [],
    favorite,
    totp: totp || undefined,
    createdAt: ts,
    updatedAt: ts,
  };
}

function parseCSV(text: string): Record<string, unknown>[] {
  // Simple CSV parser that handles quotes and commas/newlines inside quotes.
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = '';
  let inQuotes = false;
  // Strip BOM
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        cur.push(field);
        field = '';
      } else if (ch === '\n') {
        cur.push(field);
        field = '';
        if (cur.some((c) => c.trim() !== '')) rows.push(cur);
        cur = [];
      } else if (ch === '\r') {
        // ignore, handle on \n
      } else {
        field += ch;
      }
    }
  }
  // last field
  if (field.length > 0 || cur.length > 0) {
    cur.push(field);
    if (cur.some((c) => c.trim() !== '')) rows.push(cur);
  }
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  const out: Record<string, unknown>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    out.push(obj);
  }
  return out;
}

export function parseCSVText(text: string): VaultEntry[] {
  const rows = parseCSV(text);
  return rows.map(rowToEntry).filter((x): x is VaultEntry => x !== null);
}

export function parseJSONText(text: string): VaultEntry[] {
  const data = JSON.parse(text);
  // Bitwarden JSON export: { items: [...] }
  let items: unknown[] = [];
  if (Array.isArray(data)) items = data;
  else if (data && Array.isArray(data.items)) items = data.items;
  else if (data && Array.isArray(data.entries)) items = data.entries;
  else if (data && Array.isArray(data.passwords)) items = data.passwords;
  else throw new Error('Formato JSON no reconocido. Se esperaba un array o {items: []}.');

  const out: VaultEntry[] = [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const obj = it as Record<string, unknown>;
    // Bitwarden JSON shape
    if (obj.login && typeof obj.login === 'object') {
      const login = obj.login as Record<string, unknown>;
      const uris = Array.isArray(login.uris) ? (login.uris as any[]) : [];
      const firstUri = uris[0]?.uri || '';
      const entry: VaultEntry = {
        id: uid(),
        title: norm(obj.name) || norm(firstUri) || 'Sin título',
        username: norm(login.username),
        password: norm(login.password),
        url: norm(firstUri),
        notes: norm(obj.notes),
        folder: norm((obj as any).folderName) || 'Importados',
        tags: [],
        favorite: !!obj.favorite,
        totp: norm(login.totp) || undefined,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      if (entry.title || entry.username || entry.password || entry.url) out.push(entry);
      continue;
    }
    // Generic shape
    const e = rowToEntry(obj);
    if (e) out.push(e);
  }
  return out;
}

export async function parseExcelFile(file: File): Promise<VaultEntry[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const out: VaultEntry[] = [];
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    for (const row of rows) {
      const e = rowToEntry(row);
      if (e) {
        // If sheet name looks like a folder and entry has no folder
        if ((!e.folder || e.folder === 'Importados') && wb.SheetNames.length > 1) {
          e.folder = sheetName;
        }
        out.push(e);
      }
    }
  }
  return out;
}

export async function parseImportFile(file: File): Promise<VaultEntry[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.ods')) {
    return parseExcelFile(file);
  }
  const text = await file.text();
  if (name.endsWith('.json')) {
    return parseJSONText(text);
  }
  // default: CSV (also covers .txt exports)
  return parseCSVText(text);
}

export function summarizeImport(entries: VaultEntry[]): { total: number; withPassword: number; folders: string[] } {
  const folders = Array.from(new Set(entries.map((e) => e.folder).filter(Boolean)));
  return {
    total: entries.length,
    withPassword: entries.filter((e) => e.password).length,
    folders,
  };
}
