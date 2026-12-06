import React, { useMemo, useState } from "react";
import { BookOpen, Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import {
  DOCUMENT_CATEGORIES,
  type DocumentCategory,
  type SavedDocument,
} from "../types/textology";
import { countWords } from "../utils/preservation";
import { formatRussianDate } from "../utils/storage";

interface DocumentsPageProps {
  documents: SavedDocument[];
  onOpenDocument: (doc: SavedDocument) => void;
  onDeleteDocument: (id: string) => void;
  onRenameDocument: (id: string, title: string) => void;
  onNewDocument: () => void;
}

export const DocumentsPage: React.FC<DocumentsPageProps> = ({
  documents,
  onOpenDocument,
  onDeleteDocument,
  onRenameDocument,
  onNewDocument,
}) => {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (categoryFilter !== "all" && doc.category !== (categoryFilter as DocumentCategory)) {
        return false;
      }
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.sourceText.toLowerCase().includes(q) ||
        doc.editedText.toLowerCase().includes(q)
      );
    });
  }, [documents, search, categoryFilter]);

  const startRename = (doc: SavedDocument) => {
    setEditingId(doc.id);
    setDraftTitle(doc.title);
  };

  const commitRename = (id: string) => {
    const clean = draftTitle.trim();
    if (clean) {
      onRenameDocument(id, clean);
    }
    setEditingId(null);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-8 py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Мои работы</h1>
          <p className="mt-1 text-sm text-slate-500">
            Сохранённые фрагменты и документы хранятся локально в вашем браузере
          </p>
        </div>

        <button
          type="button"
          onClick={onNewDocument}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Новый документ</span>
        </button>
      </div>

      {/* Filters */}
      {documents.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по названию или содержимому..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Фильтр по типу работы"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
          >
            <option value="all">Все типы работ</option>
            {DOCUMENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Documents List */}
      {documents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <BookOpen className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">Список работ пока пуст</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Создайте документ в редакторе и нажмите «Сохранить документ», чтобы не потерять
            исходный и отредактированный варианты текста.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onNewDocument}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Создать первую работу</span>
            </button>
          </div>
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm font-medium text-slate-900">Ничего не найдено</p>
          <p className="mt-1 text-xs text-slate-500">Попробуйте изменить поисковый запрос или фильтр.</p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {filteredDocs.map((doc) => {
            const words = countWords(doc.editedText || doc.sourceText);
            const excerpt = (doc.editedText || doc.sourceText).slice(0, 160).trim();
            const isRenaming = editingId === doc.id;
            const isConfirmingDelete = confirmDeleteId === doc.id;

            return (
              <div
                key={doc.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  {isRenaming ? (
                    <div className="flex items-center gap-2 max-w-md">
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(doc.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        autoFocus
                        className="flex-1 rounded-md border border-blue-600 bg-white px-2.5 py-1 text-sm font-semibold text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => commitRename(doc.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-blue-900 text-white hover:bg-blue-800 cursor-pointer"
                        aria-label="Сохранить название"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                        aria-label="Отменить переименование"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc)}
                        className="text-base font-semibold text-slate-900 hover:text-blue-900 truncate text-left cursor-pointer"
                      >
                        {doc.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(doc)}
                        title="Переименовать документ"
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{doc.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{words} слов</span>
                    <span aria-hidden="true">·</span>
                    <span>{doc.editedText ? "Есть обработанная версия" : "Черновик"}</span>
                    <span aria-hidden="true">·</span>
                    <span>Обновлён {formatRussianDate(doc.updatedAt)}</span>
                  </div>

                  {excerpt && (
                    <p className="text-xs text-slate-600 line-clamp-2 max-w-3xl leading-relaxed">
                      {excerpt}
                      {(doc.editedText || doc.sourceText).length > 160 ? "…" : ""}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenDocument(doc)}
                    className="rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Открыть
                  </button>

                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteDocument(doc.id);
                          setConfirmDeleteId(null);
                        }}
                        className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Подтвердить
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Отмена
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(doc.id)}
                      title="Удалить документ"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
