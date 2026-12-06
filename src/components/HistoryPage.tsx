import React, { useMemo, useState } from "react";
import { ArrowUpRight, Clock, Trash2 } from "lucide-react";
import { TONE_LABELS, TOOLS_META, type HistoryEntry } from "../types/textology";
import { formatRussianDate } from "../utils/storage";
import { ComparisonView } from "./ComparisonView";

interface HistoryPageProps {
  history: HistoryEntry[];
  onRestoreEntry: (entry: HistoryEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearHistory: () => void;
  onGoToEditor: () => void;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  history,
  onRestoreEntry,
  onDeleteEntry,
  onClearHistory,
  onGoToEditor,
}) => {
  const [toolFilter, setToolFilter] = useState<string>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    if (toolFilter === "all") return history;
    return history.filter((item) => item.tool === toolFilter);
  }, [history, toolFilter]);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">История операций</h1>
          <p className="mt-1 text-sm text-slate-500">
            Журнал выполненных обработок текста с возможностью сравнения и восстановления в редактор
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Очистить всё
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Отмена
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:text-rose-700 hover:border-rose-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Очистить историю</span>
              </button>
            )}
          </div>
        )}
      </div>

      {history.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setToolFilter("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              toolFilter === "all"
                ? "bg-blue-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            Все режимы
          </button>
          {TOOLS_META.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => setToolFilter(tool.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                toolFilter === tool.id
                  ? "bg-blue-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {tool.title}
            </button>
          ))}
        </div>
      )}

      {history.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <Clock className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">История пока пуста</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Каждая успешная обработка текста через Gemini API автоматически сохраняется здесь, чтобы
            вы могли вернуться к прошлым редакциям.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onGoToEditor}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 transition-colors cursor-pointer"
            >
              <span>Перейти в редактор</span>
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm font-medium text-slate-900">Нет операций для выбранного инструмента</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((entry) => {
            const toolTitle = TOOLS_META.find((t) => t.id === entry.tool)?.title || entry.tool;
            const delta = entry.editedWordCount - entry.sourceWordCount;
            const isExpanded = expandedId === entry.id;

            return (
              <article
                key={entry.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs"
              >
                <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {entry.documentTitle || "Фрагмент без названия"}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-blue-900">{toolTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span>{TONE_LABELS[entry.tone]} тональность</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {entry.sourceWordCount} → {entry.editedWordCount} слов (
                        {delta >= 0 ? `+${delta}` : delta})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRussianDate(entry.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                      {entry.changesSummary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isExpanded ? "Скрыть сравнение" : "Сравнить версии"}
                    </button>

                    <button
                      type="button"
                      onClick={() => onRestoreEntry(entry)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Открыть в редакторе</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.id)}
                      title="Удалить запись"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-200 p-4 bg-slate-50">
                    <ComparisonView sourceText={entry.sourceText} editedText={entry.editedText} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
