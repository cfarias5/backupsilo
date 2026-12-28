export type GeneratorOptions = {
  length: number;
  upper: boolean;
  lower: boolean;
  numbers: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
};

export const DEFAULT_GENERATOR_OPTIONS: GeneratorOptions = {
  length: 20,
  upper: true,
  lower: true,
  numbers: true,
  symbols: true,
  avoidAmbiguous: true,
};

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const UPPER_AMBIG = 'ABCDEFGHJKLMNPQRSTUVWXYZIO'; // includes I,O when ambiguous allowed? actually flip
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const LOWER_AMBIG = 'abcdefghijkmnopqrstuvwxyzl';
const NUMBERS = '23456789';
const NUMBERS_AMBIG = '2345678901';
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/';
const AMBIGUOUS = new Set(['O', '0', 'I', 'l', '1', '|', '`', "'"]);

function buildCharset(opts: GeneratorOptions): string {
  let chars = '';
  const add = (base: string, withAmbig: string) => {
    const src = opts.avoidAmbiguous ? base : base + withAmbig;
    chars += src;
  };
  if (opts.upper) add('ABCDEFGHJKLMNPQRSTUVWXYZ', 'IO');
  if (opts.lower) add('abcdefghijkmnopqrstuvwxyz', 'l');
  if (opts.numbers) add('23456789', '01');
  if (opts.symbols) chars += SYMBOLS;
  // Deduplicate
  chars = Array.from(new Set(chars.split(''))).join('');
  if (opts.avoidAmbiguous) {
    chars = chars
      .split('')
      .filter((c) => !AMBIGUOUS.has(c))
      .join('');
  }
  return chars;
}

function secureRandomInt(maxExclusive: number): number {
  // Rejection sampling to avoid modulo bias
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  let v = 0;
  do {
    crypto.getRandomValues(buf);
    v = buf[0];
  } while (v >= limit);
  return v % maxExclusive;
}

export function generatePassword(opts: GeneratorOptions = DEFAULT_GENERATOR_OPTIONS): string {
  const charset = buildCharset(opts);
  if (!charset.length) throw new Error('Selecciona al menos un tipo de caracteres.');
  const length = Math.max(4, Math.min(128, opts.length));
  const out: string[] = [];
  for (let i = 0; i < length; i++) {
    out.push(charset[secureRandomInt(charset.length)]);
  }

  // Ensure at least one char from each selected category
  const ensure = (cond: boolean, pool: string) => {
    if (!cond) return;
    const filtered = opts.avoidAmbiguous
      ? pool.split('').filter((c) => !AMBIGUOUS.has(c)).join('')
      : pool;
    if (!filtered) return;
    const pos = secureRandomInt(out.length);
    out[pos] = filtered[secureRandomInt(filtered.length)];
  };
  ensure(opts.upper, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  ensure(opts.lower, 'abcdefghijklmnopqrstuvwxyz');
  ensure(opts.numbers, '0123456789');
  ensure(opts.symbols, SYMBOLS);

  return out.join('');
}

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string; bits: number; color: string };

export function estimateStrength(password: string): Strength {
  if (!password) return { score: 0, label: 'Vacía', bits: 0, color: '#64748b' };
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/[0-9]/.test(password)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(password)) pool += 32;
  const bits = Math.round(password.length * Math.log2(pool || 1));
  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (bits >= 100) score = 4;
  else if (bits >= 72) score = 3;
  else if (bits >= 50) score = 2;
  else if (bits >= 28) score = 1;
  const labels = ['Muy débil', 'Débil', 'Aceptable', 'Fuerte', 'Excelente'] as const;
  const colors = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#10b981'];
  return { score, label: labels[score], bits, color: colors[score] };
}
