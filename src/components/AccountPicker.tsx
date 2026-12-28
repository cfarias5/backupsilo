import { motion } from 'framer-motion';
import { ShieldCheck, RefreshCw, Users, Sun, Moon, AlertTriangle } from 'lucide-react';
import BackupSiloIcon from '../icons/backup-silo-256.webp';
import { useVaultStore } from '../store/vaultStore';
import { useUIStore } from '../store/uiStore';
import type { ApiUser } from '../api/client';

const AVATAR_TONES = [
  'bg-accent/20 text-accent-light border-accent/30',
  'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30',
  'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
  'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
  'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
];

function toneFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

function initialOf(user: ApiUser): string {
  const src = (user.display_name || user.username || '?').trim();
  return (src[0] || '?').toUpperCase();
}

export default function AccountPicker() {
  const users = useVaultStore((s) => s.users);
  const error = useVaultStore((s) => s.error);
  const selectUser = useVaultStore((s) => s.selectUser);
  const init = useVaultStore((s) => s.init);
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);

  return (
    <div className="relative h-full overflow-y-auto p-4 sm:p-6">
      <button
        onClick={toggleTheme}
        className="absolute top-5 right-5 btn-icon"
        title="Cambiar tema"
        aria-label="Cambiar tema"
      >
        {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </button>

      <div className="min-h-full flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="w-full max-w-2xl"
        >
          <div className="mb-8 flex flex-col items-center text-center">
            <div className="relative mb-5">
              <div className="absolute inset-0 rounded-3xl bg-accent/25 blur-2xl scale-150" />
              <div className="relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-3xl bg-vault-800/90 border border-accent/30 shadow-glow">
                <img src={BackupSiloIcon} alt="BackupSilo" className="h-full w-full object-cover" />
              </div>
            </div>
            <p className="text-xs font-semibold tracking-[0.28em] text-accent-light/80 uppercase mb-2">
              BackupSilo
            </p>
            <h1 className="text-3xl font-bold text-slate-100 tracking-tight">¿Quién entra?</h1>
            <p className="mt-3 text-sm text-slate-400 max-w-md">
              Elige tu cuenta. Cada persona tiene su propia base de datos cifrada: nadie ve la de
              otro.
            </p>
          </div>

          {error && (
            <div className="mb-5 flex items-start gap-3 rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <div className="flex-1">
                <p>{error}</p>
                <button onClick={() => init()} className="mt-2 underline text-xs">
                  Reintentar
                </button>
              </div>
            </div>
          )}

          <div className="glass rounded-3xl p-5 shadow-glow">
            {users.length === 0 && !error && (
              <p className="text-center text-sm text-slate-400 py-6">Cargando cuentas...</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {users.map((u, i) => (
                <motion.button
                  key={u.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.05 * i, duration: 0.25 }}
                  onClick={() => selectUser(u)}
                  className="group flex items-center gap-3 rounded-2xl border border-vault-600/50 bg-vault-800/60 px-4 py-3.5 text-left transition hover:border-accent/50 hover:bg-vault-700/70 focus:outline-none focus:ring-2 focus:ring-accent/30"
                >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-lg font-bold ${toneFor(
                      u.username
                    )}`}
                  >
                    {initialOf(u)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-semibold text-slate-100">
                        {u.display_name || u.username}
                      </span>
                      {u.is_admin && (
                        <span className="shrink-0 rounded-md border border-accent/40 bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-light">
                          admin
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {u.display_name && u.display_name.toLowerCase() !== u.username.toLowerCase()
                        ? `@${u.username}`
                        : 'Sin nombre y apellido todavía'}
                    </span>
                  </span>
                  <ShieldCheck className="h-4 w-4 shrink-0 text-slate-600 transition group-hover:text-accent-light" />
                </motion.button>
              ))}
            </div>
          </div>

          <div className="mt-6 flex items-center justify-center gap-2 text-[11px] text-slate-500">
            <Users className="h-3.5 w-3.5" />
            <span>
              {users.length} cuenta{users.length === 1 ? '' : 's'} · una base de datos por persona
            </span>
            <RefreshCw className="h-3 w-3 opacity-60" />
          </div>
          <p className="mt-2 text-center text-[11px] text-slate-600">
            Cifrado AES-256-GCM · Argon2id · La contraseña no sale de tu equipo
          </p>
        </motion.div>
      </div>
    </div>
  );
}
