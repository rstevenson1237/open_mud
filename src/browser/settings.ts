// Display settings and the backup date. localStorage holds nothing else.
const KEY = "open-mud-settings";

export interface Settings {
  theme: "auto" | "dark" | "light";
  colors: boolean;
  fonts: boolean;
  effects: boolean;
  reader: boolean;
  lastBackup: string | null;
}

const DEFAULTS: Settings = { theme: "auto", colors: true, fonts: true, effects: true, reader: false, lastBackup: null };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // The settings still apply until the page closes.
  }
}

export function applySettings({ theme, colors, fonts, effects, reader }: Settings): void {
  const page = document.documentElement;
  page.dataset.theme = theme;
  page.classList.toggle("no-colors", !colors || reader);
  page.classList.toggle("no-fonts", !fonts || reader);
  page.classList.toggle("no-effects", !effects || reader);
  page.classList.toggle("reader", reader);
}
