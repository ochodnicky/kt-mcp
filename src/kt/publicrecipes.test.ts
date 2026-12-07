/**
 * Tests for the public-recipe write paths (log_recipe, save_recipe) and the food table (browse_foods). The client
 * runs against a stubbed fetch; the data is synthetic.
 */

import { strict as assert } from 'node:assert';
import { afterEach, test } from 'node:test';
import { PAST, client, dayPayload, envelope, json, loginOk, okReply, restoreFetch, state, stubFetch } from './testkit.js';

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

const RECIPE = 'c'.repeat(32);
const ing = (guid: string, title: string, count: number) => ({
  guid,
  title,
  count,
  countOriginal: count,
  selected: true,
  weight: count,
  selectedUnitGuid: '0000000000000001',
  selectedUnitGuidOriginal: '0000000000000001',
});
/** The form the site's recipe page builds: starts on "all portions", ingredients unscaled. */
const form = (over: Record<string, unknown> = {}) => ({
  guid: RECIPE,
  title: 'Test sorbet',
  diaryTimeGuid: '1',
  date: '07.12.2026',
  totalWeight: 200,
  count: null,
  percent: null,
  portionsMax: 4,
  selectedUnitMultiplier: 4,
  selectedUnitGuid: '0000000000000004',
  dontSendUnit: null,
  recipe: false,
  foodstuff: [ing('i1', 'maliny', 150), ing('i2', 'cukr', 50)],
  units: [{ id: '0000000000000004', title: 'porce', multiplier: -2 }, { id: '0000000000000003', title: '%', multiplier: -1 }, { id: '0000000000000001', title: '1 g', multiplier: 1 }],
  ...over,
});
const detail = (over: Record<string, unknown> = {}) => ({
  id: RECIPE,
  title: 'Test sorbet',
  link: null,
  energy: '400',
  energyUnit: 'kcal',
  description: [],
  // The author's headline energy (400) is a little off the sum of the ingredient rows (190 + 190 = 380).
  content: [
    { foodstuff: { id: 'f1', title: 'maliny', energy: '190' }, unit: '150 x 1 g' },
    { foodstuff: { id: 'f2', title: 'cukr', energy: '190' }, unit: '50 x 1 g' },
  ],
  tags: [],
  author: { nickname: 'Test_autor' },
  totalWeight: 200,
  portions: 4,
  ...over,
});

function logRoutes(setup: { form?: Record<string, unknown>; detail?: Record<string, unknown> | null; failPost?: string } = {}): Route[] {
  let written: Record<string, unknown> | null = null;
  return [
    [`/user/meal/add/form/${RECIPE}`, () => json(envelope(setup.form ?? form()))],
    [`/recipe/detail/${RECIPE}`, () => (setup.detail === null ? json(envelope(null)) : json(envelope(detail(setup.detail))))],
    [
      /^\/user\/diary\/\d{2}\.\d{2}\.\d{4}\/get$/,
      url => {
        const date = /\/user\/diary\/(\d{2}\.\d{2}\.\d{4})\/get/.exec(url.pathname)![1]!;
        const lines = [{ id: 'other0000001', type: 'foodstuff', title: 'Něco jiného', unit: '10 x 1 g', energy: '50', energyUnit: 'kcal', isRecipe: false, guidUserMeal: null }];
        if (written) lines.push(written as never);
        return json(envelope(dayPayload(date, { meals: { '1': lines } })));
      },
    ],
    [
      '/user/recipe/add',
      (_url, init) => {
        if (setup.failPost) return json({ requestId: null, code: 1, message: setup.failPost, data: null });
        const body = JSON.parse(String(init?.body)) as { foodstuff: Array<{ count: number; countOriginal: number }> };
        const factor = body.foodstuff[0]!.count / body.foodstuff[0]!.countOriginal;
        written = { id: 'newline00001', type: 'foodstuff', title: 'Test sorbet', unit: '50%', energy: String(400 * factor), energyUnit: 'kcal', isRecipe: true, guidUserMeal: RECIPE };
        return okReply();
      },
    ],
  ];
}
const posted = () => writes().find(b => b.path === '/user/recipe/add')!.body as { foodstuff: Array<Record<string, unknown>>; [k: string]: unknown };
const counts = () => posted().foodstuff.map(i => i['count']);

test('a public recipe goes to /user/recipe/add, never to the saved-meal endpoint, and the whole recipe is sent as 100 % with unscaled ingredients', async () => {
  serve(logRoutes());
  const r = await client().logRecipe({ recipeId: RECIPE, meal: '3', date: PAST });
  assert.deepEqual(writes().map(b => b.path), ['/user/recipe/add']);
  const b = posted();
  assert.deepEqual([b['diaryTimeGuid'], b['date'], b['selectedUnitGuid'], b['selectedUnitMultiplier'], b['dontSendUnit']], ['3', PAST, '0000000000000003', 100, false]);
  assert.deepEqual(counts(), [150, 50]);
  // The reference is the sum of the ingredient rows (380), not the author's headline figure (400).
  assert.deepEqual([r.amount, r.factor, r.expectedEnergy, r.wholeRecipeEnergy, r.wholeRecipeEnergyUnit], [{ kind: 'whole' }, 1, 380, 380, 'kcal']);
  assert.equal(r.added?.id, 'newline00001');
});

test('portions, grams and percent scale every ingredient and are posted with their unit, as for a saved recipe', async () => {
  serve(logRoutes());
  const p = await client().logRecipe({ recipeId: RECIPE, meal: '1', date: PAST, portions: 1 });
  assert.deepEqual(counts(), [37.5, 12.5]);
  assert.deepEqual([posted()['selectedUnitGuid'], posted()['selectedUnitMultiplier']], ['0000000000000004', 1]);
  assert.deepEqual([p.factor, p.expectedEnergy, p.amount], [0.25, 95, { kind: 'portions', value: 1, of: 4 }]);
  serve(logRoutes());
  await client().logRecipe({ recipeId: RECIPE, meal: '1', date: PAST, grams: 100 });
  assert.deepEqual([counts(), posted()['selectedUnitGuid']], [[75, 25], '0000000000000001']);
  serve(logRoutes());
  await client().logRecipe({ recipeId: RECIPE, meal: '1', date: PAST, percent: 50 });
  assert.deepEqual([counts(), posted()['selectedUnitGuid']], [[75, 25], '0000000000000003']);
});

test('a future day is accepted (planning); an unknown day, a bad id, a recipe without portions and a failed post are refused', async () => {
  serve(logRoutes());
  const future = await client().logRecipe({ recipeId: RECIPE, meal: '5', date: '30.12.2099' });
  assert.equal(future.date, '30.12.2099');
  assert.equal(posted()['date'], '30.12.2099');
  const c = client();
  serve(logRoutes({ form: form({ portionsMax: null }) }));
  await assert.rejects(c.logRecipe({ recipeId: RECIPE, meal: '1', portions: 1 }), /no portion count, so it cannot be logged by portions\. Use grams or percent\./);
  await assert.rejects(c.logRecipe({ recipeId: RECIPE, meal: '1', date: '31.02.2026' }), /does not exist/);
  await assert.rejects(c.logRecipe({ recipeId: '../x', meal: '1' }), /Invalid recipe id.*search_recipes/);
  await assert.rejects(c.logRecipe({ recipeId: RECIPE, meal: '1', portions: 1, percent: 10 }), /only one of/);
  assert.deepEqual(writes(), []);
  serve(logRoutes({ failPost: 'Recept nelze přidat' }));
  await assert.rejects(client().logRecipe({ recipeId: RECIPE, meal: '1', date: PAST }), /Recept nelze přidat/);
});

test('without energy on every ingredient row the author\'s headline figure is the reference', async () => {
  serve(logRoutes({ detail: { content: [{ foodstuff: { id: 'f1', title: 'maliny', energy: '190' }, unit: '150 x 1 g' }, { foodstuff: { id: 'f2', title: 'cukr' }, unit: '50 x 1 g' }] } }));
  const r = await client().logRecipe({ recipeId: RECIPE, meal: '1', date: PAST });
  assert.equal(r.wholeRecipeEnergy, 400);
});

test('an unknown public recipe is refused before anything is written, and a missing energy leaves the comparison open', async () => {
  serve([[`/user/meal/add/form/${RECIPE}`, () => json(envelope(null))]]);
  await assert.rejects(client().logRecipe({ recipeId: RECIPE, meal: '1' }), /log recipe: unknown recipe id/);
  assert.deepEqual(writes(), []);
  serve(logRoutes({ detail: null }));
  const r = await client().logRecipe({ recipeId: RECIPE, meal: '1', date: PAST, percent: 50 });
  assert.deepEqual([r.expectedEnergy, r.wholeRecipeEnergy], [null, null]);
});

// ---------------------------------------------------------------------------
// save_recipe
// ---------------------------------------------------------------------------

const meal = (guid: string, title: string) => ({ guid, title, energy: '100', energyUnit: 'kcal', portions: 1 });

function saveRoutes(setup: { saved?: Array<ReturnType<typeof meal>>; message?: string; refuse?: string; adds?: boolean } = {}): Route[] {
  const saved = [...(setup.saved ?? [])];
  return [
    [`/recipe/detail/${RECIPE}`, () => json(envelope(detail()))],
    ['/user/settings/meal/list', () => json(envelope(saved))],
    [
      `/recipe/add/${RECIPE}`,
      () => {
        if (setup.refuse) return json({ requestId: null, code: 1, message: setup.refuse, data: null });
        if (setup.adds !== false) saved.push(meal('newmeal0000001', 'Test sorbet'));
        return json({ requestId: null, code: 0, message: setup.message ?? 'Recept byl přidán', data: null });
      },
    ],
  ];
}
const saveCalls = () => state.calls.filter(c => c.includes('/recipe/add/'));

test('saving a public recipe copies it once and reports the new saved recipe\'s id', async () => {
  serve(saveRoutes({ saved: [meal('old000000001', 'Něco jiného')] }));
  const r = await client().saveRecipe({ recipeId: RECIPE });
  assert.deepEqual([r.title, r.mealId, r.confirmed, r.message], ['Test sorbet', 'newmeal0000001', true, 'Recept byl přidán']);
  assert.equal(saveCalls().length, 1);
});

test('a saved recipe with the same title blocks a second copy unless a duplicate is asked for', async () => {
  serve(saveRoutes({ saved: [meal('old000000001', ' test SORBET ')] }));
  await assert.rejects(client().saveRecipe({ recipeId: RECIPE }), /already exists.*allow_duplicate/);
  assert.equal(saveCalls().length, 0, 'nothing is requested from the site');
  const r = await client().saveRecipe({ recipeId: RECIPE, allowDuplicate: true });
  assert.equal(r.mealId, 'newmeal0000001');
});

test('a refusal from the site is an error, and a copy that cannot be identified is reported as such, not as a failure', async () => {
  serve(saveRoutes({ refuse: 'Recept už máte uložený' }));
  await assert.rejects(client().saveRecipe({ recipeId: RECIPE }), /Recept už máte uložený/);
  serve(saveRoutes({ adds: false }));
  const r = await client().saveRecipe({ recipeId: RECIPE });
  assert.deepEqual([r.mealId, r.confirmed], [null, false]);
  await assert.rejects(client().saveRecipe({ recipeId: '../x' }), /Invalid recipe id/);
});

test('with 100 saved recipes the list cannot show a new one, so nothing is compared', async () => {
  const many = Array.from({ length: 100 }, (_, i) => meal(`m${String(i).padStart(11, '0')}`, `Jídlo ${i}`));
  serve(saveRoutes({ saved: many }));
  const r = await client().saveRecipe({ recipeId: RECIPE });
  assert.deepEqual([r.mealId, r.confirmed], [null, null]);
});

// ---------------------------------------------------------------------------
// browse_foods
// ---------------------------------------------------------------------------

const food = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  title,
  energy: '151',
  protein: '12,4',
  carbohydrate: '0,94',
  fat: '10,9',
  fiber: null,
  energyUnit: 'kcal',
  userEmail: 'someone@example.invalid',
  ...over,
});

test('browsing sends the site\'s own filter names with the nutrient\'s code and range, and never forwards e-mails', async () => {
  let seen: URL | undefined;
  serve([
    [
      '/foodstuff/filter-list',
      url => {
        seen = url;
        return json({ requestId: null, count: 397490, data: [food('7a9c53538d64527a', 'vejce slepičí')] });
      },
    ],
  ]);
  const r = await client().browseFoods({ query: ' vejce ', nutrient: 'protein', min: 10, max: 40, page: 2, limit: 5 });
  const q = Object.fromEntries(seen!.searchParams);
  assert.deepEqual([q['sliderType'], q['min'], q['max'], q['query'], q['page'], q['limit'], q['type'], q['brand']], ['1', '10', '40', 'vejce', '2', '5', '0', '0']);
  assert.equal(r.total, 397490);
  assert.deepEqual(r.foods[0], { id: '7a9c53538d64527a', title: 'vejce slepičí', energy: 151, energyUnit: 'kcal', protein: 12.4, carbohydrate: 0.94, fat: 10.9, fibre: null, brand: null });
  assert.ok(!JSON.stringify(r).includes('someone@example.invalid'));
});

test('a missing bound means no limit: energy runs to the top of the site\'s scale, other nutrients to 100 g', async () => {
  let seen: URL | undefined;
  serve([['/foodstuff/filter-list', url => ((seen = url), json({ requestId: null, count: 0, data: [] }))]]);
  await client().browseFoods({ nutrient: 'energy', max: 50 });
  assert.deepEqual([seen!.searchParams.get('min'), seen!.searchParams.get('max'), seen!.searchParams.get('sliderType')], ['0', '50', '0']);
  await client().browseFoods({ nutrient: 'fibre', min: 10 });
  assert.deepEqual([seen!.searchParams.get('min'), seen!.searchParams.get('max'), seen!.searchParams.get('sliderType')], ['10', '100', '4']);
  await client().browseFoods({ query: 'jogurt' });
  assert.deepEqual([seen!.searchParams.get('min'), seen!.searchParams.get('max'), seen!.searchParams.get('sliderType')], ['0', '3800', '0']);
});

test('browsing refuses an empty request, a range without a nutrient, silly bounds and an unreadable answer', async () => {
  serve([['/foodstuff/filter-list', () => json({ requestId: null, count: 1, data: [{ foo: 1 }] })]]);
  const c = client();
  await assert.rejects(c.browseFoods({}), /name \(query\) or a nutrient range/);
  await assert.rejects(c.browseFoods({ query: 'a', min: 1 }), /Say which nutrient/);
  await assert.rejects(c.browseFoods({ nutrient: 'fat', min: 5, max: 1 }), /min must not be above max/);
  await assert.rejects(c.browseFoods({ nutrient: 'fat', min: -1 }), /0 or more/);
  await assert.rejects(c.browseFoods({ query: 'a', limit: 26 }), /1 to 25/);
  await assert.rejects(c.browseFoods({ query: 'a' }), /no id or title/);
  serve([['/foodstuff/filter-list', () => new Response('<html>nope</html>')]]);
  await assert.rejects(client().browseFoods({ query: 'a' }), /expected JSON/);
});

test('a failed read-back after a successful write is not an error: the line or the copy is just not identified', async () => {
  const day = /^\/user\/diary\/\d{2}\.\d{2}\.\d{4}\/get$/;
  let diaryReads = 0;
  // Routes match in order, so this day route (empty first, then unreadable) comes before the one in logRoutes.
  serve([
    [day, url => (++diaryReads === 1 ? json(envelope(dayPayload(/\/user\/diary\/(\d{2}\.\d{2}\.\d{4})\/get/.exec(url.pathname)![1]!, {}))) : new Response('<html>down</html>'))],
    ...logRoutes(),
  ]);
  const r = await client().logRecipe({ recipeId: RECIPE, meal: '1', date: PAST });
  assert.equal(r.added, null);
  assert.deepEqual(writes().map(b => b.path), ['/user/recipe/add']);

  let listReads = 0;
  serve([
    [`/recipe/detail/${RECIPE}`, () => json(envelope(detail()))],
    ['/user/settings/meal/list', () => (++listReads === 1 ? json(envelope([])) : new Response('<html>down</html>'))],
    [`/recipe/add/${RECIPE}`, () => json({ requestId: null, code: 0, message: 'ok', data: null })],
  ]);
  const s = await client().saveRecipe({ recipeId: RECIPE });
  assert.deepEqual([s.mealId, s.confirmed], [null, null]);
});

test('the id in the save URL is the validated one the caller gave, not whatever the site echoes back', async () => {
  serve([
    [`/recipe/detail/${RECIPE}`, () => json(envelope(detail({ id: '../evil' })))],
    ['/user/settings/meal/list', () => json(envelope([]))],
    [`/recipe/add/${RECIPE}`, () => json({ requestId: null, code: 0, message: 'ok', data: null })],
  ]);
  await client().saveRecipe({ recipeId: RECIPE });
  assert.ok(saveCalls().every(c => !c.includes('evil')));
  assert.equal(saveCalls().length, 1);
});
