import React, { useDeferredValue, useMemo, useRef, useState } from "react";
import { ClipboardPaste, FileUp, ShieldAlert, Trash2, BookOpenCheck } from "lucide-react";
import { importTextFromFile } from "../utils/fileImportExport";
import { countChars, countWords, parseProtectedFragments } from "../utils/preservation";
import { SAMPLE_ACADEMIC_TEXT } from "../utils/storage";
import type { EditorialIssue } from "../types/textology";
import { IssueTextEditor } from "./IssueTextEditor";

interface TextInputProps {
  value: string;
  onChange: (next: string) => void;
  protectedText: string;
  onProtectedTextChange: (next: string) => void;
  issues?: EditorialIssue[];
  focusIssueId?: string | null;
  disabled?: boolean;
}

export const TextInput: React.FC<TextInputProps> = ({
  value,
  onChange,
  protectedText,
  onProtectedTextChange,
  issues = [],
  focusIssueId,
  disabled = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const deferredValue = useDeferredValue(value);
  const words = useMemo(() => countWords(deferredValue), [deferredValue]);
  const chars = countChars(value);
  const protectedCount = parseProtectedFragments(protectedText).length;
  const estimatedChunks = chars > 8500 ? Math.max(2, Math.ceil(chars / 6500)) : 1;

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const handlePaste = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        showNotice("Вставка через кнопку недоступна в этом браузере — используйте Ctrl+V / Cmd+V.");
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        showNotice("Буфер обмена пуст.");
        return;
      }
      onChange(clip);
      showNotice("Текст вставлен из буфера обмена.");
    } catch {
      showNotice("Браузер ограничил доступ к буферу — вставьте текст клавишами Ctrl+V / Cmd+V.");
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImporting(true);
    try {
      const { text } = await importTextFromFile(file);
      if (!text.trim()) {
        showNotice("Выбранный файл пуст.");
        return;
      }
      onChange(text);
      const chunksNote =
        text.length > 8500
          ? ` (${text.length.toLocaleString("ru-RU")} символов — будет обработан автоматически по смысловым фрагментам).`
          : ".";
      showNotice(`Загружен файл «${file.name}»${chunksNote}`);
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : "Не удалось прочитать файл. Поддерживаются форматы .txt, .md и .docx."
      );
    } finally {
      setImporting(false);
    }
  };

  const handleClear = () => {
    onChange("");
    showNotice("Исходный текст очищен.");
  };

  return (
    <section className="flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs h-full">
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Исходный текст</h2>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handlePaste}
            disabled={disabled || importing}
            title="Вставить из буфера обмена"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-slate-500" />
            <span>Вставить</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled || importing}
            title="Загрузить файл .txt, .md или .docx (до 20 МБ)"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileUp className="h-3.5 w-3.5 text-slate-500" />
            <span>{importing ? "Чтение..." : "Файл"}</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={handleFileUpload}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleClear}
            disabled={disabled || !value}
            title="Очистить поле"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Очистить</span>
          </button>
        </div>
      </div>

      {/* Transient feedback banner */}
      {notice && (
        <div className="px-4 py-2 bg-blue-50 border-b border-blue-100 text-xs text-blue-900">
          {notice}
        </div>
      )}

      {/* Main Textarea */}
      <div className="flex-1 flex flex-col p-4">
        <IssueTextEditor
          text={value}
          issues={issues}
          onChange={onChange}
          focusIssueId={focusIssueId}
          placeholder="Вставьте текст или загрузите файл .docx / .txt / .md любого объёма (включая целую ВКР 250 000+ символов). Большие документы автоматически делятся по главам, разделам и абзацам."
          disabled={disabled}
          className="flex-1 min-h-[260px] lg:min-h-[340px] w-full editor-scroll"
        />

        {!value.trim() && (
          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>Нет текста под рукой?</span>
            <button
              type="button"
              onClick={() => onChange(SAMPLE_ACADEMIC_TEXT)}
              className="inline-flex items-center gap-1.5 font-medium text-blue-800 hover:text-blue-950 underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              <BookOpenCheck className="h-3.5 w-3.5" />
              <span>Вставить учебный пример</span>
            </button>
          </div>
        )}
      </div>

      {/* Protected Fragments Field */}
      <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50/40">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor="protected-fragments-input"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-cyan-700 shrink-0" />
            <span>Сохранить без изменений</span>
          </label>
          <span className="text-[11px] text-slate-500 tabular-nums">
            {protectedCount > 0 ? `${protectedCount} фраз` : "через запятую или с новой строки"}
          </span>
        </div>

        <textarea
          id="protected-fragments-input"
          value={protectedText}
          onChange={(e) => onProtectedTextChange(e.target.value)}
          disabled={disabled}
          rows={2}
          placeholder="Например: ГОСТ Р 7.0.5-2008, Минобрнауки России, когнитивная нагрузка"
          className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-700/15 disabled:bg-slate-50"
        />
      </div>

      {/* Footer Counters */}
      <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex items-center gap-2 tabular-nums">
          <span>{words.toLocaleString("ru-RU")} слов</span>
          <span aria-hidden="true">·</span>
          <span>{chars.toLocaleString("ru-RU")} символов</span>
        </div>
        <span className="text-[11px] text-slate-400 tabular-nums">
          {estimatedChunks > 1
            ? `~${estimatedChunks} фрагм. · DOCX/TXT/MD`
            : "DOCX / TXT / MD · UTF-8"}
        </span>
      </div>
    </section>
  );
};
