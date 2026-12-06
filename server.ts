import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import {
  callSiliconFlowJsonCompletion,
  getPaidTariffGuardState,
  getProviderRuntimeConfig,
  ProviderRequestError,
  type ProviderRuntimeConfig,
  type TokenUsage,
} from "./server/aiProvider.ts";
import {
  loadJobRecord,
  toJobSnapshot,
  type JobProcessingSettings,
} from "./server/jobStore.ts";
import {
  createDocumentJob,
  requestCancelJob,
  requestPauseJob,
  startOrResumeJobExecution,
  subscribeToJobProgress,
  type ChunkExecutionOutput,
  type ChunkPromptInput,
} from "./server/jobRunner.ts";
import { locateUniqueEditorialIssues } from "./src/utils/editorialIssues.ts";
import { analyzeTextMetrics } from "./src/utils/textMetrics.ts";
import {
  createLocalApiKeyRouter,
  getLocalApiKeyForRequest,
  isLocalApiKeyConfiguredForRequest,
  isLocalDevelopmentRequest,
} from "./server/localApiKey.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = "gemini-4-hydrogen";

type ToolId =
  | "balanced_rewrite"
  | "academic_style"
  | "proofreading"
  | "shorten"
  | "expand"
  | "deduplicate";

type ToneOption = "academic" | "natural" | "neutral";
type ChangeLevel = "minimal" | "moderate" | "noticeable";

interface ProcessRequestBody {
  text?: string;
  tool?: ToolId;
  settings?: {
    tone?: ToneOption;
    changeLevel?: ChangeLevel;
    preserveStructure?: boolean;
    preserveTerminology?: boolean;
    preserveCitations?: boolean;
    preserveAuthorStyle?: boolean;
    humanizeRhythm?: boolean;
  };
  customInstructions?: string;
  protectedFragments?: string[];
  sectionPath?: string;
  glossary?: string[];
  previousContextTail?: string;
  chunkIndex?: number;
  totalChunks?: number;
}

interface GeminiProcessResult {
  edited_text: string;
  changes_summary: string;
  warnings: string[];
}

const BALANCED_REWRITE_BASE_INSTRUCTION = `Ты — профессиональный редактор академических и учебных текстов на русском языке.

Твоя задача — улучшить исходный текст, сохранив его смысл, факты, логику и авторскую позицию.

Требования:

1. Переформулируй предложения, если это улучшает качество изложения.
2. Устраняй неоправданные повторы и тавтологии.
3. Избегай шаблонных и искусственных оборотов.
4. Сохраняй научные термины и специальные обозначения.
5. Сохраняй имена, фамилии, даты, числа и названия организаций.
6. Не придумывай факты, выводы, аргументы, источники и цитаты.
7. Не изменяй смысл утверждений.
8. Не усиливай категоричность исходных утверждений.
9. Не превращай простой текст в перегруженный канцелярский язык.
10. Не добавляй вводные и заключительные фразы от себя.

Если исходное предложение уже написано хорошо, не изменяй его без необходимости.

Дополнительные инструкции пользователя должны учитываться, если они не противоречат сохранению смысла и фактов.

Возвращай результат в структурированном формате:
- edited_text — обработанный текст;
- changes_summary — краткое описание изменений на русском языке (1–3 лаконичных предложения);
- warnings — список возможных проблем, требующих внимания пользователя (например, неясные формулировки в исходнике, противоречия или риски потери точности). Если замечаний нет, верни пустой массив [].`;

function buildSystemInstruction(tool: ToolId): string {
  const toolSpecificDirectives: Record<ToolId, string> = {
    balanced_rewrite: `Режим обработки: «Сбалансированный рерайт».
Это консервативная редактура, а не обязательное перефразирование. Для каждого предложения мысленно определи качество: A — оставь как есть, кроме объективных ошибок; B — внеси только точечные правки; C — отредактируй проблемные предложения и связки; D — глубоко переработай только явно неудачные фрагменты, сохранив мысль. Сохраняй удачные предложения и авторскую манеру; улучшай ясность, логику и связность, убирай тяжеловесность и повторы без механической замены слов. Не занимайся обходом антиплагиата или маскировкой авторства.`,

    academic_style: `Режим обработки: «Научный стиль».
Для каждого предложения мысленно определи качество: A — не меняй, кроме объективных ошибок; B — точечные правки; C — редактура отдельных предложений и связок; D — глубокая переработка только неудачного фрагмента с сохранением мысли. Используй естественный современный академический русский язык: замени неуместную разговорность, сохраняя точность и голос автора. Не усложняй лексику искусственно, не добавляй канцеляризмов и шаблонных связок; хорошее академическое изложение оставляй без изменений. Не занимайся обходом антиплагиата или маскировкой авторства.`,

    proofreading: `Режим обработки: «Корректура».
Исправляй только орфографию, пунктуацию, грамматику, согласование и явные опечатки. Классификация качества: A — оставь как есть, если нет объективной ошибки; B — внеси только необходимую коррекцию; C/D не являются основанием для стилистической переработки в этом режиме. НЕ перефразируй, НЕ перестраивай правильные предложения и сохраняй авторский синтаксис и лексику максимально близко к оригиналу. Не занимайся обходом антиплагиата или маскировкой авторства.`,

    shorten: `Режим обработки: «Сокращение».
Именно сокращай объём, а не расширяй текст: убери повторы, плеоназмы, лишние вводные слова и многословные обороты. Ориентир — сделать итог примерно на 10–20% короче по числу слов, если это можно сделать без потери значимого содержания. Сохраняй аргументы, оговорки, факты, числа, даты, имена, термины, цитаты, ссылки, библиографию и структуру документа. Не добавляй пояснений, примеров, переходов или новых утверждений. Не заменяй термины синонимами. Если отдельная формулировка уже краткая и точная, оставь её без изменений.`,

    expand: `Режим обработки: «Расширение».
Аккуратно раскрой и детализируй уже высказанные автором мысли: улучши логические переходы между предложениями и абзацами, разверни слишком сжатые или обрывочные формулировки в полные академические предложения. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО добавлять новые факты, статистику, примеры извне, цитаты или вымышленные источники.`,

    deduplicate: `Режим обработки: «Устранение повторов».
Исправляй только заметные случайные повторы, тавтологии, плеоназмы и однотипные начала соседних предложений, если они мешают чтению. Не заменяй слово синонимом только ради разнообразия: повтор термина, ключевого понятия или точной формулировки сохраняй, когда он нужен для смысла и связности. Не меняй научные термины и защищённые фрагменты; при сомнении оставляй исходник.`,
  };

  return `${BALANCED_REWRITE_BASE_INSTRUCTION}\n\n${toolSpecificDirectives[tool]}`;
}

function buildUserPrompt(body: ProcessRequestBody): string {
  const settings = body.settings || {};
  const toneLabels: Record<ToneOption, string> = {
    academic: "академическая (строгая, научная, выдержанная)",
    natural: "естественная (живая, читаемая, без канцелярита, но уместная для учёбы)",
    neutral: "нейтральная (ровная, информационная, сбалансированная)",
  };
  const changeLabels: Record<ChangeLevel, string> = {
    minimal: "минимальная (точечные правки только там, где это действительно нужно)",
    moderate: "умеренная (сбалансированное улучшение формулировок и структуры предложений)",
    noticeable: "заметная (глубокая стилистическая переработка при полном сохранении смысла и фактов)",
  };

  const tone = settings.tone && toneLabels[settings.tone] ? toneLabels[settings.tone] : toneLabels.academic;
  const changeLevel =
    settings.changeLevel && changeLabels[settings.changeLevel]
      ? changeLabels[settings.changeLevel]
      : changeLabels.moderate;

  const preserveStructure = settings.preserveStructure !== false;
  const preserveTerminology = settings.preserveTerminology !== false;
  const preserveCitations = settings.preserveCitations !== false;
  const preserveAuthorStyle = settings.preserveAuthorStyle !== false;
  const humanizeRhythm = settings.humanizeRhythm !== false;

  const protectedList = Array.isArray(body.protectedFragments)
    ? body.protectedFragments.map((s) => s.trim()).filter(Boolean)
    : [];

  const instructionsParts: string[] = [
    "Параметры редактирования:",
    `- Тональность: ${tone}`,
    `- Степень изменений: ${changeLevel}`,
    `- Сохранение структуры абзацев и логики изложения: ${preserveStructure ? "да (обязательно сохраняй деление на абзацы и порядок мыслей)" : "допускается перегруппировка внутри абзацев"}`,
    `- Сохранение академической терминологии: ${preserveTerminology ? "да (термины и обозначения не заменять)" : "допускается уточнение общеупотребительной лексики"}`,
    `- Сохранение цитат, ссылок и библиографических указателей: ${preserveCitations ? "да (цитаты в кавычках, квадратные/круглые ссылки вида [1], (Иванов, 2022) оставлять без изменений)" : "сохранять фактический смысл ссылок"}`,
  ];

  if (
    preserveAuthorStyle &&
    (body.tool === "balanced_rewrite" ||
      body.tool === "academic_style" ||
      body.tool === "proofreading")
  ) {
    instructionsParts.push(
      "- Сохранение авторского стиля: да (сохраняй лексику, интонацию и удачные формулировки; вмешивайся только в пределах выбранного режима и степени изменений)"
    );
  }

  if (humanizeRhythm) {
    instructionsParts.push(
      `\nЕстественность и ритм изложения:
1. Меняй длину и строй предложений только если это улучшает ясность и связность; не стремись к заданным размерам или искусственному разнообразию.
2. Убирай шаблонные вводные обороты и канцеляризмы, если они неуместны или дублируют мысль. Не вырезай связки, необходимые для логики текста.
3. Предпочитай точные глаголы тяжёлым цепочкам отглагольных существительных, если смысл сохраняется.
4. Не добавляй симметричные перечисления и декоративные переходы; сохраняй естественную для автора подачу.`
    );
  }

  if (body.sectionPath || (typeof body.chunkIndex === "number" && typeof body.totalChunks === "number")) {
    const posLabel =
      typeof body.chunkIndex === "number" && typeof body.totalChunks === "number"
        ? `Фрагмент ${body.chunkIndex + 1} из ${body.totalChunks}`
        : "Фрагмент документа";
    const sectionLabel = body.sectionPath ? ` · Раздел: «${body.sectionPath}»` : "";
    instructionsParts.push(
      `\nКонтекст места в документе: ${posLabel}${sectionLabel}. Редактируй ТОЛЬКО переданный фрагмент целиком, сохраняя заголовки, нумерацию таблиц/рисунков/списков и полноту изложения без произвольного сокращения.`
    );
  }

  if (Array.isArray(body.glossary) && body.glossary.length > 0) {
    instructionsParts.push(
      `\nЕдиные термины, сокращения, имена и обозначения документа (придерживайся их единого написания):\n${body.glossary
        .slice(0, 30)
        .join(", ")}`
    );
  }

  if (body.previousContextTail && body.previousContextTail.trim()) {
    instructionsParts.push(
      `\nСправочная концовка предыдущего фрагмента (ТОЛЬКО для согласованности стиля и связности; НЕ включай и НЕ повторяй этот текст в edited_text):\n«${body.previousContextTail.trim()}»`
    );
  }

  if (protectedList.length > 0) {
    instructionsParts.push(
      `\nОБЯЗАТЕЛЬНО СОХРАНИТЬ БЕЗ ИЗМЕНЕНИЙ (эти слова, выражения и обозначения должны присутствовать в edited_text в точном исходном написании):\n${protectedList
        .map((item, idx) => `${idx + 1}. «${item}»`)
        .join("\n")}`
    );
  }

  if (body.customInstructions && body.customInstructions.trim()) {
    instructionsParts.push(
      `\nОсобые пожелания пользователя (учитывай, если они не нарушают достоверность и не требуют выдумывать факты):\n${body.customInstructions.trim()}`
    );
  }

  instructionsParts.push(`\nИсходный текст для редактирования:\n"""\n${body.text}\n"""`);

  return instructionsParts.join("\n");
}

function getSleepMs(attempt: number): number {
  return Math.min(1000 * Math.pow(2, attempt), 4000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
  if (err instanceof ProviderRequestError) {
    return err.transient;
  }
  const message = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 429 ||
    status === 503 ||
    status === 500 ||
    message.includes("UNAVAILABLE") ||
    message.includes("ETIMEDOUT") ||
    message.includes("ECONNRESET") ||
    message.includes("fetch failed")
  );
}

function formatGeminiError(err: unknown): { status: number; error: string; code: string } {
  const message = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;

  if (
    status === 403 ||
    message.includes("PERMISSION_DENIED") ||
    message.includes("API_KEY_INVALID") ||
    message.includes("API key not valid")
  ) {
    return {
      status: 403,
      code: "API_KEY_INVALID",
      error:
        "Недействительный или отклонённый API-ключ Gemini. Проверьте переменную GEMINI_API_KEY в панели Settings > Secrets.",
    };
  }

  if (status === 429 || message.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      code: "RATE_LIMIT",
      error:
        "Превышен лимит запросов к Gemini API (429). Подождите несколько секунд и повторите попытку или проверьте квоту ключа в Settings > Secrets.",
    };
  }

  if (status === 404 || message.includes("NOT_FOUND")) {
    return {
      status: 502,
      code: "MODEL_NOT_FOUND",
      error: `Выбранная модель (${MODEL_NAME}) временно недоступна или не найдена. Попробуйте позже.`,
    };
  }

  if (status === 400 || message.includes("INVALID_ARGUMENT")) {
    return {
      status: 400,
      code: "INVALID_REQUEST",
      error: "Модель не смогла обработать переданный запрос. Проверьте объём текста и корректность настроек.",
    };
  }

  return {
    status: 502,
    code: "GEMINI_UPSTREAM_ERROR",
    error: `Ошибка при обращении к Gemini API: ${message || "неизвестный сбой сервера"}. Повторите попытку позже.`,
  };
}

const VALID_TOOLS: ToolId[] = [
  "balanced_rewrite",
  "academic_style",
  "proofreading",
  "shorten",
  "expand",
  "deduplicate",
];

function normalizeJobSettings(raw: ProcessRequestBody): JobProcessingSettings {
  const s = raw.settings || {};
  const tool: ToolId = raw.tool && VALID_TOOLS.includes(raw.tool) ? raw.tool : "balanced_rewrite";
  const tone: ToneOption =
    s.tone === "natural" || s.tone === "neutral" || s.tone === "academic" ? s.tone : "academic";
  const changeLevel: ChangeLevel =
    s.changeLevel === "minimal" || s.changeLevel === "noticeable" || s.changeLevel === "moderate"
      ? s.changeLevel
      : "moderate";
  return {
    tool,
    tone,
    changeLevel,
    preserveStructure: s.preserveStructure !== false,
    preserveTerminology: s.preserveTerminology !== false,
    preserveCitations: s.preserveCitations !== false,
    preserveAuthorStyle: s.preserveAuthorStyle !== false,
    humanizeRhythm: s.humanizeRhythm !== false,
  };
}

export async function executeSingleTextChunk(
  input: ChunkPromptInput,
  config: ProviderRuntimeConfig
): Promise<ChunkExecutionOutput> {
  const baseSystemInstruction = buildSystemInstruction(input.tool);
  const baseUserPrompt = buildUserPrompt({
    text: input.text,
    tool: input.tool,
    settings: input.settings,
    customInstructions: input.customInstructions,
    protectedFragments: input.protectedFragments,
    sectionPath: input.sectionPath,
    glossary: input.glossary,
    previousContextTail: input.previousContextTail,
    chunkIndex: input.chunkIndex,
    totalChunks: input.totalChunks,
  });

  const jsonSchemaContractInstruction = `

Строгий формат ответа — ТОЛЬКО валидный JSON-объект (без markdown-разметки \`\`\`json и без пояснений вне JSON) с ровно тремя ключами:
{
  "edited_text": "строка — полностью отредактированный академический текст с сохранением абзацев и ссылок",
  "changes_summary": "строка — краткое описание изменений на русском языке (1–3 предложения)",
  "warnings": ["массив строк с предупреждениями, либо пустой массив []"]
}`;

  let lastError: unknown = null;
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      let rawJson = "";
      let responseModel = config.model;
      let usage: TokenUsage | undefined;

      if (config.provider === "gemini") {
        const ai = new GoogleGenAI({
          apiKey: config.apiKey,
          httpOptions: {
            headers: {
              "User-Agent": "aistudio-build",
            },
          },
        });

        const response = await ai.models.generateContent({
          model: config.model,
          contents: baseUserPrompt,
          config: {
            systemInstruction: baseSystemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                edited_text: {
                  type: Type.STRING,
                  description: "Отредактированный академический текст без посторонних комментариев.",
                },
                changes_summary: {
                  type: Type.STRING,
                  description: "Краткое описание внесённых изменений на русском языке (1–3 предложения).",
                },
                warnings: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.STRING,
                  },
                  description:
                    "Список предупреждений или моментов, требующих проверки автором (пустой массив, если проблем не выявлено).",
                },
              },
              required: ["edited_text", "changes_summary", "warnings"],
            },
          },
        });

        rawJson = (response.text ?? "").trim();
        responseModel = config.model;
        const usageMeta = (
          response as {
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              totalTokenCount?: number;
            };
          }
        ).usageMetadata;
        if (usageMeta) {
          usage = {
            prompt_tokens: usageMeta.promptTokenCount ?? 0,
            completion_tokens: usageMeta.candidatesTokenCount ?? 0,
            total_tokens: usageMeta.totalTokenCount ?? 0,
            cost: null,
          };
        }
      } else {
        const completion = await callSiliconFlowJsonCompletion({
          config,
          systemInstruction: `${baseSystemInstruction}${jsonSchemaContractInstruction}`,
          userPrompt: `${baseUserPrompt}\n\nВерни результат строго в формате JSON с полями edited_text, changes_summary, warnings.`,
          temperature: input.tool === "proofreading" ? 0.15 : 0.3,
        });
        rawJson = completion.rawJsonText;
        responseModel = completion.model;
        usage = completion.usage;
      }

      if (!rawJson) {
        throw new ProviderRequestError(
          "Модель вернула пустой ответ.",
          502,
          "EMPTY_MODEL_RESPONSE",
          true
        );
      }

      let parsed: Partial<GeminiProcessResult>;
      try {
        parsed = JSON.parse(rawJson) as Partial<GeminiProcessResult>;
      } catch {
        throw new ProviderRequestError(
          "Не удалось разобрать структурированный JSON-ответ модели.",
          502,
          "INVALID_JSON_RESPONSE",
          true
        );
      }

      if (!parsed.edited_text || typeof parsed.edited_text !== "string") {
        throw new ProviderRequestError(
          "В JSON-ответе модели отсутствует поле edited_text.",
          502,
          "INVALID_JSON_SCHEMA",
          true
        );
      }

      return {
        editedText: parsed.edited_text.trim(),
        changesSummary:
          typeof parsed.changes_summary === "string" && parsed.changes_summary.trim()
            ? parsed.changes_summary.trim()
            : "Выполнена стилистическая и смысловая правка текста с сохранением исходного содержания.",
        warnings: Array.isArray(parsed.warnings)
          ? parsed.warnings.filter((w): w is string => typeof w === "string" && w.trim().length > 0)
          : [],
        model: responseModel,
        usage,
      };
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts - 1 && isTransientError(err)) {
        await sleep(getSleepMs(attempt));
        continue;
      }
      break;
    }
  }

  if (lastError instanceof ProviderRequestError) {
    throw lastError;
  }

  const formatted = formatGeminiError(lastError);
  throw new ProviderRequestError(
    formatted.error,
    formatted.status,
    formatted.code,
    formatted.status === 429 || formatted.status >= 500
  );
}

function buildStratifiedAnalysisSample(
  rawText: string,
  maxChars = 20000
): { sampleText: string; isSampled: boolean } {
  if (rawText.length <= maxChars) {
    return { sampleText: rawText, isSampled: false };
  }

  const sliceClean = (start: number, length: number) => {
    const rawSlice = rawText.slice(start, start + length);
    const firstBreak = start === 0 ? 0 : Math.max(0, rawSlice.indexOf("\n"));
    const lastBreak = rawSlice.lastIndexOf("\n");
    const begin = firstBreak > 0 && firstBreak < 400 ? firstBreak + 1 : 0;
    const end = lastBreak > begin + 500 ? lastBreak : rawSlice.length;
    return rawSlice.slice(begin, end).trim();
  };

  const partSize = Math.floor(maxChars / 3);
  const head = sliceClean(0, partSize);
  const midStart = Math.max(0, Math.floor(rawText.length / 2) - Math.floor(partSize / 2));
  const mid = sliceClean(midStart, partSize);
  const tailStart = Math.max(0, rawText.length - partSize);
  const tail = sliceClean(tailStart, partSize);

  return {
    isSampled: true,
    sampleText: `[Начало документа]\n${head}\n\n[Середина документа]\n${mid}\n\n[Заключительная часть документа]\n${tail}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));
  app.use(createLocalApiKeyRouter());

  app.get("/api/health", (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      const localKeyAvailable = isLocalDevelopmentRequest(req);
      const config = getProviderRuntimeConfig(getLocalApiKeyForRequest(req));
      const tariffGuard = getPaidTariffGuardState();
      res.json({
        ok: true,
        configured: Boolean(config.apiKey),
        provider: config.provider,
        model: config.model,
        strictFreeOnly: config.strictFreeOnly,
        strictNoFallback: config.strictNoFallback,
        paidTariffTripped: tariffGuard.tripped,
        localKeyEntryAvailable: localKeyAvailable,
        ...(localKeyAvailable
          ? { localKeyConfigured: isLocalApiKeyConfiguredForRequest(req) }
          : {}),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        configured: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post("/api/process-text", async (req, res) => {
    const body = (req.body || {}) as ProcessRequestBody;
    const rawText = typeof body.text === "string" ? body.text.trim() : "";

    if (!rawText) {
      res.status(400).json({
        code: "EMPTY_TEXT",
        error: "Введите или вставьте исходный текст перед запуском обработки.",
      });
      return;
    }

    let config: ProviderRuntimeConfig;
    try {
      config = getProviderRuntimeConfig(getLocalApiKeyForRequest(req));
    } catch (err) {
      if (err instanceof ProviderRequestError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      throw err;
    }

    if (!config.apiKey) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        error:
          config.provider === "gemini"
            ? "API-ключ Gemini не настроен на сервере. Добавьте секрет GEMINI_API_KEY в панели Settings > Secrets в AI Studio."
            : "API-ключ SiliconFlow не настроен на сервере. Добавьте SILICONFLOW_API_KEY или AI_API_KEY в .env или в панель Settings > Secrets.",
      });
      return;
    }

    const normalizedSettings = normalizeJobSettings(body);
    const protectedFragments = Array.isArray(body.protectedFragments)
      ? body.protectedFragments.map((s) => s.trim()).filter(Boolean)
      : [];

    try {
      const result = await executeSingleTextChunk(
        {
          text: body.text || rawText,
          tool: normalizedSettings.tool,
          settings: normalizedSettings,
          customInstructions: typeof body.customInstructions === "string" ? body.customInstructions : "",
          protectedFragments,
        },
        config
      );

      res.json({
        edited_text: result.editedText,
        changes_summary: result.changesSummary,
        warnings: result.warnings,
        model: result.model,
        provider: config.provider,
        usage: result.usage,
      });
    } catch (err) {
      if (err instanceof ProviderRequestError) {
        res.status(err.status).json({
          code: err.code,
          error: err.message,
          provider: config.provider,
          model: config.model,
        });
        return;
      }
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({
        code: formatted.code,
        error: formatted.error,
        provider: config.provider,
        model: config.model,
      });
    }
  });

  app.post("/api/jobs", (req, res) => {
    const body = (req.body || {}) as ProcessRequestBody & { title?: string };
    const rawText = typeof body.text === "string" ? body.text : "";

    if (!rawText.trim()) {
      res.status(400).json({
        code: "EMPTY_TEXT",
        error: "Введите или загрузите текст перед запуском обработки.",
      });
      return;
    }

    let config: ProviderRuntimeConfig;
    try {
      config = getProviderRuntimeConfig(getLocalApiKeyForRequest(req));
    } catch (err) {
      if (err instanceof ProviderRequestError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      throw err;
    }

    if (!config.apiKey) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        error:
          config.provider === "gemini"
            ? "API-ключ Gemini не настроен на сервере. Добавьте секрет GEMINI_API_KEY в панели Settings > Secrets в AI Studio."
            : "API-ключ SiliconFlow не настроен на сервере. Добавьте SILICONFLOW_API_KEY или AI_API_KEY в .env или в панель Settings > Secrets.",
      });
      return;
    }

    try {
      const normalizedSettings = normalizeJobSettings(body);
      const protectedFragments = Array.isArray(body.protectedFragments)
        ? body.protectedFragments.map((s) => s.trim()).filter(Boolean)
        : [];
      const customInstructions =
        typeof body.customInstructions === "string" ? body.customInstructions : "";
      const title =
        typeof body.title === "string" && body.title.trim()
          ? body.title.trim()
          : "Большой документ Textology";

      const job = createDocumentJob(
        {
          title,
          text: rawText,
          settings: normalizedSettings,
          customInstructions,
          protectedFragments,
        },
        config
      );

      const startedJob = startOrResumeJobExecution(job.id, executeSingleTextChunk, config) || job;
      res.status(201).json(toJobSnapshot(startedJob, { includeText: false }));
    } catch (err) {
      if (err instanceof ProviderRequestError) {
        res.status(err.status).json({
          code: err.code,
          error: err.message,
          provider: config.provider,
          model: config.model,
        });
        return;
      }
      res.status(500).json({
        code: "JOB_CREATE_ERROR",
        error: err instanceof Error ? err.message : "Не удалось создать задачу обработки.",
      });
    }
  });

  app.get("/api/jobs/:id", (req, res) => {
    const job = loadJobRecord(req.params.id);
    if (!job) {
      res.status(404).json({ code: "JOB_NOT_FOUND", error: "Задача обработки не найдена." });
      return;
    }
    const includeText = req.query.includeText === "true" || req.query.includeText === "1";
    res.json(toJobSnapshot(job, { includeText }));
  });

  app.get("/api/jobs/:id/stream", (req, res) => {
    const jobId = req.params.id;
    const job = loadJobRecord(jobId);
    if (!job) {
      res.status(404).json({ code: "JOB_NOT_FOUND", error: "Задача обработки не найдена." });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (snapshot: ReturnType<typeof toJobSnapshot>) => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    };

    const isTerminal = (status: string) =>
      status === "completed" || status === "paused" || status === "failed" || status === "cancelled";

    sendEvent(toJobSnapshot(job, { includeText: isTerminal(job.status) }));

    if (isTerminal(job.status)) {
      res.end();
      return;
    }

    const unsubscribe = subscribeToJobProgress(jobId, (snapshot) => {
      sendEvent(snapshot);
      if (isTerminal(snapshot.status)) {
        clearInterval(keepAlive);
        unsubscribe();
        res.end();
      }
    });

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": ping\n\n");
      }
    }, 15000);

    req.on("close", () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post("/api/jobs/:id/pause", (req, res) => {
    const job = requestPauseJob(req.params.id);
    if (!job) {
      res.status(404).json({ code: "JOB_NOT_FOUND", error: "Задача обработки не найдена." });
      return;
    }
    res.json(toJobSnapshot(job, { includeText: job.status === "paused" }));
  });

  app.post("/api/jobs/:id/resume", (req, res) => {
    try {
      const job = startOrResumeJobExecution(
        req.params.id,
        executeSingleTextChunk,
        getProviderRuntimeConfig(getLocalApiKeyForRequest(req))
      );
      if (!job) {
        res.status(404).json({ code: "JOB_NOT_FOUND", error: "Задача обработки не найдена." });
        return;
      }
      res.json(toJobSnapshot(job, { includeText: false }));
    } catch (err) {
      if (err instanceof ProviderRequestError) {
        res.status(err.status).json({
          code: err.code,
          error: err.message,
        });
        return;
      }
      res.status(500).json({
        code: "JOB_RESUME_ERROR",
        error: err instanceof Error ? err.message : "Не удалось возобновить обработку.",
      });
    }
  });

  app.post("/api/jobs/:id/cancel", (req, res) => {
    const job = requestCancelJob(req.params.id);
    if (!job) {
      res.status(404).json({ code: "JOB_NOT_FOUND", error: "Задача обработки не найдена." });
      return;
    }
    res.json(toJobSnapshot(job, { includeText: true }));
  });

  app.post("/api/analyze-text", async (req, res) => {
    const body = (req.body || {}) as {
      text?: string;
      metrics?: {
        wordCount?: number;
        sentenceCount?: number;
        avgSentenceLength?: number;
        sentenceLengthStdDev?: number;
        waterPercent?: number;
        spamPercent?: number;
        lexicalDiversityPercent?: number;
        clichesFound?: string[];
      };
    };

    const rawText = typeof body.text === "string" ? body.text : "";
    if (!rawText.trim()) {
      res.status(400).json({
        code: "EMPTY_TEXT",
        error: "Введите текст для анализа редакторских замечаний и локальных текстовых показателей.",
      });
      return;
    }

    let config;
    try {
      config = getProviderRuntimeConfig(getLocalApiKeyForRequest(req));
    } catch (err) {
      if (err instanceof ProviderRequestError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      throw err;
    }

    if (!config.apiKey) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        error:
          config.provider === "gemini"
            ? "API-ключ Gemini не настроен на сервере. Добавьте секрет GEMINI_API_KEY в панели Settings > Secrets."
            : "API-ключ SiliconFlow не настроен на сервере. Добавьте SILICONFLOW_API_KEY или AI_API_KEY в .env или панель Settings > Secrets.",
      });
      return;
    }

    const { sampleText, isSampled } = buildStratifiedAnalysisSample(rawText, 20000);

    const systemInstruction = `Ты — редактор русскоязычных академических текстов. Анализируй только содержание и формулировки переданного текста.

Правила:
1. Не определяй авторство, не оценивай вероятность создания текста ИИ, не оптимизируй текст под детекторы и не обещай обнаружение заимствований или плагиата.
2. Не утверждай внешние совпадения, достоверность источников, DOI, соответствие вузовским требованиям или фактологическую проверку: такие проверки здесь не выполняются.
3. Возвращай наблюдения только с опорой на конкретные признаки в тексте. Если данных для вывода нет — верни пустой список и не делай вывод об отсутствии ошибок.
4. Анализируй и отражай:
   - style_features: 2–4 точных наблюдения о регистре, синтаксисе и связности;
   - repetitive_patterns: повторяющиеся конструкции или повторы, если они действительно мешают;
   - academic_notes: ясность тезисов, логические переходы, канцеляризмы и шероховатости;
   - template_observations: конкретные шаблонные обороты с точными короткими цитатами из текста;
   - text_strengths: конкретные удачные элементы аргументации или формулировки, если они есть;
   - editorial_recommendations: практические редакторские рекомендации, а не SEO-советы.
5. issues: перечисляй только локальные проблемы из категорий spelling, punctuation, grammar, style, repetition, boilerplate, logic, clarity. quote — точный непрерывный фрагмент исходного документа; для проблемы на уровне предложения цитируй предложение целиком. Не предлагай замену, если проблема не обоснована или текст уже удачен. suggestion — краткая замена только quote либо пустая строка, если безопасной замены нет. severity — редакторская степень важности: low, medium или high, а не фактологический риск.
6. Если quote встречается в тексте несколько раз, укажи дословный непосредственный context_before и/или context_after (каждый до 120 символов), чтобы однозначно различить место. Если этого сделать нельзя, не включай замечание. Координаты не выдумывай.
7. Цитаты из проверяемого текста — единственная основа для локальных замечаний. Верни структурированный JSON строго по схеме.`;

    const analysisJsonContract = `

Возвращай ТОЛЬКО валидный JSON-объект (без markdown-обёртки \`\`\`json и лишнего текста) с обязательными полями:
{
  "summary": "строка — 2–3 предложения резюме на русском языке",
  "style_features": ["строки"],
  "repetitive_patterns": ["строки"],
  "academic_notes": ["строки"],
  "template_observations": [{"label": "описание конкретного шаблона", "quote": "точная цитата из текста", "explanation": "почему это шаблон"}],
  "text_strengths": ["конкретные удачные элементы или пустой массив"],
  "editorial_recommendations": ["рекомендации по редактуре"],
  "issues": [{"category": "spelling|punctuation|grammar|style|repetition|boilerplate|logic|clarity", "severity": "low|medium|high", "quote": "точная цитата из текста", "explanation": "почему это проблема", "suggestion": "замена или пустая строка", "context_before": "точный контекст перед цитатой или пустая строка", "context_after": "точный контекст после цитаты или пустая строка"}]
}`;

    const serverMetrics = analyzeTextMetrics(rawText);
    const metricsSummary = serverMetrics
      ? `Предварительные статистические метрики всего документа (${rawText.length} символов):
- Слов: ${serverMetrics.wordCount}
- Предложений (эвристическая сегментация): ${serverMetrics.sentenceCount}
- Средняя длина предложения: ${serverMetrics.avgSentenceLength} слов (разброс: ${serverMetrics.sentenceLengthStdDev})
- Доля служебных и коротких слов по локальному списку: ${serverMetrics.waterPercent}%
- Индекс повторяемости основ (локальная эвристика, не оценка качества): ${serverMetrics.spamPercent}%
- Разнообразие основ по упрощённому русскому stemmer: ${serverMetrics.lexicalDiversityPercent}%
- Совпадения с локальным списком шаблонных связок: ${
          serverMetrics.clichesFound.length > 0
            ? serverMetrics.clichesFound.join(", ")
            : "совпадений нет"
        }`
      : "";

    const sampleNotice = isSampled
      ? `\n\nПримечание: полный объём документа составляет ${rawText.length} символов. Ниже приведена выборка из начала, середины и заключительной части документа — анализируй только эти фрагменты вместе со статистикой всего документа:`
      : "\n\nПроанализируй следующий текст:";

    const prompt = `${metricsSummary}${sampleNotice}\n"""\n${sampleText}\n"""`;

    let lastError: unknown = null;
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        let rawJson = "";
        let responseModel = config.model;
        let usage: TokenUsage | undefined;

        if (config.provider === "gemini") {
          const ai = new GoogleGenAI({
            apiKey: config.apiKey,
            httpOptions: {
              headers: {
                "User-Agent": "aistudio-build",
              },
            },
          });

          const response = await ai.models.generateContent({
            model: config.model,
            contents: prompt,
            config: {
              systemInstruction,
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: {
                    type: Type.STRING,
                    description: "Краткое редакторское резюме анализа в 2–3 предложения на русском языке.",
                  },
                  style_features: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: "Ключевые стилистические особенности текста (тон, синтаксис, ритм).",
                  },
                  repetitive_patterns: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description:
                      "Повторяющиеся конструкции, однотипные связки или синтаксические шаблоны в тексте.",
                  },
                  academic_notes: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description:
                      "Особенности академического изложения и замечания, требующие внимания автора.",
                  },
                  template_observations: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        quote: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                      },
                      required: ["label", "quote", "explanation"],
                    },
                    description: "Конкретные локальные шаблоны с точными цитатами; не выводить авторство.",
                  },
                  issues: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        category: {
                          type: Type.STRING,
                          enum: [
                            "spelling",
                            "punctuation",
                            "grammar",
                            "style",
                            "repetition",
                            "boilerplate",
                            "logic",
                            "clarity",
                          ],
                        },
                        severity: {
                          type: Type.STRING,
                          enum: ["low", "medium", "high"],
                        },
                        quote: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                        suggestion: { type: Type.STRING },
                        context_before: { type: Type.STRING },
                        context_after: { type: Type.STRING },
                      },
                      required: [
                        "category",
                        "severity",
                        "quote",
                        "explanation",
                        "suggestion",
                        "context_before",
                        "context_after",
                      ],
                    },
                    description:
                      "Точные локальные редакторские замечания. Для замечания ко всему предложению цитируй полное предложение.",
                  },
                  text_strengths: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: "Сильные стороны аргументации или формулировок, подтверждённые текстом.",
                  },
                  editorial_recommendations: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: "Практические рекомендации по редактуре самого текста.",
                  },
                },
                required: [
                  "summary",
                  "style_features",
                  "repetitive_patterns",
                  "academic_notes",
                  "template_observations",
                  "issues",
                  "text_strengths",
                  "editorial_recommendations",
                ],
              },
            },
          });

          rawJson = (response.text ?? "").trim();
          responseModel = config.model;
          const usageMeta = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } }).usageMetadata;
          if (usageMeta) {
            usage = {
              prompt_tokens: usageMeta.promptTokenCount ?? 0,
              completion_tokens: usageMeta.candidatesTokenCount ?? 0,
              total_tokens: usageMeta.totalTokenCount ?? 0,
              cost: null,
            };
          }
        } else {
          const completion = await callSiliconFlowJsonCompletion({
            config,
            systemInstruction: `${systemInstruction}${analysisJsonContract}`,
            userPrompt: `${prompt}\n\nВерни результат строго в формате JSON по указанной схеме.`,
            temperature: 0.2,
          });
          rawJson = completion.rawJsonText;
          responseModel = completion.model;
          usage = completion.usage;
        }

        if (!rawJson) {
          throw new ProviderRequestError(
            "Модель вернула пустой ответ при анализе.",
            502,
            "EMPTY_MODEL_RESPONSE",
            true
          );
        }

        let parsedValue: unknown;
        try {
          parsedValue = JSON.parse(rawJson);
        } catch {
          throw new ProviderRequestError(
            "Не удалось разобрать структурированный JSON-ответ при анализе текста.",
            502,
            "INVALID_JSON_RESPONSE",
            true
          );
        }

        if (!parsedValue || typeof parsedValue !== "object" || Array.isArray(parsedValue)) {
          throw new ProviderRequestError(
            "Модель вернула ответ анализа не в виде JSON-объекта.",
            502,
            "INVALID_ANALYSIS_RESPONSE",
            true
          );
        }

        const parsed = parsedValue as {
          summary?: string;
          style_features?: string[];
          repetitive_patterns?: string[];
          academic_notes?: string[];
          template_observations?: Array<{ label?: string; quote?: string; explanation?: string }>;
          issues?: unknown;
          text_strengths?: string[];
          editorial_recommendations?: string[];
        };

        const cleanStringList = (arr: unknown): string[] =>
          Array.isArray(arr)
            ? arr
                .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
                .map((x) => x.trim())
            : [];

        const issueCandidateCount = Array.isArray(parsed.issues) ? parsed.issues.length : 0;
        const sampledIssueCandidates = Array.isArray(parsed.issues)
          ? parsed.issues.filter(
              (item): item is Record<string, unknown> =>
                Boolean(
                  item &&
                    typeof item === "object" &&
                    !Array.isArray(item) &&
                    typeof item.quote === "string" &&
                    item.quote.length > 0 &&
                    sampleText.includes(item.quote)
                )
            )
          : [];
        const issues = locateUniqueEditorialIssues(rawText, sampledIssueCandidates);
        const issueUnmappedCount = Math.max(0, issueCandidateCount - issues.length);

        const verifiedTemplateObservations = Array.isArray(parsed.template_observations)
          ? parsed.template_observations
              .filter(
                (item): item is { label: string; quote?: string; explanation: string } =>
                  Boolean(
                    item &&
                      typeof item.label === "string" &&
                      item.label.trim() &&
                      typeof item.explanation === "string" &&
                      item.explanation.trim()
                  )
              )
              .map((item) => {
                const rawQuote = typeof item.quote === "string" ? item.quote.trim() : "";
                const quoteExists =
                  rawQuote.length > 0 &&
                  sampleText.includes(rawQuote) &&
                  rawText.includes(rawQuote);
                if (!quoteExists) return null;
                return {
                  label: item.label.trim(),
                  quote: rawQuote,
                  explanation: item.explanation.trim(),
                };
              })
              .filter(
                (item): item is { label: string; quote: string; explanation: string } =>
                  item !== null
              )
          : [];

        res.json({
          summary:
            typeof parsed.summary === "string" && parsed.summary.trim()
              ? parsed.summary.trim()
              : "Редакторский анализ выполнен; проверьте замечания и рекомендации ниже.",
          style_features: cleanStringList(parsed.style_features),
          repetitive_patterns: cleanStringList(parsed.repetitive_patterns),
          academic_notes: cleanStringList(parsed.academic_notes),
          template_observations: verifiedTemplateObservations,
          issues,
          issue_candidate_count: issueCandidateCount,
          issue_unmapped_count: issueUnmappedCount,
          text_strengths: cleanStringList(parsed.text_strengths),
          editorial_recommendations: cleanStringList(parsed.editorial_recommendations),
          analysis_sampled: isSampled,
          analysis_input_chars: sampleText.length,
          analyzed_at: new Date().toISOString(),
          model: responseModel,
          provider: config.provider,
          usage,
        });
        return;
      } catch (err) {
        lastError = err;
        if (attempt < maxAttempts - 1 && isTransientError(err)) {
          await sleep(getSleepMs(attempt));
          continue;
        }
        break;
      }
    }

    if (lastError instanceof ProviderRequestError) {
      res.status(lastError.status).json({
        code: lastError.code,
        error: lastError.message,
        provider: config.provider,
        model: config.model,
      });
      return;
    }

    const formatted = formatGeminiError(lastError);
    res.status(formatted.status).json({
      code: formatted.code,
      error: formatted.error,
      provider: config.provider,
      model: config.model,
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Textology server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Textology server:", err);
  process.exit(1);
});
