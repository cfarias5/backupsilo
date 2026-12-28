import { create } from 'zustand';

export type Theme = 'dark' | 'light';
/** 'auto' = sigue la hora del día (claro de día, oscuro de noche). */
export type ThemeMode = 'auto' | 'light' | 'dark';

const STORAGE_KEY = 'backupsilo.theme';

/** Horario en el que se considera "día" (claro). Fuera de él: oscuro. */
const DAY_START_HOUR = 7; // 07:00
const DAY_END_HOUR = 20; // hasta las 19:59

/** Tema que corresponde según la hora actual. */
export function themeForNow(date: Date = new Date()): Theme {
  const h = date.getHours();
  return h >= DAY_START_HOUR && h < DAY_END_HOUR ? 'light' : 'dark';
}

function readMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
    return 'auto'; // primera vez (o valor viejo) → según la hora
  } catch {
    return 'auto';
  }
}

function resolve(mode: ThemeMode): Theme {
  return mode === 'auto' ? themeForNow() : mode;
}

/** Aplica el tema al DOM. No persiste: la persistencia la hace setMode/setTheme. */
export function applyTheme(theme: Theme): void {
  const el = document.documentElement;
  el.setAttribute('data-theme', theme);
  el.classList.toggle('dark', theme === 'dark');
  el.classList.toggle('light', theme === 'light');
}

function persistMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* noop */
  }
}

type UIState = {
  /** Modo elegido: automático, forzado claro u forzado oscuro. */
  mode: ThemeMode;
  /** Tema efectivo ya resuelto (se muestra en la UI). */
  theme: Theme;
  setMode: (m: ThemeMode) => void;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
};

export const useUIStore = create<UIState>((set, get) => ({
  mode: readMode(),
  theme: resolve(readMode()),
  setMode: (m) => {
    // Solo persistimos el modo: en 'auto' no se guarda el resultado,
    // para que siga cambiando solo con la hora.
    persistMode(m);
    const theme = resolve(m);
    applyTheme(theme);
    set({ mode: m, theme });
  },
  setTheme: (t) => {
    persistMode(t); // forzar un tema sale del modo automático
    applyTheme(t);
    set({ mode: t, theme: t });
  },
  // El botón (sol/luna) fuerza el tema opuesto y sale del modo automático.
  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
}));

// Aplicar el tema en cuanto se carga el módulo (evita parpadeo)
const initialMode = readMode();
applyTheme(resolve(initialMode));

// En modo automático, re-evaluar cada minuto (y al recuperar la pestaña)
function tickAuto() {
  const { mode, theme } = useUIStore.getState();
  if (mode !== 'auto') return;
  const next = themeForNow();
  if (next !== theme) {
    applyTheme(next);
    useUIStore.setState({ theme: next });
  }
}
setInterval(tickAuto, 60_000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tickAuto();
});
