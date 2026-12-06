import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buildComparisonDiff, type DiffSegment } from "../utils/diff";
import { countWords } from "../utils/preservation";

interface ComparisonViewProps {
  sourceText: string;
  editedText: string;
}

const BLOCKS_PER_PAGE = 35;

function renderSegments(segments: DiffSegment[], side: "left" | "right") {
  if (segments.length === 0) {
    return <span className="text-xs italic text-slate-400">— (блок отсутствует)</span>;
  }

  return segments.map((seg, idx) => {
    if (seg.kind === "equal") {
      return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
    }
    if (seg.kind === "removed" && side === "left") {
      return (
        <del
          key={idx}
          className="bg-rose-100/90 text-rose-950 line-through decoration-rose-500 rounded-[2px] px-0.5"
        >
          {seg.text}
        </del>
      );
    }
    if (seg.kind === "added" && side === "right") {
      return (
        <ins
          key={idx}
          className="bg-emerald-100/90 text-emerald-950 no-underline border-b border-emerald-400 rounded-[2px] px-0.5"
        >
          {seg.text}
        </ins>
      );
    }
    if (seg.kind === "modified") {
      return (
        <mark
          key={idx}
          className="bg-amber-100/90 text-amber-950 border-b border-amber-400 rounded-[2px] px-0.5"
        >
          {seg.text}
        </mark>
      );
    }
    return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
  });
}

export const ComparisonView: React.FC<ComparisonViewProps> = ({ sourceText, editedText }) => {
  const deferredSource = useDeferredValue(sourceText);
  const deferredEdited = useDeferredValue(editedText);

  const [onlyChanged, setOnlyChanged] = useState(false);
  const [page, setPage] = useState(1);

  const diff = useMemo(
    () => buildComparisonDiff(deferredSource, deferredEdited),
    [deferredSource, deferredEdited]
  );

  const sourceWords = useMemo(() => countWords(deferredSource), [deferredSource]);
  const editedWords = useMemo(() => countWords(deferredEdited), [deferredEdited]);

  const filteredBlocks = useMemo(
    () => (onlyChanged ? diff.blocks.filter((b) => b.hasChanges) : diff.blocks),
    [diff.blocks, onlyChanged]
  );

  const totalPages = Math.max(1, Math.ceil(filteredBlocks.length / BLOCKS_PER_PAGE));

  useEffect(() => {
    setPage(1);
  }, [onlyChanged, deferredSource, deferredEdited]);

  const safePage = Math.min(page, totalPages);
  const pageBlocks = useMemo(() => {
    const start = (safePage - 1) * BLOCKS_PER_PAGE;
    return filteredBlocks.slice(start, start + BLOCKS_PER_PAGE);
  }, [filteredBlocks, safePage]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      {/* Legend & Stats Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Сравнение версий</h2>
          <p className="text-xs text-slate-500">
            Наглядная подсветка удалений, добавлений и переформулировок ({diff.stats.changedBlocks}{" "}
            изм. абз. из {diff.stats.totalBlocks})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70">
            <button
              type="button"
              onClick={() => setOnlyChanged(false)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                !onlyChanged ? "bg-white text-blue-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Все блоки ({diff.stats.totalBlocks})
            </button>
            <button
              type="button"
              onClick={() => setOnlyChanged(true)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                onlyChanged ? "bg-white text-blue-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Только изменённые ({diff.stats.changedBlocks})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs bg-rose-200 border border-rose-400" />
              <span className="text-slate-700">Удалено</span>
              <span className="text-slate-400 tabular-nums">({diff.stats.removedWords})</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs bg-emerald-200 border border-emerald-400" />
              <span className="text-slate-700">Добавлено</span>
              <span className="text-slate-400 tabular-nums">({diff.stats.addedWords})</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs bg-amber-200 border border-amber-400" />
              <span className="text-slate-700">Изменено</span>
              <span className="text-slate-400 tabular-nums">({diff.stats.modifiedBlocks})</span>
            </div>
          </div>
        </div>
      </div>

      {/* Column Headers */}
      <div className="hidden lg:grid lg:grid-cols-2 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/40">
        <div className="px-6 py-2.5 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">Исходная версия</span>
          <span className="text-xs text-slate-500 tabular-nums">
            {sourceWords.toLocaleString("ru-RU")} слов
          </span>
        </div>
        <div className="px-6 py-2.5 flex items-center justify-between">
          <span className="text-xs font-semibold text-blue-900">Обработанная версия</span>
          <span className="text-xs text-slate-500 tabular-nums">
            {editedWords.toLocaleString("ru-RU")} слов
          </span>
        </div>
      </div>

      {/* Aligned Paragraph Blocks */}
      {pageBlocks.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          {onlyChanged
            ? "Изменённых абзацев не найдено — тексты совпадают."
            : "Нет блоков для сравнения."}
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {pageBlocks.map((block) => (
            <div
              key={block.index}
              className={`grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 ${
                block.hasChanges ? "bg-white" : "bg-slate-50/20"
              }`}
            >
              <div className="px-4 sm:px-6 py-3.5 text-[15px] leading-[1.7] text-slate-800 whitespace-pre-wrap">
                {renderSegments(block.leftSegments, "left")}
              </div>
              <div className="px-4 sm:px-6 py-3.5 text-[15px] leading-[1.7] text-slate-900 whitespace-pre-wrap">
                {renderSegments(block.rightSegments, "right")}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination Footer for Large Documents */}
      {totalPages > 1 && (
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span className="tabular-nums">
            Страница {safePage} из {totalPages} (блоки{" "}
            {((safePage - 1) * BLOCKS_PER_PAGE + 1).toLocaleString("ru-RU")}–
            {Math.min(safePage * BLOCKS_PER_PAGE, filteredBlocks.length).toLocaleString("ru-RU")} из{" "}
            {filteredBlocks.length.toLocaleString("ru-RU")})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Назад</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <span>Вперёд</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
