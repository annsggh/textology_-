import type { AppSettings, HistoryEntry, SavedDocument } from "../types/textology";
import {
  idbClearAll,
  idbGetMeta,
  idbLoadDocuments,
  idbLoadHistory,
  idbSaveDocuments,
  idbSaveHistory,
  idbSetMeta,
} from "./indexedDbStorage";

const DOCS_KEY = "textology_documents_v1";
const HISTORY_KEY = "textology_history_v1";
const SETTINGS_KEY = "textology_settings_v1";
const ACTIVE_JOB_META_KEY = "active_job_recovery_v1";

export interface ActiveJobRecoveryState {
  jobId: string;
  sourceText: string;
  title: string;
  category: string;
  protectedText: string;
  savedAt: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  profile: {
    name: "Алексей Смирнов",
    institution: "НИУ ВШЭ · 4 курс",
    role: "Студент",
  },
  defaults: {
    tool: "balanced_rewrite",
    tone: "academic",
    changeLevel: "moderate",
    preserveStructure: true,
    preserveTerminology: true,
    preserveCitations: true,
    preserveAuthorStyle: true,
    humanizeRhythm: true,
    customInstructions: "",
  },
  alwaysProtect: [],
};

export function loadDocuments(): SavedDocument[] {
  try {
    const raw = localStorage.getItem(DOCS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDocuments(docs: SavedDocument[]): void {
  try {
    localStorage.setItem(DOCS_KEY, JSON.stringify(docs));
  } catch {
    // Ignore quota errors gracefully; full data lives in IndexedDB
  }
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistory(entries: HistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, 60)));
  } catch {
    // Ignore quota errors gracefully; full data lives in IndexedDB
  }
}

export async function hydrateStorageAndMigrate(): Promise<{
  documents: SavedDocument[];
  history: HistoryEntry[];
  activeJob: ActiveJobRecoveryState | null;
}> {
  const lsDocs = loadDocuments();
  const lsHistory = loadHistory();

  const [idbDocs, idbHist, activeJob] = await Promise.all([
    idbLoadDocuments(),
    idbLoadHistory(),
    idbGetMeta<ActiveJobRecoveryState>(ACTIVE_JOB_META_KEY),
  ]);

  let documents = idbDocs ?? lsDocs;
  let history = idbHist ?? lsHistory;

  // One-time migration from localStorage to IndexedDB if IndexedDB was empty
  if (idbDocs !== null && idbDocs.length === 0 && lsDocs.length > 0) {
    const ok = await idbSaveDocuments(lsDocs);
    documents = lsDocs;
    if (ok) {
      try {
        localStorage.removeItem(DOCS_KEY);
      } catch {
        // Ignore
      }
    }
  }

  if (idbHist !== null && idbHist.length === 0 && lsHistory.length > 0) {
    const ok = await idbSaveHistory(lsHistory);
    history = lsHistory;
    if (ok) {
      try {
        localStorage.removeItem(HISTORY_KEY);
      } catch {
        // Ignore
      }
    }
  }

  return { documents, history, activeJob };
}

export async function persistDocuments(docs: SavedDocument[]): Promise<void> {
  const savedInIdb = await idbSaveDocuments(docs);
  if (!savedInIdb) {
    saveDocuments(docs);
    return;
  }
  try {
    localStorage.removeItem(DOCS_KEY);
  } catch {
    // Ignore
  }
}

export async function persistHistory(entries: HistoryEntry[]): Promise<void> {
  const trimmed = entries.slice(0, 60);
  const savedInIdb = await idbSaveHistory(trimmed);
  if (!savedInIdb) {
    saveHistory(trimmed);
    return;
  }
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore
  }
}

export async function saveActiveJobRecovery(
  state: ActiveJobRecoveryState | null
): Promise<void> {
  await idbSetMeta(ACTIVE_JOB_META_KEY, state);
}

export async function loadActiveJobRecovery(): Promise<ActiveJobRecoveryState | null> {
  return idbGetMeta<ActiveJobRecoveryState>(ACTIVE_JOB_META_KEY);
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      profile: {
        ...DEFAULT_APP_SETTINGS.profile,
        ...(parsed.profile || {}),
      },
      defaults: {
        ...DEFAULT_APP_SETTINGS.defaults,
        ...(parsed.defaults || {}),
      },
      alwaysProtect: Array.isArray(parsed.alwaysProtect) ? parsed.alwaysProtect : [],
    };
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearAllLocalData(): void {
  try {
    localStorage.removeItem(DOCS_KEY);
    localStorage.removeItem(HISTORY_KEY);
    localStorage.removeItem(SETTINGS_KEY);
  } catch {
    // Ignore
  }
  void idbClearAll();
}

export function formatRussianDate(iso: string): string {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return iso;
  }
}

export const SAMPLE_ACADEMIC_TEXT = `В современных условиях цифровизация образования оказывает сильное влияние на то, как студенты готовят письменные работы и исследования. В частности, по данным отчёта Минобрнауки России за 2024 год, более 64% вузов внедряют электронные образовательные среды, при этом часто возникают проблемы с качеством академического письма у обучающихся 1–3 курсов.

Многие студенты сталкиваются с тем, что их тексты содержат большое количество повторов, разговорных выражений и нарушений логической связности. Это особенно заметно при написании курсовых работ и ВКР, где требуется строгая научная терминология, точное цитирование источников (например, [1, с. 24] или ГОСТ Р 7.0.5-2008) и аргументированная позиция автора. Таким образом, использование инструментов интеллектуального редактирования помогает улучшить структуру и ясность изложения без подмены авторского исследования.`;
