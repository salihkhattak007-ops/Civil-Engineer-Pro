import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  ENGINEERING_CHAT_ROLES,
  MAX_CHAT_TURNS,
  getEngineeringChatRole,
  validateChatPayload,
} from '../src/server/chatRoles';

describe('Multi-Turn Gemini Chat Roles & Server Validation', () => {
  it('validates multi-turn history, injects role system instruction + bounded context, and strips leading model messages', () => {
    const validated = validateChatPayload({
      roleId: 'quantity_surveyor',
      projectContext: 'Project: KPR-2026-014 | Burn: 10.5% | CPI: 1.08',
      messages: [
        { role: 'model', text: 'Welcome greeting that should not lead Gemini history' },
        { role: 'user', text: 'What is our CPI?' },
        { role: 'model', text: 'Current CPI is 1.08, indicating favorable cost performance.' },
        { role: 'user', text: 'Compute EAC from this CPI.' },
      ],
    });

    assert.equal(validated.ok, true);
    if (!validated.ok) return;

    assert.equal(validated.data.role.id, 'quantity_surveyor');
    assert.ok(validated.data.systemInstruction.includes('Senior Quantity Surveyor'));
    assert.ok(validated.data.systemInstruction.includes('KPR-2026-014'));
    assert.equal(validated.data.latestMessage, 'Compute EAC from this CPI.');
    assert.equal(validated.data.history.length, 2);
    assert.equal(validated.data.history[0].role, 'user');
    assert.equal(validated.data.history[1].role, 'model');
  });

  it('rejects empty messages, non-user final turns, and oversized histories', () => {
    assert.equal(validateChatPayload({ messages: [] }).ok, false);
    assert.equal(
      validateChatPayload({ messages: [{ role: 'model', text: 'Only model turn' }] }).ok,
      false
    );
    assert.equal(
      validateChatPayload({ messages: [{ role: 'user', text: '   ' }] }).ok,
      false
    );

    const tooMany = Array.from({ length: MAX_CHAT_TURNS + 1 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'model',
      text: `Turn ${i}`,
    }));
    tooMany[tooMany.length - 1].role = 'user';
    assert.equal(validateChatPayload({ messages: tooMany }).ok, false);

    // Unknown role falls back cleanly to Principal Engineer
    assert.equal(getEngineeringChatRole('unknown_role').id, ENGINEERING_CHAT_ROLES[0].id);
  });

  it('POST /api/ai/chat returns HTTP 400 on invalid payloads without leaking secrets', async () => {
    process.env.CEP_TEST_MODE = '1';
    const { createServerApp } = await import('../server');
    const app = await createServerApp({ skipFrontend: true });
    const server = app.listen(0);

    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [] }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      assert.equal(res.status, 400);
      assert.equal(json.ok, false);
      assert.ok(json.error && json.error.includes('At least one chat message'));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
