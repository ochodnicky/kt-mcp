/**
 * The site's food table (`/tabulka-potravin`): the list endpoint that filters foods by the range of one nutrient
 * and by name. Values are per 100 g (per 100 ml for liquids) in the user's energy unit.
 */

import { KtError, isRecord, parseCzechNumber } from './util.js';

export interface BrowsedFood {
  id: string;
  title: string;
  energy: number | null;
  energyUnit: string;
  protein: number | null;
  carbohydrate: number | null;
  fat: number | null;
  fibre: number | null;
  brand: string | null;
}

export interface FoodBrowseResult {
  /** How many foods match in total, over all pages. */
  total: number;
  foods: BrowsedFood[];
}

export function parseFoodBrowse(text: string): FoodBrowseResult {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new KtError(`food table: expected JSON, got ${text.slice(0, 120)}`);
  }
  if (!isRecord(body)) throw new KtError('food table: unexpected answer');
  if (typeof body['code'] === 'number' && body['code'] !== 0) {
    throw new KtError(`food table: ${typeof body['message'] === 'string' ? body['message'] : `code ${body['code']}`}`);
  }
  if (!Array.isArray(body['data'])) throw new KtError('food table: response has no list of foods');
  const total = parseCzechNumber(body['count']);
  if (total === null) throw new KtError('food table: response has no total count');
  const foods = (body['data'] as unknown[]).map(raw => {
    if (!isRecord(raw) || typeof raw['id'] !== 'string' || typeof raw['title'] !== 'string') throw new KtError('food table: a food has no id or title');
    return {
      id: raw['id'],
      title: raw['title'],
      energy: parseCzechNumber(raw['energy']),
      energyUnit: typeof raw['energyUnit'] === 'string' ? raw['energyUnit'] : 'kcal',
      protein: parseCzechNumber(raw['protein']),
      carbohydrate: parseCzechNumber(raw['carbohydrate']),
      fat: parseCzechNumber(raw['fat']),
      fibre: parseCzechNumber(raw['fiber']),
      brand: typeof raw['foodstuffBrandTitle'] === 'string' ? raw['foodstuffBrandTitle'] : null,
    };
  });
  return { total, foods };
}
