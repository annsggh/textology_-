import React, { useEffect, useState } from "react";
import { Check, Save } from "lucide-react";
import {
  DOCUMENT_CATEGORIES,
  type DocumentCategory,
  type EditorialIssue,
  type JobPublicSnapshot,
  type ProcessingResultState,
  type ProcessingSettingsState,
} from "../types/textology";
import type { VersionedAnalysisEntry } from "../utils/textMetrics";
import { AnalysisPanel } from "./AnalysisPanel";
import { ComparisonView } from "./ComparisonView";
import { ProcessingSettings } from "./ProcessingSettings";
import { ResultPanel } from "./ResultPanel";
import { TextInput } from "./TextInput";

type MobileTab = "source" | "settings" | "result";
type ResultDisplayMode = "result" | "comparison" | "analysis";

interface EditorPageProps {
  documentTitle: string;
  onDocumentTitleChange: (title: string) => void;
  documentCategory: DocumentCategory;
  onDocumentCategoryChange: (category: DocumentCategory) => void;
  sourceText: string;
  onSourceTextChange: (text: string) => void;
  protectedText: string;
  onProtectedTextChange: (text: string) => void;
  settings: ProcessingSettingsState;
  onSettingsChange: (next: ProcessingSettingsState) => void;
  result: ProcessingResultState | null;
  isProcessing: boolean;
  error: string | null;
  canUndo: boolean;
  justSaved: boolean;
  activeJob?: JobPublicSnapshot | null;
  sourceAnalysisEntry?: VersionedAnalysisEntry;
  editedAnalysisEntry?: VersionedAnalysisEntry;
  onRunAnalysis: (targetText: string, force?: boolean) => void;
  onProcess: () => void;
  onReplaceSource: () => void;
  onUndo: () => void;
  onSaveDocument: () => void;
  onPauseJob?: () => void;
  onResumeJob?: () => void;
  onCancelJob?: () => void;
  onUpdateEditedText?: (nextText: string) => void;
}

export const EditorPage: React.FC<EditorPageProps> = ({
  documentTitle,
  onDocumentTitleChange,
  documentCategory,
  onDocumentCategoryChange,
  sourceText,
  onSourceTextChange,
  protectedText,
  onProtectedTextChange,
  settings,
  onSettingsChange,
  result,
  isProcessing,
  error,
  canUndo,
  justSaved,
  activeJob,
  sourceAnalysisEntry,
  editedAnalysisEntry,
  onRunAnalysis,
  onProcess,
  onReplaceSource,
  onUndo,
  onSaveDocument,
  onPauseJob,
  onResumeJob,
  onCancelJob,
  onUpdateEditedText,
}) => {
  const [mobileTab, setMobileTab] = useState<MobileTab>("source");
  const [displayMode, setDisplayMode] = useState<ResultDisplayMode>("result");
  const [analysisTarget, setAnalysisTarget] = useState<"source" | "edited">("edited");
  const [focusIssue, setFocusIssue] = useState<{ target: "source" | "edited"; id: string } | null>(
    null
  );

  const handleRunProcess = () => {
    setDisplayMode("result");
    setMobileTab("result");
    onProcess();
  };

  const activeAnalysisTarget = result?.editedText ? analysisTarget : "source";
  const activeAnalysisText =
    activeAnalysisTarget === "edited" && result?.editedText ? result.editedText : sourceText;
  const activeAnalysisEntry =
    activeAnalysisTarget === "edited" ? editedAnalysisEntry : sourceAnalysisEntry;

  useEffect(() => {
    if (
      displayMode !== "analysis" ||
      !activeAnalysisText.trim() ||
      activeAnalysisEntry
    ) {
      return;
    }
    onRunAnalysis(activeAnalysisText);
  }, [activeAnalysisEntry, activeAnalysisText, displayMode, onRunAnalysis]);

  return (
    <div className="px-4 sm:px-6 py-4 sm:py-5 space-y-4 max-w-[1600px] mx-auto">
      {/* Editor Workspace Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
          <input
            type="text"
            value={documentTitle}
            onChange={(e) => onDocumentTitleChange(e.target.value)}
            placeholder="Название документа (например: Глава 1. Анализ данных)"
            className="flex-1 min-w-[200px] max-w-md rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
          />

          <select
            value={documentCategory}
            onChange={(e) => onDocumentCategoryChange(e.target.value as DocumentCategory)}
            aria-label="Тип работы"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
          >
            {DOCUMENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onSaveDocument}
            disabled={!sourceText.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {justSaved ? (
              <>
                <Check className="h-3.5 w-3.5 text-teal-700" />
                <span className="text-teal-800">Сохранено</span>
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5 text-blue-800" />
                <span>Сохранить документ</span>
              </>
            )}
          </button>
        </div>

        {/* Result vs Comparison vs Editorial Analysis Toggle */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 shrink-0">
          <button
            type="button"
            onClick={() => setDisplayMode("result")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              displayMode === "result"
                ? "bg-white text-blue-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Показать результат
          </button>
          <button
            type="button"
            onClick={() => {
              setDisplayMode("comparison");
              setMobileTab("result");
            }}
            disabled={!result}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none ${
              displayMode === "comparison"
                ? "bg-white text-blue-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Показать сравнение
          </button>
          <button
            type="button"
            onClick={() => {
              setAnalysisTarget(result?.editedText ? "edited" : "source");
              setDisplayMode("analysis");
            }}
            disabled={!sourceText.trim() && !result?.editedText}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none ${
              displayMode === "analysis"
                ? "bg-white text-blue-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Анализ текста
          </button>
        </div>
      </div>

      {/* Narrow Screen Tabs (< xl) */}
      {displayMode === "result" && (
        <div className="xl:hidden grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70">
          <button
            type="button"
            onClick={() => setMobileTab("source")}
            className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate ${
              mobileTab === "source"
                ? "bg-white text-blue-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Исходный текст
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("settings")}
            className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate ${
              mobileTab === "settings"
                ? "bg-white text-blue-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Настройки
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("result")}
            className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate ${
              mobileTab === "result"
                ? "bg-white text-blue-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Результат
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {displayMode === "comparison" && result ? (
        <ComparisonView sourceText={sourceText} editedText={result.editedText} />
      ) : displayMode === "analysis" ? (
        <div className="space-y-4">
          {result?.editedText && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600">Проверяемая версия:</span>
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70">
                <button
                  type="button"
                  onClick={() => setAnalysisTarget("edited")}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    activeAnalysisTarget === "edited"
                      ? "bg-white text-blue-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Обработанный результат
                </button>
                <button
                  type="button"
                  onClick={() => setAnalysisTarget("source")}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    activeAnalysisTarget === "source"
                      ? "bg-white text-blue-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Исходный текст
                </button>
              </div>
            </div>
          )}

          <AnalysisPanel
            text={activeAnalysisText}
            title={
              activeAnalysisTarget === "edited" && result?.editedText
                ? "Анализ обработанного результата"
                : "Анализ исходного текста"
            }
            analysisEntry={activeAnalysisEntry}
            onRunAnalysis={onRunAnalysis}
            comparisonSourceText={activeAnalysisTarget === "edited" ? sourceText : undefined}
            toolUsed={result?.toolUsed}
            documentCategory={documentCategory}
            onSelectIssue={(issue: EditorialIssue) => {
              setFocusIssue({ target: activeAnalysisTarget, id: issue.id });
              setDisplayMode("result");
              setMobileTab(activeAnalysisTarget === "source" ? "source" : "result");
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_316px_minmax(0,1fr)] gap-4 items-stretch xl:min-h-[calc(100vh-185px)]">
          {/* Left Zone: Source Text */}
          <div className={`${mobileTab === "source" ? "block" : "hidden"} xl:block`}>
            <TextInput
              value={sourceText}
              onChange={onSourceTextChange}
              protectedText={protectedText}
              onProtectedTextChange={onProtectedTextChange}
              issues={
                sourceAnalysisEntry?.status === "success"
                  ? sourceAnalysisEntry.result?.issues || []
                  : []
              }
              focusIssueId={focusIssue?.target === "source" ? focusIssue.id : null}
              disabled={isProcessing}
            />
          </div>

          {/* Center Zone: Processing Settings */}
          <div className={`${mobileTab === "settings" ? "block" : "hidden"} xl:block`}>
            <ProcessingSettings
              settings={settings}
              onChange={onSettingsChange}
              onProcess={handleRunProcess}
              isProcessing={isProcessing}
              canProcess={Boolean(sourceText.trim())}
            />
          </div>

          {/* Right Zone: Result */}
          <div className={`${mobileTab === "result" ? "block" : "hidden"} xl:block`}>
            <ResultPanel
              result={result}
              sourceText={sourceText}
              documentTitle={documentTitle}
              documentCategory={documentCategory}
              isProcessing={isProcessing}
              error={error}
              canUndo={canUndo}
              activeJob={activeJob}
              editedAnalysisEntry={editedAnalysisEntry}
              focusIssueId={focusIssue?.target === "edited" ? focusIssue.id : null}
              onReplaceSource={onReplaceSource}
              onRetry={handleRunProcess}
              onUndo={onUndo}
              onPauseJob={onPauseJob}
              onResumeJob={onResumeJob}
              onCancelJob={onCancelJob}
              onUpdateEditedText={onUpdateEditedText}
              onRetryAnalysis={() => {
                if (result?.editedText) {
                  onRunAnalysis(result.editedText, true);
                }
              }}
              onOpenFullAnalysis={() => {
                setAnalysisTarget("edited");
                setDisplayMode("analysis");
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
