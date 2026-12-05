/** Small shared pieces with no dependencies, so any module can use them without import cycles. */

import { AsyncLocalStorage } from 'node:async_hooks';

export class KtError extends Error {}

/**
 * Login failed, or the session could not be (re)established. Callers that loop
 * over many requests abort on this instead of retrying the login every time.
 */
export class KtAuthError extends KtError {}

/** The site did not answer in time, or the MCP client cancelled the call. */
export class KtTimeoutError extends KtError {}

/**
 * What the client needs to know about the tool call being served. Tool handlers
 * run inside `withCallContext`, so the client can see it without a parameter on
 * every method:
 *  - `signal` stops the call's requests when the MCP client cancels or
 *    disconnects. It is only set for read-only tools: abandoning a write
 *    half-way would leave the caller unsure whether it landed.
 *  - `readOnly` picks the wording of a timeout error (a read can simply be
 *    retried; a write may have landed and must be checked first).
 */
export interface CallContext {
  signal?: AbortSignal;
  readOnly: boolean;
}

const callContext = new AsyncLocalStorage<CallContext>();

export function withCallContext<T>(context: CallContext, fn: () => Promise<T>): Promise<T> {
  return callContext.run(context, fn);
}

export function currentCallContext(): CallContext | undefined {
  return callContext.getStore();
}

/** Runs `fn` outside any call context: for work shared between calls (the login), which one caller's cancel must not abort. */
export function outsideCallContext<T>(fn: () => Promise<T>): Promise<T> {
  return callContext.exit(fn);
}

/** True for errors that mean "stop the whole operation" rather than "this one item failed". */
export function isFatal(error: unknown): boolean {
  return error instanceof KtAuthError || error instanceof KtTimeoutError;
}

/**
 * Maps `items` through `fn` with at most `limit` calls in flight, keeping the
 * input order. The first fatal error (see `isFatal`) stops new calls from
 * starting and is rethrown; any other rejection is rethrown as well, so callers
 * that want per-item outcomes catch inside `fn`.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed: { error: unknown } | null = null;
  const worker = async () => {
    while (failed === null && next < items.length) {
      const index = next++;
      try {
        results[index] = await fn(items[index] as T, index);
      } catch (error) {
        failed ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (failed !== null) throw (failed as { error: unknown }).error;
  return results;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Czech number formatting: decimal comma, thin/regular space as the thousands
 * separator ("1 043", "20,43"). Returns null for absent or unparseable values
 * rather than a misleading 0.
 */
export function parseCzechNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const normalised = value.replace(/[\s  ]/g, '').replace(',', '.');
  if (normalised === '') return null;
  const n = Number(normalised);
  return Number.isFinite(n) ? n : null;
}

/** dd.MM.yyyy shifted by whole days, on the calendar (no time-zone effects). */
export function shiftDate(date: string, days: number): string {
  const [dd, mm, yyyy] = date.split('.').map(Number) as [number, number, number];
  const d = new Date(Date.UTC(yyyy, mm - 1, dd + days));
  return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
}

/** An instant as the dd.MM.yyyy date on the Czech wall clock. */
export function pragueDate(instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Prague',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(instant);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('day')}.${get('month')}.${get('year')}`;
}
