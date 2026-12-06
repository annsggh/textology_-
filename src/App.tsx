import { useCallback, useEffect, useRef, useState } from "react";
import { DetectorPage } from "./components/DetectorPage";
import { DocumentsPage } from "./components/DocumentsPage";
import { EditorPage } from "./components/EditorPage";
import { Header } from "./components/Header";
import { HistoryPage } from "./components/HistoryPage";
import { HomePage } from "./components/HomePage";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar } from "./components/Sidebar";
import type {
  AppSettings,
  DocumentCategory,
  HistoryEntry,
  JobPublicSnapshot,
  NavPage,
  ProcessingResultState,
  ProcessingSettingsState,
  SavedDocument,
  ToolId,
} from "./types/textology";
import {
  countWords,
  parseProtectedFragments,
  verifyPreservation,
} from "./utils/preservation";
import {
  clearAllLocalData,
  DEFAULT_APP_SETTINGS,
  hydrateStorageAndMigrate,
  loadDocuments,
  loadHistory,
  loadSettings,
  persistDocuments,
  persistHistory,
  saveActiveJobRecovery,
  saveSettings,
} from "./utils/storage";
import {
  analyzeTextMetrics,
  hashTextVersion,
  type AiDetectionResult,
  type VersionedAnalysisEntry,
} from "./utils/textMetrics";
import { normalizeEditorialIssuesForText } from "./utils/editorialIssues";

interface UndoSnapshot {
  sourceText: string;
  result: ProcessingResultState | null;
}

const CHUNKED_JOB_THRESHOLD_CHARS = 8500;

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function isTerminalJobStatus(status: JobPublicSnapshot["status"]): boolean {
  return (
    status === "completed" ||
    status === "paused" ||
    status === "failed" ||
    status === "cancelled"
  );
}

export default function App() {
  const [appSettings, setAppSettings] = useState<AppSettings>(() => loadSettings());
  const [documents, setDocuments] = useState<SavedDocument[]>(() => loadDocuments());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());

  const [activePage, setActivePage] = useState<NavPage>("home");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Active editor workspace state
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [documentTitle, setDocumentTitle] = useState("");
  const [documentCategory, setDocumentCategory] = useState<DocumentCategory>("Курсовая работа");
  const [sourceText, setSourceText] = useState("");
  const [protectedText, setProtectedText] = useState(() =>
    loadSettings().alwaysProtect.join(", ")
  );
  const [editorSettings, setEditorSettings] = useState<ProcessingSettingsState>(() => ({
    ...loadSettings().defaults,
  }));
  const [result, setResult] = useState<ProcessingResultState | null>(null);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);

  const [activeJob, setActiveJob] = useState<JobPublicSnapshot | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  // Version-bound AI analysis map keyed by hashTextVersion(text)
  const [analysisByHash, setAnalysisByHash] = useState<Record<string, VersionedAnalysisEntry>>({});
  const analysisByHashRef = useRef<Record<string, VersionedAnalysisEntry>>({});
  analysisByHashRef.current = analysisByHash;

  const analysisControllersRef = useRef<Map<string, AbortController>>(new Map());
  const analysisSeqRef = useRef<Map<string, number>>(new Map());
  const analysisRefreshTimerRef = useRef<number | null>(null);
  const analysisRefreshTextRef = useRef("");
  const inFlightRef = useRef(false);
  const hydratedRef = useRef(false);

  const jobEventSourceRef = useRef<EventSource | null>(null);
  const jobPollTimerRef = useRef<number | null>(null);

  const stopJobWatchers = useCallback(() => {
    if (jobEventSourceRef.current) {
      jobEventSourceRef.current.close();
      jobEventSourceRef.current = null;
    }
    if (jobPollTimerRef.current !== null) {
      window.clearInterval(jobPollTimerRef.current);
      jobPollTimerRef.current = null;
    }
  }, []);

  // Sync IndexedDB / localStorage when state updates after initial hydration
  useEffect(() => {
    if (!hydratedRef.current) return;
    void persistDocuments(documents);
  }, [documents]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void persistHistory(history);
  }, [history]);

  useEffect(() => {
    saveSettings(appSettings);
  }, [appSettings]);

  // Cleanup SSE/timers and analysis requests on unmount
  useEffect(() => {
    const controllers = analysisControllersRef.current;
    return () => {
      stopJobWatchers();
      if (analysisRefreshTimerRef.current !== null) {
        window.clearTimeout(analysisRefreshTimerRef.current);
      }
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
    };
  }, [stopJobWatchers]);

  const abortAllPendingAnalyses = useCallback(() => {
    for (const controller of analysisControllersRef.current.values()) {
      controller.abort();
    }
    analysisControllersRef.current.clear();
    if (analysisRefreshTimerRef.current !== null) {
      window.clearTimeout(analysisRefreshTimerRef.current);
      analysisRefreshTimerRef.current = null;
    }
  }, []);

  const runAnalysisForText = useCallback(
    async (targetText: string, options?: { force?: boolean; abortOthers?: boolean }) => {
      const trimmed = targetText.trim();
      if (!trimmed) return;

      const textHash = hashTextVersion(targetText);
      const existing = analysisByHashRef.current[textHash];
      const force = Boolean(options?.force);

      if (!force && (existing?.status === "loading" || existing?.status === "success")) {
        return;
      }

      if (options?.abortOthers) {
        for (const [otherHash, ctrl] of analysisControllersRef.current.entries()) {
          if (otherHash !== textHash) {
            ctrl.abort();
            analysisControllersRef.current.delete(otherHash);
            setAnalysisByHash((prev) => {
              const curr = prev[otherHash];
              if (curr?.status !== "loading") return prev;
              const next = { ...prev };
              delete next[otherHash];
              return next;
            });
          }
        }
      }

      const prevController = analysisControllersRef.current.get(textHash);
      if (prevController) {
        prevController.abort();
      }

      const controller = new AbortController();
      analysisControllersRef.current.set(textHash, controller);

      const nextSeq = (analysisSeqRef.current.get(textHash) ?? 0) + 1;
      analysisSeqRef.current.set(textHash, nextSeq);

      const loadingEntry: VersionedAnalysisEntry = {
        status: "loading",
        textHash,
      };
      analysisByHashRef.current = {
        ...analysisByHashRef.current,
        [textHash]: loadingEntry,
      };
      setAnalysisByHash((prev) => ({
        ...prev,
        [textHash]: loadingEntry,
      }));

      const metrics = analyzeTextMetrics(targetText);

      try {
        const response = await fetch("/api/analyze-text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            text: targetText,
            metrics: {
              wordCount: metrics.wordCount,
              sentenceCount: metrics.sentenceCount,
              avgSentenceLength: metrics.avgSentenceLength,
              sentenceLengthStdDev: metrics.sentenceLengthStdDev,
              waterPercent: metrics.waterPercent,
              spamPercent: metrics.spamPercent,
              lexicalDiversityPercent: metrics.lexicalDiversityPercent,
              clichesFound: metrics.clichesFound,
            },
          }),
        });

        if (
          controller.signal.aborted ||
          analysisSeqRef.current.get(textHash) !== nextSeq
        ) {
          return;
        }

        const payload = (await response.json().catch(() => null)) as {
          summary?: string;
          style_features?: string[];
          repetitive_patterns?: string[];
          academic_notes?: string[];
          template_observations?: Array<{
            label: string;
            quote: string;
            explanation: string;
          }>;
          text_strengths?: string[];
          editorial_recommendations?: string[];
          issues?: unknown;
          issue_candidate_count?: number;
          issue_unmapped_count?: number;
          analysis_sampled?: boolean;
          analysis_input_chars?: number;
          analyzed_at?: string;
          error?: string;
        } | null;

        if (!response.ok || !payload || typeof payload !== "object") {
          const errorMessage =
            payload?.error ||
            `Не удалось выполнить AI-анализ текста (${response.status}). Результат редактирования сохранён — вы можете повторить анализ.`;
          const errEntry: VersionedAnalysisEntry = {
            status: "error",
            textHash,
            error: errorMessage,
          };
          analysisByHashRef.current = {
            ...analysisByHashRef.current,
            [textHash]: errEntry,
          };
          setAnalysisByHash((prev) => ({
            ...prev,
            [textHash]: errEntry,
          }));
          return;
        }

        const issueCandidateCount =
          typeof payload.issue_candidate_count === "number" &&
          Number.isInteger(payload.issue_candidate_count) &&
          payload.issue_candidate_count >= 0
            ? payload.issue_candidate_count
            : Array.isArray(payload.issues)
              ? payload.issues.length
              : 0;
        const normalizedIssues = normalizeEditorialIssuesForText(targetText, payload.issues);
        const reportedUnmappedCount =
          typeof payload.issue_unmapped_count === "number" &&
          Number.isInteger(payload.issue_unmapped_count) &&
          payload.issue_unmapped_count >= 0
            ? payload.issue_unmapped_count
            : 0;
        const issueUnmappedCount = Math.max(
          reportedUnmappedCount,
          issueCandidateCount - normalizedIssues.length
        );

        const aiResult: AiDetectionResult = {
          versionHash: textHash,
          summary: payload.summary || "",
          styleFeatures: Array.isArray(payload.style_features) ? payload.style_features : [],
          repetitivePatterns: Array.isArray(payload.repetitive_patterns)
            ? payload.repetitive_patterns
            : [],
          academicNotes: Array.isArray(payload.academic_notes) ? payload.academic_notes : [],
          templateObservations: Array.isArray(payload.template_observations)
            ? payload.template_observations
            : [],
          textStrengths: Array.isArray(payload.text_strengths) ? payload.text_strengths : [],
          editorialRecommendations: Array.isArray(payload.editorial_recommendations)
            ? payload.editorial_recommendations
            : [],
          issues: normalizedIssues,
          issueCandidateCount,
          issueUnmappedCount,
          analysisSampled: payload.analysis_sampled === true,
          analysisInputChars:
            typeof payload.analysis_input_chars === "number" &&
            Number.isInteger(payload.analysis_input_chars) &&
            payload.analysis_input_chars >= 0
              ? payload.analysis_input_chars
              : targetText.length,
          analyzedAt: payload.analyzed_at || new Date().toISOString(),
        };

        const successEntry: VersionedAnalysisEntry = {
          status: "success",
          textHash,
          result: aiResult,
        };
        analysisByHashRef.current = {
          ...analysisByHashRef.current,
          [textHash]: successEntry,
        };
        setAnalysisByHash((prev) => ({
          ...prev,
          [textHash]: successEntry,
        }));
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === "AbortError") ||
          controller.signal.aborted ||
          analysisSeqRef.current.get(textHash) !== nextSeq
        ) {
          return;
        }
        const errEntry: VersionedAnalysisEntry = {
          status: "error",
          textHash,
          error:
            "Ошибка сети при запуске AI-анализа. Отредактированный текст сохранён — повторите анализ позже.",
        };
        analysisByHashRef.current = {
          ...analysisByHashRef.current,
          [textHash]: errEntry,
        };
        setAnalysisByHash((prev) => ({
          ...prev,
          [textHash]: errEntry,
        }));
      } finally {
        if (analysisControllersRef.current.get(textHash) === controller) {
          analysisControllersRef.current.delete(textHash);
        }
      }
    },
    []
  );

  const scheduleAnalysisRefresh = useCallback(
    (text: string) => {
      if (analysisRefreshTimerRef.current !== null) {
        window.clearTimeout(analysisRefreshTimerRef.current);
        analysisRefreshTimerRef.current = null;
      }
      if (!text.trim() || text.length > 40000) return;
      analysisRefreshTextRef.current = text;
      analysisRefreshTimerRef.current = window.setTimeout(() => {
        analysisRefreshTimerRef.current = null;
        void runAnalysisForText(analysisRefreshTextRef.current, { force: true });
      }, 1200);
    },
    [runAnalysisForText]
  );

  const finalizeJobSnapshot = useCallback(
    async (
      snapshot: JobPublicSnapshot,
      ctx: {
        sourceSnapshot: string;
        protectedFragments: string[];
        prevUndo: UndoSnapshot | null;
        titleSnapshot: string;
        categorySnapshot: DocumentCategory;
        docIdSnapshot: string | null;
        toneSnapshot: ProcessingSettingsState["tone"];
        recordHistoryOnComplete: boolean;
      }
    ) => {
      let fullSnapshot = snapshot;
      if (isTerminalJobStatus(snapshot.status) && !snapshot.assembledEditedText) {
        try {
          const resp = await fetch(`/api/jobs/${encodeURIComponent(snapshot.id)}?includeText=true`);
          if (resp.ok) {
            fullSnapshot = (await resp.json()) as JobPublicSnapshot;
          }
        } catch {
          // Use snapshot we have
        }
      }

      setActiveJob(fullSnapshot);

      if (!isTerminalJobStatus(fullSnapshot.status)) {
        return;
      }

      stopJobWatchers();
      inFlightRef.current = false;
      setIsProcessing(false);

      const editedText = fullSnapshot.assembledEditedText || "";
      if (editedText) {
        const preservationReport = verifyPreservation(
          ctx.sourceSnapshot,
          editedText,
          ctx.protectedFragments
        );
        const now = fullSnapshot.finishedAt || fullSnapshot.updatedAt || new Date().toISOString();
        const nextResult: ProcessingResultState = {
          editedText,
          textHash: hashTextVersion(editedText),
          provider: fullSnapshot.provider,
          model: fullSnapshot.model,
          changesSummary:
            fullSnapshot.changesSummary ||
            `Обработано фрагментов: ${fullSnapshot.completedChunks} из ${fullSnapshot.totalChunks}.`,
          modelWarnings: Array.isArray(fullSnapshot.warnings) ? fullSnapshot.warnings : [],
          preservationReport,
          processedAt: now,
          toolUsed: fullSnapshot.tool,
        };

        if (ctx.prevUndo) {
          setUndoStack((prev) => [...prev.slice(-15), ctx.prevUndo!]);
        }
        setResult(nextResult);

        if (fullSnapshot.status === "completed") {
          void saveActiveJobRecovery(null);
          if (ctx.recordHistoryOnComplete) {
            const historyItem: HistoryEntry = {
              id: createId("hist"),
              documentId: ctx.docIdSnapshot || undefined,
              documentTitle: ctx.titleSnapshot || `${ctx.categorySnapshot} (без названия)`,
              tool: fullSnapshot.tool,
              tone: ctx.toneSnapshot,
              sourceText: ctx.sourceSnapshot,
              editedText: nextResult.editedText,
              changesSummary: nextResult.changesSummary,
              warnings: nextResult.modelWarnings,
              sourceWordCount: countWords(ctx.sourceSnapshot),
              editedWordCount: countWords(nextResult.editedText),
              createdAt: now,
            };
            setHistory((prev) => [historyItem, ...prev]);
          }
          if (ctx.sourceSnapshot.length <= 40000) {
            void runAnalysisForText(nextResult.editedText, { abortOthers: true });
          }
        }
      } else if (fullSnapshot.status === "failed" || fullSnapshot.status === "paused") {
        setApiError(fullSnapshot.errorMessage || fullSnapshot.pauseReason || "Обработка приостановлена.");
      }

      if (fullSnapshot.status === "cancelled") {
        void saveActiveJobRecovery(null);
      }
    },
    [runAnalysisForText, stopJobWatchers]
  );

  const watchJobProgress = useCallback(
    (
      jobId: string,
      ctx: {
        sourceSnapshot: string;
        protectedFragments: string[];
        prevUndo: UndoSnapshot | null;
        titleSnapshot: string;
        categorySnapshot: DocumentCategory;
        docIdSnapshot: string | null;
        toneSnapshot: ProcessingSettingsState["tone"];
        recordHistoryOnComplete: boolean;
      }
    ) => {
      stopJobWatchers();

      const startPollingFallback = () => {
        if (jobPollTimerRef.current !== null) return;
        jobPollTimerRef.current = window.setInterval(async () => {
          try {
            const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}?includeText=true`);
            if (!res.ok) {
              stopJobWatchers();
              inFlightRef.current = false;
              setIsProcessing(false);
              return;
            }
            const snap = (await res.json()) as JobPublicSnapshot;
            await finalizeJobSnapshot(snap, ctx);
          } catch {
            // Keep retrying silently on transient network hiccup
          }
        }, 2000);
      };

      if (typeof EventSource === "undefined") {
        startPollingFallback();
        return;
      }

      const es = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/stream`);
      jobEventSourceRef.current = es;

      es.onmessage = (evt) => {
        try {
          const snap = JSON.parse(evt.data) as JobPublicSnapshot;
          void finalizeJobSnapshot(snap, ctx);
        } catch {
          // Ignore malformed event chunk
        }
      };

      es.onerror = () => {
        es.close();
        if (jobEventSourceRef.current === es) {
          jobEventSourceRef.current = null;
        }
        startPollingFallback();
      };
    },
    [finalizeJobSnapshot, stopJobWatchers]
  );

  // Hydrate IndexedDB & recover interrupted large-document job on startup
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const hydrated = await hydrateStorageAndMigrate();
      if (cancelled) return;
      setDocuments(hydrated.documents);
      setHistory(hydrated.history);
      hydratedRef.current = true;

      if (hydrated.activeJob) {
        const savedJob = hydrated.activeJob;
        try {
          const resp = await fetch(`/api/jobs/${encodeURIComponent(savedJob.jobId)}?includeText=true`);
          if (!resp.ok) {
            await saveActiveJobRecovery(null);
            return;
          }
          const snap = (await resp.json()) as JobPublicSnapshot;
          if (cancelled) return;

          setSourceText(savedJob.sourceText);
          setDocumentTitle(savedJob.title);
          if (savedJob.category) {
            setDocumentCategory(savedJob.category as DocumentCategory);
          }
          setProtectedText(savedJob.protectedText);
          setActiveJob(snap);

          const protectedList = parseProtectedFragments(savedJob.protectedText);
          if (snap.status === "running" || snap.status === "queued") {
            inFlightRef.current = true;
            setIsProcessing(true);
            watchJobProgress(snap.id, {
              sourceSnapshot: savedJob.sourceText,
              protectedFragments: protectedList,
              prevUndo: null,
              titleSnapshot: savedJob.title,
              categorySnapshot: (savedJob.category as DocumentCategory) || "ВКР / Диплом",
              docIdSnapshot: null,
              toneSnapshot: editorSettings.tone,
              recordHistoryOnComplete: true,
            });
          } else if (snap.assembledEditedText) {
            setResult({
              editedText: snap.assembledEditedText,
              textHash: hashTextVersion(snap.assembledEditedText),
              changesSummary: snap.changesSummary || "Восстановлен сохранённый прогресс обработки.",
              modelWarnings: Array.isArray(snap.warnings) ? snap.warnings : [],
              preservationReport: verifyPreservation(
                savedJob.sourceText,
                snap.assembledEditedText,
                protectedList
              ),
              processedAt: snap.updatedAt,
              toolUsed: snap.tool,
            });
          }
        } catch {
          // Server may still be starting up
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNewDocument = useCallback(
    (initialText = "", initialTool?: ToolId) => {
      abortAllPendingAnalyses();
      stopJobWatchers();
      inFlightRef.current = false;
      setIsProcessing(false);
      setActiveJob(null);
      void saveActiveJobRecovery(null);
      setActiveDocId(null);
      setDocumentTitle("");
      setDocumentCategory("Курсовая работа");
      setSourceText(initialText);
      setProtectedText(appSettings.alwaysProtect.join(", "));
      setEditorSettings({
        ...appSettings.defaults,
        tool: initialTool || appSettings.defaults.tool,
      });
      setResult(null);
      setUndoStack([]);
      setApiError(null);
      setActivePage("editor");
    },
    [abortAllPendingAnalyses, appSettings, stopJobWatchers]
  );

  const handleStartEditing = useCallback(
    (initialText?: string, tool?: ToolId) => {
      if (initialText !== undefined || tool !== undefined) {
        handleNewDocument(initialText || "", tool);
      } else {
        setActivePage("editor");
      }
    },
    [handleNewDocument]
  );

  const handleOpenDocument = useCallback(
    (doc: SavedDocument) => {
      abortAllPendingAnalyses();
      stopJobWatchers();
      inFlightRef.current = false;
      setIsProcessing(false);
      setActiveJob(null);
      void saveActiveJobRecovery(null);
      setActiveDocId(doc.id);
      setDocumentTitle(doc.title);
      setDocumentCategory(doc.category);
      setSourceText(doc.sourceText);
      setProtectedText(doc.protectedFragments.join(", "));
      setEditorSettings({ ...DEFAULT_APP_SETTINGS.defaults, ...doc.settings });
      setUndoStack([]);
      setApiError(null);

      if (doc.editedText) {
        const preservationReport = verifyPreservation(
          doc.sourceText,
          doc.editedText,
          doc.protectedFragments
        );
        setResult({
          editedText: doc.editedText,
          textHash: hashTextVersion(doc.editedText),
          changesSummary:
            doc.changesSummary || "Загружена сохранённая отредактированная версия документа.",
          modelWarnings: [],
          preservationReport,
          processedAt: doc.updatedAt,
          toolUsed: doc.settings.tool,
        });
      } else {
        setResult(null);
      }

      setActivePage("editor");
    },
    [abortAllPendingAnalyses, stopJobWatchers]
  );

  const handleSaveDocument = useCallback(() => {
    if (!sourceText.trim()) return;

    const now = new Date().toISOString();
    const derivedTitle =
      documentTitle.trim() ||
      `${documentCategory} · ${new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "short",
      }).format(new Date())}`;

    const protectedList = parseProtectedFragments(protectedText);
    const id = activeDocId || createId("doc");

    const nextDoc: SavedDocument = {
      id,
      title: derivedTitle,
      category: documentCategory,
      sourceText,
      editedText: result?.editedText || "",
      protectedFragments: protectedList,
      settings: { ...editorSettings },
      changesSummary: result?.changesSummary,
      createdAt:
        documents.find((d) => d.id === id)?.createdAt || now,
      updatedAt: now,
    };

    setDocuments((prev) => {
      const exists = prev.some((d) => d.id === id);
      if (exists) {
        return [nextDoc, ...prev.filter((d) => d.id !== id)];
      }
      return [nextDoc, ...prev];
    });

    setActiveDocId(id);
    setDocumentTitle(derivedTitle);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 2200);
  }, [
    activeDocId,
    documentCategory,
    documentTitle,
    documents,
    editorSettings,
    protectedText,
    result,
    sourceText,
  ]);

  const handleSourceTextChange = useCallback(
    (nextText: string) => {
      const hadCurrentAnalysis =
        Boolean(sourceText) &&
        analysisByHashRef.current[hashTextVersion(sourceText)]?.status === "success";
      if (hadCurrentAnalysis || analysisRefreshTimerRef.current !== null) {
        scheduleAnalysisRefresh(nextText);
      }
      setSourceText(nextText);
      if (!inFlightRef.current && activeJob) {
        setActiveJob(null);
        void saveActiveJobRecovery(null);
      }
    },
    [activeJob, scheduleAnalysisRefresh, sourceText]
  );

  const handleProcessText = useCallback(async () => {
    if (inFlightRef.current || !sourceText.trim()) return;

    inFlightRef.current = true;
    setIsProcessing(true);
    setApiError(null);

    const protectedFragments = parseProtectedFragments(protectedText);
    const prevSnapshot: UndoSnapshot = { sourceText, result };

    // Use resumable semantic-chunked job pipeline for documents > 8,500 chars
    if (sourceText.length > CHUNKED_JOB_THRESHOLD_CHARS) {
      stopJobWatchers();
      try {
        const titleSnapshot = documentTitle.trim() || `${documentCategory} (большой документ)`;
        const response = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: titleSnapshot,
            text: sourceText,
            tool: editorSettings.tool,
            settings: {
              tone: editorSettings.tone,
              changeLevel: editorSettings.changeLevel,
              preserveStructure: editorSettings.preserveStructure,
              preserveTerminology: editorSettings.preserveTerminology,
              preserveCitations: editorSettings.preserveCitations,
              preserveAuthorStyle: editorSettings.preserveAuthorStyle,
              humanizeRhythm: editorSettings.humanizeRhythm,
            },
            customInstructions: editorSettings.customInstructions,
            protectedFragments,
          }),
        });

        const payload = (await response.json().catch(() => null)) as
          | (JobPublicSnapshot & { error?: string })
          | null;

        if (!response.ok || !payload?.id) {
          setApiError(
            payload?.error ||
              `Не удалось запустить пакетную обработку (${response.status}). Проверьте настройки API.`
          );
          inFlightRef.current = false;
          setIsProcessing(false);
          return;
        }

        setActiveJob(payload);
        void saveActiveJobRecovery({
          jobId: payload.id,
          sourceText,
          title: titleSnapshot,
          category: documentCategory,
          protectedText,
          savedAt: new Date().toISOString(),
        });

        watchJobProgress(payload.id, {
          sourceSnapshot: sourceText,
          protectedFragments,
          prevUndo: prevSnapshot,
          titleSnapshot,
          categorySnapshot: documentCategory,
          docIdSnapshot: activeDocId,
          toneSnapshot: editorSettings.tone,
          recordHistoryOnComplete: true,
        });
      } catch {
        setApiError(
          "Не удалось связаться с сервером для запуска пакетной обработки. Проверьте соединение."
        );
        inFlightRef.current = false;
        setIsProcessing(false);
      }
      return;
    }

    // Fast single-shot processing for fragments <= 8,500 chars
    setActiveJob(null);
    void saveActiveJobRecovery(null);

    try {
      const response = await fetch("/api/process-text", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: sourceText,
          tool: editorSettings.tool,
          settings: {
            tone: editorSettings.tone,
            changeLevel: editorSettings.changeLevel,
            preserveStructure: editorSettings.preserveStructure,
            preserveTerminology: editorSettings.preserveTerminology,
            preserveCitations: editorSettings.preserveCitations,
            preserveAuthorStyle: editorSettings.preserveAuthorStyle,
            humanizeRhythm: editorSettings.humanizeRhythm,
          },
          customInstructions: editorSettings.customInstructions,
          protectedFragments,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        edited_text?: string;
        changes_summary?: string;
        warnings?: string[];
        provider?: ProcessingResultState["provider"];
        model?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.edited_text) {
        const message =
          payload?.error ||
          `Сервер вернул ошибку (${response.status}). Проверьте подключение и попробуйте снова.`;
        setApiError(message);
        return;
      }

      const preservationReport = verifyPreservation(
        sourceText,
        payload.edited_text,
        protectedFragments
      );

      const now = new Date().toISOString();
      const editedText = payload.edited_text;
      const newResult: ProcessingResultState = {
        editedText,
        textHash: hashTextVersion(editedText),
        provider: payload.provider,
        model: payload.model,
        changesSummary:
          payload.changes_summary ||
          "Текст обработан с учётом выбранного академического режима.",
        modelWarnings: Array.isArray(payload.warnings) ? payload.warnings : [],
        preservationReport,
        processedAt: now,
        toolUsed: editorSettings.tool,
      };

      setUndoStack((prev) => [...prev.slice(-15), prevSnapshot]);
      setResult(newResult);

      const historyItem: HistoryEntry = {
        id: createId("hist"),
        documentId: activeDocId || undefined,
        documentTitle: documentTitle.trim() || `${documentCategory} (без названия)`,
        tool: editorSettings.tool,
        tone: editorSettings.tone,
        sourceText,
        editedText: newResult.editedText,
        changesSummary: newResult.changesSummary,
        warnings: newResult.modelWarnings,
        sourceWordCount: countWords(sourceText),
        editedWordCount: countWords(newResult.editedText),
        createdAt: now,
      };
      setHistory((prev) => [historyItem, ...prev]);

      // Level B AI analysis starts asynchronously right after editedText is rendered
      void runAnalysisForText(newResult.editedText, { abortOthers: true });
    } catch {
      setApiError(
        "Не удалось связаться с сервером обработки текста. Проверьте сетевое подключение и повторите попытку."
      );
    } finally {
      if (!jobEventSourceRef.current && jobPollTimerRef.current === null) {
        inFlightRef.current = false;
        setIsProcessing(false);
      }
    }
  }, [
    activeDocId,
    documentCategory,
    documentTitle,
    editorSettings,
    protectedText,
    result,
    runAnalysisForText,
    sourceText,
    stopJobWatchers,
    watchJobProgress,
  ]);

  const handlePauseJob = useCallback(async () => {
    if (!activeJob) return;
    try {
      const resp = await fetch(`/api/jobs/${encodeURIComponent(activeJob.id)}/pause`, {
        method: "POST",
      });
      if (resp.ok) {
        const snap = (await resp.json()) as JobPublicSnapshot;
        setActiveJob(snap);
      }
    } catch {
      // Ignore transient pause failure
    }
  }, [activeJob]);

  const handleResumeJob = useCallback(async () => {
    if (!activeJob || inFlightRef.current) return;
    inFlightRef.current = true;
    setIsProcessing(true);
    setApiError(null);

    try {
      const resp = await fetch(`/api/jobs/${encodeURIComponent(activeJob.id)}/resume`, {
        method: "POST",
      });
      const payload = (await resp.json().catch(() => null)) as
        | (JobPublicSnapshot & { error?: string })
        | null;

      if (!resp.ok || !payload?.id) {
        setApiError(payload?.error || "Не удалось возобновить обработку с места остановки.");
        inFlightRef.current = false;
        setIsProcessing(false);
        return;
      }

      setActiveJob(payload);
      const protectedFragments = parseProtectedFragments(protectedText);
      watchJobProgress(payload.id, {
        sourceSnapshot: sourceText,
        protectedFragments,
        prevUndo: null,
        titleSnapshot: documentTitle.trim() || `${documentCategory} (большой документ)`,
        categorySnapshot: documentCategory,
        docIdSnapshot: activeDocId,
        toneSnapshot: editorSettings.tone,
        recordHistoryOnComplete: true,
      });
    } catch {
      setApiError("Сбой связи при попытке возобновить обработку.");
      inFlightRef.current = false;
      setIsProcessing(false);
    }
  }, [
    activeDocId,
    activeJob,
    documentCategory,
    documentTitle,
    editorSettings.tone,
    protectedText,
    sourceText,
    watchJobProgress,
  ]);

  const handleCancelJob = useCallback(async () => {
    if (!activeJob) return;
    stopJobWatchers();
    inFlightRef.current = false;
    setIsProcessing(false);
    try {
      const resp = await fetch(`/api/jobs/${encodeURIComponent(activeJob.id)}/cancel`, {
        method: "POST",
      });
      if (resp.ok) {
        const snap = (await resp.json()) as JobPublicSnapshot;
        setActiveJob(snap);
      }
    } finally {
      void saveActiveJobRecovery(null);
    }
  }, [activeJob, stopJobWatchers]);

  const handleUpdateEditedText = useCallback(
    (nextText: string) => {
      const hadCurrentAnalysis = result
        ? analysisByHashRef.current[result.textHash]?.status === "success"
        : false;
      if (hadCurrentAnalysis || analysisRefreshTimerRef.current !== null) {
        scheduleAnalysisRefresh(nextText);
      }
      const protectedList = parseProtectedFragments(protectedText);
      setResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          editedText: nextText,
          textHash: hashTextVersion(nextText),
          preservationReport: verifyPreservation(sourceText, nextText, protectedList),
        };
      });
    },
    [protectedText, result, scheduleAnalysisRefresh, sourceText]
  );

  const handleReplaceSource = useCallback(() => {
    if (!result?.editedText) return;
    setUndoStack((prev) => [...prev.slice(-15), { sourceText, result }]);
    setSourceText(result.editedText);
    setResult(null);
    setActiveJob(null);
    void saveActiveJobRecovery(null);
    setApiError(null);
  }, [result, sourceText]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setSourceText(last.sourceText);
      setResult(last.result);
      setApiError(null);
      return prev.slice(0, -1);
    });
  }, []);

  const handleDeleteDocument = useCallback(
    (id: string) => {
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      if (activeDocId === id) {
        setActiveDocId(null);
      }
    },
    [activeDocId]
  );

  const handleRenameDocument = useCallback(
    (id: string, title: string) => {
      setDocuments((prev) =>
        prev.map((d) => (d.id === id ? { ...d, title, updatedAt: new Date().toISOString() } : d))
      );
      if (activeDocId === id) {
        setDocumentTitle(title);
      }
    },
    [activeDocId]
  );

  const handleRestoreHistoryEntry = useCallback(
    (entry: HistoryEntry) => {
      abortAllPendingAnalyses();
      stopJobWatchers();
      setActiveJob(null);
      setActiveDocId(entry.documentId || null);
      setDocumentTitle(entry.documentTitle);
      setSourceText(entry.sourceText);
      setEditorSettings((prev) => ({
        ...prev,
        tool: entry.tool,
        tone: entry.tone,
      }));
      setUndoStack([]);
      setApiError(null);

      const protectedList = parseProtectedFragments(protectedText);
      const preservationReport = verifyPreservation(
        entry.sourceText,
        entry.editedText,
        protectedList
      );

      setResult({
        editedText: entry.editedText,
        textHash: hashTextVersion(entry.editedText),
        changesSummary: entry.changesSummary,
        modelWarnings: entry.warnings,
        preservationReport,
        processedAt: entry.createdAt,
        toolUsed: entry.tool,
      });
      setActivePage("editor");
    },
    [abortAllPendingAnalyses, protectedText, stopJobWatchers]
  );

  const handleResetAllData = useCallback(() => {
    abortAllPendingAnalyses();
    stopJobWatchers();
    clearAllLocalData();
    setDocuments([]);
    setHistory([]);
    setAppSettings(DEFAULT_APP_SETTINGS);
    setActiveDocId(null);
    setDocumentTitle("");
    setSourceText("");
    setProtectedText("");
    setResult(null);
    setActiveJob(null);
    setUndoStack([]);
    setAnalysisByHash({});
  }, [abortAllPendingAnalyses, stopJobWatchers]);

  const sourceHash = sourceText.trim() ? hashTextVersion(sourceText) : "";
  const sourceAnalysisEntry = sourceHash ? analysisByHash[sourceHash] : undefined;
  const editedAnalysisEntry = result?.textHash ? analysisByHash[result.textHash] : undefined;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        onNewDocument={() => handleNewDocument("")}
        profile={appSettings.profile}
        documentsCount={documents.length}
        historyCount={history.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <Header
          activePage={activePage}
          documentTitle={documentTitle}
          hasUnsavedSource={Boolean(sourceText.trim())}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNewDocument={() => handleNewDocument("")}
          onSaveDocument={activePage === "editor" ? handleSaveDocument : undefined}
          onNavigate={setActivePage}
          profile={appSettings.profile}
        />

        <main className="flex-1">
          {activePage === "home" && (
            <HomePage
              documents={documents}
              history={history}
              onStartEditing={handleStartEditing}
              onOpenDocument={handleOpenDocument}
              onViewAllDocuments={() => setActivePage("documents")}
            />
          )}

          {activePage === "editor" && (
            <EditorPage
              documentTitle={documentTitle}
              onDocumentTitleChange={setDocumentTitle}
              documentCategory={documentCategory}
              onDocumentCategoryChange={setDocumentCategory}
              sourceText={sourceText}
              onSourceTextChange={handleSourceTextChange}
              protectedText={protectedText}
              onProtectedTextChange={setProtectedText}
              settings={editorSettings}
              onSettingsChange={setEditorSettings}
              result={result}
              isProcessing={isProcessing}
              error={apiError}
              canUndo={undoStack.length > 0}
              justSaved={justSaved}
              activeJob={activeJob}
              sourceAnalysisEntry={sourceAnalysisEntry}
              editedAnalysisEntry={editedAnalysisEntry}
              onRunAnalysis={(targetText, force) =>
                runAnalysisForText(targetText, { force })
              }
              onProcess={handleProcessText}
              onReplaceSource={handleReplaceSource}
              onUndo={handleUndo}
              onSaveDocument={handleSaveDocument}
              onPauseJob={handlePauseJob}
              onResumeJob={handleResumeJob}
              onCancelJob={handleCancelJob}
              onUpdateEditedText={handleUpdateEditedText}
            />
          )}

          {activePage === "detector" && (
            <DetectorPage
              initialText={result?.editedText || sourceText}
              analysisByHash={analysisByHash}
              onRunAnalysis={(targetText, force) =>
                runAnalysisForText(targetText, { force })
              }
              onSendToEditor={(textToEdit) => handleNewDocument(textToEdit)}
            />
          )}

          {activePage === "documents" && (
            <DocumentsPage
              documents={documents}
              onOpenDocument={handleOpenDocument}
              onDeleteDocument={handleDeleteDocument}
              onRenameDocument={handleRenameDocument}
              onNewDocument={() => handleNewDocument("")}
            />
          )}

          {activePage === "history" && (
            <HistoryPage
              history={history}
              onRestoreEntry={handleRestoreHistoryEntry}
              onDeleteEntry={(id) => setHistory((prev) => prev.filter((item) => item.id !== id))}
              onClearHistory={() => setHistory([])}
              onGoToEditor={() => setActivePage("editor")}
            />
          )}

          {activePage === "settings" && (
            <SettingsPage
              settings={appSettings}
              documents={documents}
              onSaveSettings={setAppSettings}
              onResetAllData={handleResetAllData}
            />
          )}
        </main>
      </div>
    </div>
  );
}
