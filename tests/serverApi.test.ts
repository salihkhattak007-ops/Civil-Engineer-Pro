import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';

process.env.CEP_TEST_MODE = '1';

describe('Server API Security & Disabled Google Maps Policy', () => {
  let server: http.Server;
  let baseUrl = '';
  const prevGoogleMapsKey = process.env.GOOGLE_MAPS_API_KEY;
  const prevViteGoogleMapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY;

  before(async () => {
    // Simulate accidental environment variable presence to confirm /api/maps/config never leaks it
    process.env.GOOGLE_MAPS_API_KEY = 'DO_NOT_EXPOSE_TEST_KEY';
    process.env.VITE_GOOGLE_MAPS_API_KEY = 'DO_NOT_EXPOSE_VITE_KEY';

    const { createServerApp } = await import('../server');
    const app = await createServerApp({ skipFrontend: true });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (prevGoogleMapsKey === undefined) {
      delete process.env.GOOGLE_MAPS_API_KEY;
    } else {
      process.env.GOOGLE_MAPS_API_KEY = prevGoogleMapsKey;
    }
    if (prevViteGoogleMapsKey === undefined) {
      delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    } else {
      process.env.VITE_GOOGLE_MAPS_API_KEY = prevViteGoogleMapsKey;
    }

    await new Promise<void>((resolve, reject) => {
      if (!server) {
        resolve();
        return;
      }
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('GET /api/maps/config never returns any API key and reports Google Maps disabled', async () => {
    const res = await fetch(`${baseUrl}/api/maps/config`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');

    const rawBody = await res.text();
    assert.ok(!rawBody.includes('DO_NOT_EXPOSE'), 'Response body leaked env var value');

    const data = JSON.parse(rawBody) as Record<string, unknown>;
    assert.equal(data.ok, true);
    assert.equal(data.enabled, false);
    assert.equal(data.configured, false);
    assert.equal(data.provider, 'local-wgs84-vector');
    assert.equal('apiKey' in data, false);
  });

  it('GET /api/health reports backend readiness without exposing secrets', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);

    const data = (await res.json()) as Record<string, unknown>;
    assert.equal(data.ok, true);
    assert.equal(data.service, 'CIVIL ENGINEER PRO Backend');
    assert.equal('apiKey' in data, false);
  });
});
