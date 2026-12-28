import { useState } from 'react';
import { Eye, EyeOff, LockKeyhole, Sparkles, AlertTriangle, Sun, Moon, UserRound, AtSign, ArrowLeft } from 'lucide-react';
import BackupSiloIcon from '../icons/backup-silo-256.webp';
import { motion } from 'framer-motion';
import { useVaultStore } from '../store/vaultStore';
import { useUIStore } from '../store/uiStore';
import { estimateStrength } from '../core/generator';

const USERNAME_RE = /^[a-z0-9._-]{2,24}$/;

export default function LockScreen({ mode }: { mode: 'create' | 'unlock' }) {
  const bootstrapAdmin = useVaultStore((s) => s.bootstrapAdmin);
  const unlock = useVaultStore((s) => s.unlock);
  const backToPicker = useVaultStore((s) => s.backToPicker);
  const selectedUser = useVaultStore((s) => s.selectedUser);
  const busy = useVaultStore((s) => s.busy);
  const busyMessage = useVaultStore((s) => s.busyMessage);
  const storeError = useVaultStore((s) => s.error);
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const strength = estimateStrength(password);
  const error = localError || storeError;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    try {
      if (mode === 'create') {
        const name = username.trim().toLowerCase();
        if (displayName.trim().length < 2) {
          setLocalError('Escribe tu nombre y apellido (aparecerá en la app).');
          return;
        }
        if (!USERNAME_RE.test(name)) {
          setLocalError('Usuario inválido: 2-24 caracteres (letras, números, punto, guion o guion bajo).');
          return;
        }
        if (password.length < 8) {
          setLocalError('Usa al menos 8 caracteres. Recomendado: 12+.');
          return;
        }
        if (password !== confirm) {
          setLocalError('Las contraseñas no coinciden.');
          return;
        }
        await bootstrapAdmin(name, displayName.trim(), password);
      } else {
        await unlock(password);
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Error');
    }
  }

  return (
    <div className="relative h-full flex items-center justify-center p-4 sm:p-6">
      <button
        onClick={toggleTheme}
        className="absolute top-5 right-5 btn-icon"
        title="Cambiar tema"
        aria-label="Cambiar tema"
      >
        {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </button>
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        className="w-full max-w-md"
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
          <h1 className="text-3xl font-bold text-slate-100 tracking-tight">
            {mode === 'create' ? 'Crea tu cuenta' : `Hola, ${selectedUser?.display_name || selectedUser?.username || ''}`}
          </h1>
          <p className="mt-3 text-sm text-slate-400 max-w-sm">
            {mode === 'create'
              ? 'Esta será la cuenta administradora de la familia. Tu contraseña maestra cifra todo localmente: no hay recuperación.'
              : 'Ingresa tu contraseña maestra para descifrar tus credenciales.'}
          </p>
        </div>

        <div className="glass rounded-3xl p-6 shadow-glow">
          <form onSubmit={onSubmit} className="space-y-4">
            {mode === 'create' && (
              <>
                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-300">Nombre y apellido</label>
                  <div className="relative">
                    <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">
                      <UserRound className="h-4 w-4" />
                    </div>
                    <input
                      className="input-base pl-11"
                      placeholder="ej. Ana Pérez, Juan García..."
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      autoFocus
                      disabled={busy}
                      maxLength={60}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Así vas a aparecer en la app (no es el usuario para entrar).
                  </p>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-300">Usuario</label>
                  <div className="relative">
                    <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">
                      <AtSign className="h-4 w-4" />
                    </div>
                    <input
                      className="input-base pl-11"
                      placeholder="ej. ana, juan, pepe..."
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      disabled={busy}
                      maxLength={24}
                      autoCapitalize="none"
                      spellCheck={false}
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-300">Contraseña maestra</label>
              <div className="relative">
                <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">
                  <LockKeyhole className="h-4 w-4" />
                </div>
                <input
                  type={show ? 'text' : 'password'}
                  className="input-base pl-11 pr-11 font-mono"
                  placeholder={mode === 'create' ? 'Mínimo 8 caracteres...' : 'Tu contraseña maestra'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus={mode === 'unlock'}
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 p-1"
                  tabIndex={-1}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {mode === 'create' && (
              <>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs text-slate-500">Fuerza</span>
                    <span className="text-xs font-medium" style={{ color: strength.color }}>
                      {strength.label} · {strength.bits} bits
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-vault-700 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${(strength.score / 4) * 100}%`, backgroundColor: strength.color }}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-300">Confirmar contraseña</label>
                  <input
                    type={show ? 'text' : 'password'}
                    className="input-base font-mono"
                    placeholder="Repite la contraseña"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-800 dark:text-amber-200/90">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p>
                    Si olvidas esta contraseña, <span className="font-semibold">no hay forma de recuperar</span>{' '}
                    los datos de esta cuenta. El cifrado es real.
                  </p>
                </div>
              </>
            )}

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <button type="submit" className="btn-primary w-full mt-2" disabled={busy || !password}>
              {busy ? (
                <>
                  <span className="inline-block h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  {busyMessage || 'Procesando...'}
                </>
              ) : mode === 'create' ? (
                <>
                  <Sparkles className="h-4 w-4" />
                  Crear cuenta admin
                </>
              ) : (
                <>
                  <LockKeyhole className="h-4 w-4" />
                  Desbloquear
                </>
              )}
            </button>
          </form>
        </div>

        {mode === 'unlock' && (
          <button
            onClick={backToPicker}
            className="mt-4 mx-auto flex items-center gap-2 text-sm text-slate-400 hover:text-slate-200 transition"
          >
            <ArrowLeft className="h-4 w-4" /> Cambiar de cuenta
          </button>
        )}

        <p className="mt-6 text-center text-[11px] text-slate-500">
          Cifrado AES-256-GCM · KDF Argon2id · SQLite local · La contraseña no sale de tu equipo
        </p>
      </motion.div>
    </div>
  );
}
