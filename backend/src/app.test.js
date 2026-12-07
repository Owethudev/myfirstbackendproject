import assert from 'node:assert/strict';
import test from 'node:test';

import app from './app.js';
import { Post } from './models/post.model.js';

test('app exports an Express app', () => {
  assert.ok(app);
  assert.equal(typeof app.listen, 'function');
  assert.equal(app.get('trust proxy'), 1);
});

test('invalid JSON returns a structured 400 response', async () => {
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');

    const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":',
    });

    assert.equal(response.status, 400);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');

    const payload = await response.json();
    assert.equal(payload.success, false);
    assert.match(payload.message, /invalid json/i);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('password reset reports the remaining attempts and applies a temporary limit', async () => {
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/api/auth/reset-password`;
    const request = () => fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    const first = await request();
    assert.equal(first.status, 400);
    assert.deepEqual(
      (({ attemptsLimit, attemptsRemaining, failedAttempts }) => ({ attemptsLimit, attemptsRemaining, failedAttempts }))(await first.json()),
      { attemptsLimit: 5, attemptsRemaining: 4, failedAttempts: 1 },
    );

    let blocked;
    for (let attempt = 1; attempt < 6; attempt += 1) blocked = await request();
    assert.equal(blocked.status, 429);
    const blockedPayload = await blocked.json();
    assert.equal(blockedPayload.attemptsLimit, 5);
    assert.equal(blockedPayload.attemptsRemaining, 0);
    assert.equal(blockedPayload.failedAttempts, 5);
    assert.ok(blockedPayload.retryAfter > 0);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('state-changing requests reject untrusted browser origins', async () => {
  const originalCorsOrigins = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = "https://app.example.test";
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/users/login`, {
      method: 'POST',
      headers: {
        Origin: 'https://attacker.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: 'member@example.test', password: 'wrong' }),
    });

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      success: false,
      message: "Request origin is not allowed.",
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    if (originalCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = originalCorsOrigins;
  }
});

test('CORS preflight allows the group creation idempotency header', async () => {
  const originalCorsOrigins = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = 'https://app.example.test';
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/groups`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://app.example.test',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,idempotency-key',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://app.example.test');
    const allowedHeaders = response.headers.get('access-control-allow-headers')
      .split(',')
      .map((header) => header.trim().toLowerCase());
    assert.ok(allowedHeaders.includes('content-type'));
    assert.ok(allowedHeaders.includes('idempotency-key'));
    assert.match(response.headers.get('access-control-allow-methods'), /POST/);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    if (originalCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = originalCorsOrigins;
  }
});

test('public project link returns display fields only and stops working after moderation', async (t) => {
  const _id = '507f1f77bcf86cd799439012';
  const project = { _id, name: 'Project', description: 'Public details', portfolio: 'https://portfolio.example', author: 'Creator', commentCount: 2 };
  let status = 'approved';
  const lookup = t.mock.method(Post, 'findById', async (id) =>
    id === _id ? { ...project, moderationStatus: status, reported: true, reportReason: 'Private moderation notes' } : null,
  );
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/api/v1/posts/public`;

    const first = await fetch(`${url}/${_id}`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await first.json(), { post: project });

    for (const next of ['pending', 'removed']) {
      status = next;
      const hidden = await fetch(`${url}/${_id}`);
      assert.equal(hidden.status, 404);
      assert.deepEqual(await hidden.json(), { message: 'Project not found.' });
    }
    assert.equal((await fetch(`${url}/507f1f77bcf86cd799439013`)).status, 404);
    const calls = lookup.mock.calls.length;
    assert.equal((await fetch(`${url}/invalid-id`)).status, 404);
    assert.equal(lookup.mock.calls.length, calls);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('body-size limits use a stable client response and preserve the trusted browser headers', async () => {
  const originalCorsOrigins = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = 'https://app.example.test';
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${url}/api/v1/groups`, {
      method: 'POST',
      headers: { Origin: 'https://app.example.test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'x'.repeat(1024 * 1024) }),
    });

    assert.equal(response.status, 413);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://app.example.test');
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    assert.deepEqual(await response.json(), { success: false, message: 'Request payload is too large.' });

    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);
    assert.match(health.headers.get('vary'), /origin/i);
    assert.equal(health.headers.get('access-control-allow-origin'), null);
    assert.equal(health.headers.get('access-control-allow-credentials'), null);
    assert.equal((await health.json()).success, true);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    if (originalCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = originalCorsOrigins;
  }
});
