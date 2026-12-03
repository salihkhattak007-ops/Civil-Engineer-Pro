import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { evaluateConcreteCubeSet } from '../src/engineering/qaqc';
import { analyzeSimplySupportedRccBeam } from '../src/engineering/structural';
import {
  executeGeminiWithFallback,
  redactSensitiveTokens,
  resolveGeminiGatewayConfig,
} from '../src/server/aiGateway';

process.env.CEP_TEST_MODE = '1';

describe('Phase 3 Batch 1 — Structural Eurocode 2 vs ACI 318-19 Fidelity', () => {
  it('computes genuine EN 1992-1-1:2004 flexural & shear resistance distinct from ACI 318-19', () => {
    const baseInput = {
      spanM: 6.0,
      widthMm: 300,
      depthMm: 550,
      coverMm: 40,
      fcMPa: 28,
      fyMPa: 420,
      deadLoadKnPerM: 18,
      liveLoadKnPerM: 12,
      mainBarDiaMm: 20,
      stirrupDiaMm: 10,
    };

    const aci = analyzeSimplySupportedRccBeam({ ...baseInput, designCode: 'ACI 318' });
    const ec2 = analyzeSimplySupportedRccBeam({ ...baseInput, designCode: 'Eurocode 2' });

    assert.equal(aci.ok, true);
    assert.equal(ec2.ok, true);
    assert.equal(aci.designBasis.edition, 'ACI 318-19 (Strength Design)');
    assert.equal(ec2.designBasis.edition, 'EN 1992-1-1:2004 (Eurocode 2)');
    assert.equal(aci.designBasis.resistanceMomentLabel, 'φMn');
    assert.equal(ec2.designBasis.resistanceMomentLabel, 'MRd');
    assert.equal(ec2.designBasis.partialFactors.gammaC, 1.5);
    assert.equal(ec2.designBasis.partialFactors.gammaS, 1.15);
    assert.equal(ec2.designBasis.partialFactors.alphaCc, 0.85);

    // Independent hand-checked verification for EN 1992-1-1:2004:
    // wu = 1.35*18 + 1.5*12 = 42.3 kN/m, MEd = 190.35 kN.m, VEd = 126.9 kN
    // d = 490 mm, fcd = 0.85*28/1.5 = 15.867 MPa, fyd = 420/1.15 = 365.217 MPa
    // Provided 4Ø20 (1256.64 mm²) -> x = 120.52 mm (x/d = 0.246), z = 441.79 mm, MRd = 202.76 kN.m
    assert.equal(ec2.maxMomentKnm, 190.35);
    assert.equal(ec2.maxShearKn, 126.9);
    assert.ok(Math.abs(ec2.phiMnKnm - 202.76) < 0.2, `Expected EC2 MRd ~202.76, got ${ec2.phiMnKnm}`);
    assert.notEqual(ec2.phiMnKnm, aci.phiMnKnm);
    assert.notEqual(ec2.phiVcKn, aci.phiVcKn);
    assert.ok(Math.abs(ec2.phiVcKn - 83.3) < 2.0, `Expected EC2 VRd,c ~83.3 kN, got ${ec2.phiVcKn}`);
    assert.equal(ec2.designBasis.shearReinforcementRequired, true);
    assert.ok(ec2.designBasis.neutralAxisRatio < ec2.designBasis.neutralAxisLimit);
  });

  it('applies EC2 high-strength concrete reductions (fck > 50 MPa) and fails over-reinforced/ductility limit sections', () => {
    const highStrength = analyzeSimplySupportedRccBeam({
      designCode: 'Eurocode 2',
      spanM: 7.0,
      widthMm: 350,
      depthMm: 650,
      coverMm: 40,
      fcMPa: 60,
      fyMPa: 500,
      deadLoadKnPerM: 22,
      liveLoadKnPerM: 16,
      mainBarDiaMm: 20,
      stirrupDiaMm: 10,
    });
    assert.equal(highStrength.ok, true);
    assert.equal(highStrength.designBasis.neutralAxisLimit, 0.35);
    assert.ok(
      highStrength.designBasis.assumptions.some((a) => a.includes('λ=0.775') && a.includes('η=0.950')),
      'Expected reduced EC2 high-strength stress block factors λ=0.775, η=0.950'
    );

    // Severely under-sized beam must fail EC2 ductility limit rather than passing silently
    const overloaded = analyzeSimplySupportedRccBeam({
      designCode: 'Eurocode 2',
      spanM: 9.0,
      widthMm: 250,
      depthMm: 350,
      coverMm: 35,
      fcMPa: 25,
      fyMPa: 500,
      deadLoadKnPerM: 25,
      liveLoadKnPerM: 20,
      mainBarDiaMm: 25,
      stirrupDiaMm: 10,
    });
    assert.equal(overloaded.ok, true);
    assert.equal(overloaded.status, 'FAIL');
    assert.ok(overloaded.warnings.some((w) => w.includes('ductility limit')));
  });

  it('detects EC2 §6.2.3 concrete strut crushing limit failure under extreme shear', () => {
    const highShear = analyzeSimplySupportedRccBeam({
      designCode: 'Eurocode 2',
      spanM: 4.0,
      widthMm: 200,
      depthMm: 350,
      coverMm: 30,
      fcMPa: 20,
      fyMPa: 500,
      deadLoadKnPerM: 150,
      liveLoadKnPerM: 120,
      mainBarDiaMm: 20,
      stirrupDiaMm: 10,
    });
    assert.equal(highShear.ok, true);
    assert.equal(highShear.status, 'FAIL');
    assert.ok(highShear.warnings.some((w) => w.includes('VRd,max')));
  });
});

describe('Phase 3 Batch 1 — AI Center Automatic Fallback & Reliability', () => {
  const testConfig = resolveGeminiGatewayConfig({
    GEMINI_PRIMARY_MODEL: 'gemini-4-hydrogen',
    GEMINI_FALLBACK_MODEL: 'gemini-3.1-flash-lite',
    AI_REQUEST_TIMEOUT_MS: '500',
    AI_RETRY_DELAY_MS: '0',
  });

  it('succeeds directly on primary model when healthy', async () => {
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: testConfig,
      invokeModel: async (model) => ({ text: `ok:${model}` }),
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.modelUsed, 'gemini-4-hydrogen');
      assert.equal(res.fallbackUsed, false);
      assert.equal(res.attempts.length, 1);
      assert.equal(res.text, 'ok:gemini-4-hydrogen');
    }
  });

  it('retries primary 503 UNAVAILABLE once then automatically falls back to gemini-3.1-flash-lite', async () => {
    const calls: string[] = [];
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: testConfig,
      invokeModel: async (model) => {
        calls.push(model);
        if (model === 'gemini-4-hydrogen') {
          const err = new Error('503 UNAVAILABLE: high demand');
          (err as { status?: number }).status = 503;
          throw err;
        }
        return { text: 'Fallback engineering review ready.' };
      },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(calls, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    if (res.ok) {
      assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
      assert.equal(res.requestedModel, 'gemini-4-hydrogen');
      assert.equal(res.fallbackUsed, true);
      assert.match(res.fallbackReason || '', /gemini-3\.1-flash-lite/);
      assert.equal(res.attempts.length, 3);
    }
  });

  it('fails fast without retry or fallback on non-retryable 400 / 403 errors and redacts secrets', async () => {
    let calls = 0;
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: testConfig,
      secretsToRedact: ['SUPER_SECRET_KEY_VALUE'],
      invokeModel: async () => {
        calls++;
        const err = new Error('403 PERMISSION_DENIED for key SUPER_SECRET_KEY_VALUE');
        (err as { status?: number }).status = 403;
        throw err;
      },
    });
    assert.equal(calls, 1);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 403);
      assert.equal(res.attempts.length, 1);
      assert.ok(!res.error.includes('SUPER_SECRET_KEY_VALUE'));
      assert.ok(res.error.includes('[REDACTED]'));
    }
  });

  it('triggers 504 timeout and falls back cleanly when primary hangs past timeoutMs', async () => {
    const shortConfig = resolveGeminiGatewayConfig({
      AI_REQUEST_TIMEOUT_MS: '120',
      AI_RETRY_DELAY_MS: '0',
    });
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: shortConfig,
      invokeModel: async (model) => {
        if (model === 'gemini-4-hydrogen') {
          await new Promise((r) => setTimeout(r, 300));
        }
        return { text: `recovered:${model}` };
      },
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
      assert.equal(res.fallbackUsed, true);
      assert.equal(res.attempts[0]?.status, 504);
    }
  });

  it('returns HTTP 503 with full attempt metadata when both primary and fallback fail', async () => {
    const res = await executeGeminiWithFallback({
      requestedModel: 'gemini-4-hydrogen',
      config: testConfig,
      invokeModel: async (model) => {
        const err = new Error(`503 UNAVAILABLE on ${model}`);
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
    assert.equal(
      redactSensitiveTokens('Error key=ABC123456', ['ABC123456']),
      'Error key=[REDACTED]'
    );
  });

  describe('Express /api/ai/* validation and metadata endpoints', () => {
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
      const { createServerApp } = await import('../server');
      const app = await createServerApp({ skipFrontend: true });
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });
    });

    after(async () => {
      await new Promise<void>((resolve, reject) => {
        if (!server) return resolve();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    });

    it('rejects malformed empty prompt with HTTP 400 and unknown provider with HTTP 400', async () => {
      const shortPromptRes = await fetch(`${baseUrl}/api/ai/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'gemini', prompt: 'hi' }),
      });
      assert.equal(shortPromptRes.status, 400);

      const badProvRes = await fetch(`${baseUrl}/api/ai/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'unknown-llm', prompt: 'Inspect concrete mix' }),
      });
      assert.equal(badProvRes.status, 400);

      const provCatalogRes = await fetch(`${baseUrl}/api/ai/providers`);
      assert.equal(provCatalogRes.status, 200);
      const provJson = (await provCatalogRes.json()) as {
        providers: Array<{ id: string; defaultModel: string; fallbackModel?: string }>;
      };
      const gemini = provJson.providers.find((p) => p.id === 'gemini');
      assert.ok(gemini);
      assert.equal(gemini.defaultModel, 'gemini-4-hydrogen');
      assert.equal(gemini.fallbackModel, 'gemini-3.1-flash-lite');
    });
  });
});

describe('Phase 3 Batch 1 — QA/QC Concrete Acceptance Criteria (ACI 318-19 vs BS EN 206)', () => {
  it('enforces ACI 318-19 §26.12.3.1(b) piecewise floor: fc-3.5 for <=35 MPa and 0.90*fc for >35 MPa', () => {
    const at35 = evaluateConcreteCubeSet({
      specifiedFcMPa: 35,
      cube1MPa: 38.0,
      cube2MPa: 36.0,
      cube3MPa: 31.5,
      specimenStandard: 'aci318_cylinder',
    });
    assert.equal(at35.ok, true);
    assert.equal(at35.minAllowedIndividualMpa, 31.5);
    assert.equal(at35.overallStatus, 'Passed');

    // For f'c = 50 MPa (>35 MPa), ACI 318-19 §26.12.3.1(b)(2) allows individual >= 0.90*50 = 45.0 MPa (NOT 46.5 MPa!)
    const highPass = evaluateConcreteCubeSet({
      specifiedFcMPa: 50,
      cube1MPa: 54.0,
      cube2MPa: 52.0,
      cube3MPa: 45.5,
      specimenStandard: 'aci318_cylinder',
    });
    assert.equal(highPass.ok, true);
    assert.equal(highPass.requiredMeanMpa, 50);
    assert.equal(highPass.minAllowedIndividualMpa, 45);
    assert.equal(highPass.overallStatus, 'Passed');

    const highFail = evaluateConcreteCubeSet({
      specifiedFcMPa: 50,
      cube1MPa: 55.0,
      cube2MPa: 52.0,
      cube3MPa: 44.5,
      specimenStandard: 'aci318_cylinder',
    });
    assert.equal(highFail.overallStatus, 'Failed');
    assert.equal(highFail.passesIndividualCriteria, false);
  });

  it('distinguishes BS EN 206 cube conformity criteria (Table B.1 Identity & Table 17 Method A Initial)', () => {
    // BS EN 206 Table B.1 (n=3 Identity): mean >= fck,cube + 1.0, individual >= fck,cube - 4.0
    const cubeIdentityFailMean = evaluateConcreteCubeSet({
      specifiedFcMPa: 35,
      cube1MPa: 35.5,
      cube2MPa: 35.2,
      cube3MPa: 35.0,
      specimenStandard: 'bs_en206_cube_identity',
    });
    assert.equal(cubeIdentityFailMean.requiredMeanMpa, 36);
    assert.equal(cubeIdentityFailMean.minAllowedIndividualMpa, 31);
    assert.equal(cubeIdentityFailMean.passesMeanCriteria, false);
    assert.equal(cubeIdentityFailMean.overallStatus, 'Failed');

    const cubeIdentityPass = evaluateConcreteCubeSet({
      specifiedFcMPa: 35,
      cube1MPa: 37.5,
      cube2MPa: 36.8,
      cube3MPa: 34.0,
      specimenStandard: 'bs_en206_cube_identity',
    });
    assert.equal(cubeIdentityPass.overallStatus, 'Passed');

    // BS EN 206 Table 17 Method A Initial: mean >= fck,cube + 4.0, individual >= fck,cube - 4.0
    const cubeInitial = evaluateConcreteCubeSet({
      specifiedFcMPa: 35,
      cube1MPa: 38.0,
      cube2MPa: 38.5,
      cube3MPa: 38.0,
      specimenStandard: 'bs_en206_cube_initial',
    });
    assert.equal(cubeInitial.requiredMeanMpa, 39);
    assert.equal(cubeInitial.passesMeanCriteria, false);
    assert.equal(cubeInitial.overallStatus, 'Failed');
  });

  it('rejects out-of-range or NaN specimen inputs cleanly', () => {
    const invalid = evaluateConcreteCubeSet({
      specifiedFcMPa: 5,
      cube1MPa: 30,
      cube2MPa: Number.NaN,
      cube3MPa: 32,
    });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.overallStatus, 'Failed');
    assert.ok(invalid.errors.length >= 2);
  });
});
