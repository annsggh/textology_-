import React, { useMemo, useRef, useState } from "react";
import { ClipboardPaste, FileUp, Trash2, BookOpenCheck } from "lucide-react";
import { importTextFromFile } from "../utils/fileImportExport";
import { SAMPLE_ACADEMIC_TEXT } from "../utils/storage";
import {
  hashTextVersion,
  type VersionedAnalysisEntry,
} from "../utils/textMetrics";
import { AnalysisPanel } from "./AnalysisPanel";

interface DetectorPageProps {
  initialText?: string;
  analysisByHash: Record<string, VersionedAnalysisEntry>;
  onRunAnalysis: (targetText: string, force?: boolean) => void;
  onSendToEditor: (text: string) => void;
}

export const DetectorPage: React.FC<DetectorPageProps> = ({
  initialText = "",
  analysisByHash,
  onRunAnalysis,
  onSendToEditor,
}) => {
  const [text, setText] = useState(initialText);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleTextChange = (next: string) => {
    setText(next);
    setNotice(null);
  };

  const currentEntry = useMemo(() => {
    if (!text.trim()) return undefined;
    return analysisByHash[hashTextVersion(text)];
  }, [analysisByHash, text]);

  const handlePaste = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        setNotice("Используйте Ctrl+V / Cmd+V для вставки текста.");
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        handleTextChange(clip);
        setNotice("Текст вставлен из буфера обмена.");
      }
    } catch {
      setNotice("Доступ к буферу ограничен — вставьте текст с клавиатуры (Ctrl+V / Cmd+V).");
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImporting(true);
    try {
      const { text: loadedText } = await importTextFromFile(file);
      if (!loadedText.trim()) {
        setNotice("Выбранный файл пуст.");
        return;
      }
      handleTextChange(loadedText);
      setNotice(
        `Загружен файл «${file.name}» (${loadedText.length.toLocaleString("ru-RU")} символов).`
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : "Не удалось прочитать файл. Поддерживаются .txt, .md и .docx."
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-8 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Анализ текста: стиль, повторы и SEO</h1>
        <p className="mt-1 text-sm text-slate-500">
          Мгновенный расчёт водности, заспамленности (тошноты) и частотности слов для текстов
          любого объёма, а также стилометрический AI-разбор по требованию
        </p>
      </div>

      {/* Input Block */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900">Проверяемый текст</span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePaste}
              disabled={importing}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-slate-500" />
              <span>Вставить</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              title="Загрузить файл .txt, .md или .docx (до 20 МБ)"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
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
              onClick={() => handleTextChange(SAMPLE_ACADEMIC_TEXT)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <BookOpenCheck className="h-3.5 w-3.5 text-cyan-700" />
              <span>Пример</span>
            </button>

            <button
              type="button"
              onClick={() => handleTextChange("")}
              disabled={!text}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-rose-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Очистить</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className="px-4 py-2 bg-blue-50 border-b border-blue-100 text-xs text-blue-900">
            {notice}
          </div>
        )}

        <div className="p-4">
          <textarea
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            rows={7}
            placeholder="Вставьте или загрузите (.docx, .txt, .md) курсовую, ВКР, статью или фрагмент после рерайта, чтобы рассчитать водность, заспамленность и выполнить стилометрический анализ..."
            className="w-full resize-y min-h-[160px] rounded-lg border border-slate-200 bg-white p-3.5 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
          />
        </div>
      </section>

      {/* Metrics & AI Analysis Panel */}
      <AnalysisPanel
        text={text}
        analysisEntry={currentEntry}
        onRunAnalysis={onRunAnalysis}
        onSendToEditor={onSendToEditor}
      />
    </div>
  );
};
