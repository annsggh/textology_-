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
  ShieldCheck,
} from "lucide-react";
import type { DocumentCategory, ToolId } from "../types/textology";
import {
  analyzeTextMetrics,
  compareTextMetrics,
  hashTextVersion,
  lightStemRu,
  type VersionedAnalysisEntry,
} from "../utils/textMetrics";

interface AnalysisPanelProps {
  text: string;
  title?: string;
  analysisEntry?: VersionedAnalysisEntry;
  onRunAnalysis?: (targetText: string, force?: boolean) => void;
  comparisonSourceText?: string;
  toolUsed?: ToolId;
  documentCategory?: DocumentCategory;
  onSendToEditor?: (text: string) => void;
}

interface HighlightSpan {
  start: number;
  end: number;
  kind: "quote" | "cliche" | "repeat";
  reason: string;
}

function getWaterLevel(percent: number): { label: string; toneClass: string } {
  if (percent <= 18) {
    return { label: "Плотный текст", toneClass: "text-teal-800" };
  }
  if (percent <= 32) {
    return { label: "Умеренная вода", toneClass: "text-slate-700" };
  }
  return { label: "Высокая водность", toneClass: "text-amber-800" };
}

function getSpamLevel(percent: number): { label: string; toneClass: string } {
  if (percent <= 25) {
    return { label: "Норма", toneClass: "text-teal-800" };
  }
  if (percent <= 45) {
    return { label: "Повышена", toneClass: "text-amber-800" };
  }
  return { label: "Переспам", toneClass: "text-rose-800" };
}

function getAiTone(prob: number): { barClass: string; textClass: string } {
  if (prob < 35) {
    return { barClass: "bg-teal-600", textClass: "text-teal-800" };
  }
  if (prob < 65) {
    return { barClass: "bg-amber-500", textClass: "text-amber-800" };
  }
  return { barClass: "bg-rose-600", textClass: "text-rose-800" };
}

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

function buildProblemSpans(
  text: string,
  cliches: string[],
  overusedWords: Array<{ word: string; count: number }>,
  quotes: Array<{ quote: string; indicator: string }>
): HighlightSpan[] {
  if (!text) return [];
  const lower = text.toLowerCase().replace(/ё/g, "е");
  const candidates: HighlightSpan[] = [];

  // 1. Gemini-flagged quotes (highest priority)
  for (const item of quotes) {
    const q = item.quote.trim();
    if (q.length < 4) continue;
    const qNorm = q.toLowerCase().replace(/ё/g, "е");
    let pos = lower.indexOf(qNorm);
    while (pos !== -1) {
      candidates.push({
        start: pos,
        end: pos + q.length,
        kind: "quote",
        reason: `Признак шаблонности: ${item.indicator}`,
      });
      pos = lower.indexOf(qNorm, pos + q.length);
    }
  }

  // 2. Boilerplate clichés
  for (const cliche of cliches) {
    const cNorm = cliche.toLowerCase().replace(/ё/g, "е");
    let pos = lower.indexOf(cNorm);
    while (pos !== -1) {
      candidates.push({
        start: pos,
        end: pos + cliche.length,
        kind: "cliche",
        reason: `Шаблонная вводная конструкция: «${cliche}»`,
      });
      pos = lower.indexOf(cNorm, pos + cliche.length);
    }
  }

  // 3. Overused stems
  if (overusedWords.length > 0) {
    const stemMap = new Map<string, { word: string; count: number }>();
    for (const kw of overusedWords) {
      stemMap.set(lightStemRu(kw.word), kw);
    }
    const wordRegex = /[А-Яа-яЁёA-Za-z]+(?:-[А-Яа-яЁёA-Za-z]+)*/g;
    let match: RegExpExecArray | null;
    while ((match = wordRegex.exec(text)) !== null) {
      const stem = lightStemRu(match[0]);
      const kw = stemMap.get(stem);
      if (kw) {
        candidates.push({
          start: match.index,
          end: match.index + match[0].length,
          kind: "repeat",
          reason: `Частый повтор основы «${kw.word}» (${kw.count} раз)`,
        });
      }
    }
  }

  // Resolve overlaps by priority: quote > cliche > repeat, then earlier start
  const priority: Record<HighlightSpan["kind"], number> = {
    quote: 3,
    cliche: 2,
    repeat: 1,
  };
  candidates.sort((a, b) => {
    if (priority[b.kind] !== priority[a.kind]) {
      return priority[b.kind] - priority[a.kind];
    }
    return a.start - b.start;
  });

  const accepted: HighlightSpan[] = [];
  for (const span of candidates) {
    const overlaps = accepted.some((acc) => span.start < acc.end && span.end > acc.start);
    if (!overlaps) {
      accepted.push(span);
    }
  }

  return accepted.sort((a, b) => a.start - b.start);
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
}) => {
  const [showHighlights, setShowHighlights] = useState(true);
  const [highlightOffset, setHighlightOffset] = useState(0);

  const deferredText = useDeferredValue(text);
  const currentHash = useMemo(() => (text.trim() ? hashTextVersion(text) : ""), [text]);
  const metrics = useMemo(() => analyzeTextMetrics(deferredText), [deferredText]);
  const waterStatus = getWaterLevel(metrics.waterPercent);
  const spamStatus = getSpamLevel(metrics.spamPercent);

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
    if (!showHighlights) return [];
    const overused = metrics.topKeywords.filter((k) => k.isOverused);
    const quotes =
      aiResult?.aiIndicators
        .filter((i) => i.quote.trim().length > 0)
        .map((i) => ({ quote: i.quote, indicator: i.indicator })) || [];
    return buildProblemSpans(highlightSlice, metrics.clichesFound, overused, quotes).slice(0, 400);
  }, [aiResult, highlightSlice, metrics.clichesFound, metrics.topKeywords, showHighlights]);

  const handleRunClick = (force: boolean) => {
    if (!text.trim() || !onRunAnalysis) return;
    onRunAnalysis(text, force);
  };

  if (!text.trim()) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
        <p className="text-sm font-semibold text-slate-900">Нет текста для анализа</p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Вставьте фрагмент академического текста, чтобы рассчитать водность, заспамленность,
          ключевые слова и выполнить стилометрический AI-анализ.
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
            {title || "Анализ стиля, повторов и SEO-метрик"}
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {metrics.wordCount} слов · {metrics.charCount} символов ({metrics.charNoSpaces} без
            пробелов) · {metrics.sentenceCount} предложений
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

      {/* 4 Primary KPI Metrics (Level A instant + Level B orientation) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          {/* 1. Stylometric Orientation */}
          <div className="pt-1 sm:pt-0 sm:pr-5 space-y-2">
            <div className="text-xs font-medium text-slate-500">
              Ориентир шаблонности (ИИ)
            </div>
            {isAnalyzing ? (
              <div className="space-y-1.5">
                <div className="h-7 w-24 bg-slate-100 rounded animate-pulse" />
                <div className="text-[11px] text-blue-900">Анализируем текст...</div>
              </div>
            ) : aiResult ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span
                    className={`text-2xl font-bold tabular-nums ${
                      getAiTone(aiResult.aiProbability).textClass
                    }`}
                  >
                    {aiResult.aiProbability}%
                  </span>
                  <span className="text-xs font-medium text-slate-600 truncate">
                    {aiResult.verdictLabel}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${getAiTone(aiResult.aiProbability).barClass}`}
                    style={{ width: `${aiResult.aiProbability}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500">
                  Не является доказательством авторства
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

          {/* 2. Water */}
          <div className="pt-4 sm:pt-0 sm:px-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Водность текста</div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.waterPercent}%
              </span>
              <span className={`text-xs font-semibold ${waterStatus.toneClass}`}>
                {waterStatus.label}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {metrics.waterCount} стоп-слов · {metrics.clichesFound.length} шаблонных связок
            </div>
          </div>

          {/* 3. Spam / Keyword Stuffing */}
          <div className="pt-4 sm:pt-0 sm:px-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Заспамленность (SEO)</div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.spamPercent}%
              </span>
              <span className={`text-xs font-semibold ${spamStatus.toneClass}`}>
                {spamStatus.label}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              Классическая тошнота: {metrics.classicNausea} · Академ.:{" "}
              {metrics.academicNauseaPercent}%
            </div>
          </div>

          {/* 4. Lexical Diversity & Rhythm */}
          <div className="pt-4 sm:pt-0 sm:pl-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Лексическое разнообразие</div>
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
              Контекстная оценка изменений с учётом выбранного режима и типа работы («
              {documentCategory}»)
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
                Редакторский и стилометрический AI-разбор
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">{aiResult.summary}</p>
            </div>
          </div>

          {/* 4 Analytical Categories */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900">Стилистические особенности</h4>
              {aiResult.styleFeatures.length === 0 ? (
                <p className="text-xs text-slate-500">Особых отклонений не отмечено.</p>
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
                <p className="text-xs text-teal-800">
                  Навязчивых повторяющихся конструкций не выявлено.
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
                  Существенных замечаний по академическому стилю нет.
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
                <ShieldCheck className="h-4 w-4 text-teal-700" />
                <h4 className="text-xs font-semibold text-slate-900">
                  Признаки естественного авторского письма
                </h4>
              </div>
              {aiResult.humanIndicators.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Индивидуальные авторские особенности выражены слабо.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {aiResult.humanIndicators.map((item, idx) => (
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
                <span>Признаки избыточной шаблонности</span>
              </div>

              {aiResult.aiIndicators.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Выраженных признаков шаблонности не обнаружено.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {aiResult.aiIndicators.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                    >
                      <div className="text-xs font-semibold text-slate-900">{item.indicator}</div>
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
                <span>Конкретные рекомендации по улучшению</span>
              </div>
              {aiResult.seoRecommendations.length === 0 ? (
                <p className="text-xs text-slate-500">Дополнительных рекомендаций нет.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {aiResult.seoRecommendations.map((rec, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {rec}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <p className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
            Ориентир шаблонности (ИИ) отражает только формальную равномерность синтаксиса и наличие
            типовых речевых связок. Он не может служить надёжным процентом «искусственности» или
            доказательством авторства.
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

        <div className="px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-rose-200 border border-rose-300" />
            <span>Шаблонная фраза (AI-анализ)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-amber-200 border border-amber-300" />
            <span>Вводное клише</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-cyan-100 border border-cyan-300" />
            <span>Частый повтор основы</span>
          </span>
          <span className="ml-auto text-slate-500 tabular-nums">
            Выделено фрагментов: {highlightSpans.length}
          </span>
        </div>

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
                const cls =
                  span.kind === "quote"
                    ? "bg-rose-100 text-rose-950 border-b border-rose-400 rounded-xs px-0.5"
                    : span.kind === "cliche"
                      ? "bg-amber-100 text-amber-950 border-b border-amber-400 rounded-xs px-0.5"
                      : "bg-cyan-50 text-cyan-950 border-b border-cyan-400 rounded-xs px-0.5";
                nodes.push(
                  <mark key={`m_${idx}`} title={span.reason} className={cls}>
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

      {/* Deterministic SEO, Keywords & Water Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top Keywords Table */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-semibold text-slate-900">
              Ключевые слова и заспамленность (Топ-10)
            </h3>
            <p className="text-xs text-slate-500">
              Частота повторяемости значимых слов и основ в тексте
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
                    <th className="py-2.5 px-5 font-semibold">Слово (основа)</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Повторов</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Доля</th>
                    <th className="py-2.5 px-5 font-semibold text-right">Оценка</th>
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
                          <span className="font-semibold text-amber-700">Частый повтор</span>
                        ) : (
                          <span className="text-slate-500">Норма</span>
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
            <h3 className="text-sm font-semibold text-slate-900">Стоп-слова и «вода»</h3>
            <p className="text-xs text-slate-500">
              Служебные слова и вводные штампы, снижающие плотность мысли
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
                Обнаруженные клише и канцеляризмы
              </div>
              {metrics.clichesFound.length === 0 ? (
                <p className="text-xs text-teal-800">
                  Типовых вводных штампов не обнаружено.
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
