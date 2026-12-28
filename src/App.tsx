import { useEffect } from 'react';
import { useVaultStore } from './store/vaultStore';
import LockScreen from './components/LockScreen';
import AccountPicker from './components/AccountPicker';
import FamilyCodeGate from './components/FamilyCodeGate';
import InsecureNotice from './components/InsecureNotice';
import VaultApp from './components/VaultApp';
import BackupSiloIcon from './icons/backup-silo-256.webp';

export default function App() {
  const status = useVaultStore((s) => s.status);
  const selectedUser = useVaultStore((s) => s.selectedUser);
  const init = useVaultStore((s) => s.init);
  const lock = useVaultStore((s) => s.lock);
  const lastActivity = useVaultStore((s) => s.lastActivity);
  const touchActivity = useVaultStore((s) => s.touchActivity);

  useEffect(() => {
    init();
  }, [init]);

  // Track activity for auto-lock
  useEffect(() => {
    const bump = () => touchActivity();
    window.addEventListener('mousemove', bump);
    window.addEventListener('keydown', bump);
    window.addEventListener('click', bump);
    return () => {
      window.removeEventListener('mousemove', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('click', bump);
    };
  }, [touchActivity]);

  // Auto-lock after 5 minutes of inactivity
  useEffect(() => {
    if (status !== 'unlocked') return;
    const t = setInterval(() => {
      const idleMs = Date.now() - useVaultStore.getState().lastActivity;
      if (idleMs > 5 * 60 * 1000) {
        lock();
      }
    }, 5000);
    return () => clearInterval(t);
  }, [status, lock]);

  // Lock on tab hide (optional but good)
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        // Mark timestamp; we lock on return if too long
        (window as any).__vaultHiddenAt = Date.now();
      } else if (document.visibilityState === 'visible') {
        const hiddenAt = (window as any).__vaultHiddenAt as number | undefined;
        if (hiddenAt && Date.now() - hiddenAt > 2 * 60 * 1000 && useVaultStore.getState().status === 'unlocked') {
          lock();
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [lock]);

  // WebCrypto (crypto.subtle) solo existe en contextos seguros (HTTPS o
  // localhost). Sin él no se puede derivar la clave: avisamos en vez de
  // dejar un error críptico de JavaScript.
  const secureContext =
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof crypto !== 'undefined' &&
    !!crypto.subtle;
  if (!secureContext) return <InsecureNotice />;

  if (status === 'loading') {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-slate-400">
          <div className="relative">
            <div className="absolute inset-0 rounded-2xl bg-accent/20 blur-xl" />
            <div className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-vault-800 border border-vault-600/60">
              <img src={BackupSiloIcon} alt="" className="h-full w-full object-cover" />
            </div>
          </div>
          <p className="text-sm tracking-wide">Inicializando vault seguro...</p>
        </div>
      </div>
    );
  }

  if (status === 'unlocked') return <VaultApp />;
  if (status === 'code') return <FamilyCodeGate />;
  if (status === 'bootstrap') return <LockScreen mode="create" />;
  if (status === 'picker' || (status === 'locked' && !selectedUser)) return <AccountPicker />;
  return <LockScreen mode="unlock" />;
}
