import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Search, Plus, Lock, Star, Folder as FolderIcon, KeyRound, Copy, Eye, EyeOff,
  Trash2, Pencil, X, Download, Upload, Globe, User, FileText, Wand2, Check,
  LogOut, AlertTriangle, Database, FileUp, Sun, Moon, ChevronRight, FolderPlus, UserPlus, Users, Clock,
  Image as ImageIcon, LayoutGrid, Table2, ShieldCheck, Info, Menu
} from 'lucide-react';
import BackupSiloIcon from '../icons/backup-silo-256.webp';
import { motion, AnimatePresence } from 'framer-motion';
import { useVaultStore, makeEmptyEntry } from '../store/vaultStore';
import { useUIStore } from '../store/uiStore';
import type { VaultEntry } from '../types';
import { generatePassword, estimateStrength, DEFAULT_GENERATOR_OPTIONS } from '../core/generator';
import type { GeneratorOptions } from '../core/generator';

type Filter = { kind: 'all' } | { kind: 'favorites' } | { kind: 'folder'; value: string };

function BuyMeACoffeeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
      <path
        d="M6.5 7h8.2a2.3 2.3 0 0 1 0 4.6h-.4l-.5 4.1A2.5 2.5 0 0 1 11.3 18H8.8a2.5 2.5 0 0 1-2.5-2.3L5.5 8.9"
        fill="#FFDD00"
        stroke="#1a1a1a"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path d="M14.8 8.2h.8a1.1 1.1 0 1 1 0 2.2h-1" stroke="#1a1a1a" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M7 5.5h7" stroke="#FFDD00" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M5.2 19h9.2" stroke="#c9a86a" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function faviconUrl(url: string): string | null {
  try {
    if (!url) return null;
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    return `https://icons.duckduckgo.com/ip3/${u.hostname}.ico`;
  } catch {
    return null;
  }
}

function domainOf(url: string): string {
  try {
    if (!url) return '';
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

function resizeImageFile(file: File, size = 96, maxChars = 120_000): Promise<string> {
  return new Promise(async (resolve, reject) => {
    try {
      if (!file.type.startsWith('image/')) {
        reject(new Error('El archivo debe ser una imagen (PNG, JPG, WebP...).'));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error('Imagen demasiado grande: máximo 5 MB.'));
        return;
      }
      // Se usa FileReader (data:) en vez de blob: por la CSP (img-src no permite blob:).
      const src = await readFileAsDataUrl(file);
      const img = new window.Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('canvas');
          const iw = img.naturalWidth || size;
          const ih = img.naturalHeight || size;
          // recorte centrado (cover) para avatar
          const scale = Math.max(size / iw, size / ih);
          const w = Math.max(1, Math.round(iw * scale));
          const h = Math.max(1, Math.round(ih * scale));
          ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
          if (dataUrl.length > maxChars) {
            reject(new Error('La imagen quedó demasiado grande. Probá con una más pequeña.'));
            return;
          }
          resolve(dataUrl);
        } catch {
          reject(new Error('No se pudo procesar la imagen.'));
        }
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      img.src = src;
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Lee una imagen elegida por el usuario y la convierte en un data-URL PNG
 * cuadrado de 96×96 (se guarda cifrado dentro de la entrada, como el resto).
 */
function resizeIconFile(file: File): Promise<string> {
  return new Promise(async (resolve, reject) => {
    try {
      if (!file.type.startsWith('image/')) {
        reject(new Error('El archivo debe ser una imagen (PNG, JPG, SVG, WebP...).'));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error('Imagen demasiado grande: máximo 5 MB.'));
        return;
      }
      const src = await readFileAsDataUrl(file);
      const img = new window.Image();
      img.onload = () => {
        try {
          const size = 96;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('canvas');
          const iw = img.naturalWidth || size;
          const ih = img.naturalHeight || size;
          const scale = Math.min(size / iw, size / ih);
          const w = Math.max(1, Math.round(iw * scale));
          const h = Math.max(1, Math.round(ih * scale));
          ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
          const dataUrl = canvas.toDataURL('image/png');
          if (dataUrl.length > 80_000) {
            reject(new Error('El icono pesa demasiado al comprimirlo. Usa una imagen más simple.'));
            return;
          }
          resolve(dataUrl);
        } catch {
          reject(new Error('No se pudo procesar la imagen.'));
        }
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      img.src = src;
    } catch (e) {
      reject(e);
    }
  });
}

function initials(title: string): string {
  const parts = title.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function colorFor(name: string): string {
  const colors = ['#8b5cf6', '#22d3ee', '#f59e0b', '#10b981', '#f43f5e', '#3b82f6', '#e879f9', '#14b8a6'];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return colors[h % colors.length];
}

async function copyToClipboard(text: string, label: string, onToast: (m: string) => void) {
  if (!text) {
    onToast(`No hay ${label.toLowerCase()} para copiar`);
    return;
  }
  await navigator.clipboard.writeText(text);
  onToast(`${label} copiado (se borrará en 15s)`);
  setTimeout(async () => {
    try {
      // Only clear if clipboard still contains our value
      const current = await navigator.clipboard.readText();
      if (current === text) await navigator.clipboard.writeText('');
    } catch {
      // ignore (permissions)
    }
  }, 15000);
}

function downloadBlob(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function VaultApp() {
  const entries = useVaultStore((s) => s.entries);
  const lock = useVaultStore((s) => s.lock);
  const saveEntry = useVaultStore((s) => s.saveEntry);
  const removeEntry = useVaultStore((s) => s.removeEntry);
  const importFile = useVaultStore((s) => s.importFile);
  const changeMasterPassword = useVaultStore((s) => s.changeMasterPassword);
  const exportEncryptedBackup = useVaultStore((s) => s.exportEncryptedBackup);
  const exportPlainCSV = useVaultStore((s) => s.exportPlainCSV);
  const wipeAll = useVaultStore((s) => s.wipeAll);
  const busy = useVaultStore((s) => s.busy);
  const busyMessage = useVaultStore((s) => s.busyMessage);

  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [query, setQuery] = useState('');
  // Vista de las entradas: tarjetas (default) o tabla tipo Excel.
  // Se recuerda en el navegador del usuario.
  const [view, setView] = useState<'cards' | 'table'>(() => {
    try {
      return localStorage.getItem('backupsilo.view') === 'table' ? 'table' : 'cards';
    } catch {
      return 'cards';
    }
  });
  function changeView(v: 'cards' | 'table') {
    setView(v);
    try {
      localStorage.setItem('backupsilo.view', v);
    } catch {
      /* modo privado */
    }
  }
  const [editing, setEditing] = useState<VaultEntry | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  type ToastKind = 'success' | 'error' | 'info';
  const [toast, setToastState] = useState<{ message: string; kind: ToastKind } | null>(null);
  function setToast(message: string, kind: ToastKind = 'success') {
    setToastState({ message, kind });
  }

  // Diálogo de confirmación bonito (reemplaza window.confirm)
  type ConfirmTone = 'danger' | 'warn' | 'info';
  type ConfirmOptions = {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: ConfirmTone;
    /** Si se pasa, el usuario debe escribir esta palabra para confirmar. */
    requireText?: string;
  };
  const [confirmState, setConfirmState] = useState<
    (ConfirmOptions & { resolve: (v: boolean) => void }) | null
  >(null);
  const [confirmInput, setConfirmInput] = useState('');
  const confirmRef = useRef<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  useEffect(() => {
    confirmRef.current = confirmState;
  }, [confirmState]);
  function askConfirm(opts: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      setConfirmInput('');
      setConfirmState({ ...opts, resolve });
    });
  }
  function closeConfirm(result: boolean) {
    const current = confirmRef.current;
    if (current) current.resolve(result);
    setConfirmState(null);
    setConfirmInput('');
  }
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);

  const customFolders = useVaultStore((s) => s.folders);
  const addFolder = useVaultStore((s) => s.addFolder);
  const removeFolder = useVaultStore((s) => s.removeFolder);
  const me = useVaultStore((s) => s.me);
  const backToPicker = useVaultStore((s) => s.backToPicker);

  // Sección desplegable de carpetas (estado recordado entre sesiones)
  const [foldersOpen, setFoldersOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('backupsilo.foldersOpen') !== 'false';
    } catch {
      return true;
    }
  });
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  // Menú lateral en móvil/tablet (hamburguesa)
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Carpeta pendiente de borrar (con confirmación si tiene entradas)
  const [folderToDelete, setFolderToDelete] = useState<{ name: string; count: number } | null>(null);
  const [deletingFolder, setDeletingFolder] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToastState(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const el = document.getElementById('vault-search') as HTMLInputElement | null;
        el?.focus();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lock();
      }
      if (e.key === 'Escape') {
        if (confirmRef.current) {
          closeConfirm(false);
          return;
        }
        setEditing(null);
        setShowImport(false);
        setShowSettings(false);
        setShowAbout(false);
        setFolderToDelete(null);
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lock]);

  const folders = useMemo(() => {
    const map = new Map<string, number>();
    // Carpetas creadas por el usuario (aunque estén vacías) primero
    for (const f of customFolders) map.set(f, 0);
    for (const e of entries) {
      const f = e.folder?.trim() || 'Sin carpeta';
      map.set(f, (map.get(f) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [entries, customFolders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter.kind === 'favorites' && !e.favorite) return false;
      if (filter.kind === 'folder') {
        const f = e.folder?.trim() || 'Sin carpeta';
        if (f !== filter.value) return false;
      }
      if (!q) return true;
      const hay = `${e.title} ${e.username} ${e.url} ${e.notes} ${e.folder} ${(e.tags || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [entries, filter, query]);

  function openNew() {
    setEditing(makeEmptyEntry({ folder: filter.kind === 'folder' ? filter.value : 'General' }));
  }

  function toggleFolders() {
    setFoldersOpen((open) => {
      const next = !open;
      try {
        localStorage.setItem('backupsilo.foldersOpen', String(next));
      } catch {
        /* noop */
      }
      return next;
    });
  }

  async function submitNewFolder() {
    const name = newFolderName.trim();
    if (!name) {
      setCreatingFolder(false);
      return;
    }
    try {
      await addFolder(name);
      setNewFolderName('');
      setCreatingFolder(false);
      setFilter({ kind: 'folder', value: name });
      setSidebarOpen(false);
      setToast(`Carpeta "${name}" creada`);
    } catch (e: any) {
      setToast(e?.message || 'No se pudo crear la carpeta');
    }
  }

  /**
   * Borra una carpeta desde el diálogo de confirmación.
   * - withEntries=true: borra la carpeta Y todas sus entradas (irreversible).
   * - withEntries=false: solo la carpeta; sus entradas pasan a "General"
   *   (o a "Sin carpeta" si la carpeta que se borra es justamente "General").
   */
  async function confirmDeleteFolder(withEntries: boolean) {
    const target = folderToDelete;
    if (!target || deletingFolder) return;
    setDeletingFolder(true);
    try {
      const inFolder = entries.filter((e) => (e.folder?.trim() || 'Sin carpeta') === target.name);
      if (withEntries) {
        for (const e of inFolder) await removeEntry(e.id);
      } else if (inFolder.length > 0) {
        const dest = target.name === 'General' ? '' : 'General';
        for (const e of inFolder) await saveEntry({ ...e, folder: dest });
      }
      await removeFolder(target.name);
      if (filter.kind === 'folder' && filter.value === target.name) setFilter({ kind: 'all' });
      setToast(
        withEntries
          ? `Carpeta "${target.name}" y ${inFolder.length} entrada${inFolder.length === 1 ? '' : 's'} eliminada${inFolder.length === 1 ? '' : 's'}`
          : inFolder.length > 0
            ? `Carpeta "${target.name}" eliminada; sus entradas quedaron en "${target.name === 'General' ? 'Sin carpeta' : 'General'}"`
            : `Carpeta "${target.name}" eliminada`
      );
    } catch (e: any) {
      setToast(e?.message || 'No se pudo eliminar la carpeta');
    } finally {
      setDeletingFolder(false);
      setFolderToDelete(null);
    }
  }

  async function handleDelete(entry: VaultEntry) {
    const ok = await askConfirm({
      title: `Eliminar "${entry.title || 'esta entrada'}"`,
      message: 'Esta contraseña se va a borrar para siempre. Esta acción no se puede deshacer.',
      confirmLabel: 'Sí, eliminar',
      cancelLabel: 'Cancelar',
      tone: 'danger',
    });
    if (!ok) return;
    await removeEntry(entry.id);
    setToast('Entrada eliminada');
    setEditing(null);
  }

  async function handleSave(entry: VaultEntry) {
    if (!entry.title.trim() && !entry.url.trim() && !entry.username.trim()) {
      setToast('Agrega al menos un título, URL o usuario');
      return;
    }
    await saveEntry(entry);
    setToast('Entrada guardada');
    setEditing(null);
  }

  // Cierra el cajón al elegir una sección (sensible en móvil/tablet)
  function pickFilter(f: Filter) {
    setFilter(f);
    setSidebarOpen(false);
  }

  return (
    <div className="h-full flex overflow-hidden">
      {/* Overlay del menú (solo móvil/tablet) */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[17rem] max-w-[85vw] shrink-0 flex-col border-r border-vault-600/30 bg-vault-900/95 shadow-2xl backdrop-blur-md transition-transform duration-200 ease-out lg:static lg:z-auto lg:w-64 lg:translate-x-0 lg:bg-vault-900/50 lg:shadow-none ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-5 border-b border-vault-600/30">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-accent/15 border border-accent/25">
              <img src={BackupSiloIcon} alt="BackupSilo" className="h-full w-full object-cover" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-100 leading-tight">BackupSilo</div>
              <div className="text-[11px] text-slate-500">Vault local cifrado</div>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="btn-icon !h-9 !w-9 lg:hidden"
              aria-label="Cerrar menú"
              title="Cerrar menú"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          <button
            onClick={() => pickFilter({ kind: 'all' })}
            className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${filter.kind === 'all' ? 'bg-accent/15 text-slate-100 border border-accent/25' : 'text-slate-400 hover:bg-vault-800 hover:text-slate-200 border border-transparent'}`}
          >
            <KeyRound className="h-4 w-4" />
            <span className="flex-1 text-left">Todas</span>
            <span className="text-xs text-slate-500">{entries.length}</span>
          </button>
          <button
            onClick={() => pickFilter({ kind: 'favorites' })}
            className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${filter.kind === 'favorites' ? 'bg-accent/15 text-slate-100 border border-accent/25' : 'text-slate-400 hover:bg-vault-800 hover:text-slate-200 border border-transparent'}`}
          >
            <Star className="h-4 w-4" />
            <span className="flex-1 text-left">Favoritas</span>
            <span className="text-xs text-slate-500">{entries.filter((e) => e.favorite).length}</span>
          </button>

          {/* Carpetas (desplegable) */}
          <button
            onClick={toggleFolders}
            aria-expanded={foldersOpen}
            className="w-full flex items-center gap-1.5 rounded-lg px-3 pt-4 pb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase transition hover:text-slate-300"
            title={foldersOpen ? 'Contraer carpetas' : 'Expandir carpetas'}
          >
            <ChevronRight
              className={`h-3 w-3 shrink-0 transition-transform duration-200 ${foldersOpen ? 'rotate-90' : ''}`}
            />
            <span className="flex-1 text-left">Carpetas</span>
            <span className="normal-case font-medium text-slate-600">{folders.length}</span>
          </button>

          {foldersOpen && (
            <div className="space-y-1">
              {folders.length === 0 && (
                <div className="px-3 py-1.5 text-xs text-slate-600">Sin carpetas aún</div>
              )}
              {folders.map(([name, count]) => (
                <div key={name} className="group relative">
                  <button
                    onClick={() => pickFilter({ kind: 'folder', value: name })}
                    className={`w-full flex items-center gap-3 rounded-xl pl-3 pr-8 py-2.5 text-sm transition ${filter.kind === 'folder' && filter.value === name ? 'bg-accent/15 text-slate-100 border border-accent/25' : 'text-slate-400 hover:bg-vault-800 hover:text-slate-200 border border-transparent'}`}
                  >
                    <FolderIcon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-left truncate">{name}</span>
                    <span className="text-xs text-slate-500">{count}</span>
                  </button>
                  {name !== 'Sin carpeta' && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setFolderToDelete({ name, count });
                      }}
                      title={count > 0 ? `Eliminar carpeta "${name}" (${count} entradas)` : 'Eliminar carpeta (vacía)'}
                      aria-label={`Eliminar carpeta ${name}`}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-600 opacity-0 transition hover:bg-vault-700 hover:text-red-500 focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}

              {/* Crear carpeta */}
              {creatingFolder ? (
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void submitNewFolder();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setNewFolderName('');
                      setCreatingFolder(false);
                    }
                  }}
                  onBlur={() => {
                    if (!newFolderName.trim()) setCreatingFolder(false);
                  }}
                  placeholder="Nombre de la carpeta"
                  maxLength={60}
                  className="input-base !py-2 pl-3 pr-2 text-sm"
                />
              ) : (
                <button
                  onClick={() => {
                    setNewFolderName('');
                    setCreatingFolder(true);
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-slate-500 hover:bg-vault-800 hover:text-slate-200 transition border border-transparent"
                >
                  <FolderPlus className="h-4 w-4" /> Nueva carpeta
                </button>
              )}
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-vault-600/30 space-y-1">
          <button onClick={() => { setSidebarOpen(false); setShowImport(true); }} className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-400 hover:bg-vault-800 hover:text-slate-200 transition">
            <Upload className="h-4 w-4" /> Importar
          </button>
          <button
            onClick={toggleTheme}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-400 hover:bg-vault-800 hover:text-slate-200 transition"
            title="Cambiar tema"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
          </button>
          <button onClick={lock} className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-amber-700 dark:text-amber-300/90 hover:bg-amber-500/10 transition">
            <Lock className="h-4 w-4" /> Bloquear vault
          </button>
          <button
            onClick={() => { setSidebarOpen(false); backToPicker(); }}
            className="mt-1 w-full flex items-center gap-3 rounded-xl border border-red-500/25 px-3 py-2.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 hover:border-red-500/45 transition"
            title="Cerrar sesión y volver a la lista de cuentas"
          >
            <LogOut className="h-4 w-4" /> Cerrar sesión
          </button>

          <button
            onClick={() => { setSidebarOpen(false); setShowAbout(true); }}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-slate-500 hover:bg-vault-800 hover:text-slate-200 transition"
            title="Acerca de BackupSilo"
          >
            <Info className="h-4 w-4" /> Acerca de
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="pl-3 pr-3 sm:pl-6 sm:pr-4 py-3 sm:py-4 border-b border-vault-600/30 bg-vault-950/40 backdrop-blur-sm flex items-center gap-2 sm:gap-4">
          {/* Hamburguesa (solo móvil/tablet) */}
          <button
            onClick={() => setSidebarOpen(true)}
            className="btn-icon shrink-0 lg:hidden"
            aria-label="Abrir menú"
            title="Abrir menú"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex-1 min-w-0 relative max-w-xl">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              id="vault-search"
              className="input-base pl-11 py-2.5"
              placeholder="Buscar por nombre, usuario, URL... (Ctrl+K)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button onClick={() => setShowImport(true)} className="btn-secondary py-2.5" title="Importar" aria-label="Importar">
              <Upload className="h-4 w-4" /> <span className="hidden sm:inline">Importar</span>
            </button>
            <button onClick={openNew} className="btn-primary py-2.5" title="Nueva entrada" aria-label="Nueva entrada">
              <Plus className="h-4 w-4" /> <span className="hidden sm:inline">Nueva entrada</span>
            </button>
            <button
              onClick={() => setShowSettings(true)}
              title="Mi perfil y configuración"
              className="flex items-center gap-2 rounded-xl border border-vault-600/50 bg-vault-800/60 py-1.5 pl-1.5 pr-3 transition hover:border-accent/40 hover:bg-vault-700/70"
            >
              {me?.avatar ? (
                <img
                  src={me.avatar}
                  alt="Foto de perfil"
                  className="h-8 w-8 shrink-0 rounded-lg object-cover border border-accent/25 bg-vault-800"
                />
              ) : (
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 border border-accent/25 text-sm font-bold text-accent-light">
                  {(me?.display_name || me?.username || '?').charAt(0).toUpperCase()}
                </span>
              )}
              <span className="hidden md:flex flex-col items-start leading-tight">
                <span className="max-w-[10rem] truncate text-sm font-medium text-slate-200">
                  {me?.display_name || me?.username}
                </span>
                <span className="text-[10px] text-slate-500">@{me?.username}</span>
              </span>
            </button>
          </div>
        </header>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-100">
                {filter.kind === 'all' ? 'Todas las entradas' : filter.kind === 'favorites' ? 'Favoritas' : filter.value}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                {filtered.length} {filtered.length === 1 ? 'entrada' : 'entradas'}
                {query ? ` para "${query}"` : ''}
              </p>
            </div>

            {/* Cambiar vista: tarjetas / tabla (tipo Excel) */}
            <div
              className="flex items-center overflow-hidden rounded-xl border border-vault-600/50 bg-vault-800/60"
              title="Cambiar vista"
            >
              <button
                onClick={() => changeView('cards')}
                className={`px-3 py-2 transition ${
                  view === 'cards' ? 'bg-accent/20 text-accent-light' : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Vista de tarjetas"
                aria-label="Vista de tarjetas"
                aria-pressed={view === 'cards'}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                onClick={() => changeView('table')}
                className={`px-3 py-2 transition ${
                  view === 'table' ? 'bg-accent/20 text-accent-light' : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Vista de tabla (tipo Excel)"
                aria-label="Vista de tabla"
                aria-pressed={view === 'table'}
              >
                <Table2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-vault-800 border border-vault-600/50 text-slate-500">
                <KeyRound className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-semibold text-slate-200">No hay entradas</h3>
              <p className="mt-2 text-sm text-slate-500 max-w-sm">
                {entries.length === 0
                  ? 'Tu vault está vacío. Crea tu primera entrada o importa desde CSV/Excel/KeePass/Bitwarden.'
                  : 'No hay resultados para este filtro o búsqueda.'}
              </p>
              {entries.length === 0 && (
                <div className="mt-6 flex gap-3">
                  <button onClick={openNew} className="btn-primary"><Plus className="h-4 w-4" /> Crear entrada</button>
                  <button onClick={() => setShowImport(true)} className="btn-secondary"><Upload className="h-4 w-4" /> Importar</button>
                </div>
              )}
            </div>
          ) : view === 'table' ? (
            <EntryTable
              entries={filtered}
              onOpen={(e) => setEditing({ ...e })}
              onCopyUser={(e) => copyToClipboard(e.username, 'Usuario', setToast)}
              onCopyPass={(e) => copyToClipboard(e.password, 'Contraseña', setToast)}
              onToggleFav={(e) => handleSave({ ...e, favorite: !e.favorite })}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-4">
              {filtered.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  onOpen={() => setEditing({ ...entry })}
                  onCopyUser={() => copyToClipboard(entry.username, 'Usuario', setToast)}
                  onCopyPass={() => copyToClipboard(entry.password, 'Contraseña', setToast)}
                  onToggleFav={() => handleSave({ ...entry, favorite: !entry.favorite })}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Entry modal */}
      <AnimatePresence>
        {editing && (
          <EntryModal
            key={editing.id}
            entry={editing}
            folders={folders.map(([n]) => n)}
            onClose={() => setEditing(null)}
            onSave={handleSave}
            onDelete={handleDelete}
            onToast={setToast}
            onAddFolder={addFolder}
          />
        )}
      </AnimatePresence>

      {/* Import modal */}
      <AnimatePresence>
        {showImport && (
          <ImportModal
            onClose={() => setShowImport(false)}
            onImport={async (file) => {
              const res = await importFile(file);
              setToast(`Importadas ${res.imported} entradas${res.skipped ? `, ${res.skipped} duplicadas omitidas` : ''}.`);
              setShowImport(false);
            }}
            busy={busy}
            busyMessage={busyMessage}
          />
        )}
      </AnimatePresence>

      {/* Confirmación: borrar carpeta (y sus entradas si las tiene) */}
      <AnimatePresence>
        {folderToDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !deletingFolder) setFolderToDelete(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className="w-full max-w-md rounded-2xl border border-vault-600/50 bg-vault-900 p-6 shadow-card"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/40 bg-red-500/15 text-red-500">
                  <Trash2 className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-slate-100 truncate">
                    ¿Borrar la carpeta "{folderToDelete.name}"?
                  </h3>
                  {folderToDelete.count > 0 ? (
                    <p className="mt-2 text-sm leading-relaxed text-slate-400">
                      Tiene <strong className="text-slate-200">{folderToDelete.count} entrada{folderToDelete.count === 1 ? '' : 's'}</strong> con datos
                      (contraseñas, notas, usuarios...). Si las borrás,{' '}
                      <strong className="text-red-400">se eliminan también y no se pueden deshacer</strong>.
                    </p>
                  ) : (
                    <p className="mt-2 text-sm text-slate-400">
                      Esta carpeta está vacía: se puede borrar sin perder nada.
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-2">
                {folderToDelete.count > 0 && (
                  <button
                    onClick={() => void confirmDeleteFolder(true)}
                    disabled={deletingFolder}
                    className="btn-primary w-full !border-red-500/40 !bg-red-600 hover:!bg-red-500 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    {deletingFolder ? 'Borrando...' : `Borrar carpeta y sus ${folderToDelete.count} entradas`}
                  </button>
                )}
                <button
                  onClick={() => void confirmDeleteFolder(false)}
                  disabled={deletingFolder}
                  className="btn-secondary w-full disabled:opacity-50"
                >
                  {folderToDelete.count > 0
                    ? 'Borrar solo la carpeta (las entradas quedan en "General")'
                    : 'Borrar carpeta'}
                </button>
                <button
                  onClick={() => setFolderToDelete(null)}
                  disabled={deletingFolder}
                  className="w-full rounded-xl px-4 py-2.5 text-sm text-slate-400 transition hover:bg-vault-800 disabled:opacity-40"
                >
                  Cancelar
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Settings modal */}
      <AnimatePresence>
        {showSettings && (
          <SettingsModal
            onClose={() => setShowSettings(false)}
            onToast={setToast}
            onConfirm={askConfirm}
            onChangePassword={changeMasterPassword}
            onExportEncrypted={async () => {
              const data = await exportEncryptedBackup();
              downloadBlob(`backupsilo-backup-${new Date().toISOString().slice(0, 10)}.vault.json`, data, 'application/json');
              setToast('Backup cifrado exportado');
            }}
            onExportPlain={async () => {
              const ok = await askConfirm({
                title: 'Exportar en claro (CSV)',
                message:
                  'El archivo tendrá TODAS tus contraseñas visibles, sin cifrar. Cualquiera que lo abra podrá leerlas. ¿Seguro que querés continuar?',
                confirmLabel: 'Sí, exportar en claro',
                cancelLabel: 'Cancelar',
                tone: 'warn',
              });
              if (!ok) return;
              const data = await exportPlainCSV();
              downloadBlob(`backupsilo-plain-${new Date().toISOString().slice(0, 10)}.csv`, data, 'text/csv');
              setToast('CSV exportado (en claro)', 'info');
            }}
            onWipe={async () => {
              const ok = await askConfirm({
                title: 'Borrar todo el contenido de tu cuenta',
                message:
                  'Se van a eliminar TODAS tus entradas y carpetas. Tu cuenta y tu contraseña se conservan, pero las contraseñas guardadas se pierden para siempre. Escribí BORRAR para confirmar.',
                confirmLabel: 'Borrar todo',
                cancelLabel: 'Cancelar',
                tone: 'danger',
                requireText: 'BORRAR',
              });
              if (!ok) return;
              await wipeAll();
              setToast('Contenido de la cuenta eliminado', 'info');
              setShowSettings(false);
            }}
            busy={busy}
            busyMessage={busyMessage}
          />
        )}
      </AnimatePresence>

      {/* About */}
      <AnimatePresence>
        {showAbout && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setShowAbout(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }}
              className="w-full max-w-lg rounded-2xl border border-vault-600/50 bg-vault-900 p-6 shadow-card"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-accent/25 bg-accent/10">
                    <img src={BackupSiloIcon} alt="BackupSilo" className="h-full w-full object-cover" />
                  </div>
                  <div>
                    <h3 className="text-xl font-semibold text-slate-100">BackupSilo</h3>
                    <p className="text-xs text-slate-500">Versión 1.1.0 · Bóveda de contraseñas local</p>
                  </div>
                </div>
                <button onClick={() => setShowAbout(false)} className="btn-icon" aria-label="Cerrar">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="mt-5 text-sm leading-relaxed text-slate-400">
                Gestor de contraseñas familiar y local. Tus datos se cifran en tu navegador antes de guardarse: el
                servidor solo almacena información cifrada.
              </p>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-vault-600/40 bg-vault-800/50 p-4">
                  <div className="mb-2 flex items-center gap-2 text-slate-100">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent-light">
                      <User className="h-4 w-4" />
                    </span>
                    <span className="font-medium">Autor</span>
                  </div>
                  <p className="text-sm text-slate-300">Cesar Arias</p>
                  <p className="mt-1 text-xs text-slate-500">Creador y mantenedor del proyecto.</p>
                </div>

                <div className="rounded-xl border border-vault-600/40 bg-vault-800/50 p-4">
                  <div className="mb-2 flex items-center gap-2 text-slate-100">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                      <ShieldCheck className="h-4 w-4" />
                    </span>
                    <span className="font-medium">Seguridad</span>
                  </div>
                  <p className="text-sm text-slate-300">Cifrado en el navegador</p>
                  <p className="mt-1 text-xs text-slate-500">AES-256-GCM + Argon2id. La clave maestra no sale de tu equipo.</p>
                </div>

                <div className="rounded-xl border border-vault-600/40 bg-vault-800/50 p-4">
                  <div className="mb-2 flex items-center gap-2 text-slate-100">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
                      <Wand2 className="h-4 w-4" />
                    </span>
                    <span className="font-medium">Desarrollo</span>
                  </div>
                  <p className="text-sm text-slate-300">Hecho con ayuda de IA</p>
                  <p className="mt-1 text-xs text-slate-500">Desarrollado por Cesar Arias con ayuda de inteligencia artificial. Inspirado en la idea de las bóvedas locales cifradas.</p>
                </div>

                <div className="rounded-xl border border-vault-600/40 bg-vault-800/50 p-4">
                  <div className="mb-2 flex items-center gap-2 text-slate-100">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                      <Info className="h-4 w-4" />
                    </span>
                    <span className="font-medium">Proyecto</span>
                  </div>
                  <p className="text-sm text-slate-300">Independiente y open source</p>
                  <p className="mt-1 text-xs text-slate-500">Sin afiliación con otros gestores de contraseñas. Las marcas pertenecen a sus dueños.</p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vault-600/30 bg-vault-800/30 px-4 py-3">
                <div className="flex items-center gap-2">
                  <a
                    href="https://buymeacoffee.com/cfarias5"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-[#FFDD00]/10 px-3 py-2 text-sm font-medium text-amber-700 dark:text-[#FFDD00] hover:bg-[#FFDD00]/20 transition"
                  >
                    <BuyMeACoffeeIcon className="h-5 w-5" />
                    <span>Buy me a coffee</span>
                  </a>
                </div>
                <span className="text-xs text-slate-500">Licencia MIT · © 2026 Cesar Arias</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Busy overlay for global ops */}
      <AnimatePresence>
        {busy && !editing && !showImport && !showSettings && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center">
            <div className="glass rounded-2xl px-6 py-5 flex items-center gap-4">
              <span className="inline-block h-5 w-5 rounded-full border-2 border-accent/30 border-t-accent animate-spin" />
              <span className="text-sm text-slate-200">{busyMessage || 'Trabajando...'}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirmación bonita (reemplaza los confirm() del navegador) */}
      <AnimatePresence>
        {confirmState && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeConfirm(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-md rounded-2xl border border-vault-600/50 bg-vault-900 p-6 shadow-card"
            >
              {(() => {
                const tone = confirmState.tone || 'info';
                const toneStyles = {
                  danger: {
                    iconWrap: 'border-red-500/40 bg-red-500/15 text-red-500',
                    btn: 'bg-red-600 hover:bg-red-500 text-white border border-red-500/40',
                    Icon: Trash2,
                  },
                  warn: {
                    iconWrap: 'border-amber-500/40 bg-amber-500/15 text-amber-500',
                    btn: 'bg-amber-500 hover:bg-amber-400 text-slate-950 border border-amber-400/40',
                    Icon: AlertTriangle,
                  },
                  info: {
                    iconWrap: 'border-accent/40 bg-accent/15 text-accent-light',
                    btn: 'btn-primary',
                    Icon: ShieldCheck,
                  },
                } as const;
                const t = toneStyles[tone];
                const Icon = t.Icon;
                const needsText = confirmState.requireText;
                const canConfirm = !needsText || confirmInput.trim().toUpperCase() === needsText.toUpperCase();
                return (
                  <>
                    <div className="flex items-start gap-3">
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${t.iconWrap}`}>
                        <Icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-lg font-semibold text-slate-100">{confirmState.title}</h3>
                        <p className="mt-2 text-sm leading-relaxed text-slate-400">{confirmState.message}</p>
                      </div>
                    </div>

                    {needsText && (
                      <div className="mt-4">
                        <label className="mb-1.5 block text-xs text-slate-500">
                          Escribí <span className="font-semibold text-slate-200">{needsText}</span> para confirmar
                        </label>
                        <input
                          autoFocus
                          className="input-base"
                          value={confirmInput}
                          onChange={(e) => setConfirmInput(e.target.value)}
                          placeholder={needsText}
                        />
                      </div>
                    )}

                    <div className="mt-6 flex items-center justify-end gap-2">
                      <button
                        onClick={() => closeConfirm(false)}
                        className="rounded-xl px-4 py-2.5 text-sm text-slate-300 transition hover:bg-vault-800"
                      >
                        {confirmState.cancelLabel || 'Cancelar'}
                      </button>
                      <button
                        onClick={() => closeConfirm(true)}
                        disabled={!canConfirm}
                        className={`rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:opacity-40 disabled:cursor-not-allowed ${t.btn}`}
                      >
                        {confirmState.confirmLabel || 'Confirmar'}
                      </button>
                    </div>
                  </>
                );
              })()}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border px-4 py-3 text-sm shadow-card backdrop-blur-md ${
              toast.kind === 'error'
                ? 'border-red-500/35 bg-red-500/12 text-red-200'
                : toast.kind === 'info'
                  ? 'border-amber-500/35 bg-amber-500/12 text-amber-100'
                  : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-100'
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                toast.kind === 'error'
                  ? 'bg-red-500/20 text-red-400'
                  : toast.kind === 'info'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-emerald-500/20 text-emerald-400'
              }`}
            >
              {toast.kind === 'error' ? (
                <AlertTriangle className="h-4 w-4" />
              ) : toast.kind === 'info' ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <Check className="h-4 w-4" />
              )}
            </span>
            <span className="text-slate-100">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EntryCard({
  entry,
  onOpen,
  onCopyUser,
  onCopyPass,
  onToggleFav,
}: {
  entry: VaultEntry;
  onOpen: () => void;
  onCopyUser: () => void;
  onCopyPass: () => void;
  onToggleFav: () => void;
}) {
  const fav = entry.favorite;
  // Icono propio si existe; si no, favicon del dominio; si falla, iniciales.
  const icon = entry.icon || faviconUrl(entry.url);
  const accent = colorFor(entry.title || entry.url || 'x');
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="group card-surface p-4 hover:border-accent/30 hover:bg-vault-800/80 transition-all cursor-pointer relative"
      onClick={onOpen}
    >
      <div className="flex items-start gap-3">
        <div className="relative h-11 w-11 shrink-0 rounded-xl flex items-center justify-center overflow-hidden" style={{ backgroundColor: `${accent}20`, border: `1px solid ${accent}40` }}>
          {icon ? (
            <img
              src={icon}
              alt=""
              className={entry.icon ? 'h-9 w-9 object-contain p-0.5' : 'h-6 w-6 object-contain'}
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; (e.target as HTMLImageElement).nextElementSibling?.classList.remove('hidden'); }}
            />
          ) : null}
          <span className={`text-sm font-bold ${icon ? 'hidden' : ''}`} style={{ color: accent }}>{initials(entry.title || entry.url || '?')}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-slate-100 truncate">{entry.title || 'Sin título'}</h3>
            <button
              onClick={(e) => { e.stopPropagation(); onToggleFav(); }}
              className={`shrink-0 p-1 rounded-md transition ${fav ? 'text-amber-400' : 'text-slate-600 hover:text-slate-300'}`}
              title={fav ? 'Quitar de favoritas' : 'Marcar favorita'}
            >
              <Star className={`h-4 w-4 ${fav ? 'fill-amber-400' : ''}`} />
            </button>
          </div>
          <p className="text-sm text-slate-400 truncate">{entry.username || <span className="text-slate-600">Sin usuario</span>}</p>
          {entry.url && <p className="text-xs text-slate-500 truncate mt-0.5">{domainOf(entry.url)}</p>}
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2 opacity-70 group-hover:opacity-100 transition">
        <button
          onClick={(e) => { e.stopPropagation(); onCopyUser(); }}
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-vault-700/70 hover:bg-vault-600 px-3 py-2 text-xs text-slate-300 transition"
        >
          <User className="h-3.5 w-3.5" /> Usuario
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onCopyPass(); }}
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-vault-700/70 hover:bg-vault-600 px-3 py-2 text-xs text-slate-300 transition"
        >
          <Copy className="h-3.5 w-3.5" /> Clave
        </button>
      </div>
    </motion.div>
  );
}

type SortKey = 'title' | 'username' | 'folder' | 'updatedAt';

/**
 * Vista de tabla (tipo Excel): una fila por entrada, columnas ordenables
 * al hacer clic en el encabezado y acciones rápidas (copiar usuario/clave,
 * mostrar contraseña) sin salir de la lista.
 */
function EntryTable({
  entries,
  onOpen,
  onCopyUser,
  onCopyPass,
  onToggleFav,
}: {
  entries: VaultEntry[];
  onOpen: (e: VaultEntry) => void;
  onCopyUser: (e: VaultEntry) => void;
  onCopyPass: (e: VaultEntry) => void;
  onToggleFav: (e: VaultEntry) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'title', dir: 'asc' });
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  const rows = useMemo(() => {
    const list = [...entries];
    list.sort((a, b) => {
      const av = String(a[sort.key] ?? '').toLowerCase();
      const bv = String(b[sort.key] ?? '').toLowerCase();
      const cmp = av.localeCompare(bv, 'es', { numeric: true, sensitivity: 'base' });
      return sort.dir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [entries, sort]);

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  }

  function th(key: SortKey, label: string, className = 'text-left') {
    const active = sort.key === key;
    return (
      <th className={`px-3 py-2.5 font-semibold ${className}`}>
        <button
          onClick={() => toggleSort(key)}
          className="inline-flex items-center gap-1 uppercase tracking-wide text-[11px] transition hover:text-slate-200"
          title={`Ordenar por ${label}`}
        >
          {label}
          <span className={`text-[9px] ${active ? 'text-accent-light' : 'text-slate-600'}`}>
            {active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
          </span>
        </button>
      </th>
    );
  }

  const fmtDate = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('es', { day: '2-digit', month: '2-digit', year: '2-digit' });
    } catch {
      return '—';
    }
  };

  return (
    <div className="overflow-x-auto rounded-xl border border-vault-600/40 bg-vault-900/40">
      <table className="w-full min-w-[860px] border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-vault-800/95 backdrop-blur-sm text-slate-400 shadow-[0_1px_0_rgba(0,0,0,0.25)]">
          <tr>
            {th('title', 'Título')}
            {th('username', 'Usuario')}
            <th className="px-3 py-2.5 text-left uppercase tracking-wide text-[11px] font-semibold">Contraseña</th>
            {th('folder', 'Carpeta')}
            <th className="px-3 py-2.5 text-left uppercase tracking-wide text-[11px] font-semibold">Sitio</th>
            {th('updatedAt', 'Actualizada')}
            <th className="px-3 py-2.5 text-right uppercase tracking-wide text-[11px] font-semibold">Acciones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-vault-600/30">
          {rows.map((e) => {
            const folderName = e.folder?.trim() || 'Sin carpeta';
            const accent = colorFor(e.title || e.url || 'x');
            const icon = e.icon || faviconUrl(e.url);
            const shown = !!revealed[e.id];
            return (
              <tr
                key={e.id}
                onClick={() => onOpen(e)}
                className="cursor-pointer transition hover:bg-vault-800/70"
                title="Abrir entrada"
              >
                {/* Título */}
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2.5">
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onToggleFav(e);
                      }}
                      className={`shrink-0 transition ${e.favorite ? 'text-amber-400' : 'text-slate-600 hover:text-slate-300'}`}
                      title={e.favorite ? 'Quitar de favoritas' : 'Marcar favorita'}
                    >
                      <Star className={`h-3.5 w-3.5 ${e.favorite ? 'fill-amber-400' : ''}`} />
                    </button>
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md text-[10px] font-bold"
                      style={{ backgroundColor: `${accent}20`, border: `1px solid ${accent}40`, color: accent }}
                    >
                      {icon ? (
                        <img
                          src={icon}
                          alt=""
                          className={`h-full w-full ${e.icon ? 'object-contain p-0.5' : 'object-contain p-1'}`}
                          onError={(ev) => {
                            (ev.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        initials(e.title || e.url || '?')
                      )}
                    </span>
                    <span className="max-w-[16rem] truncate font-medium text-slate-100">{e.title || 'Sin título'}</span>
                  </div>
                </td>

                {/* Usuario */}
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <span className="max-w-[11rem] truncate text-slate-300">{e.username || <span className="text-slate-600">—</span>}</span>
                    {e.username && (
                      <button
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onCopyUser(e);
                        }}
                        className="rounded p-1 text-slate-600 opacity-0 transition hover:bg-vault-700 hover:text-slate-200 focus:opacity-100 group-hover:opacity-100"
                        style={{ opacity: 1 }}
                        title="Copiar usuario"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </td>

                {/* Contraseña */}
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-xs tracking-wider text-slate-300">
                      {e.password ? (shown ? e.password : '••••••••') : <span className="text-slate-600">—</span>}
                    </span>
                    {e.password && (
                      <>
                        <button
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setRevealed((r) => ({ ...r, [e.id]: !r[e.id] }));
                          }}
                          className="rounded p-1 text-slate-600 transition hover:bg-vault-700 hover:text-slate-200"
                          title={shown ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        >
                          {shown ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </button>
                        <button
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onCopyPass(e);
                          }}
                          className="rounded p-1 text-slate-600 transition hover:bg-vault-700 hover:text-slate-200"
                          title="Copiar contraseña"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                </td>

                {/* Carpeta */}
                <td className="px-3 py-2">
                  <span className="inline-flex max-w-[9rem] items-center gap-1.5 truncate rounded-md border border-vault-600/50 bg-vault-800/70 px-2 py-1 text-xs text-slate-300">
                    <FolderIcon className="h-3 w-3 shrink-0 opacity-70" />
                    <span className="truncate">{folderName}</span>
                  </span>
                </td>

                {/* Sitio */}
                <td className="px-3 py-2">
                  {e.url ? (
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        window.open(e.url.startsWith('http') ? e.url : `https://${e.url}`, '_blank', 'noopener,noreferrer');
                      }}
                      className="inline-flex max-w-[12rem] items-center gap-1 truncate text-xs text-accent-light underline-offset-2 transition hover:underline"
                      title={`Abrir ${e.url}`}
                    >
                      <Globe className="h-3 w-3 shrink-0" />
                      <span className="truncate">{domainOf(e.url)}</span>
                    </button>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </td>

                {/* Actualizada */}
                <td className="px-3 py-2 text-xs text-slate-500">{fmtDate(e.updatedAt)}</td>

                {/* Acciones */}
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onCopyUser(e);
                      }}
                      className="rounded p-1.5 text-slate-500 transition hover:bg-vault-700 hover:text-slate-200"
                      title="Copiar usuario"
                    >
                      <User className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onCopyPass(e);
                      }}
                      className="rounded p-1.5 text-slate-500 transition hover:bg-vault-700 hover:text-slate-200"
                      title="Copiar contraseña"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onOpen(e);
                      }}
                      className="rounded p-1.5 text-slate-500 transition hover:bg-vault-700 hover:text-accent-light"
                      title="Editar entrada"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EntryModal({
  entry,
  folders,
  onClose,
  onSave,
  onDelete,
  onToast,
  onAddFolder,
}: {
  entry: VaultEntry;
  folders: string[];
  onClose: () => void;
  onSave: (e: VaultEntry) => Promise<void>;
  onDelete: (e: VaultEntry) => Promise<void>;
  onToast: (m: string) => void;
  onAddFolder: (name: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<VaultEntry>({ ...entry });
  const [showPass, setShowPass] = useState(false);
  const [showGen, setShowGen] = useState(false);
  const [genOpts, setGenOpts] = useState<GeneratorOptions>({ ...DEFAULT_GENERATOR_OPTIONS });
  const [saving, setSaving] = useState(false);
  const [newFolder, setNewFolder] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const strength = estimateStrength(draft.password);

  // Carpetas disponibles para el checklist (incluye la actual aunque no esté en la lista)
  const folderOptions = useMemo(() => {
    const set = new Set(folders.filter(Boolean));
    if (draft.folder) set.add(draft.folder);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [folders, draft.folder]);

  function set<K extends keyof VaultEntry>(key: K, value: VaultEntry[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function createFolder() {
    const name = newFolder.trim();
    if (!name || creatingFolder) return;
    setCreatingFolder(true);
    try {
      const existing = folderOptions.find((f) => f.toLowerCase() === name.toLowerCase());
      if (existing) {
        set('folder', existing);
      } else {
        await onAddFolder(name);
        set('folder', name);
      }
      setNewFolder('');
      onToast(`Carpeta "${name}" lista`);
    } catch (e: any) {
      onToast(e?.message || 'No se pudo crear la carpeta');
    } finally {
      setCreatingFolder(false);
    }
  }

  function doGenerate() {
    const p = generatePassword(genOpts);
    set('password', p);
    setShowPass(true);
  }

  const [iconErr, setIconErr] = useState<string | null>(null);

  async function handleIconFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;
    setIconErr(null);
    try {
      set('icon', await resizeIconFile(file));
    } catch (err: any) {
      setIconErr(err?.message || 'No se pudo cargar la imagen.');
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }} className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-vault-600/50 bg-vault-900/95 shadow-2xl">
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 sm:py-5 border-b border-vault-600/30">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">{entry.title ? 'Editar entrada' : 'Nueva entrada'}</h3>
            <p className="text-xs text-slate-500 mt-0.5">Los datos se cifran con AES-256-GCM antes de guardarse.</p>
          </div>
          <button onClick={onClose} className="btn-icon"><X className="h-5 w-5" /></button>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          <Field label="Título" icon={<FileText className="h-4 w-4" />}>
            <input className="input-base pl-11" value={draft.title} onChange={(e) => set('title', e.target.value)} placeholder="Ej. GitHub, Gmail, Banco..." />
          </Field>

          {/* Carpeta: checklist de las carpetas + botón para crear una nueva */}
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-300">Carpeta</label>
            <div className="mb-2 max-h-40 overflow-y-auto rounded-xl border border-vault-600/40 bg-vault-900/40 p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1">
              {folderOptions.map((f) => {
                const active = (draft.folder || '') === f;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => set('folder', f)}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-left transition ${
                      active
                        ? 'border border-accent/40 bg-accent/15 text-slate-100'
                        : 'border border-transparent text-slate-400 hover:bg-vault-800 hover:text-slate-200'
                    }`}
                    title={`Usar la carpeta "${f}"`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        active ? 'border-accent bg-accent text-white' : 'border-slate-600'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                    </span>
                    <FolderIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{f}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                  <FolderPlus className="h-4 w-4" />
                </div>
                <input
                  className="input-base !py-2 pl-9 text-sm"
                  placeholder="Nombre de una carpeta nueva..."
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void createFolder();
                    }
                  }}
                  maxLength={60}
                />
              </div>
              <button
                type="button"
                onClick={() => void createFolder()}
                disabled={creatingFolder || !newFolder.trim()}
                className="btn-secondary !py-2 px-3 text-sm shrink-0 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" /> Crear
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Marcá con el check la carpeta de esta entrada; creá una nueva ahí mismo si hace falta.
              Las carpetas quedan guardadas cifradas en tu vault.
            </p>
          </div>

          <Field label="URL" icon={<Globe className="h-4 w-4" />}>
            <input className="input-base pl-11" value={draft.url} onChange={(e) => set('url', e.target.value)} placeholder="https://..." />
          </Field>

          {/* Icono propio (por si el sitio no tiene favicon reconocible) */}
          <div className="rounded-xl border border-vault-600/40 bg-vault-900/40 p-3 flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-vault-600/50 bg-vault-800/70">
              {draft.icon ? (
                <img src={draft.icon} alt="" className="h-full w-full object-contain p-1.5" />
              ) : (
                <ImageIcon className="h-5 w-5 text-slate-500" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-slate-200">Icono de la entrada</p>
              <p className="text-[11px] text-slate-500">
                ¿No reconoce la app el sitio? Subí un logo (PNG, JPG, SVG o WebP · máx. 5 MB). Se
                guarda cifrado junto con el resto de la entrada.
              </p>
            </div>
            <label className="btn-secondary inline-flex cursor-pointer items-center gap-2 py-2 px-3 text-sm shrink-0">
              <Upload className="h-4 w-4" /> {draft.icon ? 'Cambiar' : 'Subir'}
              <input type="file" accept="image/*" className="hidden" onChange={handleIconFile} />
            </label>
            {draft.icon && (
              <button
                type="button"
                className="btn-icon text-red-500/70 hover:text-red-400"
                title="Quitar icono (vuelve al favicon del sitio)"
                onClick={() => { setIconErr(null); set('icon', undefined); }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
          {iconErr && <p className="text-xs text-red-600 dark:text-red-400">{iconErr}</p>}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Usuario / Email" icon={<User className="h-4 w-4" />}>
              <div className="relative">
                <input className="input-base pl-11 pr-10" value={draft.username} onChange={(e) => set('username', e.target.value)} placeholder="usuario@correo.com" />
                <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 btn-icon" onClick={() => copyToClipboard(draft.username, 'Usuario', onToast)} title="Copiar usuario">
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </Field>

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-300">Contraseña</label>
              <div className="relative">
                <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500"><KeyRound className="h-4 w-4" /></div>
                <input
                  type={showPass ? 'text' : 'password'}
                  className="input-base pl-11 pr-28 font-mono"
                  value={draft.password}
                  onChange={(e) => set('password', e.target.value)}
                  placeholder="••••••••••••"
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  <button type="button" className="btn-icon" onClick={() => setShowPass((v) => !v)} title={showPass ? 'Ocultar' : 'Mostrar'}>
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                  <button type="button" className="btn-icon" onClick={() => copyToClipboard(draft.password, 'Contraseña', onToast)} title="Copiar">
                    <Copy className="h-4 w-4" />
                  </button>
                  <button type="button" className="btn-icon text-accent-light" onClick={() => { setShowGen((v) => !v); if (!showGen && !draft.password) doGenerate(); }} title="Generar">
                    <Wand2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <div className="h-1.5 flex-1 rounded-full bg-vault-700 overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${(strength.score / 4) * 100}%`, backgroundColor: strength.color }} />
                </div>
                <span className="text-[11px] text-slate-400 whitespace-nowrap" style={{ color: strength.color }}>{strength.label} · {strength.bits} bits</span>
              </div>
            </div>
          </div>

          {showGen && (
            <div className="rounded-2xl border border-accent/20 bg-accent/5 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-200"><Wand2 className="h-4 w-4 text-accent-light" /> Generador de contraseñas</div>
                <button onClick={doGenerate} className="btn-secondary py-2 px-3 text-xs">Regenerar</button>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span>Longitud</span>
                  <span className="font-mono text-slate-200">{genOpts.length}</span>
                </div>
                <input type="range" min={8} max={64} value={genOpts.length} onChange={(e) => setGenOpts({ ...genOpts, length: Number(e.target.value) })} className="w-full accent-violet-500" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
                {([
                  ['upper', 'Mayúsculas (A-Z)'],
                  ['lower', 'Minúsculas (a-z)'],
                  ['numbers', 'Números (0-9)'],
                  ['symbols', 'Símbolos (!@#)'],
                  ['avoidAmbiguous', 'Evitar ambiguos'],
                ] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={genOpts[key]}
                      onChange={(e) => setGenOpts({ ...genOpts, [key]: e.target.checked })}
                      className="rounded border-vault-600 bg-vault-800 text-accent focus:ring-accent/30"
                    />
                    <span className="text-xs">{label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="mb-2 block text-sm font-medium text-slate-300">Notas</label>
            <textarea
              className="input-base min-h-[100px] resize-y"
              value={draft.notes}
              onChange={(e) => set('notes', e.target.value)}
              placeholder="Notas, códigos de recuperación, etc."
            />
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
            <input type="checkbox" checked={draft.favorite} onChange={(e) => set('favorite', e.target.checked)} className="rounded border-vault-600 bg-vault-800 text-accent focus:ring-accent/30" />
            <Star className={`h-4 w-4 ${draft.favorite ? 'text-amber-400 fill-amber-400' : 'text-slate-500'}`} />
            Marcar como favorita
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 sm:py-5 border-t border-vault-600/30 bg-vault-950/30 rounded-b-3xl">
          <div>
            {entry.createdAt && (
              <button onClick={() => onDelete(entry)} className="btn-danger py-2.5">
                <Trash2 className="h-4 w-4" /> Eliminar
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button onClick={onClose} className="btn-secondary">Cancelar</button>
            <button onClick={handleSave} className="btn-primary" disabled={saving}>
              {saving ? 'Guardando...' : 'Guardar entrada'}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

function Field({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label className="mb-2 block text-sm font-medium text-slate-300">{label}</label>
      <div className="relative">
        <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">{icon}</div>
        {children}
      </div>
    </div>
  );
}

function ImportModal({
  onClose,
  onImport,
  busy,
  busyMessage,
}: {
  onClose: () => void;
  onImport: (file: File) => Promise<void>;
  busy: boolean;
  busyMessage: string | null;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ total: number; withPassword: number; folders: string[] } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  async function handleFile(f: File | null) {
    setFile(f);
    setPreview(null);
    setParseError(null);
    if (!f) return;
    setParsing(true);
    try {
      const { parseImportFile, summarizeImport } = await import('../core/importers');
      const entries = await parseImportFile(f);
      setPreview(summarizeImport(entries));
      if (entries.length === 0) setParseError('No se detectaron entradas. Revisa que el archivo tenga columnas como title/name, username, password, url.');
    } catch (e: any) {
      setParseError(e?.message || 'No se pudo leer el archivo.');
    } finally {
      setParsing(false);
    }
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }} className="w-full max-w-xl rounded-3xl border border-vault-600/50 bg-vault-900/95 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 sm:py-5 border-b border-vault-600/30">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">Importar contraseñas</h3>
            <p className="text-xs text-slate-500 mt-0.5">Desde CSV, Excel, JSON (Bitwarden), KeePass CSV y más.</p>
          </div>
          <button onClick={onClose} className="btn-icon"><X className="h-5 w-5" /></button>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          <div className="rounded-2xl border border-dashed border-vault-600/70 bg-vault-800/30 p-6 text-center">
            <FileUp className="h-8 w-8 text-accent-light mx-auto mb-3" />
            <p className="text-sm text-slate-200 font-medium">Selecciona un archivo</p>
            <p className="text-xs text-slate-500 mt-1 mb-4">.csv, .xlsx, .xls, .json</p>
            <input
              type="file"
              accept=".csv,.json,.xlsx,.xls,.ods,.txt"
              onChange={(e) => handleFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-slate-400 file:mr-4 file:rounded-lg file:border-0 file:bg-accent/20 file:px-4 file:py-2 file:text-sm file:font-medium file:text-accent-light hover:file:bg-accent/30"
            />
            {file && <p className="mt-3 text-xs text-slate-400">Archivo: <span className="text-slate-200">{file.name}</span></p>}
          </div>

          <div className="rounded-2xl bg-vault-800/40 border border-vault-600/30 p-4">
            <p className="text-xs font-semibold text-slate-300 mb-2">Formatos soportados</p>
            <ul className="text-xs text-slate-400 space-y-1 list-disc pl-4">
              <li><span className="text-slate-300">CSV genérico</span> (Chrome, Edge, Firefox, Excel exportado a CSV)</li>
              <li><span className="text-slate-300">Excel</span> .xlsx / .xls (detecta columnas automáticamente)</li>
              <li><span className="text-slate-300">Bitwarden</span> CSV y JSON</li>
              <li><span className="text-slate-300">KeePass</span> CSV</li>
              <li>Columnas reconocidas: title/name, username, password, url, notes, folder, totp</li>
            </ul>
          </div>

          {parsing && <p className="text-sm text-slate-400">Leyendo archivo...</p>}
          {parseError && <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-sm text-red-700 dark:text-red-300">{parseError}</div>}
          {preview && !parseError && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
              <p className="font-medium">Listo para importar</p>
              <p className="text-emerald-700/80 dark:text-emerald-200/80 mt-1">{preview.total} entradas detectadas · {preview.withPassword} con contraseña{preview.folders.length ? ` · carpetas: ${preview.folders.slice(0, 4).join(', ')}${preview.folders.length > 4 ? '…' : ''}` : ''}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 px-4 sm:px-6 py-4 sm:py-5 border-t border-vault-600/30 bg-vault-950/30">
          <button onClick={onClose} className="btn-secondary" disabled={busy}>Cancelar</button>
          <button
            onClick={() => file && onImport(file)}
            className="btn-primary"
            disabled={!file || busy || parsing || !!parseError || (preview?.total === 0)}
          >
            {busy ? (<><span className="inline-block h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" /> {busyMessage || 'Importando...'}</>) : (<><Upload className="h-4 w-4" /> Importar</>)}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

function SettingsModal({
  onClose,
  onToast,
  onConfirm,
  onChangePassword,
  onExportEncrypted,
  onExportPlain,
  onWipe,
  busy,
  busyMessage,
}: {
  onClose: () => void;
  onToast: (m: string, kind?: 'success' | 'error' | 'info') => void;
  onConfirm: (opts: {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'danger' | 'warn' | 'info';
    requireText?: string;
  }) => Promise<boolean>;
  onChangePassword: (current: string, next: string) => Promise<void>;
  onExportEncrypted: () => Promise<void>;
  onExportPlain: () => Promise<void>;
  onWipe: () => Promise<void>;
  busy: boolean;
  busyMessage: string | null;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmNext, setConfirmNext] = useState('');
  const [err, setErr] = useState<string | null>(null);

  // Cuentas (solo admin)
  const me = useVaultStore((s) => s.me);
  const themeMode = useUIStore((s) => s.mode);
  const setThemeMode = useUIStore((s) => s.setMode);
  const theme = useUIStore((s) => s.theme);
  const users = useVaultStore((s) => s.users);
  const createAccount = useVaultStore((s) => s.createAccount);
  const deleteAccount = useVaultStore((s) => s.deleteAccount);
  const renameAccount = useVaultStore((s) => s.renameAccount);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplay, setNewDisplay] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newPass2, setNewPass2] = useState('');
  const [accErr, setAccErr] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [renameDisplay, setRenameDisplay] = useState('');
  const [myName, setMyName] = useState(me?.display_name || '');

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (next.length < 8) { setErr('La nueva contraseña debe tener al menos 8 caracteres.'); return; }
    if (next !== confirmNext) { setErr('La confirmación no coincide.'); return; }
    try {
      await onChangePassword(current, next);
      setCurrent(''); setNext(''); setConfirmNext('');
      onToast('Contraseña maestra actualizada');
    } catch (e: any) {
      setErr(e?.message || 'Error');
    }
  }

  async function submitAccount(e: React.FormEvent) {
    e.preventDefault();
    setAccErr(null);
    const name = newUsername.trim().toLowerCase();
    if (newDisplay.trim().length < 2) {
      setAccErr('Escribe el nombre y apellido de la persona.');
      return;
    }
    if (!/^[a-z0-9._-]{2,24}$/.test(name)) {
      setAccErr('Usuario inválido: 2-24 caracteres (letras, números, punto, guion o guion bajo).');
      return;
    }
    if (newPass.length < 8) {
      setAccErr('La contraseña temporal debe tener al menos 8 caracteres.');
      return;
    }
    if (newPass !== newPass2) {
      setAccErr('Las contraseñas no coinciden.');
      return;
    }
    try {
      await createAccount({ username: name, displayName: newDisplay.trim() || name, password: newPass });
      setNewUsername(''); setNewDisplay(''); setNewPass(''); setNewPass2('');
      onToast(`Cuenta "${name}" creada`);
    } catch (e: any) {
      setAccErr(e?.message || 'No se pudo crear la cuenta');
    }
  }

  async function handleDeleteAccount(u: { id: string; username: string }) {
    const ok = await onConfirm({
      title: `Borrar la cuenta de "${u.username}"`,
      message: `Se va a eliminar su base de datos y TODAS sus contraseñas. Esta acción no se puede deshacer. Escribí ${u.username} para confirmar.`,
      confirmLabel: 'Borrar cuenta',
      cancelLabel: 'Cancelar',
      tone: 'danger',
      requireText: u.username,
    });
    if (!ok) return;
    try {
      await deleteAccount(u.id);
      onToast(`Cuenta "${u.username}" eliminada`, 'info');
    } catch (e: any) {
      onToast(e?.message || 'No se pudo borrar la cuenta', 'error');
    }
  }

  async function handleRename(u: { id: string }) {
    const name = renameVal.trim().toLowerCase();
    const dn = renameDisplay.trim();
    if (dn.length < 2) {
      onToast('Escribe el nombre y apellido.');
      return;
    }
    if (!/^[a-z0-9._-]{2,24}$/.test(name)) {
      onToast('Usuario inválido: 2-24 caracteres.');
      return;
    }
    try {
      await renameAccount(u.id, { username: name, display_name: dn });
      setRenameId(null);
      onToast('Cuenta actualizada');
    } catch (e: any) {
      onToast(e?.message || 'No se pudo actualizar');
    }
  }

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [savingAvatar, setSavingAvatar] = useState(false);
  // undefined = sin cambios; string (incluye '') = nueva foto pendiente de guardar
  const [avatarDraft, setAvatarDraft] = useState<string | undefined>(undefined);

  async function submitProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!me) return;
    const dn = myName.trim();
    if (dn.length < 2) {
      onToast('Escribe tu nombre y apellido.', 'error');
      return;
    }
    try {
      await renameAccount(me.id, { display_name: dn });
      onToast('Nombre actualizado');
    } catch (e: any) {
      onToast(e?.message || 'No se pudo actualizar el nombre', 'error');
    }
  }

  async function handleAvatarFile(file: File | null) {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFile(file, 160);
      setAvatarDraft(dataUrl); // vista previa; se guarda al pulsar "Guardar cambios"
    } catch (e: any) {
      onToast(e?.message || 'No se pudo leer la imagen.', 'error');
    } finally {
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  }

  async function saveAvatar() {
    if (!me || avatarDraft === undefined) return;
    setSavingAvatar(true);
    try {
      await renameAccount(me.id, { avatar: avatarDraft });
      setAvatarDraft(undefined);
      onToast(avatarDraft ? 'Foto de perfil guardada' : 'Foto de perfil quitada', avatarDraft ? 'success' : 'info');
    } catch (e: any) {
      onToast(e?.message || 'No se pudo guardar la foto', 'error');
    } finally {
      setSavingAvatar(false);
    }
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }} className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-vault-600/50 bg-vault-900/95 shadow-2xl">
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 sm:py-5 border-b border-vault-600/30">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">Configuración</h3>
            <p className="text-xs text-slate-500 mt-0.5">Seguridad, backups y mantenimiento del vault.</p>
          </div>
          <button onClick={onClose} className="btn-icon"><X className="h-5 w-5" /></button>
        </div>

        <div className="p-4 sm:p-6 space-y-6">
          {/* Mi perfil (cualquier cuenta) */}
          {me && (
            <section className="rounded-2xl border border-vault-600/40 bg-vault-800/30 p-5">
              <div className="flex items-center gap-2 mb-4">
                <User className="h-4 w-4 text-accent-light" />
                <h4 className="font-semibold text-slate-100">Mi perfil</h4>
              </div>
              <div className="mb-4 flex items-center gap-4">
                <div className="shrink-0">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void handleAvatarFile(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="group relative block rounded-2xl focus:outline-none focus:ring-2 focus:ring-accent/50"
                    title="Cambiar foto de perfil"
                  >
                    {((avatarDraft !== undefined ? avatarDraft : me.avatar) ? (
                      <img
                        src={(avatarDraft !== undefined ? avatarDraft : me.avatar) as string}
                        alt="Foto de perfil"
                        className="h-16 w-16 rounded-2xl object-cover border border-accent/25 bg-vault-800"
                      />
                    ) : (
                      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/15 border border-accent/25 text-xl font-bold text-accent-light">
                        {(me.display_name || me.username || '?').charAt(0).toUpperCase()}
                      </span>
                    ))}
                    <span className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-black/45 opacity-0 group-hover:opacity-100 transition">
                      <ImageIcon className="h-4 w-4 text-white" />
                      <span className="mt-0.5 text-[10px] font-medium text-white">Cambiar</span>
                    </span>
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-slate-100">
                    {me.display_name || me.username}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    @{me.username} · {me.is_admin ? 'Administrador' : 'Miembro de la familia'}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">Haz clic en la foto para elegir una imagen.</p>

                  {avatarDraft !== undefined && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void saveAvatar()}
                        disabled={savingAvatar || busy}
                        className="btn-primary !py-1.5 !px-3 text-xs"
                      >
                        {savingAvatar ? 'Guardando...' : 'Guardar cambios'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAvatarDraft(undefined)}
                        disabled={savingAvatar || busy}
                        className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:bg-vault-700 transition"
                      >
                        Cancelar
                      </button>
                      {avatarDraft !== '' && (
                        <button
                          type="button"
                          onClick={() => setAvatarDraft('')}
                          disabled={savingAvatar || busy}
                          className="rounded-lg px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10 transition"
                        >
                          Quitar foto
                        </button>
                      )}
                    </div>
                  )}
                  {avatarDraft === undefined && me.avatar && (
                    <button
                      type="button"
                      onClick={() => setAvatarDraft('')}
                      className="mt-2 text-[11px] text-slate-500 hover:text-red-400 transition"
                    >
                      Quitar foto
                    </button>
                  )}
                </div>
              </div>
              <form onSubmit={submitProfile} className="flex flex-col sm:flex-row gap-2">
                <input
                  className="input-base !py-2 text-sm"
                  placeholder="Nombre y apellido"
                  value={myName}
                  onChange={(e) => setMyName(e.target.value)}
                  maxLength={60}
                />
                <button type="submit" className="btn-secondary !py-2 px-4 text-sm shrink-0" disabled={busy}>
                  Guardar
                </button>
              </form>
              <p className="mt-2 text-[11px] text-slate-500">
                Este es el nombre que se muestra en la app (selector de cuentas, sidebar y saludo).
              </p>
            </section>
          )}

          {/* Tema (claro / oscuro / automático por hora) */}
          <section className="rounded-2xl border border-vault-600/40 bg-vault-800/30 p-5">
            <div className="flex items-center gap-2 mb-1">
              <Clock className="h-4 w-4 text-accent-light" />
              <h4 className="font-semibold text-slate-100">Tema</h4>
              <span className="ml-auto text-xs text-slate-500">
                {themeMode === 'auto'
                  ? `automático · ahora ${theme === 'light' ? 'claro' : 'oscuro'}`
                  : themeMode === 'light'
                    ? 'claro fijo'
                    : 'oscuro fijo'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              En modo automático la app arranca claro de 07:00 a 19:59 y oscuro el resto del día,
              y va cambiando sola a medida que pasa la hora.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                onClick={() => setThemeMode('auto')}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition ${
                  themeMode === 'auto'
                    ? 'border-accent/50 bg-accent/15 text-slate-100'
                    : 'border-vault-600/50 bg-vault-900/40 text-slate-400 hover:text-slate-200 hover:border-vault-500'
                }`}
              >
                <Clock className="h-4 w-4" /> Automático
              </button>
              <button
                onClick={() => setThemeMode('light')}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition ${
                  themeMode === 'light'
                    ? 'border-accent/50 bg-accent/15 text-slate-100'
                    : 'border-vault-600/50 bg-vault-900/40 text-slate-400 hover:text-slate-200 hover:border-vault-500'
                }`}
              >
                <Sun className="h-4 w-4" /> Claro
              </button>
              <button
                onClick={() => setThemeMode('dark')}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition ${
                  themeMode === 'dark'
                    ? 'border-accent/50 bg-accent/15 text-slate-100'
                    : 'border-vault-600/50 bg-vault-900/40 text-slate-400 hover:text-slate-200 hover:border-vault-500'
                }`}
              >
                <Moon className="h-4 w-4" /> Oscuro
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-vault-600/40 bg-vault-800/30 p-5">
            <div className="flex items-center gap-2 mb-4">
              <KeyRound className="h-4 w-4 text-accent-light" />
              <h4 className="font-semibold text-slate-100">Cambiar contraseña maestra</h4>
            </div>
            <form onSubmit={submitPassword} className="space-y-3">
              <input type="password" className="input-base" placeholder="Contraseña actual" value={current} onChange={(e) => setCurrent(e.target.value)} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input type="password" className="input-base" placeholder="Nueva contraseña" value={next} onChange={(e) => setNext(e.target.value)} />
                <input type="password" className="input-base" placeholder="Confirmar nueva" value={confirmNext} onChange={(e) => setConfirmNext(e.target.value)} />
              </div>
              {err && <p className="text-sm text-red-700 dark:text-red-300">{err}</p>}
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-slate-500">Esto re-cifra todo el vault con una nueva sal y clave derivada.</p>
                <button type="submit" className="btn-secondary" disabled={busy || !current || !next}>
                  {busy ? 'Procesando...' : 'Actualizar'}
                </button>
              </div>
            </form>
          </section>

          {/* Cuentas de la familia (solo admin) */}
          {me?.is_admin && (
            <section className="rounded-2xl border border-vault-600/40 bg-vault-800/30 p-5">
              <div className="flex items-center gap-2 mb-1">
                <Users className="h-4 w-4 text-accent-light" />
                <h4 className="font-semibold text-slate-100">Cuentas de la familia</h4>
                <span className="ml-auto text-xs text-slate-500">
                  {users.length} cuenta{users.length === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Cada persona tiene su propia base de datos cifrada. Dale la contraseña temporal y que
                la cambie desde «Cambiar contraseña maestra».
              </p>

              <div className="space-y-2 mb-4">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center gap-3 rounded-xl bg-vault-900/40 border border-vault-600/30 px-3 py-2.5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 border border-accent/25 text-sm font-bold text-accent-light">
                      {(u.display_name || u.username || '?').charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      {renameId === u.id ? (
                        <div className="space-y-1.5">
                          <input
                            className="input-base !py-1.5 px-2 text-sm"
                            placeholder="Nombre y apellido"
                            value={renameDisplay}
                            onChange={(e) => setRenameDisplay(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRename(u);
                              if (e.key === 'Escape') setRenameId(null);
                            }}
                            autoFocus
                            maxLength={60}
                          />
                          <div className="flex items-center gap-2">
                            <input
                              className="input-base !py-1.5 px-2 text-sm"
                              placeholder="usuario"
                              value={renameVal}
                              onChange={(e) => setRenameVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleRename(u);
                                if (e.key === 'Escape') setRenameId(null);
                              }}
                              maxLength={24}
                              autoCapitalize="none"
                              spellCheck={false}
                            />
                            <button onClick={() => handleRename(u)} className="btn-secondary !py-1.5 px-2.5 text-sm shrink-0">
                              OK
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="truncate text-sm text-slate-200">
                            {u.display_name || u.username}
                            {u.is_admin && (
                              <span className="ml-2 rounded-md border border-accent/40 bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-light">
                                admin
                              </span>
                            )}
                            {u.id === me.id && <span className="ml-2 text-[11px] text-slate-500">(tú)</span>}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            @{u.username} · {u.ready ? 'con contraseña' : 'sin contraseña'}
                          </p>
                        </>
                      )}
                    </div>
                    {renameId !== u.id && (
                      <button
                        onClick={() => {
                          setRenameId(u.id);
                          setRenameVal(u.username);
                          setRenameDisplay(u.display_name || u.username);
                        }}
                        className="btn-icon"
                        title="Editar nombre y usuario"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      onClick={() => handleDeleteAccount(u)}
                      disabled={u.id === me.id}
                      className="btn-icon text-red-500/70 hover:text-red-400 disabled:opacity-30 disabled:pointer-events-none"
                      title={u.id === me.id ? 'No puedes borrar tu propia cuenta' : 'Borrar cuenta y sus datos'}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={submitAccount} className="space-y-2 rounded-xl border border-dashed border-vault-600/60 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <UserPlus className="h-3.5 w-3.5" /> Nueva cuenta
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <input
                    className="input-base !py-2 text-sm"
                    placeholder="usuario (ej. ana)"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    maxLength={24}
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                  <input
                    className="input-base !py-2 text-sm"
                    placeholder="Nombre y apellido (ej. Ana Pérez)"
                    value={newDisplay}
                    onChange={(e) => setNewDisplay(e.target.value)}
                    maxLength={60}
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <input
                    type="password"
                    className="input-base !py-2 text-sm font-mono"
                    placeholder="contraseña temporal (mín. 8)"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                  />
                  <input
                    type="password"
                    className="input-base !py-2 text-sm font-mono"
                    placeholder="repite la contraseña"
                    value={newPass2}
                    onChange={(e) => setNewPass2(e.target.value)}
                  />
                </div>
                {accErr && <p className="text-xs text-red-700 dark:text-red-300">{accErr}</p>}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-500">
                    El alta solo puede hacerla el administrador.
                  </p>
                  <button type="submit" className="btn-primary py-2 px-3 text-sm" disabled={busy}>
                    <UserPlus className="h-4 w-4" /> Crear cuenta
                  </button>
                </div>
              </form>
            </section>
          )}

          <section className="rounded-2xl border border-vault-600/40 bg-vault-800/30 p-5">
            <div className="flex items-center gap-2 mb-4">
              <Download className="h-4 w-4 text-accent-light" />
              <h4 className="font-semibold text-slate-100">Exportar / Backup</h4>
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-vault-900/40 border border-vault-600/30">
                <div>
                  <p className="text-sm text-slate-200">Backup cifrado (recomendado)</p>
                  <p className="text-xs text-slate-500">Exporta el vault con los datos cifrados. Seguro para guardar en USB/nube.</p>
                </div>
                <button onClick={onExportEncrypted} className="btn-secondary py-2 px-3 text-sm shrink-0" disabled={busy}>
                  <Download className="h-4 w-4" /> Exportar
                </button>
              </div>
              <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-amber-500/5 border border-amber-500/20">
                <div>
                  <p className="text-sm text-amber-800 dark:text-amber-100">CSV en claro (solo para migración)</p>
                  <p className="text-xs text-amber-700/80 dark:text-amber-200/70">Contiene tus contraseñas sin cifrar. Úsalo solo si lo necesitas y bórralo después.</p>
                </div>
                <button onClick={onExportPlain} className="btn-secondary py-2 px-3 text-sm shrink-0 border-amber-500/30" disabled={busy}>
                  <Download className="h-4 w-4" /> CSV
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-vault-600/40 bg-vault-800/30 p-5">
            <div className="flex items-center gap-2 mb-3">
              <Database className="h-4 w-4 text-accent-light" />
              <h4 className="font-semibold text-slate-100">Seguridad del vault</h4>
            </div>
            <ul className="text-sm text-slate-400 space-y-2">
              <li className="flex gap-2"><span className="text-emerald-600 dark:text-emerald-400 mt-0.5">●</span> Cifrado AES-256-GCM para todo el contenido (el servidor solo ve blobs ilegibles) (títulos, usuarios, URLs, notas, contraseñas).</li>
              <li className="flex gap-2"><span className="text-emerald-600 dark:text-emerald-400 mt-0.5">●</span> Derivación de clave con Argon2id (64MB, 3 iteraciones, paralelismo 4).</li>
              <li className="flex gap-2"><span className="text-emerald-600 dark:text-emerald-400 mt-0.5">●</span> Base de datos <b>SQLite por cuenta</b> en el servidor local (<code>data/registry.db</code> + <code>data/vaults/*.db</code>, volumen Docker). Sin telemetría.</li>
              <li className="flex gap-2"><span className="text-emerald-600 dark:text-emerald-400 mt-0.5">●</span> Auto-bloqueo por inactividad (5 min) y al ocultar la pestaña por tiempo prolongado.</li>
              <li className="flex gap-2"><span className="text-emerald-600 dark:text-emerald-400 mt-0.5">●</span> Portapapeles se limpia automáticamente a los 15 segundos.</li>
            </ul>
          </section>

          <section className="rounded-2xl border border-red-500/20 bg-red-500/5 p-5">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
              <h4 className="font-semibold text-red-700 dark:text-red-200">Zona peligrosa</h4>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm text-slate-200">Borrar el contenido de mi cuenta</p>
                <p className="text-xs text-slate-500">Elimina todas tus entradas y carpetas. Conserva tu usuario y contraseña. Irreversible.</p>
              </div>
              <button onClick={onWipe} className="btn-danger py-2 px-3 text-sm shrink-0" disabled={busy}>
                <Trash2 className="h-4 w-4" /> Borrar todo
              </button>
            </div>
          </section>
        </div>

        <div className="px-6 py-4 border-t border-vault-600/30 bg-vault-950/30 text-xs text-slate-500 flex items-center justify-between">
          <span>BackupSilo v1.0 · Puerto 7071 · Docker-ready</span>
          <span>{busy ? busyMessage : 'Vault local cifrado'}</span>
        </div>
      </motion.div>
    </motion.div>
  );
}
