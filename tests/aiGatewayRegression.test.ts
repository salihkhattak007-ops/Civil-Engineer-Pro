import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyUpstreamAiError,
  executeGeminiWithFallback,
  redactSensitiveTokens,
  resolveGeminiGatewayConfig,
} from '../src/server/aiGateway';

describe('Phase 4 — Task 4: AI Gateway Regression Testing & Fallback Matrix', () => {
  const baseConfig = resolveGeminiGatewayConfig({
    GEMINI_PRIMARY_MODEL: 'gemini-4-hydrogen',
    GEMINI_FALLBACK_MODEL: 'gemini-3.1-flash-lite',
    AI_REQUEST_TIMEOUT_MS: '800',
    AI_RETRY_DELAY_MS: '0',
  });

  it('1. Primary model success: executes on gemini-4-hydrogen with single attempt and 200 status', async () => {
    const invoked: string[] = [];
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async (model) => {
        invoked.push(model);
        return { text: `Engineering assessment from ${model}` };
      },
    });

    assert.equal(res.ok, true);
    assert.deepEqual(invoked, ['gemini-4-hydrogen']);
    if (res.ok) {
      assert.equal(res.modelUsed, 'gemini-4-hydrogen');
      assert.equal(res.requestedModel, 'gemini-4-hydrogen');
      assert.equal(res.fallbackUsed, false);
      assert.equal(res.attempts.length, 1);
      assert.equal(res.attempts[0].ok, true);
      assert.equal(res.attempts[0].status, 200);
      assert.match(res.text, /gemini-4-hydrogen/);
    }
  });

  it('2. Simulated HTTP 429 quota exhaustion: retries primary once then dispatches gemini-3.1-flash-lite', async () => {
    const callLog: Array<{ model: string; attemptIndex: number }> = [];
    let callCount = 0;

    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async (model) => {
        callCount++;
        callLog.push({ model, attemptIndex: callCount });
        if (model === 'gemini-4-hydrogen') {
          const quotaErr = new Error('429 RESOURCE_EXHAUSTED: Per-minute token quota exceeded.');
          (quotaErr as { status?: number }).status = 429;
          throw quotaErr;
        }
        return { text: 'Telemetry fallback: Structural review complete via Flash Lite.' };
      },
    });

    assert.equal(res.ok, true);
    assert.equal(callCount, 3);
    assert.deepEqual(
      callLog.map((c) => c.model),
      ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']
    );

    if (res.ok) {
      assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
      assert.equal(res.requestedModel, 'gemini-4-hydrogen');
      assert.equal(res.fallbackUsed, true);
      assert.match(res.fallbackReason || '', /HTTP 429/);
      assert.match(res.fallbackReason || '', /gemini-3\.1-flash-lite/);
      assert.equal(res.attempts.length, 3);
      assert.equal(res.attempts[0].status, 429);
      assert.equal(res.attempts[1].status, 429);
      assert.equal(res.attempts[2].status, 200);
    }
  });

  it('3. HTTP 502 Bad Gateway: classifies as retryable, retries once, then successfully falls back', async () => {
    const invoked: string[] = [];
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async (model) => {
        invoked.push(model);
        if (model === 'gemini-4-hydrogen') {
          const err = new Error('502 Bad Gateway from upstream model router');
          (err as { status?: number }).status = 502;
          throw err;
        }
        return { text: 'Recovered response from fallback.' };
      },
    });

    assert.equal(res.ok, true);
    assert.deepEqual(invoked, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    if (res.ok) {
      assert.equal(res.fallbackUsed, true);
      assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
    }
  });

  it('4. HTTP 503 Service Unavailable: retries once then successfully falls back', async () => {
    const invoked: string[] = [];
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async (model) => {
        invoked.push(model);
        if (model === 'gemini-4-hydrogen') {
          const err = new Error('503 UNAVAILABLE: Model is overloaded, please retry');
          (err as { status?: number }).status = 503;
          throw err;
        }
        return { text: 'Fallback response on 503' };
      },
    });

    assert.equal(res.ok, true);
    assert.deepEqual(invoked, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    if (res.ok) {
      assert.equal(res.fallbackUsed, true);
      assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
    }
  });

  it('5. HTTP 504 Timeout: skips primary retry to avoid double latency and immediately falls back', async () => {
    const invoked: string[] = [];
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async (model) => {
        invoked.push(model);
        if (model === 'gemini-4-hydrogen') {
          const err = new Error('504 Gateway Timeout: DEADLINE_EXCEEDED');
          (err as { status?: number }).status = 504;
          throw err;
        }
        return { text: 'Immediate fallback on 504' };
      },
    });

    assert.equal(res.ok, true);
    // On 504, primary is NOT retried because waiting another full timeout interval hurts user latency
    assert.deepEqual(invoked, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    if (res.ok) {
      assert.equal(res.fallbackUsed, true);
      assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
      assert.equal(res.attempts.length, 2);
    }
  });

  it('6. Network Failure: ECONNRESET / fetch error classified as retryable 502 and triggers fallback', async () => {
    const classified = classifyUpstreamAiError(new Error('fetch failed: ECONNRESET socket hung up'));
    assert.equal(classified.status, 502);
    assert.equal(classified.retryable, true);

    const invoked: string[] = [];
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async (model) => {
        invoked.push(model);
        if (model === 'gemini-4-hydrogen') {
          throw new Error('read ECONNRESET');
        }
        return { text: 'Network recovery response' };
      },
    });

    assert.equal(res.ok, true);
    assert.deepEqual(invoked, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
  });

  it('7. Request Timeout: races with callWithTimeout and falls back cleanly', async () => {
    const fastTimeoutConfig = resolveGeminiGatewayConfig({
      AI_REQUEST_TIMEOUT_MS: '150',
      AI_RETRY_DELAY_MS: '0',
    });

    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: fastTimeoutConfig,
      invokeModel: async (model) => {
        if (model === 'gemini-4-hydrogen') {
          // Sleep longer than 150ms timeout
          await new Promise((r) => setTimeout(r, 400));
        }
        return { text: `Fast fallback response from ${model}` };
      },
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
      assert.equal(res.fallbackUsed, true);
      assert.equal(res.attempts[0].status, 504);
      assert.match(res.attempts[0].error || '', /timed out/);
    }
  });

  it('8. Non-retryable 400 Bad Request: fails immediately in 1 attempt without retry or fallback masking', async () => {
    let callCount = 0;
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async () => {
        callCount++;
        const err = new Error('400 INVALID_ARGUMENT: Prompt exceeds context window token limit.');
        (err as { status?: number }).status = 400;
        throw err;
      },
    });

    assert.equal(callCount, 1);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 400);
      assert.equal(res.attempts.length, 1);
      assert.match(res.error, /INVALID_ARGUMENT/);
    }
  });

  it('9. Non-retryable 401 Unauthorized: fails immediately in 1 attempt without retry or fallback', async () => {
    let callCount = 0;
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async () => {
        callCount++;
        const err = new Error('401 UNAUTHENTICATED: Invalid authentication credentials.');
        (err as { status?: number }).status = 401;
        throw err;
      },
    });

    assert.equal(callCount, 1);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 401);
      assert.equal(res.attempts.length, 1);
    }
  });

  it('10. Non-retryable 403 Forbidden: fails immediately and redacts API key tokens', async () => {
    let callCount = 0;
    const secretKey = 'AIzaSyA_TEST_SECRET_API_KEY_987654321';
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      secretsToRedact: [secretKey],
      invokeModel: async () => {
        callCount++;
        const err = new Error(`403 PERMISSION_DENIED: API_KEY_INVALID for key ${secretKey}`);
        (err as { status?: number }).status = 403;
        throw err;
      },
    });

    assert.equal(callCount, 1);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 403);
      assert.equal(res.attempts.length, 1);
      assert.ok(!res.error.includes(secretKey), 'Secret API key must be redacted!');
      assert.ok(res.error.includes('[REDACTED]'), 'Must include [REDACTED] marker');
      assert.equal(
        redactSensitiveTokens(`Bearer ${secretKey}`, [secretKey]),
        'Bearer [REDACTED]'
      );
    }
  });

  it('11. Terminal Failure: when both primary and fallback fail, returns 503 with attempt trace', async () => {
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: baseConfig,
      invokeModel: async (model) => {
        const err = new Error(`503 UNAVAILABLE on model ${model}`);
        (err as { status?: number }).status = 503;
        throw err;
      },
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 503);
      assert.equal(res.attempts.length, 3);
      assert.match(res.error, /All Gemini attempts failed/);
    }
  });

  it('12. Error Classification Utility: accurately categorizes status and retryability', () => {
    assert.equal(classifyUpstreamAiError({ status: 400, message: 'bad' }).retryable, false);
    assert.equal(classifyUpstreamAiError({ status: 401, message: 'unauth' }).retryable, false);
    assert.equal(classifyUpstreamAiError({ status: 403, message: 'forbidden' }).retryable, false);
    assert.equal(classifyUpstreamAiError({ status: 429, message: 'quota' }).retryable, true);
    assert.equal(classifyUpstreamAiError({ status: 500, message: 'internal' }).retryable, true);
    assert.equal(classifyUpstreamAiError({ status: 502, message: 'bad gateway' }).retryable, true);
    assert.equal(classifyUpstreamAiError({ status: 503, message: 'unavailable' }).retryable, true);
    assert.equal(classifyUpstreamAiError({ status: 504, message: 'timeout' }).retryable, true);
  });
});
