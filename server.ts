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
Выполняй сбалансированную редакторскую переработку: улучшай связность, ясность и плавность изложения, устраняй речевые шероховатости и повторы, но сохраняй голос автора и точность содержания.`,

    academic_style: `Режим обработки: «Научный стиль».
Приведи текст к нормам современного русского научного стиля (как в качественных ВКР, курсовых работах и научных статьях): замени разговорные и просторечные обороты, уточни логические связки, обеспечь объективность и точность тона, избегая при этом тяжеловесного канцелярита и штампов.`,

    proofreading: `Режим обработки: «Корректура».
Исправь орфографические, пунктуационные, грамматические, синтаксические и согласовательные ошибки, а также явные опечатки. НЕ перефразируй и НЕ перестраивай предложения без крайней грамматической необходимости — сохраняй авторский синтаксис и лексику максимально близко к оригиналу.`,

    shorten: `Режим обработки: «Сокращение».
Сделай текст более ёмким и концентрированным: убери словесную «воду», избыточные вводные конструкции, дублирующие пояснения и многословие. Обязательно сохрани все ключевые тезисы, факты, числа, даты, имена, термины и ссылки на источники.`,

    expand: `Режим обработки: «Расширение».
Аккуратно раскрой и детализируй уже высказанные автором мысли: улучши логические переходы между предложениями и абзацами, разверни слишком сжатые или обрывочные формулировки в полные академические предложения. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО добавлять новые факты, статистику, примеры извне, цитаты или вымышленные источники.`,

    deduplicate: `Режим обработки: «Устранение повторов».
Сосредоточься на поиске и устранении лексических повторов, тавтологий, плеоназмов и однотипных начал соседних предложений (анафорических повторов), подбирая точные контекстные синонимы и перестраивая синтаксис. Научные термины и защищённые фрагменты заменять синонимами нельзя.`,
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

  if (humanizeRhythm) {
    instructionsParts.push(
      `\nТребования естественного авторского ритма (снижение шаблонности ИИ):
1. Чередуй длину и строй предложений: сочетай короткие, ёмкие фразы (6–10 слов) со сложными развёрнутыми конструкциями (18–26 слов). Не выравнивай все предложения под один метр.
2. Категорически избегай типичных нейросетевых вводных штампов и связок («в настоящее время», «на сегодняшний день», «следует отметить, что», «необходимо подчеркнуть», «важно отметить», «кроме того», «более того», «таким образом» в начале итоговых фраз, «играет важную роль», «является ключевым фактором», «не только..., но и...»). Передавай логические переходы через сам смысл и порядок слов.
3. Предпочитай точные активные глаголы вместо цепочек отглагольных существительных и тяжёлого канцелярита («осуществление проверки показало» -> «проверка показала»).
4. Избегай искусственной симметрии и повторяющихся трёхчленных перечислений там, где авторская мысль звучит проще и живее.`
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

  app.get("/api/health", (_req, res) => {
    try {
      const config = getProviderRuntimeConfig();
      const tariffGuard = getPaidTariffGuardState();
      res.json({
        ok: true,
        configured: Boolean(config.apiKey),
        provider: config.provider,
        model: config.model,
        strictFreeOnly: config.strictFreeOnly,
        strictNoFallback: config.strictNoFallback,
        paidTariffTripped: tariffGuard.tripped,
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
      config = getProviderRuntimeConfig();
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
      config = getProviderRuntimeConfig();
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

      const job = createDocumentJob({
        title,
        text: rawText,
        settings: normalizedSettings,
        customInstructions,
        protectedFragments,
      });

      const startedJob = startOrResumeJobExecution(job.id, executeSingleTextChunk) || job;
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
      const job = startOrResumeJobExecution(req.params.id, executeSingleTextChunk);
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

    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    if (!rawText) {
      res.status(400).json({
        code: "EMPTY_TEXT",
        error: "Введите текст для анализа на признаки ИИ, водность и заспамленность.",
      });
      return;
    }

    let config;
    try {
      config = getProviderRuntimeConfig();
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

    const systemInstruction = `Ты — эксперт по компьютерной лингвистике, стилометрии и академическому редактированию текстов на русском языке.

Твоя задача — провести взвешенный стилометрический и редакторский анализ текста: выявить стилистические особенности, повторяющиеся конструкции, признаки избыточной шаблонности, особенности академического изложения, конкретные рекомендации по улучшению и замечания, требующие внимания автора.

Правила оценки и анализа:
1. Показатель ai_probability (0–100) — это НЕ доказательство авторства и не вердикт «человек или робот», а ориентировочная стилометрическая оценка выраженности шаблонных и выровненных конструкций. Строгий научный стиль сам по себе формален, поэтому не завышай оценку только за академическую терминологию или ссылки.
2. Анализируй и отражай в соответствующих полях:
   - style_features: 2–4 наблюдения о регистре, тональности, синтаксическом строе и ритме текста;
   - repetitive_patterns: повторяющиеся конструкции, однотипные начала фраз, тавтологии или навязчивые обороты (если нет — пустой массив []);
   - academic_notes: особенности академического изложения и конкретные замечания, требующие внимания автора (логические переходы, ясность тезисов, возможный канцелярит или стилистические шероховатости);
   - ai_indicators: конкретные проявления избыточной шаблонности, выровненной длины фраз, симметричных перечислений или обтекаемой декларативности;
   - human_indicators: признаки естественного, живого авторского письма и точной аргументации;
   - seo_recommendations: 2–5 практических рекомендаций по улучшению стиля, снижению воды и заспамленности.
3. В поле quote внутри ai_indicators цитируй ТОЛЬКО точные короткие фрагменты, дословно присутствующие в переданном тексте. Ничего не выдумывай.
4. Возвращай структурированный JSON строго по схеме на русском языке.`;

    const analysisJsonContract = `

Возвращай ТОЛЬКО валидный JSON-объект (без markdown-обёртки \`\`\`json и лишнего текста) с обязательными полями:
{
  "ai_probability": 0,
  "verdict_label": "строка — краткая нейтральная характеристика стиля",
  "summary": "строка — 2–3 предложения резюме на русском языке",
  "style_features": ["строки"],
  "repetitive_patterns": ["строки"],
  "academic_notes": ["строки"],
  "ai_indicators": [{"indicator": "строка", "quote": "точная цитата из текста", "explanation": "строка"}],
  "human_indicators": ["строки"],
  "seo_recommendations": ["строки"]
}`;

    const metricsSummary = body.metrics
      ? `Предварительные статистические метрики всего документа (${rawText.length} символов):
- Слов: ${body.metrics.wordCount ?? "н/д"}
- Предложений: ${body.metrics.sentenceCount ?? "н/д"}
- Средняя длина предложения: ${body.metrics.avgSentenceLength ?? "н/д"} слов (стандартное отклонение: ${body.metrics.sentenceLengthStdDev ?? "н/д"})
- Водность (стоп-слова): ${body.metrics.waterPercent ?? "н/д"}%
- Заспамленность (повторы): ${body.metrics.spamPercent ?? "н/д"}%
- Лексическое разнообразие: ${body.metrics.lexicalDiversityPercent ?? "н/д"}%
- Обнаруженные шаблонные связки: ${
          body.metrics.clichesFound && body.metrics.clichesFound.length > 0
            ? body.metrics.clichesFound.join(", ")
            : "не выявлены"
        }`
      : "";

    const sampleNotice = isSampled
      ? `\n\nПримечание: полный объём документа составляет ${rawText.length} символов. Ниже приведена репрезентативная стратифицированная выборка из начала, середины и заключительной части документа — учти её вместе со статистикой всего документа:`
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
                  ai_probability: {
                    type: Type.INTEGER,
                    description:
                      "Ориентировочная стилометрическая оценка выраженности шаблонных маркеров (0–100), не является доказательством авторства.",
                  },
                  verdict_label: {
                    type: Type.STRING,
                    description:
                      "Краткая нейтральная характеристика стиля, например: «Низкая выраженность шаблонов», «Смешанные стилистические признаки», «Высокая шаблонность изложения».",
                  },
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
                  ai_indicators: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        indicator: { type: Type.STRING },
                        quote: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                      },
                      required: ["indicator", "quote", "explanation"],
                    },
                    description: "Признаки избыточной шаблонности или искусственной гладкости с точными цитатами.",
                  },
                  human_indicators: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: "Сильные стороны и признаки естественного авторского изложения.",
                  },
                  seo_recommendations: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description:
                      "Конкретные рекомендации по улучшению текста, снижению воды и заспамленности.",
                  },
                },
                required: [
                  "ai_probability",
                  "verdict_label",
                  "summary",
                  "style_features",
                  "repetitive_patterns",
                  "academic_notes",
                  "ai_indicators",
                  "human_indicators",
                  "seo_recommendations",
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

        let parsed: {
          ai_probability?: number;
          verdict_label?: string;
          summary?: string;
          style_features?: string[];
          repetitive_patterns?: string[];
          academic_notes?: string[];
          ai_indicators?: Array<{ indicator?: string; quote?: string; explanation?: string }>;
          human_indicators?: string[];
          seo_recommendations?: string[];
        };
        try {
          parsed = JSON.parse(rawJson);
        } catch {
          throw new ProviderRequestError(
            "Не удалось разобрать структурированный JSON-ответ при анализе текста.",
            502,
            "INVALID_JSON_RESPONSE",
            true
          );
        }

        const prob =
          typeof parsed.ai_probability === "number"
            ? Math.max(0, Math.min(100, Math.round(parsed.ai_probability)))
            : 0;

        const cleanStringList = (arr: unknown): string[] =>
          Array.isArray(arr)
            ? arr
                .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
                .map((x) => x.trim())
            : [];

        const lowerNormalizedSource = rawText.toLowerCase().replace(/\s+/g, " ");

        const verifiedIndicators = Array.isArray(parsed.ai_indicators)
          ? parsed.ai_indicators
              .filter(
                (item): item is { indicator: string; quote?: string; explanation: string } =>
                  Boolean(
                    item &&
                      typeof item.indicator === "string" &&
                      item.indicator.trim() &&
                      typeof item.explanation === "string" &&
                      item.explanation.trim()
                  )
              )
              .map((item) => {
                const rawQuote = typeof item.quote === "string" ? item.quote.trim() : "";
                const quoteExists =
                  rawQuote.length >= 4 &&
                  lowerNormalizedSource.includes(rawQuote.toLowerCase().replace(/\s+/g, " "));
                return {
                  indicator: item.indicator.trim(),
                  quote: quoteExists ? rawQuote : "",
                  explanation: item.explanation.trim(),
                };
              })
          : [];

        res.json({
          ai_probability: prob,
          verdict_label:
            typeof parsed.verdict_label === "string" && parsed.verdict_label.trim()
              ? parsed.verdict_label.trim()
              : prob >= 65
                ? "Высокая выраженность шаблонов"
                : prob >= 35
                  ? "Смешанные стилистические признаки"
                  : "Низкая выраженность шаблонов",
          summary:
            typeof parsed.summary === "string" && parsed.summary.trim()
              ? parsed.summary.trim()
              : "Стилометрический и редакторский анализ выполнен.",
          style_features: cleanStringList(parsed.style_features),
          repetitive_patterns: cleanStringList(parsed.repetitive_patterns),
          academic_notes: cleanStringList(parsed.academic_notes),
          ai_indicators: verifiedIndicators,
          human_indicators: cleanStringList(parsed.human_indicators),
          seo_recommendations: cleanStringList(parsed.seo_recommendations),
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
