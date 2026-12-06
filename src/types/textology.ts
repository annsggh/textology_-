export type NavPage = "home" | "editor" | "detector" | "documents" | "history" | "settings";

export type ToolId =
  | "balanced_rewrite"
  | "academic_style"
  | "proofreading"
  | "shorten"
  | "expand"
  | "deduplicate";

export type ToneOption = "academic" | "natural" | "neutral";
export type ChangeLevel = "minimal" | "moderate" | "noticeable";

export type EditorialIssueCategory =
  | "spelling"
  | "punctuation"
  | "grammar"
  | "style"
  | "repetition"
  | "boilerplate"
  | "logic"
  | "clarity";

export type EditorialIssueSeverity = "low" | "medium" | "high";

export interface EditorialIssue {
  id: string;
  category: EditorialIssueCategory;
  severity?: EditorialIssueSeverity;
  quote: string;
  explanation: string;
  suggestion: string;
  start: number;
  end: number;
}

export type DocumentCategory =
  | "Курсовая работа"
  | "ВКР / Диплом"
  | "Реферат"
  | "Доклад"
  | "Отчёт по практике"
  | "Другое";

export interface ProcessingSettingsState {
  tool: ToolId;
  tone: ToneOption;
  changeLevel: ChangeLevel;
  preserveStructure: boolean;
  preserveTerminology: boolean;
  preserveCitations: boolean;
  preserveAuthorStyle: boolean;
  humanizeRhythm: boolean;
  customInstructions: string;
}

export interface PreservationIssue {
  category: "protected" | "numbers" | "dates" | "names" | "citations" | "terms";
  label: string;
  missingItems: string[];
}

export interface PreservationReport {
  hasDiscrepancies: boolean;
  issues: PreservationIssue[];
  checkedCategories: number;
}

export interface ProcessingResultState {
  editedText: string;
  textHash: string;
  provider?: "siliconflow" | "openai-compatible" | "gemini";
  model?: string;
  changesSummary: string;
  modelWarnings: string[];
  preservationReport: PreservationReport;
  processedAt: string;
  toolUsed: ToolId;
}

export interface SavedDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  sourceText: string;
  editedText: string;
  protectedFragments: string[];
  settings: ProcessingSettingsState;
  changesSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HistoryEntry {
  id: string;
  documentId?: string;
  documentTitle: string;
  tool: ToolId;
  tone: ToneOption;
  sourceText: string;
  editedText: string;
  changesSummary: string;
  warnings: string[];
  sourceWordCount: number;
  editedWordCount: number;
  createdAt: string;
}

export interface UserProfile {
  name: string;
  institution: string;
  role: string;
}

export interface AppSettings {
  profile: UserProfile;
  defaults: ProcessingSettingsState;
  alwaysProtect: string[];
}

export interface ToolMeta {
  id: ToolId;
  title: string;
  shortDesc: string;
  badge?: string;
}

export const TOOLS_META: ToolMeta[] = [
  {
    id: "balanced_rewrite",
    title: "Сбалансированный рерайт",
    shortDesc: "Улучшает формулировки и логику, сохраняя смысл, термины и авторскую позицию.",
  },
  {
    id: "academic_style",
    title: "Научный стиль",
    shortDesc: "Приводит черновик к строгим нормам академического изложения без канцелярита.",
  },
  {
    id: "proofreading",
    title: "Корректура",
    shortDesc: "Исправляет орфографию, пунктуацию и грамматику с минимальным вмешательством.",
  },
  {
    id: "shorten",
    title: "Сокращение",
    shortDesc: "Убирает словесную воду и дублирование, сохраняя ключевые тезисы и факты.",
  },
  {
    id: "expand",
    title: "Расширение",
    shortDesc: "Разворачивает сжатые мысли и связки между абзацами без выдуманных фактов.",
  },
  {
    id: "deduplicate",
    title: "Устранение повторов",
    shortDesc: "Убирает лексические повторы, тавтологии и однотипные начала предложений.",
  },
];

export const TONE_LABELS: Record<ToneOption, string> = {
  academic: "Академическая",
  natural: "Естественная",
  neutral: "Нейтральная",
};

export const CHANGE_LEVEL_LABELS: Record<ChangeLevel, string> = {
  minimal: "Минимальная",
  moderate: "Умеренная",
  noticeable: "Заметная",
};

export const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  "Курсовая работа",
  "ВКР / Диплом",
  "Реферат",
  "Доклад",
  "Отчёт по практике",
  "Другое",
];

export type JobStatus = "queued" | "running" | "paused" | "completed" | "failed" | "cancelled";

export interface JobPublicSnapshot {
  id: string;
  title: string;
  tool: ToolId;
  provider: "siliconflow" | "openai-compatible" | "gemini";
  model: string;
  status: JobStatus;
  pauseReason: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  totalChunks: number;
  completedChunks: number;
  remainingChunks: number;
  failedChunks: number;
  progressPercent: number;
  currentChunkIndex: number | null;
  currentSection: string | null;
  totalSourceChars: number;
  processedSourceChars: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  assembledEditedText?: string;
  changesSummary?: string;
  warnings?: string[];
}

