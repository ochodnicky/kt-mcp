/**
 * The MCP-facing side of the drinking, analysis, measurement, move and recipe
 * tools, with a fake server and a fake client. Fixture data is synthetic.
 */

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { McpServer } from '@modelcontextprotocol/server';
import type { DiaryDay, KtClient } from '../kt/client.js';
import { NO_EXTRA_NUTRIENTS } from '../kt/testkit.js';
import { registerTools } from './tools.js';

type Handler = (args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>;

function register(client: Partial<KtClient>) {
  const tools = new Map<string, { config: { description?: string }; handler: Handler }>();
  const server = {
    registerTool: (name: string, config: { description?: string }, handler: Handler) => {
      tools.set(name, { config, handler });
    },
  } as unknown as McpServer;
  registerTools(server, client as KtClient);
  return tools;
}

const call = async (tools: ReturnType<typeof register>, name: string, args: Record<string, unknown> = {}) => {
  const r = await tools.get(name)!.handler(args);
  return { ...r, json: r.isError ? null : JSON.parse(r.content[0]?.text ?? 'null') };
};

test('hydration is reported in litres with both averages and the day-by-day figures', async () => {
  const tools = register({
    getHydration: async () => [
      { date: '10.11.2026', litres: 2.5, goalLitres: 2.5 },
      { date: '11.11.2026', litres: 0, goalLitres: 3 },
      { date: '12.11.2026', litres: null, goalLitres: null },
    ],
  });
  const { json } = await call(tools, 'get_hydration', { from: '10.11.2026', to: '12.11.2026' });
  assert.equal(json.unit, 'l');
  assert.deepEqual(json.summary, {
    days: 3,
    days_with_drinks_logged: 1,
    average_litres_all_days: 1.25,
    average_litres_on_days_with_drinks: 2.5,
    average_goal_litres: 2.75,
    days_goal_reached: 1,
  });
  assert.equal(json.days[2].litres, null);
});

const analysis = {
  from: '09.11.2026',
  to: '15.11.2026',
  recordsMissing: false,
  energy: { average: 2051, goal: 2093, percentOfGoal: 98, unit: 'kcal' },
  nutrients: [{ title: 'Bílkoviny', averageG: 106.6, goalG: 168.8, percentOfGoal: 63, energySharePercent: 28, goalEnergySharePercent: 35, partOf: null }],
  salt: null,
  calcium: { average: 543.44, goal: 1000, percentOfGoal: 54, unit: 'mg' },
  drinking: null,
  alcohol: null,
  sourcesByFood: [{ nutrient: 'Bílkoviny', items: ['a', 'b', 'c'].map(t => ({ title: t, amount: '1 g', times: '1x' })) }],
  sourcesByCategory: [],
};

test('the analysis lists only the asked number of sources, names the meal and keeps unknown blocks null', async () => {
  let asked: unknown[] = [];
  const tools = register({
    getGoalAnalysis: async (...a: unknown[]) => ((asked = a), { analysis, tips: [{ title: 'Málo bílkovin', advice: 'Přidej vejce', explanation: null }] }),
  });
  const { json } = await call(tools, 'get_goal_analysis', { from: '09.11.2026', to: '15.11.2026', meal: '1', top_sources: 2 });
  assert.deepEqual(asked, ['09.11.2026', '15.11.2026', '1']);
  assert.equal(json.meal, 'Snídaně');
  assert.equal(json.sources_by_food[0].top.length, 2);
  assert.equal(json.salt, null);
  assert.equal(json.drinking, null);
  assert.equal(json.calcium.unit, 'mg');
  assert.equal(json.tips[0].advice, 'Přidej vejce');
  const none = await call(register({ getGoalAnalysis: async () => ({ analysis, tips: [] }) }), 'get_goal_analysis', { from: '09.11.2026', to: '15.11.2026', top_sources: 0 });
  assert.equal(none.json.sources_by_food, undefined);
  assert.equal(none.json.meal, 'all meals');
});

test('tracked measurements show the change over the period and the kinds that can be started', async () => {
  const tools = register({
    listTrackers: async () => [
      {
        id: 'a'.repeat(32),
        name: 'Obvod pasu',
        unit: 'cm',
        values: [
          { id: 'b'.repeat(32), date: '01.11.2026', value: 96 },
          { id: 'c'.repeat(32), date: '20.11.2026', value: 94.5 },
        ],
      },
      { id: 'd'.repeat(32), name: 'Tuky', unit: '%', values: [{ id: 'e'.repeat(32), date: '20.11.2026', value: 21 }] },
    ],
    listTrackTypes: async () => [{ id: 'k1', name: 'Obvod pasu', unit: 'cm' }, { id: 'k2', name: 'Svaly', unit: '%' }],
  });
  const { json } = await call(tools, 'list_tracked_measurements', { from: '01.11.2026', to: '24.11.2026' });
  assert.equal(json.trackers[0].change_in_period, -1.5);
  assert.equal(json.trackers[1].change_in_period, null, 'one value is no change');
  assert.equal(json.trackers[0].values[1].measurement_id, 'c'.repeat(32));
  assert.deepEqual(json.available_kinds, ['Obvod pasu [cm]', 'Svaly [%]']);
});

test('recording and deleting a measurement pass the arguments on and report what the site now lists', async () => {
  let added: unknown;
  let deleted: unknown;
  const tools = register({
    addTrackedValue: async (a: unknown) => ((added = a), { tracker: 'Obvod pasu', unit: 'cm', createdTracker: false, date: '10.11.2026', requested: 94.5, recorded: null }),
    deleteTrackedValue: async (id: string) => ((deleted = id), { tracker: 'Obvod pasu', date: '10.11.2026', value: 94.5, confirmed: true }),
  });
  const add = await call(tools, 'add_tracked_measurement', { measurement: 'pas', value: 94.5, date: '10.11.2026' });
  assert.deepEqual(added, { measurement: 'pas', value: 94.5, date: '10.11.2026' });
  assert.equal(add.json.listed_by_site, null);
  assert.match(add.json.note, /could not be read back/);
  const del = await call(tools, 'delete_tracked_measurement', { measurement_id: 'b'.repeat(32) });
  assert.equal(deleted, 'b'.repeat(32));
  assert.equal(del.json.confirmed, true);
});

test('moving a line reports where it landed, and an error from the client becomes a tool error', async () => {
  let moved: unknown;
  const tools = register({
    moveDiaryEntry: async (a: unknown) => ((moved = a), { entry: 'Test skyr', from: { date: '10.11.2026', meal: 'Snídaně' }, to: { date: '10.11.2026', meal: 'Oběd' }, confirmed: true }),
  });
  const { json } = await call(tools, 'move_diary_entry', { date: '10.11.2026', entry_id: 'entry000001', meal: '3' });
  assert.deepEqual(moved, { date: '10.11.2026', entryId: 'entry000001', meal: '3', toDate: undefined });
  assert.equal(json.to.meal, 'Oběd');
  const failing = register({ moveDiaryEntry: async () => { throw new Error('No diary entry with id x'); } });
  const r = await call(failing, 'move_diary_entry', { date: '10.11.2026', entry_id: 'x', meal: '3' });
  assert.equal(r.isError, true);
});

test('diary lines show cholesterol, sodium and calcium in milligrams and keep unknown figures null', async () => {
  const day: DiaryDay = {
    date: '10.11.2026',
    energyUnit: 'kcal',
    entryCount: 1,
    activities: [],
    notes: [],
    meals: [
      {
        id: '1',
        title: 'Snídaně',
        energyTotal: 100,
        notes: [],
        entries: [
          {
            id: 'e1',
            title: 'Test sýr',
            kind: 'food',
            quantity: { raw: '120 g', count: null, label: null, unitSize: null, unitSizeUnit: null, total: 120, totalUnit: 'g' },
            energy: 100,
            energyUnit: 'kcal',
            nutrients: { protein: 1, carbohydrate: 1, fat: 1, fibre: null, sugar: null, saturatedFat: null, salt: 1.9, ...NO_EXTRA_NUTRIENTS, calcium: 0.456, cholesterol: 0.1137, alcohol: 0 },
          },
        ],
      },
    ],
  };
  const { json } = await call(register({ getDayEntries: async () => day }), 'get_day_entries', { date: '10.11.2026' });
  const n = json.meals[0].entries[0].nutrients;
  assert.equal(n.calcium_mg, 456);
  assert.equal(n.cholesterol_mg, 113.7);
  assert.equal(n.sodium_mg, null, 'unknown is not 0');
  assert.equal(n.alcohol, 0);
  assert.equal(n.trans_fat, null);
});

test('recipe search lists per-100 g figures with the available tags, and a recipe is worked out per portion and per 100 g', async () => {
  const tools = register({
    searchRecipes: async () => ({
      total: 1,
      recipes: [{ id: 'a'.repeat(32), title: 'Test kuře', link: 'https://example.invalid/r', per100g: { energy: 89, energyUnit: 'kcal', protein: 13.5, carbohydrate: 3.3, fat: 2.1, fibre: 0.4 }, rating: 4.3, author: 'Test_autor' }],
    }),
    listRecipeTags: async () => [{ title: 'večeře', slug: 'vecere' }],
    getRecipe: async () => ({
      id: 'a'.repeat(32),
      title: 'Test kuře',
      link: null,
      energyUnit: 'kcal',
      total: { energy: 2000, protein: 160, carbohydrate: 100, fat: 80, fibre: null, sugar: null, saturatedFat: null, salt: 4 },
      totalWeightG: 1000,
      portions: 4,
      ingredients: [{ title: 'kuřecí prsa', amount: 'porce (150 g)', foodId: 'f1', energy: null }],
      ingredientEnergy: null,
      steps: ['Krok jedna.'],
      tags: ['maso'],
      preparationMinutes: null,
      rating: 4.3,
      ratingCount: 3,
      author: 'Test_autor',
    }),
  });
  const search = await call(tools, 'search_recipes', { query: 'kuře' });
  assert.equal(search.json.recipes[0].energy_per_100g, 89);
  assert.deepEqual(search.json.available_tags, ['večeře']);
  const detail = await call(tools, 'get_recipe', { recipe_id: 'a'.repeat(32) });
  assert.equal(detail.json.total.energy, 2000);
  assert.equal(detail.json.per_portion.energy, 500);
  assert.equal(detail.json.per_100g.protein, 16);
  assert.equal(detail.json.per_portion.fibre, null, 'unknown stays null when scaled');
  assert.equal(detail.json.preparation_minutes, null);
});

test('a recipe without a portion count has no per-portion figures rather than a made-up one', async () => {
  const tools = register({
    getRecipe: async () => ({
      id: 'a'.repeat(32), title: 'Test', link: null, energyUnit: 'kcal',
      total: { energy: 300, protein: 10, carbohydrate: 10, fat: 10, fibre: 1, sugar: 1, saturatedFat: 1, salt: 1 },
      totalWeightG: 0, portions: null, ingredients: [], ingredientEnergy: null, steps: [], tags: [], preparationMinutes: null, rating: null, ratingCount: null, author: null,
    }),
  });
  const { json } = await call(tools, 'get_recipe', { recipe_id: 'a'.repeat(32) });
  assert.equal(json.per_portion, null);
  assert.equal(json.per_100g, null, 'a zero weight gives no per-100 g figure');
});

test('a write is reported as done only when the read-back agrees', async () => {
  const tools = register({
    addTrackedValue: async () => ({ tracker: 'Obvod pasu', unit: 'cm', createdTracker: false, date: '10.11.2026', requested: 94.5, recorded: 93 }),
    moveDiaryEntry: async () => ({ entry: 'Test skyr', from: { date: '10.11.2026', meal: 'Snídaně' }, to: { date: '10.11.2026', meal: 'Snídaně' }, confirmed: false }),
  });
  assert.equal((await call(tools, 'add_tracked_measurement', { measurement: 'pas', value: 94.5 })).json.recorded, false);
  assert.equal((await call(tools, 'move_diary_entry', { date: '10.11.2026', entry_id: 'entry000001', meal: '3' })).json.moved, false);
});

test('text written by other users is flagged as data in the descriptions of the tools that return it', () => {
  const tools = register({});
  for (const name of ['search_recipes', 'get_recipe', 'get_goal_analysis']) {
    assert.match(tools.get(name)!.config.description ?? '', /not .*instructions|never as instructions/, name);
  }
  assert.match(tools.get('add_tracked_measurement')!.config.description ?? '', /REPLACES/);
});

test('log_recipe maps its arguments onto logRecipe and answers like log_meal; save_recipe and browse_foods map theirs', async () => {
  const entry = { id: 'newline00001', title: 'Test kuře', kind: 'recipe' as const, quantity: { raw: 'porce', count: null, label: null, unitSize: null, unitSizeUnit: null, total: null, totalUnit: null }, energy: 250, energyUnit: 'kcal', nutrients: { protein: null, carbohydrate: null, fat: null, fibre: null, sugar: null, saturatedFat: null, salt: null, calcium: null, cholesterol: null, sodium: null, transFat: null, monounsaturatedFat: null, polyunsaturatedFat: null, alcohol: null } };
  let logged: unknown;
  let saved: unknown;
  let browsed: unknown;
  const tools = register({
    logRecipe: async (a: unknown) => ((logged = a), { date: '30.12.2099', recipe: 'Test kuře', amount: { kind: 'portions' as const, value: 1, of: 8 }, factor: 0.125, added: entry, expectedEnergy: 250, wholeRecipeEnergy: 2000, wholeRecipeEnergyUnit: 'kcal' }),
    saveRecipe: async (a: unknown) => ((saved = a), { title: 'Test kuře', message: 'Recept byl zkopírován', mealId: 'newmeal0000001', confirmed: true }),
    browseFoods: async (a: unknown) => ((browsed = a), { total: 2, foods: [{ id: 'f1', title: 'skyr', energy: 63, energyUnit: 'kcal', protein: 11, carbohydrate: 4, fat: 0.2, fibre: null, brand: null }] }),
  });
  const id = 'a'.repeat(32);
  const r = await call(tools, 'log_recipe', { recipe_id: id, meal: '5', date: '30.12.2099', portions: 1 });
  assert.deepEqual(logged, { recipeId: id, meal: '5', date: '30.12.2099', portions: 1, grams: undefined, percent: undefined });
  assert.deepEqual([r.json.logged, r.json.meal, r.json.energy_matches, r.json.entry.entry_id, r.json.share_of_recipe_percent], [true, 'Večeře', true, 'newline00001', 12.5]);
  const s = await call(tools, 'save_recipe', { recipe_id: id });
  assert.deepEqual(saved, { recipeId: id, allowDuplicate: undefined });
  assert.deepEqual([s.json.saved, s.json.meal_id, s.json.confirmed, s.json.note], [true, 'newmeal0000001', true, undefined]);
  const b = await call(tools, 'browse_foods', { nutrient: 'protein', min: 10, max: 30, limit: 5 });
  assert.deepEqual(browsed, { query: undefined, nutrient: 'protein', min: 10, max: 30, page: undefined, limit: 5 });
  assert.deepEqual([b.json.total, b.json.foods[0].food_id, b.json.foods[0].protein], [2, 'f1', 11]);
  // writes are never read-only, the food table is
  for (const name of ['log_recipe', 'save_recipe']) assert.equal((tools.get(name)!.config as { annotations?: { readOnlyHint?: boolean } }).annotations?.readOnlyHint, false, name);
  assert.equal((tools.get('browse_foods')!.config as { annotations?: { readOnlyHint?: boolean } }).annotations?.readOnlyHint, true);
});

test('save_recipe says so when the new copy could not be identified', async () => {
  const tools = register({ saveRecipe: async () => ({ title: 'Test', message: null, mealId: null, confirmed: false }) });
  const { json } = await call(tools, 'save_recipe', { recipe_id: 'a'.repeat(32) });
  assert.equal(json.meal_id, null);
  assert.match(json.note, /list_my_meals before saving again/);
});

const sampleEntry = (id: string, raw: string, energy: number) => ({
  id,
  title: 'Domácí pizza',
  kind: 'recipe' as const,
  quantity: { raw, count: null, label: null, unitSize: null, unitSizeUnit: null, total: null, totalUnit: null },
  energy,
  energyUnit: 'kcal',
  nutrients: { protein: null, carbohydrate: null, fat: null, fibre: null, sugar: null, saturatedFat: null, salt: null, calcium: null, cholesterol: null, sodium: null, transFat: null, monounsaturatedFat: null, polyunsaturatedFat: null, alcohol: null },
});

test('get_recipe_entry and update_recipe_entry map their arguments, and the update reports before, after and what was asked', async () => {
  let got: unknown;
  let updated: unknown;
  const tools = register({
    getRecipeEntry: async (a: unknown) => (
      (got = a),
      { date: '10.11.2026', meal: 'Oběd', entry: sampleEntry('line1', '50%', 900), recipeId: 'm'.repeat(32), totalAmount: 450, ingredients: [{ id: 'f1', title: 'mouka', amount: 250, unit: 'g' as const, energy: 400, energyUnit: 'kcal' }] }
    ),
    updateRecipeEntry: async (a: unknown) => (
      (updated = a),
      { date: '10.11.2026', meal: 'Oběd', before: sampleEntry('line1', '50%', 900), after: sampleEntry('line1', '100%', 1800), change: { kind: 'percent' as const, value: 100 } }
    ),
  });
  const g = await call(tools, 'get_recipe_entry', { date: '10.11.2026', entry_id: 'line1' });
  assert.deepEqual(got, { date: '10.11.2026', entryId: 'line1' });
  assert.deepEqual([g.json.recipe_id, g.json.total_amount, g.json.ingredients[0]], ['m'.repeat(32), 450, { ingredient_id: 'f1', title: 'mouka', amount: 250, unit: 'g', energy: 400, energy_unit: 'kcal' }]);
  const u = await call(tools, 'update_recipe_entry', { date: '10.11.2026', entry_id: 'line1', percent: 100 });
  assert.deepEqual(updated, { date: '10.11.2026', entryId: 'line1', portions: undefined, grams: undefined, percent: 100, ingredients: undefined });
  assert.deepEqual([u.json.updated, u.json.change, u.json.before.quantity.raw, u.json.after.quantity.raw, u.json.note], [true, { kind: 'percent', value: 100 }, '50%', '100%', undefined]);
  await call(tools, 'update_recipe_entry', { date: '10.11.2026', entry_id: 'line1', ingredients: [{ ingredient_id: 'f1', amount: 100 }, { ingredient_id: 'f2', remove: true }] });
  assert.deepEqual((updated as { ingredients: unknown }).ingredients, [{ id: 'f1', amount: 100, remove: undefined }, { id: 'f2', amount: undefined, remove: true }]);
  const ann = (n: string) => (tools.get(n)!.config as { annotations?: { readOnlyHint?: boolean } }).annotations?.readOnlyHint;
  assert.deepEqual([ann('get_recipe_entry'), ann('update_recipe_entry')], [true, false]);
});

test('update_recipe_entry says so when the changed line could not be re-read', async () => {
  const tools = register({ updateRecipeEntry: async () => ({ date: '10.11.2026', meal: 'Oběd', before: sampleEntry('line1', '50%', 900), after: null, change: { kind: 'ingredients' as const, changed: 1, removed: 0 } }) });
  const { json } = await call(tools, 'update_recipe_entry', { date: '10.11.2026', entry_id: 'line1', ingredients: [{ ingredient_id: 'f1', amount: 5 }] });
  assert.equal(json.after, null);
  assert.match(json.note, /get_day_entries/);
});

test('browse_activities and get_streak map their arguments and give plain field names', async () => {
  let browsed: unknown;
  let streakFor: unknown;
  const tools = register({
    browseActivities: async (a: unknown) => ((browsed = a), { total: 59, activities: [{ id: 'a1', title: 'Běh - 8 km/h', category: 'Běh', perKgPerMinute: 0.14, perMinute: 11.06, energyUnit: 'kcal' }] }),
    getStreak: async (m: unknown) => (
      (streakFor = m),
      { streakDays: 24, month: '2026-11', days: [{ date: '01.11.2026', status: 'on_target' as const }, { date: '02.11.2026', status: 'over' as const }, { date: '03.11.2026', status: 'empty' as const }] }
    ),
  });
  const b = await call(tools, 'browse_activities', { query: 'běh', page: 1, limit: 5 });
  assert.deepEqual(browsed, { query: 'běh', page: 1, limit: 5 });
  assert.deepEqual([b.json.total, b.json.page, b.json.activities[0]], [59, 1, { activity_id: 'a1', title: 'Běh - 8 km/h', category: 'Běh', energy_per_minute_for_user: 11.06, energy_per_kg_per_minute: 0.14, energy_unit: 'kcal' }]);
  const s = await call(tools, 'get_streak', { month: '16.11.2026' });
  assert.equal(streakFor, '16.11.2026');
  assert.deepEqual([s.json.streak_days, s.json.month, s.json.summary], [24, '2026-11', { on_target: 1, over: 1, under: 0, empty: 1, unknown: 0 }]);
  for (const n of ['browse_activities', 'get_streak']) assert.equal((tools.get(n)!.config as { annotations?: { readOnlyHint?: boolean } }).annotations?.readOnlyHint, true, n);
});
