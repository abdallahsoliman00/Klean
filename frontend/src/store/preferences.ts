/* Remembered choices: mode, colour scheme, fonts, code colours, which tools the model may use, and the artifact
   panel's width. Each is kept in this browser, which index.html reads before first paint, and in the backend's
   database, which outlives the browser's storage: the desktop app's window gets fresh storage every launch.
   On start the database wins; choices only this browser has are copied to it. */
import { api } from '../api';
import { ART_WIDTH, SAVE_DEBOUNCE_MS, STORAGE_KEYS, SYNCED_PREFERENCES, TOOL_GROUPS, type CodeSchemeId, type FontChoices, type FontId, type FontRole, type SchemeId, type ThemePref, type ToolGroup } from '../config';
import { maxArtifactWidth } from '../lib/media';
import { readJson, readString, writeJson, writeString } from '../lib/storage';
import { storedCodeScheme, storedFonts, storedScheme, storedThemePref } from '../lib/theme';
import type { Slice } from './types';

export type ToolSwitches = Record<ToolGroup, boolean>;

export interface PreferencesSlice {
  themePref: ThemePref;
  scheme: SchemeId;
  /** The font of responses, prompts and code. */
  fonts: FontChoices;
  /** Syntax-highlighting colours, chosen apart from the colour scheme. */
  codeScheme: CodeSchemeId;
  tools: ToolSwitches;
  /** The artifact panel's width in px once the user has resized it; null means the built-in width. */
  artWidth: number | null;
  setThemePref(v: ThemePref): void;
  setScheme(v: SchemeId): void;
  setFont(role: FontRole, font: FontId): void;
  setCodeScheme(v: CodeSchemeId): void;
  toggleTool(key: ToolGroup): void;
  /** Sets the artifact panel's width, kept within its limits and this window. */
  setArtWidth(px: number): void;
  enabledTools(): ToolGroup[];
  /** Takes the choices saved in the database, once at start. */
  loadPreferences(): Promise<void>;
}

/** The choices saved since the last write to the database, sent together. */
let unsaved: Record<string, unknown> = {};
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function readLocal(key: string): unknown {
  return SYNCED_PREFERENCES[key] === 'string' ? readString(key) : readJson(key);
}

function writeLocal(key: string, value: unknown) {
  if (SYNCED_PREFERENCES[key] === 'string') writeString(key, String(value));
  else writeJson(key, value);
}

function saveToDatabase(preferences: Record<string, unknown>) {
  api.settings.update({ preferences }).catch(() => {}); // still kept in this browser
}

/** Keeps a choice in this browser and, shortly after, in the database. */
export function savePreference(key: string, value: unknown) {
  writeLocal(key, value);
  unsaved[key] = value;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveToDatabase(unsaved);
    unsaved = {};
  }, SAVE_DEBOUNCE_MS);
}

let markLoaded = () => {};
/** Settles once the database's choices are in this browser (or couldn't be read), for code that reads them itself. */
export const preferencesLoaded = new Promise<void>((resolve) => (markLoaded = resolve));

/** All tools are on unless the browser remembers otherwise. */
function storedTools(): ToolSwitches {
  const saved = readJson<Partial<ToolSwitches>>(STORAGE_KEYS.tools);
  const tools = { artifacts: true, ask: true, web: true, sandbox: true, skills: true };
  for (const { key } of TOOL_GROUPS) if (typeof saved?.[key] === 'boolean') tools[key] = saved[key];
  return tools;
}

function storedArtWidth(): number | null {
  const saved = readJson<unknown>(STORAGE_KEYS.artWidth);
  return typeof saved === 'number' ? Math.max(ART_WIDTH.min, Math.min(ART_WIDTH.max, saved)) : null;
}

/** Every choice as this browser has it, falling back to the defaults. */
function storedPreferences() {
  return {
    themePref: storedThemePref(),
    scheme: storedScheme(),
    fonts: storedFonts(),
    codeScheme: storedCodeScheme(),
    tools: storedTools(),
    artWidth: storedArtWidth(),
  };
}

export const createPreferencesSlice: Slice<PreferencesSlice> = (set, get) => ({
  ...storedPreferences(),

  setThemePref(themePref) {
    savePreference(STORAGE_KEYS.theme, themePref);
    set({ themePref });
  },
  setScheme(scheme) {
    savePreference(STORAGE_KEYS.scheme, scheme);
    set({ scheme });
  },
  setFont(role, font) {
    const fonts = { ...get().fonts, [role]: font };
    savePreference(STORAGE_KEYS.fonts, fonts);
    set({ fonts });
  },
  setCodeScheme(codeScheme) {
    savePreference(STORAGE_KEYS.codeScheme, codeScheme);
    set({ codeScheme });
  },
  toggleTool(key) {
    const tools = { ...get().tools, [key]: !get().tools[key] };
    savePreference(STORAGE_KEYS.tools, tools);
    set({ tools });
  },
  setArtWidth(px) {
    const artWidth = Math.round(Math.max(ART_WIDTH.min, Math.min(maxArtifactWidth(), px)));
    savePreference(STORAGE_KEYS.artWidth, artWidth);
    set({ artWidth });
  },
  enabledTools() {
    return TOOL_GROUPS.map((g) => g.key).filter((k) => get().tools[k]);
  },
  async loadPreferences() {
    try {
      const { preferences } = await api.settings.get();
      const onlyHere: Record<string, unknown> = {};
      for (const key of Object.keys(SYNCED_PREFERENCES)) {
        if (key in unsaved) continue; // changed while loading: the newer choice is on its way
        if (preferences[key] !== undefined) writeLocal(key, preferences[key]);
        else if (readLocal(key) !== null) onlyHere[key] = readLocal(key);
      }
      if (Object.keys(onlyHere).length) saveToDatabase(onlyHere);
      // read back through the stored* checks, so a bad saved value falls back to the default
      set(storedPreferences());
    } catch {
      /* the backend is unreachable: this browser's choices stand */
    } finally {
      markLoaded();
    }
  },
});
