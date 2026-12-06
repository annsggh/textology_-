import React, { useDeferredValue, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
} from "lucide-react";
import {
  TOOLS_META,
  type DocumentCategory,
  type JobPublicSnapshot,
  type ProcessingResultState,
} from "../types/textology";
import { exportTextAsFile, type ExportFormat } from "../utils/fileImportExport";
import { countChars, countWords } from "../utils/preservation";
import {
  analyzeTextMetrics,
  type VersionedAnalysisEntry,
} from "../utils/textMetrics";

interface ResultPanelProps {
  result: ProcessingResultState | null;
  sourceText: string;
  documentTitle?: string;
  documentCategory: DocumentCategory;
  isProcessing: boolean;
  error: string | null;
  canUndo: boolean;
  activeJob?: JobPublicSnapshot | null;
  editedAnalysisEntry?: VersionedAnalysisEntry;
  onReplaceSource: () => void;
  onRetry: () => void;
  onUndo: () => void;
  onPauseJob?: () => void;
  onResumeJob?: () => void;
  onCancelJob?: () => void;
  onUpdateEditedText?: (nextText: string) => void;
  onRetryAnalysis?: () => void;
  onOpenFullAnalysis?: () => void;
}

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export const ResultPanel: React.FC<ResultPanelProps> = ({
  result,
  sourceText,
  documentTitle = "",
  documentCategory,
  isProcessing,
  error,
  canUndo,
  activeJob,
  editedAnalysisEntry,
  onReplaceSource,
  onRetry,
  onUndo,
  onPauseJob,
  onResumeJob,
  onCancelJob,
  onUpdateEditedText,
  onRetryAnalysis,
  onOpenFullAnalysis,
}) => {
  const [copied, setCopied] = useState(false);
  const [isEditingResult, setIsEditingResult] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleCopy = async () => {
    if (!result?.editedText) return;
    try {
      await navigator.clipboard.writeText(result.editedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!result?.editedText) return;
    setExportMenuOpen(false);
    setExporting(true);
    try {
      await exportTextAsFile(
        result.editedText,
        documentTitle.trim() || `${documentCategory} (Textology)`,
        format
      );
    } finally {
      setExporting(false);
    }
  };

  const deferredEditedText = useDeferredValue(result?.editedText || "");
  const deferredSourceText = useDeferredValue(sourceText);

  const editedWords = useMemo(
    () => (deferredEditedText ? countWords(deferredEditedText) : 0),
    [deferredEditedText]
  );
  const editedChars = result ? countChars(result.editedText) : 0;
  const sourceWords = useMemo(() => countWords(deferredSourceText), [deferredSourceText]);
  const wordDelta = editedWords - sourceWords;

  const toolTitle =
    result && TOOLS_META.find((t) => t.id === result.toolUsed)?.title;

  const editedMetrics = useMemo(
    () => (deferredEditedText ? analyzeTextMetrics(deferredEditedText) : null),
    [deferredEditedText]
  );
  const sourceMetrics = useMemo(
    () => (deferredSourceText.trim() ? analyzeTextMetrics(deferredSourceText) : null),
    [deferredSourceText]
  );

  // Strict version binding: never display analysis belonging to a different text hash
  const matchingEntry =
    result && editedAnalysisEntry && editedAnalysisEntry.textHash === result.textHash
      ? editedAnalysisEntry
      : undefined;

  const waterDelta =
    editedMetrics && sourceMetrics
      ? Number((editedMetrics.waterPercent - sourceMetrics.waterPercent).toFixed(1))
      : null;
  const spamDelta =
    editedMetrics && sourceMetrics
      ? Number((editedMetrics.spamPercent - sourceMetrics.spamPercent).toFixed(1))
      : null;
  const diversityDelta =
    editedMetrics && sourceMetrics
      ? Number(
          (editedMetrics.lexicalDiversityPercent - sourceMetrics.lexicalDiversityPercent).toFixed(1)
        )
      : null;

  const formatDelta = (val: number | null) => {
    if (val === null || val === 0) return "";
    return val > 0 ? ` (+${val}%)` : ` (${val}%)`;
  };

  const isJobRunning =
    activeJob?.status === "running" || activeJob?.status === "queued";
  const isJobPaused =
    activeJob?.status === "paused" || activeJob?.status === "failed";

  return (
    <section className="flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs h-full">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 whitespace-nowrap">Результат</h2>
          {toolTitle && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-slate-500 truncate">{toolTitle}</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onUpdateEditedText && (
            <button
              type="button"
              onClick={() => setIsEditingResult((v) => !v)}
              disabled={!result || isProcessing}
              title="Редактировать полученный результат вручную"
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:pointer-events-none ${
                isEditingResult
                  ? "border-blue-700 bg-blue-50 text-blue-900"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300"
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {isEditingResult ? "Просмотр" : "Править"}
              </span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              disabled={!result || isProcessing || exporting}
              title="Скачать итоговый документ"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>{exporting ? "Экспорт..." : "Скачать"}</span>
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>

            {exportMenuOpen && result && (
              <div className="absolute right-0 mt-1 w-40 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                <button
                  type="button"
                  onClick={() => handleExport("docx")}
                  className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Word (.docx)
                </button>
                <button
                  type="button"
                  onClick={() => handleExport("txt")}
                  className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Текст (.txt)
                </button>
                <button
                  type="button"
                  onClick={() => handleExport("md")}
                  className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Markdown (.md)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            disabled={!result || isProcessing}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-teal-700" />
                <span className="text-teal-800">Скопировано</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                <span className="hidden sm:inline">Копировать</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onReplaceSource}
            disabled={!result || isProcessing}
            title="Подставить результат в левую панель как новый исходный текст"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500" />
            <span className="hidden xl:inline">Заменить исходный</span>
          </button>

          <button
            type="button"
            onClick={onRetry}
            disabled={!sourceText.trim() || isProcessing}
            title="Повторная обработка"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-slate-500 ${isProcessing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Повторить</span>
          </button>

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo || isProcessing}
            title="Отменить последнее изменение"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
            <span className="hidden sm:inline">Отменить</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 p-4 overflow-y-auto editor-scroll space-y-4">
        {/* Chunked Long-Document Progress Strip */}
        {activeJob && (
          <div
            className={`rounded-lg border p-3.5 space-y-2.5 ${
              isJobPaused
                ? "border-amber-200 bg-amber-50/70"
                : activeJob.status === "completed"
                  ? "border-teal-200 bg-teal-50/60"
                  : "border-blue-200 bg-blue-50/70"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                {isJobRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-800 shrink-0" />
                ) : isJobPaused ? (
                  <Pause className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                )}
                <span>
                  {isJobRunning
                    ? "Пакетная обработка документа"
                    : isJobPaused
                      ? "Обработка приостановлена — прогресс сохранён"
                      : activeJob.status === "completed"
                        ? "Обработка большого документа завершена"
                        : "Обработка остановлена"}
                </span>
              </div>

              <span className="text-xs font-bold tabular-nums text-slate-800">
                {activeJob.progressPercent}% ({activeJob.completedChunks} из {activeJob.totalChunks})
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-white/90 border border-slate-200/80 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  isJobPaused
                    ? "bg-amber-500"
                    : activeJob.status === "completed"
                      ? "bg-teal-600"
                      : "bg-blue-700"
                }`}
                style={{ width: `${Math.max(2, activeJob.progressPercent)}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <div className="min-w-0 truncate">
                {activeJob.currentSection
                  ? `Раздел: ${activeJob.currentSection}`
                  : `Модель: ${activeJob.model}`}
              </div>
              <div className="tabular-nums whitespace-nowrap">
                Осталось фрагм.: {activeJob.remainingChunks}
                {activeJob.totalTokens > 0
                  ? ` · Токены: ${activeJob.totalTokens.toLocaleString("ru-RU")}`
                  : ""}
              </div>
            </div>

            {activeJob.pauseReason && (
              <p className="text-xs text-amber-950 leading-relaxed">{activeJob.pauseReason}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {isJobRunning && onPauseJob && (
                <button
                  type="button"
                  onClick={onPauseJob}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>Пауза</span>
                </button>
              )}

              {isJobPaused && onResumeJob && (
                <button
                  type="button"
                  onClick={onResumeJob}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-900 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Продолжить с места остановки</span>
                </button>
              )}

              {(isJobRunning || isJobPaused) && onCancelJob && (
                <button
                  type="button"
                  onClick={onCancelJob}
                  className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  <Square className="h-3 w-3" />
                  <span>Отменить</span>
                </button>
              )}
            </div>
          </div>
        )}

        {isProcessing && !activeJob ? (
          <div className="space-y-3 py-2" aria-busy="true" aria-label="Выполняется обработка текста">
            <div className="flex items-center gap-2 text-xs font-medium text-blue-900">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              <span>Обрабатываем формулировки и проверяем терминологию...</span>
            </div>
            <div className="space-y-2.5 pt-2">
              <div className="h-4 bg-slate-100 rounded w-11/12 animate-pulse" />
              <div className="h-4 bg-slate-100 rounded w-full animate-pulse" />
              <div className="h-4 bg-slate-100 rounded w-5/6 animate-pulse" />
              <div className="h-4 bg-slate-100 rounded w-4/5 animate-pulse" />
              <div className="h-4 bg-slate-100 rounded w-full animate-pulse mt-4" />
              <div className="h-4 bg-slate-100 rounded w-3/4 animate-pulse" />
            </div>
          </div>
        ) : isProcessing && activeJob && !result ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-5 text-xs text-slate-600 leading-relaxed">
            Документ разделён на {activeJob.totalChunks} смысловых фрагментов с учётом глав,
            разделов, таблиц и библиографии. Прогресс каждого обработанного фрагмента сохраняется
            автоматически на сервере — при паузе или сетевом сбое можно продолжить с места
            остановки.
          </div>
        ) : error && !activeJob ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 space-y-3" role="alert">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-rose-950">
                  Не удалось обработать текст
                </div>
                <p className="text-xs text-rose-800 leading-relaxed">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRetry}
              disabled={!sourceText.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Повторить запрос</span>
            </button>
          </div>
        ) : !result ? (
          <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center px-4">
            <div className="max-w-xs space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                Здесь появится отредактированный текст
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Вставьте текст или загрузите целый файл ВКР (.docx / .txt / .md), выберите режим
                обработки и нажмите «Обработать текст».
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Edited Text (Editable or Read-only scrollable view) */}
            {isEditingResult && onUpdateEditedText ? (
              <textarea
                value={result.editedText}
                onChange={(e) => onUpdateEditedText(e.target.value)}
                rows={14}
                className="w-full min-h-[300px] max-h-[540px] resize-y rounded-lg border border-blue-300 bg-white p-4 text-[15px] leading-[1.68] text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 editor-scroll"
              />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 text-[15px] leading-[1.68] text-slate-900 whitespace-pre-wrap select-text max-h-[540px] overflow-y-auto editor-scroll">
                {result.editedText}
              </div>
            )}

            {/* Changes Summary */}
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">Краткое описание изменений</div>
              <p className="text-xs text-slate-600 leading-relaxed">{result.changesSummary}</p>
            </div>

            {/* Automatic Two-Level Quality & SEO Strip */}
            {editedMetrics && (
              <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <BarChart3 className="h-3.5 w-3.5 text-blue-900 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900">
                      Показатели качества и SEO
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">
                      · {documentCategory}
                    </span>
                  </div>
                  {onOpenFullAnalysis && (
                    <button
                      type="button"
                      onClick={onOpenFullAnalysis}
                      className="text-[11px] font-semibold text-blue-900 hover:text-blue-700 cursor-pointer whitespace-nowrap"
                    >
                      Подробный разбор и сравнение →
                    </button>
                  )}
                </div>

                {/* Level A: Instant Local Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 border-b border-slate-100">
                  <div className="p-3 space-y-0.5">
                    <div className="text-[11px] text-slate-500">Водность</div>
                    <div className="text-sm font-bold text-slate-900 tabular-nums">
                      {editedMetrics.waterPercent}%
                      {waterDelta !== null && waterDelta !== 0 && (
                        <span className="text-[11px] font-medium text-slate-500">
                          {formatDelta(waterDelta)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-3 space-y-0.5">
                    <div className="text-[11px] text-slate-500">Заспамленность</div>
                    <div className="text-sm font-bold text-slate-900 tabular-nums">
                      {editedMetrics.spamPercent}%
                      {spamDelta !== null && spamDelta !== 0 && (
                        <span className="text-[11px] font-medium text-slate-500">
                          {formatDelta(spamDelta)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-3 space-y-0.5">
                    <div className="text-[11px] text-slate-500">Разнообразие</div>
                    <div className="text-sm font-bold text-slate-900 tabular-nums">
                      {editedMetrics.lexicalDiversityPercent}%
                      {diversityDelta !== null && diversityDelta !== 0 && (
                        <span className="text-[11px] font-medium text-slate-500">
                          {formatDelta(diversityDelta)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-3 space-y-0.5">
                    <div className="text-[11px] text-slate-500">Ритм и штампы</div>
                    <div className="text-xs font-semibold text-slate-900 tabular-nums pt-0.5">
                      {editedMetrics.avgSentenceLength} сл./фраз. ·{" "}
                      {editedMetrics.clichesFound.length} клише
                    </div>
                  </div>
                </div>

                {editedMetrics.topKeywords.length > 0 && (
                  <div className="px-3.5 py-2 border-b border-slate-100 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700">Частые основы: </span>
                    {editedMetrics.topKeywords
                      .slice(0, 5)
                      .map((kw) => `${kw.word} (${kw.count})`)
                      .join(" · ")}
                  </div>
                )}

                {/* Level B: Asynchronous AI Analysis */}
                <div className="p-3.5 space-y-2">
                  {matchingEntry?.status === "loading" ? (
                    <div className="flex items-center gap-2 text-xs text-blue-900">
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      <span className="font-medium">Анализируем текст</span>
                      <span className="text-slate-500">
                        · оцениваем стиль, повторы и даём рекомендации
                      </span>
                    </div>
                  ) : matchingEntry?.status === "error" ? (
                    <div className="rounded-md border border-rose-200 bg-rose-50/80 p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-rose-900 min-w-0 flex-1">
                        <span className="font-semibold">AI-анализ не завершён: </span>
                        {matchingEntry.error}
                      </div>
                      {onRetryAnalysis && (
                        <button
                          type="button"
                          onClick={onRetryAnalysis}
                          className="inline-flex items-center gap-1 rounded bg-rose-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-800 cursor-pointer shrink-0"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Повторить анализ</span>
                        </button>
                      )}
                    </div>
                  ) : matchingEntry?.status === "success" && matchingEntry.result ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="text-slate-800">
                          <span className="font-semibold">Стилометрический ориентир: </span>
                          <span className="font-bold tabular-nums text-slate-900">
                            {matchingEntry.result.aiProbability}%
                          </span>
                          <span className="text-slate-500">
                            {" "}
                            · {matchingEntry.result.verdictLabel} (не является доказательством
                            авторства)
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          Проверено в {formatTime(matchingEntry.result.analyzedAt)}
                        </span>
                      </div>

                      {matchingEntry.result.summary && (
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {matchingEntry.result.summary}
                        </p>
                      )}

                      {(matchingEntry.result.academicNotes.length > 0 ||
                        matchingEntry.result.seoRecommendations.length > 0) && (
                        <div className="pt-1 space-y-1 text-[11px] text-slate-700">
                          {matchingEntry.result.academicNotes[0] && (
                            <div>
                              <span className="font-semibold text-slate-800">
                                Замечание редактора:{" "}
                              </span>
                              {matchingEntry.result.academicNotes[0]}
                            </div>
                          )}
                          {matchingEntry.result.seoRecommendations[0] && (
                            <div>
                              <span className="font-semibold text-slate-800">Рекомендация: </span>
                              {matchingEntry.result.seoRecommendations[0]}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>AI-анализ для этой версии ещё не запускался.</span>
                      {onRetryAnalysis && (
                        <button
                          type="button"
                          onClick={onRetryAnalysis}
                          className="text-xs font-semibold text-blue-900 hover:text-blue-700 cursor-pointer"
                        >
                          Запустить AI-анализ
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Model Warnings & Formal Preservation Verification */}
            {result.modelWarnings.length > 0 || result.preservationReport.hasDiscrepancies ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>Требуется внимание автора</span>
                </div>

                {result.preservationReport.issues.map((issue) => (
                  <div key={issue.category} className="text-xs text-amber-900 space-y-0.5">
                    <div className="font-medium">{issue.label} — не найдены в точном виде:</div>
                    <div className="text-amber-800 font-mono text-[11px] break-words">
                      {issue.missingItems.join(", ")}
                    </div>
                  </div>
                ))}

                {result.modelWarnings.length > 0 && (
                  <ul className="list-disc pl-4 space-y-1 text-xs text-amber-900">
                    {result.modelWarnings.map((warning, idx) => (
                      <li key={idx}>{warning}</li>
                    ))}
                  </ul>
                )}

                <p className="pt-1.5 border-t border-amber-200/80 text-[11px] text-amber-900/90 leading-relaxed">
                  Автоматическая проверка контролирует только формальное наличие защищённых
                  фрагментов, чисел, дат, имён, терминов и ссылок, но не гарантирует смысловую
                  точность — проверьте итоговый текст самостоятельно.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>Формальная проверка пройдена</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Защищённые фрагменты, числа, даты, имена, термины и ссылки формально обнаружены в
                  итоговом тексте. Автоматическая сверка не гарантирует сохранность смысла —
                  обязательно перечитайте результат.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer Counters */}
      <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        {result ? (
          <>
            <div className="flex items-center gap-2 tabular-nums">
              <span>{editedWords.toLocaleString("ru-RU")} слов</span>
              <span aria-hidden="true">·</span>
              <span>{editedChars.toLocaleString("ru-RU")} символов</span>
            </div>
            <div className="tabular-nums text-[11px] font-medium text-slate-600">
              {wordDelta === 0
                ? "Объём без изменений"
                : wordDelta > 0
                  ? `+${wordDelta.toLocaleString("ru-RU")} слов к исходному`
                  : `${wordDelta.toLocaleString("ru-RU")} слов к исходному`}
            </div>
          </>
        ) : (
          <span className="text-xs text-slate-400">Ожидание обработки</span>
        )}
      </div>
    </section>
  );
};
