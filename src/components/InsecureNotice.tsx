import { motion } from 'framer-motion';
import { ShieldAlert, Lock, Globe, Smartphone } from 'lucide-react';

/**
 * Aviso de "contexto no seguro": los navegadores solo exponen WebCrypto
 * (crypto.subtle, imprescindible para Argon2id + AES-GCM) en HTTPS o en
 * localhost. Sin eso el cifrado no puede funcionar.
 */
export default function InsecureNotice() {
  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="min-h-full flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="w-full max-w-lg"
        >
          <div className="rounded-2xl border border-amber-500/35 bg-vault-900/70 p-7 shadow-card space-y-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-500">
                <ShieldAlert className="h-6 w-6" />
              </span>
              <div>
                <h1 className="text-lg font-bold text-slate-100">Se requiere HTTPS</h1>
                <p className="text-xs text-slate-400">BackupSilo no abre por HTTP sin cifrar</p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-500">
              Conexión insegura detectada: el navegador bloqueó el cifrado.
            </div>

            <p className="text-sm leading-relaxed text-slate-300">
              Estás entrando con <code className="rounded bg-vault-800 px-1.5 py-0.5 text-[12px] text-amber-400">http://</code>{' '}
              y una IP (p. ej. <code className="rounded bg-vault-800 px-1.5 py-0.5 text-[12px]">192.168.1.50:7071</code>).
              Para derivar tu contraseña maestra hace falta <strong className="text-slate-100">WebCrypto</strong>, y los
              navegadores solo lo permiten en <strong className="text-slate-100">HTTPS</strong> (o en{' '}
              <code className="text-[12px]">localhost</code>). <br />
              <span className="text-slate-400">
                Es una medida de seguridad del navegador: sin HTTPS, BackupSilo prefiere no abrir antes que cifrar en una
                conexión que podría ser espiada.
              </span>
            </p>

            <div className="space-y-3">
              <div className="flex gap-3 rounded-xl border border-accent/30 bg-accent/10 p-3.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent-light" />
                <div className="text-sm text-slate-300">
                  <span className="font-medium text-slate-100">1. Entrá por tu dominio con Cloudflare (recomendada)</span>{' '}
                  — con <em>Always Use HTTPS</em> activo funciona en el celular desde cualquier lugar, con candado.
                </div>
              </div>
              <div className="flex gap-3 rounded-xl border border-vault-600/40 bg-vault-800/40 p-3.5">
                <Globe className="mt-0.5 h-4 w-4 shrink-0 text-accent-light" />
                <div className="text-sm text-slate-300">
                  <span className="font-medium text-slate-100">2. Para probar en casa por IP (solo Android/Chrome)</span> —
                  abrí <code className="text-[12px]">chrome://flags</code>, buscá <em>unsafely treat insecure origin as
                  secure</em>, escribí <code className="text-[12px]">http://192.168.1.50:7071</code> y reiniciá Chrome.
                </div>
              </div>
              <div className="flex gap-3 rounded-xl border border-vault-600/40 bg-vault-800/40 p-3.5">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-accent-light" />
                <div className="text-sm text-slate-300">
                  <span className="font-medium text-slate-100">3. Certificado propio (mkcert)</span> — HTTPS local para tu
                  IP, instalando el certificado en el celular.
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              En la PC te funciona con <code className="text-[11px]">localhost</code> porque los navegadores lo tratan
              como origen seguro.
            </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
