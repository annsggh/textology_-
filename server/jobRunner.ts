import crypto from "crypto";
import { EventEmitter } from "events";
import { planDocumentChunks } from "./documentChunker.ts";
import {
  getProviderRuntimeConfig,
  ProviderRequestError,
  type ProviderRuntimeConfig,
  type TokenUsage,
} from "./aiProvider.ts";
import {
  loadJobRecord,
  saveJobRecord,
  toJobSnapshot,
  type DocumentJobRecord,
  type JobChunkRecord,
  type JobProcessingSettings,
  type JobPublicSnapshot,
} from "./jobStore.ts";

export interface ChunkPromptInput {
  text: string;
  tool: JobProcessingSettings["tool"];
  settings: JobProcessingSettings;
  customInstructions: string;
  protectedFragments: string[];
  sectionPath?: string;
  glossary?: string[];
  previousContextTail?: string;
  chunkIndex?: number;
  totalChunks?: number;
}

export interface ChunkExecutionOutput {
  editedText: string;
  changesSummary: string;
  warnings: string[];
  model: string;
  usage?: TokenUsage;
}

export type ExecuteSingleChunkFn = (
  input: ChunkPromptInput,
  config: ProviderRuntimeConfig
) => Promise<ChunkExecutionOutput>;

interface ActiveRunControl {
  pauseRequested: boolean;
  cancelRequested: boolean;
  running: boolean;
}

const activeRuns = new Map<string, ActiveRunControl>();
const jobEvents = new EventEmitter();
jobEvents.setMaxListeners(100);

function emitProgress(job: DocumentJobRecord, includeText = false): void {
  const snapshot = toJobSnapshot(job, { includeText: includeText || job.status === "completed" });
  jobEvents.emit(`job:${job.id}`, snapshot);
}

export function subscribeToJobProgress(
  jobId: string,
  listener: (snapshot: JobPublicSnapshot) => void
): () => void {
  const eventName = `job:${jobId}`;
  jobEvents.on(eventName, listener);
  return () => {
    jobEvents.off(eventName, listener);
  };
}

function getLastSentencesTail(text: string, maxChars = 420): string {
  const clean = text.trim();
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(-maxChars);
  const boundary = slice.search(/[.!?…]\s+/);
  if (boundary !== -1 && boundary < slice.length - 40) {
    return slice.slice(boundary + 2).trim();
  }
  return slice.trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripAccidentalOverlap(previousTail: string, editedText: string): string {
  if (!previousTail || !editedText) return editedText;
  const trimmedTail = previousTail.trim();
  if (trimmedTail.length >= 40 && editedText.trimStart().startsWith(trimmedTail)) {
    const idx = editedText.indexOf(trimmedTail);
    return editedText.slice(idx + trimmedTail.length).replace(/^\s+/, "");
  }
  return editedText;
}

export function createDocumentJob(
  params: {
    title: string;
    text: string;
    settings: JobProcessingSettings;
    customInstructions: string;
    protectedFragments: string[];
  },
  config = getProviderRuntimeConfig()
): DocumentJobRecord {
  const plan = planDocumentChunks(params.text);
  const now = new Date().toISOString();
  const id = `job_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  const chunks: JobChunkRecord[] = plan.chunks.map((c) => {
    // Preserve bibliography verbatim in non-proofreading modes to protect GOST formatting & citations
    const protectBibVerbatim =
      c.kind === "bibliography" && params.settings.tool !== "proofreading";

    return {
      index: c.index,
      kind: c.kind,
      sectionPath: c.sectionPath,
      sourceText: c.sourceText,
      separatorAfter: c.separatorAfter,
      editedText: protectBibVerbatim ? c.sourceText : "",
      changesSummary: protectBibVerbatim
        ? "Список литературы сохранён в точном исходном виде."
        : "",
      warnings: [],
      status: protectBibVerbatim ? "skipped_protected" : "pending",
      error: null,
      attempts: 0,
      promptTokens: 0,
      completionTokens: 0,
      durationMs: 0,
    };
  });

  const job: DocumentJobRecord = {
    id,
    title: params.title || "Документ Textology",
    settings: params.settings,
    customInstructions: params.customInstructions,
    protectedFragments: params.protectedFragments,
    glossary: plan.glossary,
    provider: config.provider,
    model: config.model,
    status: "queued",
    pauseReason: null,
    errorCode: null,
    errorMessage: null,
    totalChunks: chunks.length,
    completedChunks: chunks.filter((c) => c.status === "skipped_protected").length,
    failedChunks: 0,
    totalSourceChars: plan.totalSourceChars,
    processedSourceChars: 0,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalTokens: 0,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    finishedAt: null,
    chunks,
  };

  saveJobRecord(job);
  return job;
}

export function requestPauseJob(jobId: string): DocumentJobRecord | null {
  const job = loadJobRecord(jobId);
  if (!job) return null;

  const ctrl = activeRuns.get(jobId);
  if (ctrl && ctrl.running) {
    ctrl.pauseRequested = true;
    job.pauseReason = "Пауза запрошена пользователем (текущий фрагмент завершится и прогресс сохранится).";
    saveJobRecord(job);
    emitProgress(job);
    return job;
  }

  if (job.status === "queued" || job.status === "running") {
    job.status = "paused";
    job.pauseReason = "Обработка поставлена на паузу.";
    saveJobRecord(job);
    emitProgress(job);
  }
  return job;
}

export function requestCancelJob(jobId: string): DocumentJobRecord | null {
  const job = loadJobRecord(jobId);
  if (!job) return null;

  const ctrl = activeRuns.get(jobId);
  if (ctrl && ctrl.running) {
    ctrl.cancelRequested = true;
  }
  job.status = "cancelled";
  job.pauseReason = "Обработка отменена пользователем.";
  saveJobRecord(job);
  emitProgress(job, true);
  return job;
}

export function startOrResumeJobExecution(
  jobId: string,
  executor: ExecuteSingleChunkFn,
  activeConfig?: ProviderRuntimeConfig
): DocumentJobRecord | null {
  const job = loadJobRecord(jobId);
  if (!job) return null;

  const existingCtrl = activeRuns.get(jobId);
  if (existingCtrl && existingCtrl.running) {
    return job;
  }

  const config = activeConfig ?? getProviderRuntimeConfig();
  if (!config.apiKey) {
    throw new ProviderRequestError(
      config.provider === "gemini"
        ? "API-ключ Gemini не настроен на сервере. Добавьте секрет GEMINI_API_KEY в Settings > Secrets."
        : "API-ключ SiliconFlow не настроен на сервере. Добавьте SILICONFLOW_API_KEY или AI_API_KEY в .env или Settings > Secrets.",
      503,
      "MISSING_API_KEY",
      false
    );
  }

  // Refresh provider/model to current active config when resuming, and reset failed/running chunks to pending
  job.provider = config.provider;
  job.model = config.model;
  job.status = "running";
  job.pauseReason = null;
  job.errorCode = null;
  job.errorMessage = null;
  if (!job.startedAt) {
    job.startedAt = new Date().toISOString();
  }
  job.finishedAt = null;

  for (const ch of job.chunks) {
    if (ch.status === "running" || ch.status === "failed") {
      ch.status = "pending";
      ch.error = null;
    }
  }

  saveJobRecord(job);
  emitProgress(job);

  const ctrl: ActiveRunControl = {
    pauseRequested: false,
    cancelRequested: false,
    running: true,
  };
  activeRuns.set(jobId, ctrl);

  const interChunkDelayMs = Math.max(0, Number(process.env.AI_CHUNK_DELAY_MS) || 400);

  void (async () => {
    try {
      for (let i = 0; i < job.chunks.length; i++) {
        const chunk = job.chunks[i];
        if (chunk.status === "completed" || chunk.status === "skipped_protected") {
          continue;
        }

        if (ctrl.cancelRequested) {
          job.status = "cancelled";
          job.pauseReason = "Обработка отменена пользователем.";
          saveJobRecord(job);
          emitProgress(job, true);
          return;
        }

        if (ctrl.pauseRequested) {
          job.status = "paused";
          job.pauseReason = "Обработка приостановлена пользователем. Можно продолжить с места остановки.";
          saveJobRecord(job);
          emitProgress(job, true);
          return;
        }

        chunk.status = "running";
        chunk.attempts += 1;
        saveJobRecord(job);
        emitProgress(job);

        const prevChunk = i > 0 ? job.chunks[i - 1] : null;
        const previousContextTail =
          prevChunk && (prevChunk.editedText || prevChunk.sourceText)
            ? getLastSentencesTail(prevChunk.editedText || prevChunk.sourceText)
            : "";

        const startedChunkAt = Date.now();
        try {
          let result = await executor(
            {
              text: chunk.sourceText,
              tool: job.settings.tool,
              settings: job.settings,
              customInstructions: job.customInstructions,
              protectedFragments: job.protectedFragments,
              sectionPath: chunk.sectionPath,
              glossary: job.glossary,
              previousContextTail,
              chunkIndex: chunk.index,
              totalChunks: job.totalChunks,
            },
            config
          );

          let edited = stripAccidentalOverlap(previousContextTail, result.editedText);

          // Anti-summarization / anti-truncation check for non-shorten modes
          const enforceCompleteness =
            job.settings.tool !== "shorten" && chunk.sourceText.trim().length >= 450;
          if (enforceCompleteness && edited.length < chunk.sourceText.length * 0.62) {
            try {
              const retryResult = await executor(
                {
                  text: chunk.sourceText,
                  tool: job.settings.tool,
                  settings: job.settings,
                  customInstructions:
                    `${job.customInstructions ? job.customInstructions + "\n" : ""}КРИТИЧЕСКОЕ ТРЕБОВАНИЕ ПОЛНОТЫ: не сокращай и не пересказывай фрагмент! Сохрани все предложения, аргументы, абзацы и объём близким к исходному (${chunk.sourceText.length} символов).`,
                  protectedFragments: job.protectedFragments,
                  sectionPath: chunk.sectionPath,
                  glossary: job.glossary,
                  previousContextTail,
                  chunkIndex: chunk.index,
                  totalChunks: job.totalChunks,
                },
                config
              );
              const retryEdited = stripAccidentalOverlap(previousContextTail, retryResult.editedText);
              const totalPrompt =
                (result.usage?.prompt_tokens || 0) + (retryResult.usage?.prompt_tokens || 0);
              const totalCompletion =
                (result.usage?.completion_tokens || 0) + (retryResult.usage?.completion_tokens || 0);

              if (retryEdited.length > edited.length) {
                edited = retryEdited;
                result = {
                  ...retryResult,
                  usage: {
                    prompt_tokens: totalPrompt,
                    completion_tokens: totalCompletion,
                    total_tokens: totalPrompt + totalCompletion,
                    cost: retryResult.usage?.cost ?? null,
                  },
                };
              } else {
                result.usage = {
                  prompt_tokens: totalPrompt,
                  completion_tokens: totalCompletion,
                  total_tokens: totalPrompt + totalCompletion,
                  cost: retryResult.usage?.cost ?? null,
                };
              }

              if (edited.length < chunk.sourceText.length * 0.65) {
                result.warnings = [
                  ...(result.warnings || []),
                  `Фрагмент ${chunk.index + 1} (${chunk.sectionPath}): итоговый объём уменьшился заметнее ожидаемого — проверьте полноту изложения.`,
                ];
              }
            } catch {
              // Keep initial result if retry fails transiently, attach warning
              result.warnings = [
                ...(result.warnings || []),
                `Фрагмент ${chunk.index + 1} (${chunk.sectionPath}): проверьте полноту изложения.`,
              ];
            }
          }

          chunk.editedText = edited;
          chunk.changesSummary = result.changesSummary;
          chunk.warnings = result.warnings || [];
          chunk.promptTokens = result.usage?.prompt_tokens || 0;
          chunk.completionTokens = result.usage?.completion_tokens || 0;
          chunk.durationMs = Date.now() - startedChunkAt;
          chunk.status = "completed";
          chunk.error = null;

          saveJobRecord(job);
          emitProgress(job);

          if (i < job.chunks.length - 1 && interChunkDelayMs > 0) {
            await sleep(interChunkDelayMs);
          }
        } catch (err) {
          // Pause gracefully without losing ANY previously completed chunks and WITHOUT switching providers
          const isProviderErr = err instanceof ProviderRequestError;
          const errCode = isProviderErr ? err.code : "CHUNK_EXECUTION_ERROR";
          const errMsg =
            err instanceof Error
              ? err.message
              : "Сбой обработки фрагмента. Прогресс сохранён.";

          // Keep interrupted chunk pending so "Resume" cleanly retries it without skipping
          chunk.status = "pending";
          chunk.error = errMsg;
          chunk.durationMs = Date.now() - startedChunkAt;

          job.status = "paused";
          job.errorCode = errCode;
          job.errorMessage = errMsg;
          job.pauseReason = `Остановлено на фрагменте ${chunk.index + 1} из ${job.totalChunks}: ${errMsg}`;
          saveJobRecord(job);
          emitProgress(job, true);
          return;
        }
      }

      // All chunks finished
      job.status = "completed";
      job.pauseReason = null;
      job.errorCode = null;
      job.errorMessage = null;
      job.finishedAt = new Date().toISOString();
      saveJobRecord(job);
      emitProgress(job, true);
    } finally {
      ctrl.running = false;
      activeRuns.delete(jobId);
    }
  })();

  return job;
}
