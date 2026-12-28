import { useState } from 'react';
import { motion } from 'framer-motion';
import { KeyRound, ShieldCheck, Sun, Moon, AlertTriangle } from 'lucide-react';
import BackupSiloIcon from '../icons/backup-silo-256.webp';
import { useVaultStore } from '../store/vaultStore';
import { useUIStore } from '../store/uiStore';

/**
 * Pantalla de "código familiar": protege la lista de cuentas (nombres) de la
 * familia. Se escribe una sola vez por navegador (queda en localStorage) y se
 * define en stack.env con FAMILY_CODE.
 */
export default function FamilyCodeGate() {
  const verifyFamilyCode = useVaultStore((s) => s.verifyFamilyCode);
  const busy = useVaultStore((s) => s.busy);
  const error = useVaultStore((s) => s.error);
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);

  const [code, setCode] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setLocalError(null);
    try {
      await verifyFamilyCode(code);
    } catch (err: any) {
      setLocalError(err?.message || 'No se pudo verificar el código.');
    }
  }

  const shownError = localError || error;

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
            <h1 className="text-2xl font-bold text-slate-100">Código familiar</h1>
            <p className="mt-2 text-sm text-slate-400">
              Escribí el código de la familia para ver quién puede entrar.
              Se guarda solo en este navegador.
            </p>
          </div>

          <form
            onSubmit={submit}
            className="rounded-2xl border border-vault-600/40 bg-vault-900/60 p-6 shadow-card space-y-4"
          >
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-300" htmlFor="family-code">
                Código familiar
              </label>
              <div className="relative">
                <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                  <KeyRound className="h-4 w-4" />
                </div>
                <input
                  id="family-code"
                  className="input-base pl-10"
                  type="password"
                  autoComplete="off"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="••••••"
                  autoFocus
                />
              </div>
            </div>

            {shownError && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-600 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{shownError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !code.trim()}
              className="btn-primary w-full disabled:opacity-50"
            >
              {busy ? 'Verificando...' : 'Entrar'}
            </button>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5" />
              Sin el código no se muestran los nombres de la familia.
            </p>
          </form>
        </motion.div>
      </div>
    </div>
  );
}
