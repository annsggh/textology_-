import React, { useDeferredValue, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ScanSearch,
} from "lucide-react";
import type { DocumentCategory, ToolId } from "../types/textology";
import type { EditorialIssue, EditorialIssueCategory } from "../types/textology";
import {
  analyzeTextMetrics,
  compareTextMetrics,
  hashTextVersion,
  type VersionedAnalysisEntry,
} from "../utils/textMetrics";
import { isValidEditorialIssueRange } from "../utils/editorialIssues";

interface AnalysisPanelProps {
  text: string;
  title?: string;
  analysisEntry?: VersionedAnalysisEntry;
  onRunAnalysis?: (targetText: string, force?: boolean) => void;
  comparisonSourceText?: string;
  toolUsed?: ToolId;
  documentCategory?: DocumentCategory;
  onSendToEditor?: (text: string) => void;
  onSelectIssue?: (issue: EditorialIssue) => void;
}

interface HighlightSpan {
  start: number;
  end: number;
  issue: EditorialIssue;
}

const ISSUE_CATEGORY_LABELS: Record<EditorialIssueCategory, string> = {
  spelling: "Орфография",
  punctuation: "Пунктуация",
  grammar: "Грамматика",
  style: "Стиль",
  repetition: "Повтор",
  boilerplate: "Канцеляризм / шаблон",
  logic: "Логика / смысл",
  clarity: "Ясность",
};

const ISSUE_CATEGORY_CLASSES: Record<EditorialIssueCategory, string> = {
  spelling: "bg-rose-100 text-rose-950 border-rose-400",
  punctuation: "bg-orange-100 text-orange-950 border-orange-400",
  grammar: "bg-amber-100 text-amber-950 border-amber-400",
  style: "bg-violet-100 text-violet-950 border-violet-400",
  repetition: "bg-cyan-100 text-cyan-950 border-cyan-400",
  boilerplate: "bg-fuchsia-100 text-fuchsia-950 border-fuchsia-400",
  logic: "bg-red-100 text-red-950 border-red-500",
  clarity: "bg-blue-100 text-blue-950 border-blue-400",
};

const ISSUE_SEVERITY_LABELS = {
  low: "Незначительное",
  medium: "Умеренное",
  high: "Существенное",
} as const;

function formatAnalyzedTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const AnalysisPanel: React.FC<AnalysisPanelProps> = ({
  text,
  title,
  analysisEntry,
  onRunAnalysis,
  comparisonSourceText,
  toolUsed,
  documentCategory = "Курсовая работа",
  onSendToEditor,
  onSelectIssue,
}) => {
  const [showHighlights, setShowHighlights] = useState(true);
  const [highlightOffset, setHighlightOffset] = useState(0);

  const deferredText = useDeferredValue(text);
  const currentHash = useMemo(() => (text.trim() ? hashTextVersion(text) : ""), [text]);
  const metrics = useMemo(() => analyzeTextMetrics(deferredText), [deferredText]);

  // Strict version binding: never display AI output that does not match current text hash
  const isMatchingVersion = Boolean(analysisEntry && analysisEntry.textHash === currentHash);
  const isAnalyzing = isMatchingVersion && analysisEntry?.status === "loading";
  const error = isMatchingVersion && analysisEntry?.status === "error" ? analysisEntry.error : null;
  const aiResult =
    isMatchingVersion && analysisEntry?.status === "success" ? analysisEntry.result : null;

  const comparisonReport = useMemo(() => {
    if (
      !comparisonSourceText ||
      !comparisonSourceText.trim() ||
      comparisonSourceText === deferredText ||
      !toolUsed
    ) {
      return null;
    }
    const sourceMetrics = analyzeTextMetrics(comparisonSourceText);
    return compareTextMetrics(sourceMetrics, metrics, toolUsed, documentCategory);
  }, [comparisonSourceText, documentCategory, metrics, deferredText, toolUsed]);

  const HIGHLIGHT_WINDOW_CHARS = 35000;
  const safeHighlightOffset =
    highlightOffset >= deferredText.length ? 0 : highlightOffset;
  const highlightSlice = useMemo(
    () =>
      deferredText.length > HIGHLIGHT_WINDOW_CHARS
        ? deferredText.slice(safeHighlightOffset, safeHighlightOffset + HIGHLIGHT_WINDOW_CHARS)
        : deferredText,
    [deferredText, safeHighlightOffset]
  );

  const highlightSpans = useMemo(() => {
    if (!showHighlights || !aiResult) return [];
    const sliceEnd = safeHighlightOffset + highlightSlice.length;
    const candidates = aiResult.issues
      .filter(
        (issue) =>
          isValidEditorialIssueRange(deferredText, issue) &&
          issue.start >= safeHighlightOffset &&
          issue.end <= sliceEnd
      )
      .sort((a, b) => a.start - b.start || b.end - a.end);
    const nonOverlapping = candidates.reduce<EditorialIssue[]>((accepted, issue) => {
      const previous = accepted[accepted.length - 1];
      if (!previous || issue.start >= previous.end) accepted.push(issue);
      return accepted;
    }, []);
    return nonOverlapping
      .map((issue) => ({
        start: issue.start - safeHighlightOffset,
        end: issue.end - safeHighlightOffset,
        issue,
      }));
  }, [aiResult, deferredText, highlightSlice.length, safeHighlightOffset, showHighlights]);

  const handleRunClick = (force: boolean) => {
    if (!text.trim() || !onRunAnalysis) return;
    onRunAnalysis(text, force);
  };

  const navigateToIssue = (issue: EditorialIssue) => {
    if (deferredText.length > HIGHLIGHT_WINDOW_CHARS) {
      setHighlightOffset(Math.floor(issue.start / HIGHLIGHT_WINDOW_CHARS) * HIGHLIGHT_WINDOW_CHARS);
    }
    onSelectIssue?.(issue);
  };

  if (!text.trim()) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
        <p className="text-sm font-semibold text-slate-900">Нет текста для анализа</p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Вставьте академический текст для локальных подсчётов и редакторского анализа.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Action & Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">
            {title || "Анализ текста и редакторские замечания"}
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {metrics.wordCount} слов · {metrics.charCount} символов ({metrics.charNoSpaces} без
            пробелов) · {metrics.sentenceCount} предложений по эвристическому подсчёту
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {isAnalyzing
              ? `Статус: Анализируем текст · версия ${currentHash.slice(0, 10)}`
              : aiResult
                ? `Последний AI-анализ: ${formatAnalyzedTimestamp(aiResult.analyzedAt)} · версия ${aiResult.versionHash.slice(0, 10)}`
                : error
                  ? `Ошибка AI-анализа для версии ${currentHash.slice(0, 10)}`
                  : `Локальные метрики рассчитаны мгновенно · версия ${currentHash.slice(0, 10)}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onSendToEditor && (
            <button
              type="button"
              onClick={() => onSendToEditor(text)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Улучшить в редакторе</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}

          {onRunAnalysis && (
            <button
              type="button"
              onClick={() => handleRunClick(Boolean(aiResult || error))}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Анализируем текст...</span>
                </>
              ) : aiResult ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Повторить анализ</span>
                </>
              ) : (
                <>
                  <ScanSearch className="h-3.5 w-3.5" />
                  <span>Запустить AI-анализ</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* One count from validated findings plus three descriptive local text metrics */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          {/* 1. Exact, source-bound editorial findings */}
          <div className="pt-1 sm:pt-0 sm:pr-5 space-y-2">
            <div className="text-xs font-medium text-slate-500">Точные замечания</div>
            {isAnalyzing ? (
              <div className="space-y-1.5">
                <div className="h-7 w-24 bg-slate-100 rounded animate-pulse" />
                <div className="text-[11px] text-blue-900">Анализируем текст...</div>
              </div>
            ) : aiResult ? (
              <>
                <div className="text-2xl font-bold text-slate-900 tabular-nums">
                  {aiResult.issues.length}
                </div>
                <div className="text-[11px] text-slate-500">
                  Точные цитаты с проверенными диапазонами
                </div>
              </>
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold text-slate-400 tabular-nums">—</div>
                <div className="text-[11px] text-slate-500">
                  Нажмите «Запустить AI-анализ»
                </div>
              </div>
            )}
          </div>

          {/* 2. Local stop-word count */}
          <div className="pt-4 sm:pt-0 sm:px-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">
              Служебные и короткие слова
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.waterPercent}%
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {metrics.waterCount} из {metrics.wordCount} слов по локальному списку
            </div>
          </div>

          {/* 3. Local stem repetition heuristic */}
          <div className="pt-4 sm:pt-0 sm:px-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">
              Индекс повторяемости основ
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.spamPercent}%
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              Локальная эвристика, не оценка качества или SEO
            </div>
          </div>

          {/* 4. Stem diversity */}
          <div className="pt-4 sm:pt-0 sm:pl-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">
              Разнообразие основ (эвристика)
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.lexicalDiversityPercent}%
              </span>
              <span className="text-xs text-slate-600">уникальных основ</span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              Ср. предложение: {metrics.avgSentenceLength} сл. (разброс ±
              {metrics.sentenceLengthStdDev})
            </div>
          </div>
        </div>
      </div>

      {/* Source vs. Edited Metrics Comparison */}
      {comparisonReport && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-semibold text-slate-900">
              Сравнение показателей: исходный текст и обработанная версия
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Формальные подсчёты исходного и обработанного текста; не оценка качества
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-5 font-semibold">Показатель</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Исходный</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Результат</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Сдвиг</th>
                  <th className="py-2.5 px-5 font-semibold">Интерпретация в контексте</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comparisonReport.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                      {item.label}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {item.sourceValue}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {item.editedValue}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right tabular-nums font-semibold whitespace-nowrap ${
                        item.tone === "positive"
                          ? "text-teal-800"
                          : item.tone === "attention"
                            ? "text-amber-800"
                            : "text-slate-600"
                      }`}
                    >
                      {item.deltaLabel}
                    </td>
                    <td className="py-2.5 px-5 text-slate-600 leading-relaxed min-w-[260px]">
                      {item.interpretation}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 text-xs text-slate-600 leading-relaxed">
            {comparisonReport.contextualSummary}
          </div>
        </section>
      )}

      {/* Non-blocking Error Banner for Level B */}
      {error && (
        <div
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-start justify-between gap-4"
          role="alert"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-semibold text-rose-950">Ошибка AI-анализа текста</div>
              <p className="text-xs text-rose-800">{error}</p>
            </div>
          </div>
          {onRunAnalysis && (
            <button
              type="button"
              onClick={() => handleRunClick(true)}
              className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer whitespace-nowrap"
            >
              Повторить анализ
            </button>
          )}
        </div>
      )}

      {/* Level B: Gemini Detailed Stylometric & Editorial Breakdown */}
      {aiResult && !isAnalyzing && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                Редакторский AI-разбор
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">{aiResult.summary}</p>
            </div>
          </div>

          {aiResult.analysisSampled && (
            <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-950">
              AI-разбор выполнен по выборке из начала, середины и конца документа (
              {aiResult.analysisInputChars.toLocaleString("ru-RU")} символов передано модели), а не
              по каждому фрагменту. Локальные числовые показатели рассчитаны по полному тексту.
            </p>
          )}

          {/* Text observations grounded in the supplied text */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900">Стилистические особенности</h4>
              {aiResult.styleFeatures.length === 0 ? (
                <p className="text-xs text-slate-500">
                  В этом разборе особенности стиля не перечислены.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {aiResult.styleFeatures.map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900">Повторяющиеся конструкции</h4>
              {aiResult.repetitivePatterns.length === 0 ? (
                <p className="text-xs text-slate-500">
                  В этом разборе конкретные повторы не отмечены.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {aiResult.repetitivePatterns.map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900">
                Академическое изложение и замечания для автора
              </h4>
              {aiResult.academicNotes.length === 0 ? (
                <p className="text-xs text-slate-500">
                  В этом разборе замечания по академическому стилю не перечислены.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {aiResult.academicNotes.map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-teal-700" />
                <h4 className="text-xs font-semibold text-slate-900">Сильные стороны текста</h4>
              </div>
              {aiResult.textStrengths.length === 0 ? (
                <p className="text-xs text-slate-500">
                В этом разборе конкретные сильные стороны не отмечены.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                {aiResult.textStrengths.map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
            {/* Template / Boilerplate Indicators with Quotes */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>                Возможные шаблонные обороты</span>
              </div>

              {aiResult.templateObservations.length === 0 ? (
                <p className="text-xs text-slate-500">
                  В этом разборе не приведено точных примеров шаблонных оборотов.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {aiResult.templateObservations.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                    >
                      <div className="text-xs font-semibold text-slate-900">{item.label}</div>
                      {item.quote && (
                        <div className="text-xs font-mono text-slate-700 bg-white border border-slate-200 rounded px-2 py-1">
                          «{item.quote}»
                        </div>
                      )}
                      <p className="text-xs text-slate-600 leading-relaxed">{item.explanation}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Concrete Improvement Recommendations */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <CheckCircle2 className="h-4 w-4 text-blue-800" />
                <span>Рекомендации по редактуре</span>
              </div>
              {aiResult.editorialRecommendations.length === 0 ? (
                <p className="text-xs text-slate-500">
                  В этом разборе дополнительные рекомендации не перечислены.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {aiResult.editorialRecommendations.map((rec, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {rec}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <p className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
            Анализ отражает только редакторские наблюдения по переданному тексту. Он не определяет
            авторство и не выполняет поиск совпадений, проверку источников или сверку с
            требованиями конкретного вуза.
          </p>
        </section>
      )}

      {/* Problematic Fragments Highlighting in Text */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Подсветка проблемных мест в тексте
            </h3>
            <p className="text-xs text-slate-500">
              Наведите курсор на выделенный фрагмент, чтобы увидеть причину замечания
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!aiResult && onRunAnalysis && (
              <button
                type="button"
                onClick={() => handleRunClick(Boolean(error))}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {isAnalyzing ? "Анализируем..." : error ? "Повторить анализ" : "Запустить анализ"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHighlights((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {showHighlights ? (
                <>
                  <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                  <span>Скрыть подсветку</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5 text-slate-500" />
                  <span>Показать подсветку</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
          {(Object.keys(ISSUE_CATEGORY_LABELS) as EditorialIssueCategory[]).map((category) => (
            <span key={category} className="inline-flex items-center gap-1.5">
              <span
                className={`h-2.5 w-2.5 rounded-xs border ${ISSUE_CATEGORY_CLASSES[category]}`}
              />
              <span>{ISSUE_CATEGORY_LABELS[category]}</span>
            </span>
          ))}
          <span className="ml-auto text-slate-500 tabular-nums">
            Выделено фрагментов:{" "}
            {isAnalyzing
              ? "анализируется"
              : aiResult
                ? aiResult.issues.length
                : error
                  ? "ошибка анализа"
                  : "анализ не запускался"}
          </span>
        </div>

        {aiResult && aiResult.issues.length === 0 && (
          <p className="px-5 py-3 border-b border-slate-100 bg-amber-50/60 text-xs leading-relaxed text-amber-950">
            {aiResult.issueCandidateCount
              ? `AI вернул ${aiResult.issueCandidateCount} замечаний, но ни одно не удалось надёжно привязать к исходному тексту.`
              : "AI-анализ не вернул конкретных замечаний с проверяемыми цитатами."}{" "}
            Нулевая подсветка не означает, что в тексте гарантированно нет ошибок.
          </p>
        )}
        {aiResult && aiResult.issueUnmappedCount! > 0 && aiResult.issues.length > 0 && (
          <p className="px-5 py-2 border-b border-slate-100 text-xs text-amber-900">
            Ещё {aiResult.issueUnmappedCount} замечаний не выделено: их цитаты не удалось точно
            сопоставить с исходным текстом.
          </p>
        )}
        {!aiResult && !isAnalyzing && !error && (
          <p className="px-5 py-3 border-b border-slate-100 text-xs text-slate-600">
            Запустите AI-анализ. Без результата число выделений не является оценкой качества текста.
          </p>
        )}

        {deferredText.length > HIGHLIGHT_WINDOW_CHARS && (
          <div className="px-5 py-2 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span className="tabular-nums">
              Показан участок символов {(safeHighlightOffset + 1).toLocaleString("ru-RU")}–
              {Math.min(
                safeHighlightOffset + HIGHLIGHT_WINDOW_CHARS,
                deferredText.length
              ).toLocaleString("ru-RU")}{" "}
              из {deferredText.length.toLocaleString("ru-RU")}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeHighlightOffset === 0}
                onClick={() =>
                  setHighlightOffset((prev) => Math.max(0, prev - HIGHLIGHT_WINDOW_CHARS))
                }
                className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                ← Предыдущий участок
              </button>
              <button
                type="button"
                disabled={safeHighlightOffset + HIGHLIGHT_WINDOW_CHARS >= deferredText.length}
                onClick={() =>
                  setHighlightOffset((prev) =>
                    prev + HIGHLIGHT_WINDOW_CHARS < deferredText.length
                      ? prev + HIGHLIGHT_WINDOW_CHARS
                      : prev
                  )
                }
                className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                Следующий участок →
              </button>
            </div>
          </div>
        )}

        {aiResult && aiResult.issues.length > 0 && (
          <div className="px-5 py-3 border-b border-slate-100 space-y-2">
            {aiResult.issues.map((issue) => (
              <article
                key={issue.id}
                className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5"
              >
                <div className="text-xs font-semibold text-slate-900">
                  {ISSUE_CATEGORY_LABELS[issue.category]} ·{" "}
                  {issue.severity
                    ? ISSUE_SEVERITY_LABELS[issue.severity]
                    : "Серьёзность не указана"} · «{issue.quote}»
                </div>
                <p className="text-xs leading-relaxed text-slate-600">{issue.explanation}</p>
                {issue.suggestion && (
                  <p className="text-xs text-slate-700">
                    Предложение: «{issue.suggestion}»
                  </p>
                )}
                {onSelectIssue && (
                  <button
                    type="button"
                    onClick={() => navigateToIssue(issue)}
                    className="text-[11px] font-semibold text-blue-900 hover:text-blue-700"
                  >
                    Перейти к проблеме в редакторе →
                  </button>
                )}
              </article>
            ))}
          </div>
        )}

        <div className="p-5 text-[15px] leading-[1.7] text-slate-900 whitespace-pre-wrap max-h-[360px] overflow-y-auto editor-scroll">
          {highlightSpans.length === 0 ? (
            highlightSlice
          ) : (
            (() => {
              const nodes: React.ReactNode[] = [];
              let cursor = 0;
              highlightSpans.forEach((span, idx) => {
                if (span.start > cursor) {
                  nodes.push(
                    <React.Fragment key={`t_${idx}`}>
                      {highlightSlice.slice(cursor, span.start)}
                    </React.Fragment>
                  );
                }
                nodes.push(
                  <mark
                    key={`m_${idx}`}
                    title={`${ISSUE_CATEGORY_LABELS[span.issue.category]}: ${span.issue.explanation}`}
                    className={`rounded-xs border-b px-0.5 ${ISSUE_CATEGORY_CLASSES[span.issue.category]}`}
                  >
                    {highlightSlice.slice(span.start, span.end)}
                  </mark>
                );
                cursor = span.end;
              });
              if (cursor < highlightSlice.length) {
                nodes.push(
                  <React.Fragment key="t_end">{highlightSlice.slice(cursor)}</React.Fragment>
                );
              }
              return nodes;
            })()
          )}
        </div>
      </section>

      {/* Local lexical counts and fixed-list matches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top Keywords Table */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-semibold text-slate-900">
              Частотность словесных основ (топ-10)
            </h3>
            <p className="text-xs text-slate-500">
              Локальный подсчёт после упрощённого русского стемминга; это не SEO-анализ.
            </p>
          </div>

          {metrics.topKeywords.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              Недостаточно значимых слов для построения таблицы частотности.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-5 font-semibold">Представительная словоформа</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Повторов</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Доля</th>
                    <th className="py-2.5 px-5 font-semibold text-right">Порог</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {metrics.topKeywords.map((kw) => (
                    <tr key={kw.word} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-5 font-medium text-slate-900">{kw.word}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">
                        {kw.count}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">
                        {kw.percent}%
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        {kw.isOverused ? (
                          <span className="font-semibold text-amber-700">Порог сработал</span>
                        ) : (
                          <span className="text-slate-500">Порог не сработал</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Water & Cliches Diagnostics */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-semibold text-slate-900">Стоп-слова и локальные фразы</h3>
            <p className="text-xs text-slate-500">
              Подсчёт слов по локальному списку; совпадения не доказывают, что фраза неуместна
            </p>
          </div>

          <div className="p-5 space-y-5 flex-1">
            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Частые стоп-слова в фрагменте
              </div>
              {metrics.topWaterWords.length === 0 ? (
                <p className="text-xs text-slate-500">Стоп-слова не выделены.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {metrics.topWaterWords.map((item) => (
                    <div
                      key={item.word}
                      className="px-3 py-1.5 flex items-center justify-between text-xs"
                    >
                      <span className="text-slate-800">{item.word}</span>
                      <span className="tabular-nums text-slate-500">{item.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Совпадения с локальным списком клише
              </div>
              {metrics.clichesFound.length === 0 ? (
                <p className="text-xs text-teal-800">
                  Совпадений с локальным списком нет.
                </p>
              ) : (
                <ul className="space-y-1 text-xs text-amber-900 list-disc pl-4">
                  {metrics.clichesFound.map((cliche) => (
                    <li key={cliche}>«{cliche}»</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
