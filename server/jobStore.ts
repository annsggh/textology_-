import fs from "fs";
import path from "path";
import type { ChunkKind } from "./documentChunker.ts";
import type { ActiveProviderId } from "./aiProvider.ts";

export type JobStatus = "queued" | "running" | "paused" | "completed" | "failed" | "cancelled";
export type JobChunkStatus = "pending" | "running" | "completed" | "failed" | "skipped_protected";

export interface JobChunkRecord {
  index: number;
  kind: ChunkKind;
  sectionPath: string;
  sourceText: string;
  separatorAfter: string;
  editedText: string;
  changesSummary: string;
  warnings: string[];
  status: JobChunkStatus;
  error: string | null;
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
}

export interface JobProcessingSettings {
  tool:
    | "balanced_rewrite"
    | "academic_style"
    | "proofreading"
    | "shorten"
    | "expand"
    | "deduplicate";
  tone: "academic" | "natural" | "neutral";
  changeLevel: "minimal" | "moderate" | "noticeable";
  preserveStructure: boolean;
  preserveTerminology: boolean;
  preserveCitations: boolean;
  preserveAuthorStyle: boolean;
  humanizeRhythm: boolean;
}

export interface DocumentJobRecord {
  id: string;
  title: string;
  settings: JobProcessingSettings;
  customInstructions: string;
  protectedFragments: string[];
  glossary: string[];
  provider: ActiveProviderId;
  model: string;
  status: JobStatus;
  pauseReason: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  totalChunks: number;
  completedChunks: number;
  failedChunks: number;
  totalSourceChars: number;
  processedSourceChars: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  chunks: JobChunkRecord[];
}

export interface JobPublicSnapshot {
  id: string;
  title: string;
  tool: JobProcessingSettings["tool"];
  provider: ActiveProviderId;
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

const JOBS_DIR = path.resolve(process.cwd(), ".data", "jobs");
const JOB_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

function ensureJobsDir(): void {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
}

function resolveJobFilePath(jobId: string): string {
  if (!JOB_ID_RE.test(jobId)) {
    throw new Error("Некорректный идентификатор задачи.");
  }
  ensureJobsDir();
  const resolved = path.resolve(JOBS_DIR, `${jobId}.json`);
  if (!resolved.startsWith(JOBS_DIR + path.sep)) {
    throw new Error("Недопустимый путь к задаче.");
  }
  return resolved;
}

export function saveJobRecord(job: DocumentJobRecord): void {
  const filePath = resolveJobFilePath(job.id);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;

  // Recalculate counters deterministically before saving
  let completed = 0;
  let failed = 0;
  let processedChars = 0;
  let promptTok = 0;
  let completionTok = 0;

  for (const ch of job.chunks) {
    if (ch.status === "completed" || ch.status === "skipped_protected") {
      completed++;
      processedChars += ch.sourceText.length;
    } else if (ch.status === "failed") {
      failed++;
    }
    promptTok += ch.promptTokens || 0;
    completionTok += ch.completionTokens || 0;
  }

  job.totalChunks = job.chunks.length;
  job.completedChunks = completed;
  job.failedChunks = failed;
  job.processedSourceChars = processedChars;
  job.totalPromptTokens = promptTok;
  job.totalCompletionTokens = completionTok;
  job.totalTokens = promptTok + completionTok;
  job.updatedAt = new Date().toISOString();

  fs.writeFileSync(tmpPath, JSON.stringify(job), "utf8");
  fs.renameSync(tmpPath, filePath);
}

export function loadJobRecord(jobId: string): DocumentJobRecord | null {
  let filePath: string;
  try {
    filePath = resolveJobFilePath(jobId);
  } catch {
    return null;
  }
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as DocumentJobRecord;
    return parsed && Array.isArray(parsed.chunks) ? parsed : null;
  } catch {
    return null;
  }
}

export function assembleJobOutput(job: DocumentJobRecord): {
  editedText: string;
  changesSummary: string;
  warnings: string[];
} {
  const pieces: string[] = [];
  const summaryParts: string[] = [];
  const warningsSet = new Set<string>();

  for (const ch of job.chunks) {
    if (ch.status === "completed" || ch.status === "skipped_protected") {
      pieces.push((ch.editedText || ch.sourceText) + ch.separatorAfter);
      if (ch.changesSummary && summaryParts.length < 6) {
        summaryParts.push(ch.changesSummary);
      }
      for (const w of ch.warnings || []) {
        if (w.trim()) warningsSet.add(w.trim());
      }
    } else {
      // Keep original unfinished chunk text cleanly separated if previewing partial result
      pieces.push(ch.sourceText + ch.separatorAfter);
    }
  }

  const protectedBibCount = job.chunks.filter((c) => c.status === "skipped_protected").length;
  let summary = "";
  if (job.status === "completed") {
    summary = `Обработано фрагментов: ${job.completedChunks} из ${job.totalChunks}. `;
    if (protectedBibCount > 0) {
      summary += `Разделы библиографии (${protectedBibCount} фрагм.) сохранены в исходном виде без искажения ГОСТ-ссылок. `;
    }
    if (summaryParts.length > 0) {
      summary += summaryParts.slice(0, 3).join(" ");
    }
  } else {
    summary = `Обработано ${job.completedChunks} из ${job.totalChunks} фрагментов. Оставшиеся фрагменты пока сохранены в исходном виде до продолжения обработки.`;
  }

  return {
    editedText: pieces.join(""),
    changesSummary: summary.trim(),
    warnings: Array.from(warningsSet).slice(0, 25),
  };
}

export function toJobSnapshot(
  job: DocumentJobRecord,
  options?: { includeText?: boolean }
): JobPublicSnapshot {
  const remaining = Math.max(0, job.totalChunks - job.completedChunks);
  const progressPercent =
    job.totalChunks > 0 ? Math.round((job.completedChunks / job.totalChunks) * 100) : 0;

  const activeChunk =
    job.chunks.find((c) => c.status === "running") ||
    job.chunks.find((c) => c.status === "pending" || c.status === "failed") ||
    null;

  const snapshot: JobPublicSnapshot = {
    id: job.id,
    title: job.title,
    tool: job.settings.tool,
    provider: job.provider,
    model: job.model,
    status: job.status,
    pauseReason: job.pauseReason,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    totalChunks: job.totalChunks,
    completedChunks: job.completedChunks,
    remainingChunks: remaining,
    failedChunks: job.failedChunks,
    progressPercent,
    currentChunkIndex: activeChunk ? activeChunk.index : null,
    currentSection: activeChunk ? activeChunk.sectionPath : null,
    totalSourceChars: job.totalSourceChars,
    processedSourceChars: job.processedSourceChars,
    totalPromptTokens: job.totalPromptTokens,
    totalCompletionTokens: job.totalCompletionTokens,
    totalTokens: job.totalTokens,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
  };

  if (options?.includeText || job.status === "completed") {
    const assembled = assembleJobOutput(job);
    snapshot.assembledEditedText = assembled.editedText;
    snapshot.changesSummary = assembled.changesSummary;
    snapshot.warnings = assembled.warnings;
  }

  return snapshot;
}
