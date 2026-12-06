import React, { useEffect, useMemo, useRef, useState } from "react";
import type { EditorialIssue, EditorialIssueCategory } from "../types/textology";
import {
  applyEditorialIssueSuggestion,
  isValidEditorialIssueRange,
} from "../utils/editorialIssues";
import { hashTextVersion } from "../utils/textMetrics";

interface IssueTextEditorProps {
  text: string;
  issues: EditorialIssue[];
  onChange: (text: string) => void;
  disabled?: boolean;
  readOnly?: boolean;
  focusIssueId?: string | null;
  placeholder?: string;
  className?: string;
}

const CATEGORY_LABELS: Record<EditorialIssueCategory, string> = {
  spelling: "Орфография",
  punctuation: "Пунктуация",
  grammar: "Грамматика",
  style: "Стиль",
  repetition: "Повтор",
  boilerplate: "Канцеляризм / шаблон",
  logic: "Логика / смысл",
  clarity: "Ясность",
};

const CATEGORY_CLASSES: Record<EditorialIssueCategory, string> = {
  spelling: "bg-rose-100 text-rose-950 border-rose-400",
  punctuation: "bg-orange-100 text-orange-950 border-orange-400",
  grammar: "bg-amber-100 text-amber-950 border-amber-400",
  style: "bg-violet-100 text-violet-950 border-violet-400",
  repetition: "bg-cyan-100 text-cyan-950 border-cyan-400",
  boilerplate: "bg-fuchsia-100 text-fuchsia-950 border-fuchsia-400",
  logic: "bg-red-100 text-red-950 border-red-500",
  clarity: "bg-blue-100 text-blue-950 border-blue-400",
};

const SEVERITY_LABELS = {
  low: "Незначительное",
  medium: "Умеренное",
  high: "Существенное",
} as const;

export const IssueTextEditor: React.FC<IssueTextEditorProps> = ({
  text,
  issues,
  onChange,
  disabled = false,
  readOnly = false,
  focusIssueId,
  placeholder = "",
  className = "",
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const textHash = useMemo(() => hashTextVersion(text), [text]);
  const validIssues = useMemo(
    () => issues.filter((issue) => isValidEditorialIssueRange(text, issue)),
    [issues, text]
  );
  const visibleIssues = validIssues.filter((issue) => !dismissed.has(`${textHash}:${issue.id}`));

  useEffect(() => {
    if (!focusIssueId) return;
    const issue = validIssues.find((item) => item.id === focusIssueId);
    if (!issue) return;
    setSelectedId(issue.id);
    textareaRef.current?.focus();
    textareaRef.current?.setSelectionRange(issue.start, issue.end);
  }, [focusIssueId, validIssues]);

  const selectIssue = (issue: EditorialIssue) => {
    setSelectedId(issue.id);
    textareaRef.current?.focus();
    textareaRef.current?.setSelectionRange(issue.start, issue.end);
  };

  const applySuggestion = (issue: EditorialIssue) => {
    const updatedText = applyEditorialIssueSuggestion(text, issue);
    if (updatedText !== null) onChange(updatedText);
  };

  const spans = visibleIssues.reduce<EditorialIssue[]>((accepted, issue) => {
    const previous = accepted[accepted.length - 1];
    if (!previous || issue.start >= previous.end) accepted.push(issue);
    return accepted;
  }, []);

  let cursor = 0;
  const highlightedText: React.ReactNode[] = [];
  spans.forEach((issue) => {
    if (issue.start > cursor) {
      highlightedText.push(
        <React.Fragment key={`text-${cursor}`}>{text.slice(cursor, issue.start)}</React.Fragment>
      );
    }
    highlightedText.push(
      <mark
        key={issue.id}
        title={`${CATEGORY_LABELS[issue.category]}: ${issue.explanation}`}
        className={`rounded-sm border-b px-0.5 ${CATEGORY_CLASSES[issue.category]} ${
          selectedId === issue.id ? "ring-2 ring-blue-700" : ""
        }`}
      >
        {text.slice(issue.start, issue.end)}
      </mark>
    );
    cursor = issue.end;
  });
  if (cursor < text.length) {
    highlightedText.push(<React.Fragment key="text-end">{text.slice(cursor)}</React.Fragment>);
  }

  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden rounded-lg border border-slate-200 bg-white ${className}`}>
        <div
          aria-hidden="true"
          className="absolute inset-0 overflow-hidden p-3.5 text-[15px] leading-[1.65] text-slate-900 whitespace-pre-wrap break-words"
        >
          <div style={{ transform: `translateY(-${scrollTop}px)` }}>
            {text ? highlightedText : <span className="text-slate-400">{placeholder}</span>}
          </div>
        </div>
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          disabled={disabled}
          readOnly={readOnly}
          aria-label="Текст с подсветкой редакторских замечаний"
          className="absolute inset-0 h-full w-full resize-none overflow-y-auto bg-transparent p-3.5 text-[15px] leading-[1.65] text-transparent caret-slate-900 selection:bg-blue-200/70 selection:text-slate-900 focus:outline-none disabled:cursor-not-allowed"
          spellCheck={false}
        />
      </div>

      {visibleIssues.length > 0 && (
        <div className="space-y-2" aria-label="Редакторские замечания">
          <p className="text-xs font-semibold text-slate-700">
            Замечания: {visibleIssues.length}. Текст изменится только после выбора «Применить».
          </p>
          {visibleIssues.map((issue) => (
            <article
              key={issue.id}
              className={`rounded-lg border p-3 space-y-1.5 ${
                selectedId === issue.id ? "border-blue-400 bg-blue-50/50" : "border-slate-200 bg-white"
              }`}
            >
              <button
                type="button"
                onClick={() => selectIssue(issue)}
                className="text-left text-xs font-semibold text-slate-900 hover:text-blue-900"
              >
                {CATEGORY_LABELS[issue.category]} ·{" "}
                {issue.severity ? SEVERITY_LABELS[issue.severity] : "Серьёзность не указана"}: «
                {issue.quote}»
              </button>
              <p className="text-xs leading-relaxed text-slate-700">{issue.explanation}</p>
              {issue.suggestion && (
                <p className="text-xs leading-relaxed text-slate-600">
                  Предложение: <span className="font-medium text-slate-900">«{issue.suggestion}»</span>
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {issue.suggestion && (
                  <button
                    type="button"
                    onClick={() => applySuggestion(issue)}
                    disabled={disabled}
                    className="rounded-md bg-blue-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    Применить исправление
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setDismissed((previous) => new Set(previous).add(`${textHash}:${issue.id}`))
                  }
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  Оставить исходник
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
