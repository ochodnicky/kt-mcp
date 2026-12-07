/**
 * Tests for editing a recipe line of the diary (get_recipe_entry, update_recipe_entry), the activity table
 * (browse_activities) and the streak calendar (get_streak). The client runs against a stubbed fetch; the data is synthetic.
 */

import { strict as assert } from 'node:assert';
import { afterEach, test } from 'node:test';
import { PAST, client, dayPayload, envelope, json, loginOk, noonEpoch, okReply, restoreFetch, state, stubFetch } from './testkit.js';

afterEach(restoreFetch);

type Route = [match: string | RegExp, handler: (url: URL, init?: RequestInit) => Response];
function serve(routes: Route[]): void {
  stubFetch((url, init) => {
    if (url.pathname === '/login/create') return loginOk();
    for (const [match, handler] of routes) {
      if (typeof match === 'string' ? url.pathname === match : match.test(url.pathname)) return handler(url, init);
    }
    throw new Error(`unexpected request ${url.pathname}`);
  });
}
const writes = () => state.bodies.filter(b => b.path !== '/login/create' && b.method !== 'GET');

const MEAL = 'a'.repeat(32);
const LINE = 'line0000000000000000000000000001';
const GRAM = '0000000000000001';
const units = [
  { id: '0000000000000004', title: 'porce', multiplier: -2 },
  { id: '0000000000000003', title: '%', multiplier: -1 },
  { id: GRAM, title: '1 g', multiplier: 1 },
];
/** An ingredient row of the line's edit form (guid = the food's id) and of the whole recipe's add form (own row id, foodstuffGuid = the food). */
const editRow = (food: string, title: string, count: number, over: Record<string, unknown> = {}) => ({
  selected: true,
  guid: food,
  foodstuffGuid: food,
  title,
  count,
  countOriginal: count,
  energy: 2,
  energyUnit: 'kcal',
  selectedUnitGuid: GRAM,
  selectedUnitGuidOriginal: GRAM,
  units: [{ id: GRAM, title: '1 g', multiplier: 1 }],
  weight: count,
  isLiquid: null,
  ...over,
});
const wholeRow = (food: string, title: string, count: number) => editRow(food, title, count, { guid: `row-${food}` });

let current: number; // the share of the recipe the line is at: 0.5 = half
let rows: () => Array<ReturnType<typeof editRow>>;
function lineRoutes(setup: { half?: boolean; editFails?: boolean; whole?: unknown; formOver?: Record<string, unknown> } = {}): Route[] {
  current = setup.half === false ? 1 : 0.5;
  const whole = [wholeRow('f1', 'mouka', 200), wholeRow('f2', 'sýr', 100)];
  let live = [editRow('f1', 'mouka', 200 * current), editRow('f2', 'sýr', 100 * current)];
  rows = () => live;
  let label = '50%';
  return [
    [
      /^\/user\/diary\/\d{2}\.\d{2}\.\d{4}\/get$/,
      url => {
        const date = /\/user\/diary\/(\d{2}\.\d{2}\.\d{4})\/get/.exec(url.pathname)![1]!;
        const kcal = live.reduce((n, r) => n + r.count * r.energy, 0);
        const line = { id: LINE, type: 'foodstuff', title: 'Pizza', unit: label, energy: String(kcal), energyUnit: 'kcal', isRecipe: false, guidUserMeal: MEAL };
        const food = { id: 'plainfood00000000000000000000002', type: 'foodstuff', title: 'Jablko', unit: '100 x 1 g', energy: '52', energyUnit: 'kcal', isRecipe: false, guidUserMeal: null };
        return json(envelope(dayPayload(date, { meals: { '4': [line, food] } })));
      },
    ],
    [
      `/user/diary/meal/edit/form/${LINE}`,
      () =>
        setup.editFails
          ? new Response('<html><body>Internal Server Error</body></html>', { status: 500 })
          : json(envelope({ guid: MEAL, title: 'Pizza', diaryTimeGuid: '4', date: PAST, guidDiary: LINE, totalWeight: 300 * current, portionsMax: 3, selectedUnitMultiplier: 50, selectedUnitGuid: '0000000000000003', units, foodstuff: live, ...setup.formOver })),
    ],
    [`/user/meal/add/form/${MEAL}`, () => json(envelope(setup.whole ?? { guid: MEAL, title: 'Pizza', totalWeight: 300, portionsMax: 3, foodstuff: whole, units }))],
    [
      '/user/meal/edit',
      (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { foodstuff: Array<ReturnType<typeof editRow>>; selectedUnitGuid: string; selectedUnitMultiplier: number };
        live = body.foodstuff;
        label = `${body.selectedUnitMultiplier}${body.selectedUnitGuid === '0000000000000003' ? '%' : ''}`;
        return okReply('Úspěšně zapsáno!');
      },
    ],
  ];
}
const posted = () => writes().find(b => b.path === '/user/meal/edit')!.body as Record<string, unknown> & { foodstuff: Array<Record<string, unknown>> };

test('a recipe line lists its ingredients with their amounts and energy', async () => {
  serve(lineRoutes());
  const r = await client().getRecipeEntry({ date: PAST, entryId: LINE });
  assert.deepEqual([r.meal, r.recipeId, r.totalAmount, r.entry.title], ['Odpolední svačina', MEAL, 150, 'Pizza']);
  assert.deepEqual(r.ingredients, [
    { id: 'f1', title: 'mouka', amount: 100, unit: 'g', energy: 200, energyUnit: 'kcal' },
    { id: 'f2', title: 'sýr', amount: 50, unit: 'g', energy: 100, energyUnit: 'kcal' },
  ]);
  assert.deepEqual(writes(), []);
});

test('the share of the recipe is worked out from the whole recipe, not from the line\'s own counts, and posted with its unit', async () => {
  serve(lineRoutes());
  const c = client();
  const p = await c.updateRecipeEntry({ date: PAST, entryId: LINE, portions: 1 });
  assert.deepEqual(posted().foodstuff.map(i => i['count']), [66.6667, 33.3333]);
  assert.deepEqual([posted()['selectedUnitGuid'], posted()['selectedUnitMultiplier'], posted()['dontSendUnit']], ['0000000000000004', 1, false]);
  assert.deepEqual(p.change, { kind: 'portions', value: 1, of: 3 });
  assert.equal(p.before.id, LINE);
  assert.equal(p.after?.id, LINE, 'the line keeps its id');

  serve(lineRoutes());
  await client().updateRecipeEntry({ date: PAST, entryId: LINE, percent: 100 });
  assert.deepEqual([posted().foodstuff.map(i => i['count']), posted()['selectedUnitGuid'], posted()['selectedUnitMultiplier']], [[200, 100], '0000000000000003', 100]);

  serve(lineRoutes());
  const g = await client().updateRecipeEntry({ date: PAST, entryId: LINE, grams: 150 });
  assert.deepEqual([posted().foodstuff.map(i => i['count']), posted()['selectedUnitGuid']], [[100, 50], GRAM]);
  assert.deepEqual(g.change, { kind: 'grams', value: 150, of: 300 });
});

test('single ingredients: a new amount is set in grams, one is removed, and the total weight is kept in step', async () => {
  serve(lineRoutes());
  const r = await client().updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f1', amount: 250 }] });
  assert.deepEqual(posted().foodstuff.map(i => [i['guid'], i['count'], i['selectedUnitGuid']]), [['f1', 250, GRAM], ['f2', 50, GRAM]]);
  assert.deepEqual([posted()['totalWeight'], posted()['dontSendUnit']], [300, true]);
  assert.deepEqual(r.change, { kind: 'ingredients', changed: 1, removed: 0 });

  serve(lineRoutes());
  const d = await client().updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f2', remove: true }] });
  assert.deepEqual(posted().foodstuff.map(i => i['guid']), ['f1']);
  assert.deepEqual([posted()['totalWeight'], d.change], [100, { kind: 'ingredients', changed: 0, removed: 1 }]);
});

test('a line whose edit form the site answers with an error is refused with advice, and nothing is written', async () => {
  serve(lineRoutes({ editFails: true }));
  const c = client();
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, percent: 50 }), /no edit form.*delete_diary_entry.*log_recipe/s);
  await assert.rejects(c.getRecipeEntry({ date: PAST, entryId: LINE }), /no edit form/);
  assert.deepEqual(writes(), []);
});

test('only the site\'s server error means "no edit form"; a maintenance page or a refusal is passed on without advice to delete', async () => {
  serve([...lineRoutes().filter(([m]) => typeof m !== 'string' || !m.includes('/meal/edit/form/')), [`/user/diary/meal/edit/form/${LINE}`, () => new Response('<html>maintenance</html>', { status: 503 })]]);
  await assert.rejects(client().updateRecipeEntry({ date: PAST, entryId: LINE, percent: 50 }), (e: Error) => /expected JSON/.test(e.message) && !/delete_diary_entry/.test(e.message));
  serve([...lineRoutes().filter(([m]) => typeof m !== 'string' || !m.includes('/meal/edit/form/')), [`/user/diary/meal/edit/form/${LINE}`, () => json({ requestId: null, code: 741, message: 'Dočasně nedostupné', data: null })]]);
  await assert.rejects(client().getRecipeEntry({ date: PAST, entryId: LINE }), (e: Error) => /Dočasně nedostupné/.test(e.message) && !/delete_diary_entry/.test(e.message));
  assert.deepEqual(writes(), []);
});

test('an ingredient whose amount the site does not give blocks an ingredient edit instead of being counted as 0 g', async () => {
  serve(lineRoutes({ formOver: { foodstuff: [editRow('f1', 'mouka', 100), editRow('f2', 'sýr', 50, { selectedUnitGuid: 'unknown-unit' })] } }));
  await assert.rejects(client().updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f1', amount: 10 }] }), /no usable amount/);
  assert.deepEqual(writes(), []);
});

test('plain foods, unknown lines and unclear requests are refused before anything is written', async () => {
  serve(lineRoutes());
  const c = client();
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: 'plainfood00000000000000000000002', percent: 50 }), /plain food line.*update_diary_entry/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: 'nosuchline0000000000000000000003', percent: 50 }), /No diary entry/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE }), /Say what to change/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, percent: 50, portions: 1 }), /only one of/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, percent: 50, ingredients: [{ id: 'f1', amount: 1 }] }), /not both/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, percent: 0 }), /above 0/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, percent: 5000 }), /looks like a mistake/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'nope', amount: 5 }] }), /No such ingredient.*get_recipe_entry/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f1' }] }), /either an amount or remove/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f1', amount: 5, remove: true }] }), /either an amount or remove/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f1', amount: 5 }, { id: 'f1', remove: true }] }), /twice/);
  await assert.rejects(c.updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f1', remove: true }, { id: 'f2', remove: true }] }), /every ingredient/);
  assert.deepEqual(writes(), []);
});

test('a saved recipe that no longer matches the line, or has no portion count, is refused for a share but not for single ingredients', async () => {
  // The recipe was edited after the line was logged: its rows are not the line's rows any more.
  serve(lineRoutes({ whole: { guid: MEAL, title: 'Pizza', totalWeight: 300, portionsMax: 3, units, foodstuff: [wholeRow('f1', 'mouka', 200), wholeRow('f9', 'šunka', 100)] } }));
  await assert.rejects(client().updateRecipeEntry({ date: PAST, entryId: LINE, percent: 50 }), /has changed since this line was logged/);
  assert.deepEqual(writes(), []);
  await client().updateRecipeEntry({ date: PAST, entryId: LINE, ingredients: [{ id: 'f1', amount: 10 }] });
  assert.equal(writes().length, 1);

  serve(lineRoutes({ whole: { guid: MEAL, title: 'Pizza', totalWeight: 300, portionsMax: null, units, foodstuff: [wholeRow('f1', 'mouka', 200), wholeRow('f2', 'sýr', 100)] } }));
  await assert.rejects(client().updateRecipeEntry({ date: PAST, entryId: LINE, portions: 1 }), /no portion count/);
});

test('a refused post is an error; an accepted one whose read-back fails is not', async () => {
  serve([...lineRoutes().filter(([m]) => m !== '/user/meal/edit'), ['/user/meal/edit', () => json({ requestId: null, code: 741, message: 'Jídlo nebylo uloženo!', data: null })]]);
  await assert.rejects(client().updateRecipeEntry({ date: PAST, entryId: LINE, percent: 50 }), /Jídlo nebylo uloženo/);

  let reads = 0;
  const routes = lineRoutes();
  serve([
    [/^\/user\/diary\/\d{2}\.\d{2}\.\d{4}\/get$/, (url, init) => (++reads <= 1 ? routes[0]![1](url, init) : new Response('<html>down</html>'))],
    ...routes.slice(1),
  ]);
  const r = await client().updateRecipeEntry({ date: PAST, entryId: LINE, percent: 50 });
  assert.equal(r.after, null);
  assert.equal(writes().length, 1);
});

// ---------------------------------------------------------------------------
// browse_activities
// ---------------------------------------------------------------------------

const activityRow = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  title,
  category: 'Běh',
  energy: '0,14',
  energyForUser: '11,06',
  energyUnit: 'kcal',
  favorite: null,
  ...over,
});

test('the activity table is read page by page with the name encoded, and its figures are numbers', async () => {
  let seen: URL | null = null;
  serve([
    [
      '/activity/filter',
      url => {
        seen = url;
        return json({ requestId: null, count: 59, data: [activityRow('a1', 'Běh - 8 km/h'), activityRow('a2', 'Plavání', { category: null, energy: '0,2', energyForUser: null })] });
      },
    ],
  ]);
  const r = await client().browseActivities({ query: ' běh & kolo ', page: 2, limit: 5 });
  assert.deepEqual([seen!.searchParams.get('query'), seen!.searchParams.get('page'), seen!.searchParams.get('limit'), seen!.searchParams.get('format')], ['běh & kolo', '2', '5', 'json']);
  assert.equal(r.total, 59);
  assert.deepEqual(r.activities[0], { id: 'a1', title: 'Běh - 8 km/h', category: 'Běh', perKgPerMinute: 0.14, perMinute: 11.06, energyUnit: 'kcal' });
  assert.deepEqual([r.activities[1]!.category, r.activities[1]!.perMinute], [null, null]);
});

test('browsing the activity table refuses bad paging and a table without a list', async () => {
  const c = client();
  await assert.rejects(c.browseActivities({ limit: 0 }), /limit must be/);
  await assert.rejects(c.browseActivities({ limit: 26 }), /limit must be/);
  await assert.rejects(c.browseActivities({ page: -1 }), /page must be/);
  serve([['/activity/filter', () => json({ requestId: null, count: 1, data: 'oops' })]]);
  await assert.rejects(client().browseActivities({}), /no list of activities/);
  serve([['/activity/filter', () => new Response('<html>down</html>')]]);
  await assert.rejects(client().browseActivities({}), /expected JSON/);
});

// ---------------------------------------------------------------------------
// get_streak
// ---------------------------------------------------------------------------

/** One calendar row as the site sends it: midnight in Prague (the evening before, in UTC) and a colour class. */
const calRow = (date: string, colorClass: string | null) => ({ date: String(noonEpoch(date) - 12 * 3_600_000), colorClass });

test('the streak is the site\'s number and the calendar maps its colours to plain statuses', async () => {
  let asked: URL | null = null;
  serve([
    ['/user/streak', () => json(envelope(24))],
    [
      /^\/user\/diary\/filled-out\//,
      url => {
        asked = url;
        return json(envelope([calRow('01.11.2026', 'calendar-good'), calRow('02.11.2026', 'calendar-high'), calRow('03.11.2026', 'calendar-low'), calRow('04.11.2026', null)]));
      },
    ],
  ]);
  const r = await client().getStreak('16.11.2026');
  assert.equal(r.streakDays, 24);
  assert.equal(r.month, '2026-11');
  assert.equal(asked!.pathname, '/user/diary/filled-out/2026-11-01/');
  assert.deepEqual(r.days, [
    { date: '01.11.2026', status: 'on_target' },
    { date: '02.11.2026', status: 'over' },
    { date: '03.11.2026', status: 'under' },
    { date: '04.11.2026', status: 'empty' },
  ]);
});

test('a streak of zero is a streak; an unknown colour is "unknown", never silently empty; an unreadable answer is an error', async () => {
  serve([['/user/streak', () => json(envelope(0))], [/^\/user\/diary\/filled-out\//, () => json(envelope([calRow('01.11.2026', 'calendar-purple')]))]]);
  const r = await client().getStreak('05.11.2026');
  assert.deepEqual([r.streakDays, r.days[0]!.status], [0, 'unknown']);
  serve([['/user/streak', () => json(envelope('many'))], [/^\/user\/diary\/filled-out\//, () => json(envelope([]))]]);
  await assert.rejects(client().getStreak('05.11.2026'), /no number of days/);
  serve([['/user/streak', () => json(envelope(3))], [/^\/user\/diary\/filled-out\//, () => json(envelope('x'))]]);
  await assert.rejects(client().getStreak('05.11.2026'), /expected a list of days/);
  await assert.rejects(client().getStreak('31.02.2026'), /does not exist/);
});
