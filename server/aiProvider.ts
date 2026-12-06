export type ActiveProviderId = "siliconflow" | "gemini";

export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost?: number | null;
}

export interface ChatJsonCompletionResult {
  rawJsonText: string;
  model: string;
  provider: ActiveProviderId;
  usage?: TokenUsage;
  finishReason?: string;
}

export interface ProviderRuntimeConfig {
  provider: ActiveProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
  enableThinking: boolean;
  strictFreeOnly: boolean;
  strictNoFallback: boolean;
  timeoutMs: number;
  maxTokens: number;
}

export class ProviderRequestError extends Error {
  status: number;
  code: string;
  transient: boolean;

  constructor(message: string, status: number, code: string, transient = false) {
    super(message);
    this.name = "ProviderRequestError";
    this.status = status;
    this.code = code;
    this.transient = transient;
  }
}

interface PaidTariffGuardState {
  tripped: boolean;
  reason: string | null;
  detectedAt: string | null;
}

const paidTariffGuard: PaidTariffGuardState = {
  tripped: false,
  reason: null,
  detectedAt: null,
};

export function getPaidTariffGuardState(): PaidTariffGuardState {
  return { ...paidTariffGuard };
}

export function resetPaidTariffGuardForConfigChange(): void {
  paidTariffGuard.tripped = false;
  paidTariffGuard.reason = null;
  paidTariffGuard.detectedAt = null;
}

export function getProviderRuntimeConfig(localApiKey = ""): ProviderRuntimeConfig {
  const rawProvider = (process.env.AI_PROVIDER || "siliconflow").trim().toLowerCase();
  const localKey =
    process.env.NODE_ENV?.toLowerCase() === "production" ? "" : localApiKey.trim();

  if (rawProvider === "gemini") {
    const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
    const isPlaceholder = !geminiKey || geminiKey === "MY_GEMINI_API_KEY";
    return {
      provider: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com",
      model: (process.env.GEMINI_MODEL || "gemini-4-hydrogen").trim(),
      apiKey: isPlaceholder ? "" : geminiKey,
      enableThinking: false,
      strictFreeOnly: false,
      strictNoFallback: process.env.AI_STRICT_NO_FALLBACK !== "false",
      timeoutMs: Number(process.env.AI_REQUEST_TIMEOUT_MS) || 90000,
      maxTokens: Number(process.env.AI_MAX_TOKENS) || 12000,
    };
  }

  if (rawProvider === "siliconflow" || rawProvider === "openai-compatible") {
    const rawKey = localKey || (
      process.env.AI_API_KEY ||
      process.env.SILICONFLOW_API_KEY ||
      process.env.SILICONFLOW_KEY ||
      process.env.SILICON_FLOW_API_KEY ||
      process.env.OPENAI_API_KEY ||
      ""
    ).trim();
    const isPlaceholder =
      !rawKey ||
      rawKey === "MY_SILICONFLOW_API_KEY" ||
      rawKey === "MY_AI_API_KEY";

    return {
      provider: "siliconflow",
      baseUrl: (process.env.AI_BASE_URL || "https://api.siliconflow.com/v1")
        .trim()
        .replace(/\/+$/, ""),
      model: (process.env.AI_MODEL || "XingChenAGI/Xing4.1-Preview").trim(),
      apiKey: isPlaceholder ? "" : rawKey,
      enableThinking: process.env.AI_ENABLE_THINKING === "true",
      strictFreeOnly: process.env.AI_STRICT_FREE_ONLY !== "false",
      strictNoFallback: process.env.AI_STRICT_NO_FALLBACK !== "false",
      timeoutMs: Number(process.env.AI_REQUEST_TIMEOUT_MS) || 90000,
      maxTokens: Number(process.env.AI_MAX_TOKENS) || 12000,
    };
  }

  throw new ProviderRequestError(
    `Неизвестный провайдер AI_PROVIDER="${rawProvider}". Допустимые значения: siliconflow, openai-compatible или gemini.`,
    500,
    "INVALID_PROVIDER_CONFIG",
    false
  );
}

interface SiliconFlowBalanceSnapshot {
  balance: number;
  chargeBalance: number;
  totalBalance: number;
}

async function fetchSiliconFlowBalance(
  baseUrl: string,
  apiKey: string
): Promise<SiliconFlowBalanceSnapshot | null> {
  if (
    !baseUrl.toLowerCase().includes("siliconflow") &&
    process.env.AI_ENABLE_BALANCE_CHECK !== "true"
  ) {
    return null;
  }

  try {
    const response = await fetch(`${baseUrl}/user/info`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 401) {
      throw new ProviderRequestError(
        "Недействительный или отклонённый API-ключ SiliconFlow (401). Проверьте SILICONFLOW_API_KEY или AI_API_KEY в .env / Settings > Secrets.",
        401,
        "API_KEY_INVALID",
        false
      );
    }

    if (response.status === 402 || response.status === 403) {
      throw new ProviderRequestError(
        "Доступ к SiliconFlow отклонён по лимиту или балансу (402/403). Запрос остановлен без переключения на платные модели.",
        response.status,
        "QUOTA_OR_BALANCE_EXHAUSTED",
        false
      );
    }

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json().catch(() => null)) as {
      data?: {
        balance?: string | number;
        chargeBalance?: string | number;
        totalBalance?: string | number;
      };
    } | null;

    if (!payload?.data) return null;

    const toNum = (v: unknown): number => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };

    return {
      balance: toNum(payload.data.balance),
      chargeBalance: toNum(payload.data.chargeBalance),
      totalBalance: toNum(payload.data.totalBalance),
    };
  } catch (err) {
    if (err instanceof ProviderRequestError) {
      throw err;
    }
    return null;
  }
}

export function cleanModelJsonOutput(rawContent: string): string {
  let text = rawContent.trim();

  // Strip stray <think>...</think> blocks if a reasoning model emits them
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // Strip markdown code fences if the model wrapped JSON
  const fenceMatch = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    text = fenceMatch[1].trim();
  }

  // Extract outermost JSON object if there is leading/trailing commentary
  if (!text.startsWith("{")) {
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      text = text.slice(firstBrace, lastBrace + 1).trim();
    }
  }

  return text;
}

function classifyHttpError(
  status: number,
  bodyText: string,
  model: string
): ProviderRequestError {
  let upstreamMessage = "";
  try {
    const parsed = JSON.parse(bodyText) as {
      message?: string;
      error?: { message?: string; code?: string | number };
    };
    upstreamMessage = parsed?.error?.message || parsed?.message || "";
  } catch {
    upstreamMessage = bodyText.slice(0, 300);
  }

  const lower = upstreamMessage.toLowerCase();

  if (status === 401 || lower.includes("token is invalid") || lower.includes("invalid api key")) {
    return new ProviderRequestError(
      "Недействительный или отклонённый API-ключ SiliconFlow (401). Автоматическое переключение отключено.",
      401,
      "API_KEY_INVALID",
      false
    );
  }

  if (
    status === 402 ||
    lower.includes("insufficient balance") ||
    lower.includes("insufficient funds") ||
    lower.includes("recharge") ||
    lower.includes("paid")
  ) {
    return new ProviderRequestError(
      `Модель ${model} недоступна бесплатно или недостаточно средств (HTTP ${status}). Возможно, акция Limited-Time Free завершилась. Запрос остановлен без переключения на платные модели.`,
      402,
      "TARIFF_OR_BALANCE_STOP",
      false
    );
  }

  if (status === 403 || lower.includes("permission") || lower.includes("quota")) {
    return new ProviderRequestError(
      `Доступ к модели ${model} отклонён (403): ${upstreamMessage || "исчерпана квота или требуется верификация/пополнение"}. Автоматический переход на другие провайдеры отключён.`,
      403,
      "QUOTA_OR_ACCESS_DENIED",
      false
    );
  }

  if (status === 404 || lower.includes("model not found") || lower.includes("does not exist")) {
    return new ProviderRequestError(
      `Модель ${model} не найдена или временно снята на стороне SiliconFlow (404). Автоматическая подмена модели запрещена.`,
      502,
      "MODEL_NOT_FOUND",
      false
    );
  }

  if (status === 429 || lower.includes("rate limit") || lower.includes("too many requests")) {
    return new ProviderRequestError(
      `Превышен лимит запросов или токенов (429) для модели ${model} на SiliconFlow. Повторите попытку чуть позже.`,
      429,
      "RATE_LIMIT",
      true
    );
  }

  if (status === 400 || status === 422) {
    return new ProviderRequestError(
      `SiliconFlow отклонил параметры запроса для ${model} (${status}): ${upstreamMessage || "проверьте объём текста и формат"}.`,
      400,
      "INVALID_REQUEST",
      false
    );
  }

  if (status >= 500) {
    return new ProviderRequestError(
      `Временный сбой сервера SiliconFlow (HTTP ${status}): ${upstreamMessage || "повторите попытку позже"}.`,
      502,
      "UPSTREAM_ERROR",
      true
    );
  }

  return new ProviderRequestError(
    `Ошибка обращения к SiliconFlow (${status}): ${upstreamMessage || "неизвестная ошибка"}.`,
    502,
    "UPSTREAM_ERROR",
    false
  );
}

export async function callSiliconFlowJsonCompletion(params: {
  config: ProviderRuntimeConfig;
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
}): Promise<ChatJsonCompletionResult> {
  const { config, systemInstruction, userPrompt, temperature = 0.25 } = params;

  if (!config.apiKey) {
    throw new ProviderRequestError(
      "API-ключ SiliconFlow не настроен на сервере. Добавьте SILICONFLOW_API_KEY или AI_API_KEY в .env или в панель Settings > Secrets.",
      503,
      "MISSING_API_KEY",
      false
    );
  }

  if (config.strictFreeOnly && paidTariffGuard.tripped) {
    throw new ProviderRequestError(
      `${paidTariffGuard.reason || "Зафиксировано изменение тарифа модели на платный."} Новые запросы заблокированы для защиты от расходов. При необходимости переключите AI_PROVIDER=gemini вручную.`,
      402,
      "TARIFF_CHANGED_OR_PAID",
      false
    );
  }

  const balanceBefore = config.strictFreeOnly
    ? await fetchSiliconFlowBalance(config.baseUrl, config.apiKey)
    : null;

  const endpoint = `${config.baseUrl}/chat/completions`;

  const sendRequest = async (options: {
    includeResponseFormat: boolean;
    includeEnableThinking: boolean;
  }): Promise<Response> => {
    const body: Record<string, unknown> = {
      model: config.model,
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: userPrompt },
      ],
      temperature,
      max_tokens: config.maxTokens,
      stream: false,
    };

    if (options.includeResponseFormat) {
      body.response_format = { type: "json_object" };
    }

    if (options.includeEnableThinking) {
      body.enable_thinking = config.enableThinking;
    }

    return fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  };

  let response: Response;
  try {
    response = await sendRequest({
      includeResponseFormat: true,
      includeEnableThinking: true,
    });

    // If a specific OpenAI-compatible gateway rejects an optional field (without switching models),
    // gracefully retry the exact same model without the rejected optional parameter.
    if (response.status === 400 || response.status === 422) {
      const errText = await response.text();
      const lower = errText.toLowerCase();
      const rejectThinking = lower.includes("enable_thinking");
      const rejectResponseFormat = lower.includes("response_format");

      if (rejectThinking || rejectResponseFormat) {
        response = await sendRequest({
          includeResponseFormat: !rejectResponseFormat,
          includeEnableThinking: !rejectThinking,
        });
      } else {
        throw classifyHttpError(response.status, errText, config.model);
      }
    }
  } catch (err) {
    if (err instanceof ProviderRequestError) {
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    throw new ProviderRequestError(
      `Сетевой сбой или таймаут при обращении к SiliconFlow: ${message}`,
      502,
      "UPSTREAM_NETWORK_ERROR",
      true
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw classifyHttpError(response.status, errText, config.model);
  }

  const payload = (await response.json().catch(() => null)) as {
    model?: string;
    choices?: Array<{
      finish_reason?: string;
      message?: {
        content?: string | null;
        reasoning_content?: string | null;
      };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      cost?: number | null;
    };
  } | null;

  if (!payload || !Array.isArray(payload.choices) || payload.choices.length === 0) {
    throw new ProviderRequestError(
      "Модель SiliconFlow вернула некорректный пустой ответ.",
      502,
      "INVALID_UPSTREAM_RESPONSE",
      true
    );
  }

  const returnedModel = typeof payload.model === "string" ? payload.model.trim() : config.model;
  if (
    config.strictNoFallback &&
    returnedModel &&
    returnedModel.toLowerCase() !== config.model.toLowerCase()
  ) {
    throw new ProviderRequestError(
      `Провайдер вернул ответ от другой модели (${returnedModel} вместо ${config.model}). Автоматическая подмена модели заблокирована.`,
      502,
      "UNEXPECTED_MODEL_SUBSTITUTION",
      false
    );
  }

  const usage: TokenUsage | undefined = payload.usage
    ? {
        prompt_tokens: Number(payload.usage.prompt_tokens) || 0,
        completion_tokens: Number(payload.usage.completion_tokens) || 0,
        total_tokens: Number(payload.usage.total_tokens) || 0,
        cost:
          typeof payload.usage.cost === "number" ? payload.usage.cost : null,
      }
    : undefined;

  if (config.strictFreeOnly) {
    if (typeof usage?.cost === "number" && usage.cost > 0) {
      paidTariffGuard.tripped = true;
      paidTariffGuard.reason = `Тариф модели ${config.model} стал платным (стоимость запроса $${usage.cost}).`;
      paidTariffGuard.detectedAt = new Date().toISOString();
      throw new ProviderRequestError(
        `${paidTariffGuard.reason} Дальнейшие запросы остановлены без переключения на другие модели.`,
        402,
        "TARIFF_CHANGED_OR_PAID",
        false
      );
    }

    if (balanceBefore) {
      const balanceAfter = await fetchSiliconFlowBalance(config.baseUrl, config.apiKey);
      if (balanceAfter) {
        const chargeDelta = balanceBefore.chargeBalance - balanceAfter.chargeBalance;
        const totalDelta = balanceBefore.totalBalance - balanceAfter.totalBalance;
        if (chargeDelta > 0.000001 || totalDelta > 0.000001) {
          paidTariffGuard.tripped = true;
          paidTariffGuard.reason = `Обнаружено списание баланса SiliconFlow (${Math.max(chargeDelta, totalDelta).toFixed(6)}) при запросе к ${config.model} — возможно, акция Limited-Time Free завершилась.`;
          paidTariffGuard.detectedAt = new Date().toISOString();
          throw new ProviderRequestError(
            `${paidTariffGuard.reason} Последующие запросы заблокированы для защиты от расходов.`,
            402,
            "TARIFF_CHANGED_OR_PAID",
            false
          );
        }
      }
    }
  }

  const choice = payload.choices[0];
  const rawContent = choice?.message?.content ?? "";
  if (!rawContent || !rawContent.trim()) {
    throw new ProviderRequestError(
      "Модель вернула пустой текстовый ответ.",
      502,
      "EMPTY_MODEL_RESPONSE",
      true
    );
  }

  return {
    rawJsonText: cleanModelJsonOutput(rawContent),
    model: returnedModel || config.model,
    provider: "siliconflow",
    usage,
    finishReason: choice?.finish_reason,
  };
}
