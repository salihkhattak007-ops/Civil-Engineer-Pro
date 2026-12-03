export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const ALLOWED_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

export type AllowedGeminiModel = (typeof ALLOWED_GEMINI_MODELS)[number];

export interface GeminiGatewayConfig {
  primaryModel: AllowedGeminiModel;
  fallbackModel: AllowedGeminiModel;
  timeoutMs: number;
  retryDelayMs: number;
}

export interface AiAttemptTrace {
  model: string;
  attempt: number;
  ok: boolean;
  status?: number;
  durationMs: number;
  error?: string;
}

export interface GeminiExecutionSuccess {
  ok: true;
  provider: 'gemini';
  model: string;
  modelUsed: string;
  requestedModel: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  attempts: AiAttemptTrace[];
  text: string;
  generatedAt: string;
}

export interface GeminiExecutionFailure {
  ok: false;
  status: number;
  error: string;
  requestedModel: string;
  attempts: AiAttemptTrace[];
}

export type GeminiExecutionResult = GeminiExecutionSuccess | GeminiExecutionFailure;

export function resolveGeminiGatewayConfig(env: NodeJS.ProcessEnv = process.env): GeminiGatewayConfig {
  const rawPrimary = String(env.GEMINI_PRIMARY_MODEL || '').trim();
  const rawFallback = String(env.GEMINI_FALLBACK_MODEL || '').trim();
  const rawTimeout = Number(env.AI_REQUEST_TIMEOUT_MS);
  const rawDelay = Number(env.AI_RETRY_DELAY_MS);

  const primaryModel: AllowedGeminiModel = ALLOWED_GEMINI_MODELS.includes(
    rawPrimary as AllowedGeminiModel
  )
    ? (rawPrimary as AllowedGeminiModel)
    : DEFAULT_GEMINI_PRIMARY_MODEL;

  const fallbackModel: AllowedGeminiModel = ALLOWED_GEMINI_MODELS.includes(
    rawFallback as AllowedGeminiModel
  )
    ? (rawFallback as AllowedGeminiModel)
    : primaryModel === DEFAULT_GEMINI_FALLBACK_MODEL
    ? DEFAULT_GEMINI_PRIMARY_MODEL
    : DEFAULT_GEMINI_FALLBACK_MODEL;

  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 100 && rawTimeout <= 120000
      ? Math.round(rawTimeout)
      : 10000;

  const retryDelayMs =
    Number.isFinite(rawDelay) && rawDelay >= 0 && rawDelay <= 10000
      ? Math.round(rawDelay)
      : 350;

  return {
    primaryModel,
    fallbackModel,
    timeoutMs,
    retryDelayMs,
  };
}

export function redactSensitiveTokens(text: string, secrets: Array<string | undefined>): string {
  let clean = text;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      clean = clean.split(s).join('[REDACTED]');
    }
  }
  return clean;
}

export function classifyUpstreamAiError(err: unknown): {
  status: number;
  retryable: boolean;
  message: string;
} {
  const errObj = err as
    | {
        status?: number;
        statusCode?: number;
        code?: string | number;
        message?: string;
        name?: string;
      }
    | undefined;

  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Upstream AI failure';
  const lower = message.toLowerCase();

  let status = Number(errObj?.status ?? errObj?.statusCode ?? 0);
  if (!Number.isFinite(status) || status < 400 || status > 599) {
    if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('deadline_exceeded') || errObj?.name === 'AbortError') {
      status = 504;
    } else if (lower.includes('400') || lower.includes('invalid_argument')) {
      status = 400;
    } else if (lower.includes('401') || lower.includes('unauthenticated')) {
      status = 401;
    } else if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
      status = 403;
    } else if (lower.includes('429') || lower.includes('resource_exhausted')) {
      status = 429;
    } else if (lower.includes('503') || lower.includes('unavailable')) {
      status = 503;
    } else if (lower.includes('504')) {
      status = 504;
    } else {
      status = 502;
    }
  }

  // Strictly non-retryable client/auth errors must surface immediately without fallback masking
  const nonRetryable = status === 400 || status === 401 || status === 403 || status === 404;
  return {
    status,
    retryable: !nonRetryable,
    message,
  };
}

async function callWithTimeout<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(`AI provider request timed out after ${timeoutMs}ms.`);
          (timeoutErr as { status?: number }).status = 504;
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function executeGeminiWithFallback(params: {
  requestedModel?: string;
  config: GeminiGatewayConfig;
  invokeModel: (model: AllowedGeminiModel) => Promise<{ text: string }>;
  secretsToRedact?: Array<string | undefined>;
}): Promise<GeminiExecutionResult> {
  const { config, invokeModel, secretsToRedact = [] } = params;
  const requestedModel: AllowedGeminiModel = ALLOWED_GEMINI_MODELS.includes(
    params.requestedModel as AllowedGeminiModel
  )
    ? (params.requestedModel as AllowedGeminiModel)
    : config.primaryModel;

  const attempts: AiAttemptTrace[] = [];
  let lastError = { status: 502, retryable: true, message: 'AI generation failed on server.' };

  const runAttempt = async (model: AllowedGeminiModel, attemptNum: number): Promise<string | null> => {
    const start = Date.now();
    try {
      const res = await callWithTimeout(() => invokeModel(model), config.timeoutMs);
      attempts.push({
        model,
        attempt: attemptNum,
        ok: true,
        status: 200,
        durationMs: Date.now() - start,
      });
      return res.text;
    } catch (err) {
      const classified = classifyUpstreamAiError(err);
      const safeMsg = redactSensitiveTokens(classified.message, secretsToRedact);
      lastError = { ...classified, message: safeMsg };
      attempts.push({
        model,
        attempt: attemptNum,
        ok: false,
        status: classified.status,
        durationMs: Date.now() - start,
        error: safeMsg,
      });
      return null;
    }
  };

  // Attempt 1 on requested/primary model
  const firstText = await runAttempt(requestedModel, 1);
  if (firstText !== null) {
    return {
      ok: true,
      provider: 'gemini',
      model: requestedModel,
      modelUsed: requestedModel,
      requestedModel,
      fallbackUsed: false,
      attempts,
      text: firstText,
      generatedAt: new Date().toISOString(),
    };
  }

  // Non-retryable client/auth errors fail fast without retry or fallback
  if (!lastError.retryable) {
    return {
      ok: false,
      status: lastError.status,
      error: lastError.message,
      requestedModel,
      attempts,
    };
  }

  const primaryFailureReason = `${requestedModel} returned HTTP ${lastError.status}`;

  // Skip repeating a slow/timed-out request if a distinct fallback model is available
  const shouldRetryPrimary = lastError.status !== 504 || config.fallbackModel === requestedModel;
  if (shouldRetryPrimary) {
    if (config.retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, config.retryDelayMs));
    }
    const retryText = await runAttempt(requestedModel, 2);
    if (retryText !== null) {
      return {
        ok: true,
        provider: 'gemini',
        model: requestedModel,
        modelUsed: requestedModel,
        requestedModel,
        fallbackUsed: false,
        attempts,
        text: retryText,
        generatedAt: new Date().toISOString(),
      };
    }

    if (!lastError.retryable) {
      return {
        ok: false,
        status: lastError.status,
        error: lastError.message,
        requestedModel,
        attempts,
      };
    }
  }

  // Automatic fallback to configured secondary model when distinct
  if (config.fallbackModel !== requestedModel) {
    const fallbackText = await runAttempt(config.fallbackModel, 3);
    if (fallbackText !== null) {
      return {
        ok: true,
        provider: 'gemini',
        model: config.fallbackModel,
        modelUsed: config.fallbackModel,
        requestedModel,
        fallbackUsed: true,
        fallbackReason: `${primaryFailureReason}; automatically fell back to ${config.fallbackModel}.`,
        attempts,
        text: fallbackText,
        generatedAt: new Date().toISOString(),
      };
    }
  }

  return {
    ok: false,
    status: lastError.status,
    error: `All Gemini attempts failed (${attempts
      .map((a) => `${a.model}#${a.attempt}: ${a.status ?? 'ERR'}`)
      .join(', ')}): ${lastError.message}`,
    requestedModel,
    attempts,
  };
}
