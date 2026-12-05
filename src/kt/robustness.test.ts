/**
 * Time limits, cancellation and bounded parallelism of the site client.
 * Synthetic data only; fetch is stubbed.
 */

import { strict as assert } from 'node:assert';
import { afterEach, test } from 'node:test';
import { KtClient, RANGE_CONCURRENCY } from './client.js';
import { KtAuthError, KtTimeoutError, mapLimit, withCallContext } from './util.js';
import { loginOk, realFetch } from './testkit.js';

// AbortSignal.timeout's timer does not keep the process alive (in production the
// listening socket does), so a test waiting on it needs a ref'd timer of its own.
let keepAlive: NodeJS.Timeout | undefined;
afterEach(() => {
  globalThis.fetch = realFetch;
  clearInterval(keepAlive);
});

const fastClient = () => new KtClient({ email: 'test@example.invalid', password: 'not-a-real-password', requestTimeoutMs: 50 });

/** A fetch that answers the login and hangs on everything else until its signal aborts. */
function hangingFetch(seen: Array<{ path: string; signal: AbortSignal | undefined }> = []) {
  keepAlive = setInterval(() => undefined, 1_000);
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    seen.push({ path: url.pathname, signal: init?.signal ?? undefined });
    if (url.pathname === '/login/create') return loginOk();
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
    });
  }) as typeof fetch;
  return seen;
}

test('mapLimit keeps the input order and never runs more than the limit at once', async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3, 0], 2, async n => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise(r => setTimeout(r, n * 3));
    running -= 1;
    return n * 10;
  });
  assert.deepEqual(out, [50, 10, 40, 20, 30, 0]);
  assert.equal(peak, 2);
});

test('mapLimit stops starting new items after a failure and rethrows it', async () => {
  const started: number[] = [];
  await assert.rejects(
    mapLimit([0, 1, 2, 3, 4, 5, 6, 7], 2, async n => {
      started.push(n);
      if (n === 1) throw new KtAuthError('login failed');
      await new Promise(r => setTimeout(r, 5));
      return n;
    }),
    KtAuthError,
  );
  assert.ok(started.length <= 3, `started ${started.join(',')}`);
});

test('mapLimit on an empty list returns an empty list', async () => {
  assert.deepEqual(await mapLimit([], 4, async () => 1), []);
});

test('a read that the site never answers fails with a timeout naming the path, not a hang', async () => {
  hangingFetch();
  const started = Date.now();
  await assert.rejects(
    withCallContext({ readOnly: true }, () => fastClient().getDayEntries('10.11.2026')),
    (error: unknown) => error instanceof KtTimeoutError && /did not answer within/.test(error.message) && /Nothing was changed/.test(error.message),
  );
  assert.ok(Date.now() - started < 2_000);
});

test('outside a read-only call, a timeout warns that a change may have landed', async () => {
  hangingFetch();
  await assert.rejects(
    withCallContext({ readOnly: false }, () => fastClient().getDayEntries('10.11.2026')),
    (error: unknown) => error instanceof KtTimeoutError && /may or may not have been saved/.test(error.message),
  );
});

test('cancelling a read-only call aborts its requests at once', async () => {
  hangingFetch();
  const client = new KtClient({ email: 'test@example.invalid', password: 'x', requestTimeoutMs: 60_000 });
  const controller = new AbortController();
  const call = withCallContext({ readOnly: true, signal: controller.signal }, () => client.getDayEntries('10.11.2026'));
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(call, (error: unknown) => error instanceof KtTimeoutError && /cancelled/.test(error.message));
});

test('the shared login is not tied to the signal of the call that started it', async () => {
  const seen = hangingFetch();
  const client = new KtClient({ email: 'test@example.invalid', password: 'x', requestTimeoutMs: 60_000 });
  const controller = new AbortController();
  const call = withCallContext({ readOnly: true, signal: controller.signal }, () => client.getDayEntries('10.11.2026'));
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(call, KtTimeoutError);
  const login = seen.find(s => s.path === '/login/create');
  const read = seen.find(s => s.path.startsWith('/user/diary/'));
  assert.ok(login && read);
  assert.equal(login.signal?.aborted, false, 'the login must not follow the caller signal');
  assert.equal(read.signal?.aborted, true, 'the read follows the caller signal');
});

test('a range stops at the first timeout instead of waiting on every remaining day', async () => {
  const seen = hangingFetch();
  await assert.rejects(fastClient().getDiaryRange('01.11.2026', '14.11.2026'), KtTimeoutError);
  const reads = seen.filter(s => s.path.startsWith('/user/diary/'));
  assert.ok(reads.length <= RANGE_CONCURRENCY, `${reads.length} days were requested`);
});

test('a login that times out says so, keeps its timeout type, and does not claim a change may have landed', async () => {
  keepAlive = setInterval(() => undefined, 1_000);
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }))) as typeof fetch;
  await assert.rejects(
    withCallContext({ readOnly: false }, () => fastClient().getDayEntries('10.11.2026')),
    (error: unknown) => error instanceof KtTimeoutError && /Logging in/.test(error.message) && !/may or may not/.test(error.message),
  );
});
