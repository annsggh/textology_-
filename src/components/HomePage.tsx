import React, { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileEdit,
  Minimize2,
  Maximize2,
  Repeat,
  Sparkles,
} from "lucide-react";
import {
  TOOLS_META,
  type HistoryEntry,
  type SavedDocument,
  type ToolId,
} from "../types/textology";
import { countWords } from "../utils/preservation";
import { formatRussianDate, SAMPLE_ACADEMIC_TEXT } from "../utils/storage";

interface HomePageProps {
  documents: SavedDocument[];
  history: HistoryEntry[];
  onStartEditing: (initialText?: string, tool?: ToolId) => void;
  onOpenDocument: (doc: SavedDocument) => void;
  onViewAllDocuments: () => void;
}

const TOOL_ICONS: Record<ToolId, React.ComponentType<{ className?: string }>> = {
  balanced_rewrite: FileEdit,
  academic_style: BookOpen,
  proofreading: CheckCircle2,
  shorten: Minimize2,
  expand: Maximize2,
  deduplicate: Repeat,
};

export const HomePage: React.FC<HomePageProps> = ({
  documents,
  history,
  onStartEditing,
  onOpenDocument,
  onViewAllDocuments,
}) => {
  const [quickText, setQuickText] = useState("");

  const totalProcessedWords = history.reduce((acc, item) => acc + item.sourceWordCount, 0);
  const recentDocuments = documents.slice(0, 4);
  const quickWordCount = countWords(quickText);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-8 py-8 sm:py-10 space-y-10">
      {/* Hero + Quick Input Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs">
          <div>
            <p className="text-xs font-semibold tracking-wide text-cyan-800 mb-3">
              Интеллектуальное редактирование академических текстов
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
              Сделаем ваш текст лучше
            </h1>
            <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
              Редактируйте учебные и научные материалы, сохраняя собственный стиль и смысл.
              Textology помогает довести формулировки курсовых, ВКР, рефератов и отчётов до
              академической ясности без подмены фактов и ссылок.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-100 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onStartEditing(quickText.trim() ? quickText : undefined, "balanced_rewrite")}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 active:bg-blue-950 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
            >
              <span>Начать редактирование</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onStartEditing(SAMPLE_ACADEMIC_TEXT, "balanced_rewrite")}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-4 w-4 text-cyan-700 shrink-0" />
              <span>Открыть учебный пример</span>
            </button>
          </div>
        </div>

        {/* Quick Text Input Panel */}
        <div className="lg:col-span-6 flex flex-col bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Быстрый ввод фрагмента</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {quickWordCount} {quickWordCount === 1 ? "слово" : "слов"}
            </span>
          </div>

          <textarea
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder="Вставьте абзац из курсовой, ВКР, доклада или отчёта по практике, чтобы сразу перейти к сбалансированному рерайту..."
            className="flex-1 min-h-[180px] w-full resize-none rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-800 placeholder:text-slate-400 leading-relaxed focus:bg-white focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 transition-colors"
          />

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setQuickText(SAMPLE_ACADEMIC_TEXT)}
              className="text-xs font-medium text-slate-600 hover:text-blue-900 underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              Подставить пример абзаца
            </button>

            <button
              type="button"
              onClick={() => onStartEditing(quickText, "balanced_rewrite")}
              disabled={!quickText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-800 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Перенести в редактор</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Usage Statistics Strip (Real local data, tabular numerals) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="pt-2 sm:pt-0 sm:pr-6">
            <div className="text-xs font-medium text-slate-500">Сохранённых работ</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {documents.length}
            </div>
            <div className="mt-1 text-xs text-slate-500">Хранятся локально в браузере</div>
          </div>

          <div className="pt-4 sm:pt-0 sm:px-6">
            <div className="text-xs font-medium text-slate-500">Выполнено обработок</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {history.length}
            </div>
            <div className="mt-1 text-xs text-slate-500">Запусков редактора с историей</div>
          </div>

          <div className="pt-4 sm:pt-0 sm:pl-6">
            <div className="text-xs font-medium text-slate-500">Отредактировано слов</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {totalProcessedWords.toLocaleString("ru-RU")}
            </div>
            <div className="mt-1 text-xs text-slate-500">Суммарный объём проверенного текста</div>
          </div>
        </div>
      </section>

      {/* Available Tools */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Инструменты редактирования</h2>
            <p className="text-sm text-slate-500">
              Выберите режим работы под конкретную задачу учебного текста
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {TOOLS_META.map((tool) => {
            const Icon = TOOL_ICONS[tool.id];
            const isDefault = tool.id === "balanced_rewrite";

            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onStartEditing(quickText.trim() ? quickText : undefined, tool.id)}
                className={`group text-left rounded-xl border p-5 transition-colors cursor-pointer flex flex-col justify-between ${
                  isDefault
                    ? "bg-white border-blue-200 hover:border-blue-400"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                        isDefault ? "bg-blue-50 text-blue-900" : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    {isDefault && (
                      <span className="text-xs font-semibold text-blue-800 whitespace-nowrap">
                        Основной режим
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 group-hover:text-blue-900 transition-colors">
                    {tool.title}
                  </h3>
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{tool.shortDesc}</p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-1.5 text-xs font-medium text-blue-800">
                  <span>Открыть в редакторе</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Documents */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Последние документы</h2>
            <p className="text-sm text-slate-500">
              Быстрый возврат к ранее сохранённым работам
            </p>
          </div>
          {documents.length > 0 && (
            <button
              type="button"
              onClick={onViewAllDocuments}
              className="text-sm font-semibold text-blue-900 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              Все работы
            </button>
          )}
        </div>

        {recentDocuments.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <p className="text-sm font-medium text-slate-900">Сохранённых документов пока нет</p>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              После обработки текста в редакторе нажмите «Сохранить работу», чтобы задать название и
              вернуться к материалу позже.
            </p>
            <button
              type="button"
              onClick={() => onStartEditing(undefined, "balanced_rewrite")}
              className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span>Перейти в редактор</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {recentDocuments.map((doc) => {
              const words = countWords(doc.editedText || doc.sourceText);
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onOpenDocument(doc)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{doc.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{doc.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{words} слов</span>
                      <span aria-hidden="true">·</span>
                      <span>Обновлён {formatRussianDate(doc.updatedAt)}</span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-blue-800 whitespace-nowrap shrink-0">
                    Открыть
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
