/**
 * The site's activity table (`/tabulka-aktivit`): the list endpoint behind it, and the streak calendar
 * (`/user/diary/filled-out`) that colours each day of a month by how the diary compares with the energy goal.
 */

import { KtError, isRecord, parseCzechNumber, pragueDate } from './util.js';

export interface CatalogActivity {
  id: string;
  title: string;
  category: string | null;
  /** The catalogue's figure: kcal (or kJ) per kg of body weight per minute. */
  perKgPerMinute: number | null;
  /** The same for the user's current weight: energy per minute. */
  perMinute: number | null;
  energyUnit: string;
}

export interface ActivityCatalogResult {
  /** How many activities match in total, over all pages. */
  total: number;
  activities: CatalogActivity[];
}

export function parseActivityCatalog(text: string): ActivityCatalogResult {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new KtError(`activity table: expected JSON, got ${text.slice(0, 120)}`);
  }
  if (!isRecord(body)) throw new KtError('activity table: unexpected answer');
  if (typeof body['code'] === 'number' && body['code'] !== 0) {
    throw new KtError(`activity table: ${typeof body['message'] === 'string' ? body['message'] : `code ${body['code']}`}`);
  }
  if (!Array.isArray(body['data'])) throw new KtError('activity table: response has no list of activities');
  const total = parseCzechNumber(body['count']);
  if (total === null) throw new KtError('activity table: response has no total count');
  const activities = (body['data'] as unknown[]).map(raw => {
    if (!isRecord(raw) || typeof raw['id'] !== 'string' || typeof raw['title'] !== 'string') throw new KtError('activity table: an activity has no id or title');
    return {
      id: raw['id'],
      title: raw['title'],
      category: typeof raw['category'] === 'string' ? raw['category'] : null,
      perKgPerMinute: parseCzechNumber(raw['energy']),
      perMinute: parseCzechNumber(raw['energyForUser']),
      energyUnit: typeof raw['energyUnit'] === 'string' ? raw['energyUnit'] : 'kcal',
    };
  });
  return { total, activities };
}

/** How the site colours a logged day: close to the energy goal, clearly over it, clearly under it. A day with no colour has nothing logged; a colour this code does not know is "unknown". */
export type DayStatus = 'on_target' | 'over' | 'under' | 'empty' | 'unknown';

export interface CalendarDay {
  /** dd.MM.yyyy */
  date: string;
  status: DayStatus;
}

const STATUS: Record<string, DayStatus> = { good: 'on_target', high: 'over', low: 'under' };

/**
 * `data` of `/user/diary/filled-out/{yyyy-MM-dd}/`: one row per day of the month, `date` the day's midnight in
 * Prague as epoch milliseconds, `colorClass` "calendar-good" / "calendar-high" / "calendar-low" or null.
 */
export function parseCalendar(data: unknown): CalendarDay[] {
  if (!Array.isArray(data)) throw new KtError('calendar: expected a list of days');
  return (data as unknown[]).map(raw => {
    if (!isRecord(raw)) throw new KtError('calendar: a day is not an object');
    const epoch = parseCzechNumber(raw['date']);
    if (epoch === null) throw new KtError('calendar: a day has no date');
    // Midnight in Prague is the evening before in UTC; read the day at noon of that instant's Prague date to stay clear of the edge.
    const date = pragueDate(new Date(epoch + 6 * 3_600_000));
    const colour = raw['colorClass'];
    const status = typeof colour === 'string' && colour !== '' ? (STATUS[colour.replace(/^(?:calendar|cc)-/, '')] ?? 'unknown') : 'empty';
    return { date, status };
  });
}
