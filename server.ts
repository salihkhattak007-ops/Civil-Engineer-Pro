import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import {
  ALLOWED_GEMINI_MODELS,
  executeGeminiWithFallback,
  redactSensitiveTokens,
  resolveGeminiGatewayConfig,
} from './src/server/aiGateway';
import { validateChatPayload } from './src/server/chatRoles';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function getProviderReadiness() {
  const geminiKey = process.env.GEMINI_API_KEY;
  const geminiConfigured = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');
  const openaiKey = process.env.OPENAI_API_KEY;
  const openaiConfigured = Boolean(openaiKey && openaiKey !== 'MY_OPENAI_API_KEY');
  const ollamaBaseUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
  const ollamaConfigured = Boolean(process.env.OLLAMA_BASE_URL);

  return {
    geminiConfigured,
    openaiConfigured,
    ollamaConfigured,
    ollamaBaseUrl,
  };
}

async function buildServerApp(options?: { skipFrontend?: boolean }) {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // System Health & Provider Readiness (never exposes secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    const providers = getProviderReadiness();

    res.json({
      ok: true,
      service: 'CIVIL ENGINEER PRO Backend',
      version: '1.0.0',
      phase: 'Phase 08 — Complete Engineering OS',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      providers,
    });
  });

  // System Diagnostics
  app.get('/api/diagnostics', (_req: Request, res: Response) => {
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      platform: process.platform,
      arch: process.arch,
      memoryMb: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
      },
      env: {
        appUrlConfigured: Boolean(process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'),
        nodeEnv: process.env.NODE_ENV || 'development',
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Sync Connectivity Verification Endpoint
  app.post('/api/sync/ping', (req: Request, res: Response) => {
    const { pendingCount = 0, clientTime } = req.body ?? {};
    res.json({
      ok: true,
      acknowledgedPending: Number(pendingCount) || 0,
      serverTime: new Date().toISOString(),
      clientTime: clientTime ?? null,
      cloudAdapter: 'local-indexeddb-offline-first',
      note: 'Local offline-first IndexedDB is authoritative for workspace persistence.',
    });
  });

  // AI Provider Readiness Catalog (never exposes keys)
  app.get('/api/ai/providers', async (_req: Request, res: Response) => {
    const { geminiConfigured, openaiConfigured, ollamaConfigured, ollamaBaseUrl } =
      getProviderReadiness();

    let ollamaReachable = false;
    let ollamaModels: string[] = [];
    if (ollamaConfigured) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1200);
        const probe = await fetch(`${ollamaBaseUrl.replace(/\/$/, '')}/api/tags`, {
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (probe.ok) {
          ollamaReachable = true;
          const json = (await probe.json()) as { models?: Array<{ name?: string }> };
          ollamaModels = (json.models ?? []).map((m) => m.name || '').filter(Boolean);
        }
      } catch {
        ollamaReachable = false;
      }
    }

    const aiGatewayConfig = resolveGeminiGatewayConfig(process.env);
    res.json({
      ok: true,
      checkedAt: new Date().toISOString(),
      providers: [
        {
          id: 'gemini',
          label: 'Google Gemini (@google/genai Server Proxy)',
          configured: geminiConfigured,
          models: [...ALLOWED_GEMINI_MODELS],
          defaultModel: aiGatewayConfig.primaryModel,
          fallbackModel: aiGatewayConfig.fallbackModel,
          note: geminiConfigured
            ? `Server-side GEMINI_API_KEY active. Auto-fallback: ${aiGatewayConfig.primaryModel} → ${aiGatewayConfig.fallbackModel}.`
            : 'GEMINI_API_KEY environment variable not set on server.',
        },
        {
          id: 'openai',
          label: 'OpenAI (Server REST Adapter)',
          configured: openaiConfigured,
          models: ['gpt-4o-mini', 'gpt-4.1-mini'],
          defaultModel: 'gpt-4o-mini',
          note: openaiConfigured
            ? 'Server-side OPENAI_API_KEY active.'
            : 'Optional: OPENAI_API_KEY not configured on server.',
        },
        {
          id: 'ollama',
          label: 'Local Ollama Edge Runtime',
          configured: ollamaConfigured,
          reachable: ollamaReachable,
          baseUrl: ollamaBaseUrl,
          models: ollamaModels.length > 0 ? ollamaModels : ['llama3.1:8b', 'mistral:7b'],
          defaultModel: ollamaModels[0] ?? 'llama3.1:8b',
          note: ollamaConfigured
            ? ollamaReachable
              ? `Connected to Ollama at ${ollamaBaseUrl}.`
              : `OLLAMA_BASE_URL configured (${ollamaBaseUrl}) but server is currently unreachable.`
            : 'Optional: OLLAMA_BASE_URL not configured.',
        },
      ],
    });
  });

  // Server-side AI Generation Proxy
  app.post('/api/ai/generate', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      provider?: string;
      model?: string;
      prompt?: string;
      systemInstruction?: string;
    };

    const provider = String(body.provider || 'gemini').toLowerCase();
    const prompt = String(body.prompt || '').trim();
    const systemInstruction = String(
      body.systemInstruction ||
        'You are a senior civil & structural engineering technical reviewer inside CIVIL ENGINEER PRO. Cite exact clauses or state assumptions explicitly. Never fabricate district MRS codes, published rates, or unverified test data.'
    ).trim();

    if (!prompt || prompt.length < 3) {
      res.status(400).json({ ok: false, error: 'Prompt must be at least 3 characters.' });
      return;
    }

    const { geminiConfigured, openaiConfigured, ollamaBaseUrl } = getProviderReadiness();

    try {
      if (provider === 'gemini') {
        if (!geminiConfigured) {
          res.status(503).json({
            ok: false,
            error:
              'Gemini API key is not configured on the server environment (GEMINI_API_KEY).',
          });
          return;
        }
        const aiGatewayConfig = resolveGeminiGatewayConfig(process.env);
        const ai = new GoogleGenAI({
          apiKey: process.env.GEMINI_API_KEY!,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const result = await executeGeminiWithFallback({
          requestedModel: typeof body.model === 'string' ? body.model : undefined,
          config: aiGatewayConfig,
          secretsToRedact: [process.env.GEMINI_API_KEY],
          invokeModel: async (model) => {
            const response: GenerateContentResponse = await ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction,
              },
            });
            return { text: response.text ?? '' };
          },
        });

        if (!result.ok) {
          res.status(result.status).json({
            ok: false,
            error: result.error,
            requestedModel: result.requestedModel,
            attempts: result.attempts,
          });
          return;
        }

        res.json(result);
        return;
      }

      if (provider === 'openai') {
        if (!openaiConfigured) {
          res.status(503).json({
            ok: false,
            error: 'OpenAI API key is not configured on the server (OPENAI_API_KEY).',
          });
          return;
        }
        const chosenModel = String(body.model || 'gpt-4o-mini');
        const oaRes = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify({
            model: chosenModel,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: prompt },
            ],
          }),
        });
        const oaJson = (await oaRes.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          error?: { message?: string };
        };
        if (!oaRes.ok) {
          res.status(oaRes.status).json({
            ok: false,
            error: oaJson.error?.message || `OpenAI returned HTTP ${oaRes.status}`,
          });
          return;
        }
        res.json({
          ok: true,
          provider: 'openai',
          model: chosenModel,
          text: oaJson.choices?.[0]?.message?.content ?? '',
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      if (provider === 'ollama') {
        if (!process.env.OLLAMA_BASE_URL) {
          res.status(503).json({
            ok: false,
            error: 'Local Ollama endpoint is not configured (OLLAMA_BASE_URL).',
          });
          return;
        }
        const chosenModel = String(body.model || 'llama3.1:8b');
        const olRes = await fetch(`${ollamaBaseUrl.replace(/\/$/, '')}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: chosenModel,
            system: systemInstruction,
            prompt,
            stream: false,
          }),
        });
        if (!olRes.ok) {
          res.status(olRes.status).json({
            ok: false,
            error: `Ollama returned HTTP ${olRes.status}`,
          });
          return;
        }
        const olJson = (await olRes.json()) as { response?: string };
        res.json({
          ok: true,
          provider: 'ollama',
          model: chosenModel,
          text: olJson.response ?? '',
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      res.status(400).json({ ok: false, error: `Unsupported AI provider '${provider}'.` });
    } catch (err) {
      const safeErr = redactSensitiveTokens(
        err instanceof Error ? err.message : 'AI generation failed on server.',
        [process.env.GEMINI_API_KEY, process.env.OPENAI_API_KEY]
      );
      console.error('[CEP AI Generate Error]', safeErr);
      res.status(502).json({
        ok: false,
        error: safeErr,
      });
    }
  });

  // Server-side Multi-Turn Gemini Chat Proxy (maintains history & role-specific system instructions)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const validated = validateChatPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const { geminiConfigured } = getProviderReadiness();
    if (!geminiConfigured) {
      res.status(503).json({
        ok: false,
        error:
          'Gemini API key is not configured on the server environment (GEMINI_API_KEY). Configure it in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as { model?: unknown };
    const requestedModel =
      typeof body.model === 'string' && body.model.trim()
        ? body.model.trim()
        : validated.data.role.defaultModel;

    try {
      const aiGatewayConfig = resolveGeminiGatewayConfig(process.env);
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY!,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const result = await executeGeminiWithFallback({
        requestedModel,
        config: aiGatewayConfig,
        secretsToRedact: [process.env.GEMINI_API_KEY],
        invokeModel: async (model) => {
          const chat = ai.chats.create({
            model,
            history: validated.data.history,
            config: {
              systemInstruction: validated.data.systemInstruction,
            },
          });
          const response: GenerateContentResponse = await chat.sendMessage({
            message: validated.data.latestMessage,
          });
          return { text: response.text ?? '' };
        },
      });

      if (!result.ok) {
        res.status(result.status).json({
          ok: false,
          error: result.error,
          requestedModel: result.requestedModel,
          attempts: result.attempts,
        });
        return;
      }

      res.json({
        ...result,
        roleId: validated.data.role.id,
        roleLabel: validated.data.role.label,
      });
    } catch (err) {
      const safeErr = redactSensitiveTokens(
        err instanceof Error ? err.message : 'Multi-turn Gemini chat failed on server.',
        [process.env.GEMINI_API_KEY]
      );
      console.error('[CEP AI Chat Error]', safeErr);
      res.status(502).json({
        ok: false,
        error: safeErr,
      });
    }
  });

  // Google Business Profile Connector Honest Readiness Status
  app.get('/api/connectors/google-business/status', (_req: Request, res: Response) => {
    const { geminiConfigured } = getProviderReadiness();
    const clientIdConfigured = Boolean(process.env.GOOGLE_BUSINESS_CLIENT_ID);
    const accountIdConfigured = Boolean(process.env.GOOGLE_BUSINESS_ACCOUNT_ID);
    res.json({
      ok: true,
      connector: 'google-business-profile',
      mode:
        clientIdConfigured && accountIdConfigured
          ? 'oauth-configured'
          : 'client-oauth-and-search',
      configured: clientIdConfigured && accountIdConfigured,
      geminiLookupAvailable: geminiConfigured,
      requiredScopes: ['https://www.googleapis.com/auth/business.manage'],
      note:
        clientIdConfigured && accountIdConfigured
          ? 'Google Business Profile OAuth client configured for human-confirmed posts & review replies.'
          : 'Search and link your business profile directly, or configure Google Business OAuth credentials.',
      checkedAt: new Date().toISOString(),
    });
  });

  // Google Business Profile Live Account & Location Discovery (Bearer Token from Client OAuth)
  app.post('/api/connectors/google-business/discover', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({
        ok: false,
        error: 'Missing Google OAuth Bearer access token. Click Connect Google Account first.',
      });
      return;
    }

    try {
      const accRes = await fetch(
        'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const accJson = (await accRes.json()) as {
        accounts?: Array<{ name?: string; accountName?: string; type?: string }>;
        error?: { code?: number; message?: string; status?: string };
      };

      if (!accRes.ok) {
        res.status(accRes.status).json({
          ok: false,
          code: accJson.error?.status || String(accRes.status),
          error:
            accJson.error?.message ||
            `Google Business Account Management API returned HTTP ${accRes.status}.`,
          hint:
            accRes.status === 403
              ? 'Your Google Cloud project needs Google Business Profile API access enabled/approved, or verify this Google account manages a Business Profile. Meanwhile, use Business Profile Search below to find & link your listing.'
              : 'Verify OAuth consent was granted for Google Business Profile access.',
        });
        return;
      }

      const accounts = (accJson.accounts ?? []).slice(0, 5);
      const locationsByAccount: Record<string, unknown[]> = {};
      const warnings: string[] = [];

      for (const acc of accounts) {
        if (!acc.name) continue;
        const locUrl = `https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations?readMask=name,title,storefrontAddress,websiteUri,phoneNumbers,categories,metadata&pageSize=25`;
        const locRes = await fetch(locUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const locJson = (await locRes.json()) as {
          locations?: unknown[];
          error?: { message?: string };
        };
        if (locRes.ok) {
          locationsByAccount[acc.name] = locJson.locations ?? [];
        } else {
          locationsByAccount[acc.name] = [];
          if (locJson.error?.message) {
            warnings.push(`${acc.accountName || acc.name}: ${locJson.error.message}`);
          }
        }
      }

      res.json({
        ok: true,
        accounts,
        locationsByAccount,
        warnings,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to contact Google Business Profile APIs.',
      });
    }
  });

  // Google Business Public Search Grounding Lookup (Server Gemini + Google Search Grounding + Nominatim Fallback)
  app.post('/api/connectors/google-business/lookup', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { query?: string; city?: string };
    const query = String(body.query || '').trim();
    const city = String(body.city || '').trim();

    if (query.length < 2) {
      res.status(400).json({ ok: false, error: 'Enter at least 2 characters for business name.' });
      return;
    }

    const searchPhrase = [query, city].filter(Boolean).join(' ');
    const { geminiConfigured } = getProviderReadiness();

    if (geminiConfigured) {
      try {
        const ai = new GoogleGenAI({
          apiKey: process.env.GEMINI_API_KEY!,
          httpOptions: {
            headers: { 'User-Agent': 'aistudio-build' },
          },
        });

        const prompt = `Search Google for the business "${query}"${
          city ? ` in "${city}"` : ''
        }. Return ONLY verified results found in Google Search: list matching business listings with exact name, city/address, phone if listed, website if listed, and Google Maps or Google Business URL if present. Do not invent any business details.`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });

        const groundingChunks =
          response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const candidates = groundingChunks
          .map((chunk) => ({
            title: chunk.web?.title || query,
            url: chunk.web?.uri || '',
          }))
          .filter((item) => item.url.startsWith('http'));

        res.json({
          ok: true,
          mode: 'google-search-grounding',
          summary: response.text ?? '',
          candidates,
          checkedAt: new Date().toISOString(),
        });
        return;
      } catch {
        // Fall through cleanly to public OpenStreetMap Nominatim lookup + direct Google links
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(
        searchPhrase
      )}`;
      const nomRes = await fetch(nomUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'CIVIL-ENGINEER-PRO/1.0 (Engineering Workspace)',
          Accept: 'application/json',
        },
      });
      clearTimeout(timer);

      if (nomRes.ok) {
        const places = (await nomRes.json()) as Array<{
          display_name?: string;
          lat?: string;
          lon?: string;
          name?: string;
        }>;
        const candidates = places
          .filter((p) => p.display_name && p.lat && p.lon)
          .map((p) => ({
            title: p.display_name!,
            url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${p.lat},${p.lon}`
            )}`,
          }));
        res.json({
          ok: true,
          mode: candidates.length > 0 ? 'osm-place-lookup' : 'direct-links-only',
          summary: '',
          candidates,
          note:
            candidates.length > 0
              ? `Found ${candidates.length} public map match(es) for "${searchPhrase}". You can also click "Open in Google Search" to copy your exact Google Business Profile share link.`
              : 'No public map match returned for that query; click "Open in Google Search" or "Google Business Manager" to copy your Business Profile link.',
          checkedAt: new Date().toISOString(),
        });
        return;
      }
    } catch {
      // Fall through cleanly to direct-links-only response
    }

    res.json({
      ok: true,
      mode: 'direct-links-only',
      summary: '',
      candidates: [],
      note: 'Use the direct "Open in Google Search", "Find on Google Maps", or "Google Business Manager" buttons to open your listing and paste its URL in Step 2.',
      checkedAt: new Date().toISOString(),
    });
  });

  // Spatial Canvas Status (Google Maps integration permanently disabled; no env secrets exposed)
  app.get('/api/maps/config', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      enabled: false,
      configured: false,
      provider: 'local-wgs84-vector',
      note: 'Google Maps integration is disabled; Local Geodetic Vector Canvas is active.',
    });
  });

  // Structured API 404 for unknown /api routes
  app.use('/api', (req: Request, res: Response) => {
    res.status(404).json({
      ok: false,
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    });
  });

  // Vite dev middleware or static production build
  if (!options?.skipFrontend) {
    if (!IS_PROD) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  // Global Express Error Handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[CEP Server Error]', err);
    res.status(500).json({
      ok: false,
      error: err.message || 'Internal Server Error',
    });
  });

  return app;
}

export async function createServerApp(options?: { skipFrontend?: boolean }) {
  return buildServerApp(options);
}

export function getDisabledMapsConfigPayload() {
  return {
    ok: true,
    enabled: false,
    configured: false,
    provider: 'local-wgs84-vector',
    note: 'Google Maps integration is disabled; Local Geodetic Vector Canvas is active.',
  };
}

if (process.env.CEP_TEST_MODE !== '1') {
  buildServerApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`CIVIL ENGINEER PRO server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start CIVIL ENGINEER PRO server:', err);
      process.exit(1);
    });
}
