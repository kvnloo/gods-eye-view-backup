// src/ui/views/panels/RunsPanel.test.mjs — Context ▸ Runs as redesigned:
// the list folds and has Clear all (which asks first), each row reads the
// run's name and one line about it, a row opens the run and frames it; one
// run has "‹ All runs", Rename, Run again on its own row with Edit, Hide on
// map and Remove below, its settings in words, and a passes run's next pass.
import '../../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, h, nextTick } from 'vue';
import { createPinia } from 'pinia';
import { composeCatalog, defineTool } from '../../../tools/catalog.js';
import { createWorkflowRegistry } from '../../../workflows/registry.js';
import { createRuns } from '../../../workflows/runs.js';
import { useAreasStore } from '../../stores/areas.js';
import { useDisplayStore } from '../../stores/display.js';
import { useRunsStore } from '../../stores/runs.js';
import RunsPanel from './RunsPanel.vue';

const AREA = {
  kind: 'aoi',
  geometry: 'polygon',
  positions: [
    { lat: 51.9, lon: 4.0 },
    { lat: 51.9, lon: 4.3 },
    { lat: 52.0, lon: 4.3 },
  ],
  name: 'Area 3',
  drawn: true,
};
const VIEW = { kind: 'scene', bounds: { west: 4, south: 51, east: 5, north: 52 }, name: 'This view' };

const soon = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
const passes = defineTool({
  name: 'list_passes',
  title: 'Passes',
  description: 'Lists passes.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: true },
  run: async () => ({
    summary: '2 passes',
    data: {
      evidence: [
        { section: 'upcoming', label: 'SENTINEL-2C', time: soon(72), window: { from: soon(72), to: soon(80) }, detail: 'in its swath · sun 34°' },
        { section: 'upcoming', label: 'LANDSAT 9', time: soon(200), window: { from: soon(200), to: soon(210) }, detail: 'swath' },
      ],
      artifacts: [{ kind: 'marker', position: { lat: 51.9, lon: 4.1 }, label: 'x' }],
    },
  }),
});

const StubPanel = { name: 'StubPanel', props: { run: Object, place: Object }, render: () => h('div', { 'data-stub-panel': '' }) };

async function mount(t, { refused = false } = {}) {
  const registry = createWorkflowRegistry();
  registry.register({
    workflowId: 'recent_imagery',
    title: 'Recent imagery',
    group: 'monitor',
    frame: 'place',
    appliesTo: { scopes: ['aoi', 'scene'] },
    live: {
      start: async ({ place }) => (refused && place.kind === 'view' ? { refused: 'View is 4,773 km wide · limit 1,000 km' } : {}),
      stop() {},
      panel: StubPanel,
    },
  });
  registry.register({
    workflowId: 'satellite_passes',
    tool: 'list_passes',
    title: 'Satellite passes',
    group: 'detect',
    frame: 'orbit',
    appliesTo: { scopes: ['aoi', 'scene'] },
    controls: [
      { param: 'category', kind: 'select', options: [{ value: 'imaging', label: 'Imaging' }], default: 'imaging' },
      { param: 'hoursAhead', kind: 'number', label: 'Hours ahead', default: 24 },
    ],
  });
  // Overlays as a set the test reads: shown until hidden.
  const shown = new Set();
  const artifacts = { set() {}, show: (id) => (shown.add(id), 1), hide: (id) => shown.delete(id), shown: (id) => shown.has(id), clear: (id) => shown.delete(id) };
  const runs = createRuns({ registry, catalog: composeCatalog({ tools: [passes] }), artifacts });
  const pinia = createPinia();
  const store = useRunsStore(pinia);
  const framed = [];
  store.connect({ runs, registry, scopes: () => [], frameRun: (runId) => framed.push(runId) });
  t.after(() => store.connect(null));
  document.body.replaceChildren();
  const app = createApp({ render: () => h(RunsPanel) }).use(pinia);
  app.mount(document.body.appendChild(document.createElement('div')));
  t.after(() => app.unmount());
  return { store, runs, framed, pinia };
}

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const text = (el) => el?.textContent.replace(/\s+/g, ' ').trim() ?? '';

async function twoRuns(t, options) {
  const h = await mount(t, options);
  const imagery = h.store.start({ workflowId: 'recent_imagery', params: {}, scope: AREA }).run;
  await h.runs.done(imagery.runId);
  const passRun = h.store.start({ workflowId: 'satellite_passes', params: { category: 'imaging', hoursAhead: 24 }, scope: AREA }).run;
  await h.runs.done(passRun.runId);
  h.store.select(null);
  await nextTick();
  return { ...h, imagery, passRun };
}

test('each row reads the run’s name and one line: the next pass, a refusal’s reason, or when it ran', async (t) => {
  const h = await twoRuns(t, { refused: true });
  const refused = h.store.start({ workflowId: 'recent_imagery', params: {}, scope: VIEW }).run;
  await h.runs.done(refused.runId);
  h.store.select(null);
  await nextTick();
  const row = (runId) => $(`[data-list-key="${runId}"]`);
  assert.match(text(row(h.passRun.runId)), /Area 3 · Satellite passes/);
  assert.match(text(row(h.passRun.runId).querySelector('[data-run-line]')), /^Next pass in /);
  assert.match(text(row(refused.runId)), /This view · Recent imagery/);
  assert.equal(text(row(refused.runId).querySelector('[data-run-line]')), 'View is 4,773 km wide · limit 1,000 km');
  assert.equal(Boolean(row(h.imagery.runId).querySelector('[data-run-live]')), false, 'a newer run holds the map');
  assert.ok(text(row(h.imagery.runId).querySelector('[data-run-line]')).length > 0, 'its time');
});

test('the list folds, and Clear all asks before it removes every run', async (t) => {
  const h = await twoRuns(t);
  assert.equal(Boolean($('.workflow-runs .layer-card__toggle')), true, 'the list folds');
  $('[data-runs-action="clear-all"]').click();
  await nextTick();
  const ask = $('[data-runs-confirm]');
  assert.match(text(ask), /Remove all 2 runs\?/);
  assert.match(text(ask), /Drawn areas stay\./);
  $('[data-runs-action="keep"]').click();
  await nextTick();
  assert.equal(Boolean($('[data-runs-confirm]')), false);
  assert.equal(h.store.runs.length, 2);
  $('[data-runs-action="clear-all"]').click();
  await nextTick();
  $('[data-runs-action="remove-all"]').click();
  await nextTick();
  assert.equal(h.store.runs.length, 0);
});

test('a row opens its run and frames the camera; “‹ All runs” goes back, and no lone × shows', async (t) => {
  const h = await twoRuns(t);
  $(`[data-list-key="${h.passRun.runId}"] [data-run-open]`).click();
  await nextTick();
  assert.equal(h.store.selectedRunId, h.passRun.runId);
  assert.deepEqual(h.framed, [h.passRun.runId]);
  assert.equal(Boolean($('.workflow-runs .context-list-card__close')), false);
  const back = $('[data-run-action="back"]');
  assert.match(text(back), /All runs/);
  back.click();
  await nextTick();
  assert.equal(h.store.selectedRunId, null);
});

test('one run: Run again on its own row, then Edit, Hide on map and Remove; its settings in words; the next pass', async (t) => {
  const h = await twoRuns(t);
  h.store.select(h.passRun.runId);
  await nextTick();
  assert.match(text($('.run-detail__title')), /Area 3 · Satellite passes/);
  assert.match(text($('.run-detail__scope')), /Area 3 · .* · Imaging, Hours ahead 24/);
  const again = $('.run-detail__again [data-run-action="again"]');
  assert.equal(Boolean(again), true);
  assert.deepEqual(
    $$('.run-detail__actions [data-run-action]').map((el) => el.dataset.runAction),
    ['edit', 'overlays', 'clear'],
  );
  // One word fits the narrow panel; its name says what it hides.
  assert.equal(text($('[data-run-action="overlays"]')), 'Hide');
  assert.equal($('[data-run-action="overlays"]').getAttribute('aria-label'), 'Hide on map');
  assert.equal($('[data-run-action="clear"]').classList.contains('ui-button--danger'), true);
  const card = $('[data-run-next-pass]');
  assert.match(text(card), /Next pass/);
  assert.match(text(card), /SENTINEL-2C/);
  assert.match(text(card), /in 1 h 1\d min|in 1:1\d:\d\d|in 1 h/);
  $('[data-run-action="overlays"]').click();
  await nextTick();
  assert.equal(text($('[data-run-action="overlays"]')), 'Show');
  assert.equal($('[data-run-action="overlays"]').getAttribute('aria-label'), 'Show on map');
});

test('a live run has the same buttons: Hide on map lets go of the map, Show on map takes it again', async (t) => {
  const h = await mount(t);
  const run = h.store.start({ workflowId: 'recent_imagery', params: {}, scope: AREA }).run;
  await h.runs.done(run.runId);
  await nextTick();
  assert.equal(Boolean($('[data-stub-panel]')), true);
  assert.deepEqual(
    $$('.run-detail__actions [data-run-action]').map((el) => el.dataset.runAction),
    ['edit', 'overlays', 'clear'],
  );
  $('[data-run-action="overlays"]').click();
  await nextTick();
  assert.equal(h.runs.get(run.runId).liveOn, false);
  assert.equal(text($('[data-run-action="overlays"]')), 'Show');
  $('[data-run-action="overlays"]').click();
  await h.runs.done(run.runId);
  await nextTick();
  assert.equal(h.runs.get(run.runId).liveOn, true);
});

test('Rename: the field holds the name, Enter keeps the new one, Esc leaves it as it was', async (t) => {
  const h = await twoRuns(t);
  h.store.select(h.passRun.runId);
  await nextTick();
  $('[data-run-action="rename"]').click();
  await nextTick();
  const field = $('.run-detail__rename input');
  assert.equal(field.value, 'Area 3 · Satellite passes');
  field.value = 'Port watch';
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await nextTick();
  assert.equal(h.runs.get(h.passRun.runId).name, 'Port watch');
  assert.match(text($('.run-detail__title')), /Port watch/);
  $('[data-run-action="rename"]').click();
  await nextTick();
  const again = $('.run-detail__rename input');
  again.value = 'Nope';
  again.dispatchEvent(new Event('input'));
  again.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await nextTick();
  assert.equal(h.runs.get(h.passRun.runId).name, 'Port watch');
  assert.equal(Boolean($('.run-detail__rename input')), false);
});

// An imported file's feature, and a run made on it (its scope names the area).
const EUROMAX = {
  id: 'import:i1:0',
  index: 0,
  kind: 'polygon',
  geometry: { type: 'Polygon', coordinates: [[[4.0, 51.9], [4.1, 51.9], [4.1, 52.0], [4.0, 51.9]]] },
  source: { importId: 'i1', name: 'ports.geojson' },
  properties: { name: 'Euromax terminal' },
};
const PORTS = { id: 'i1', name: 'ports.geojson', color: '#ff8a3d', visible: true, count: 1, features: [EUROMAX] };
const ON_EUROMAX = { ...AREA, name: 'Euromax terminal', drawn: false, areaId: 'import:i1:0' };

async function withAreaRun(t) {
  const h = await twoRuns(t);
  const display = useDisplayStore(h.pinia);
  display.publishGeoImport({ rows: [], hint: '', files: [PORTS] });
  const onArea = h.store.start({ workflowId: 'satellite_passes', params: { category: 'imaging', hoursAhead: 24 }, scope: ON_EUROMAX }).run;
  await h.runs.done(onArea.runId);
  h.store.select(null);
  await nextTick();
  return { ...h, display, onArea, areas: useAreasStore(h.pinia) };
}
const search = async (value) => {
  const field = $('[data-runs-search] input');
  field.value = value;
  field.dispatchEvent(new Event('input'));
  await nextTick();
};

test('Runs search finds areas above runs', async (t) => {
  const h = await withAreaRun(t);
  await search('euromax');
  const areaRows = $$('[data-runs-area]');
  assert.equal(areaRows.length, 1);
  assert.match(text(areaRows[0]), /Euromax terminal/);
  assert.match(text($('[data-runs-areas]')), /Areas · 1/);
  const rows = $$('.workflow-runs [data-list-key]');
  assert.deepEqual(rows.map((row) => row.dataset.listKey), [h.onArea.runId]);
  assert.ok(areaRows[0].compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING, 'areas come first');
  areaRows[0].click();
  await nextTick();
  assert.equal(h.areas.openId, 'import:i1:0');
  await search('nothing like it');
  assert.equal($$('[data-runs-area]').length, 0);
  assert.match(text($('.workflow-runs')), /No matching runs/);
});

test('a run’s place opens its area', async (t) => {
  const h = await withAreaRun(t);
  const link = $(`[data-list-key="${h.onArea.runId}"] .run-place-link`);
  assert.equal(text(link), 'Euromax terminal');
  assert.equal(link.style.getPropertyValue('--area-color'), '#ff8a3d');
  link.click();
  await nextTick();
  assert.equal(h.areas.openId, 'import:i1:0');
  assert.equal(h.store.selectedRunId, null, 'the row’s own open does not run');
  assert.deepEqual(h.framed, []);
  $(`[data-list-key="${h.onArea.runId}"] [data-run-open]`).click();
  await nextTick();
  assert.equal(h.store.selectedRunId, h.onArea.runId);
});

test('a removed area’s run shows its place as plain text', async (t) => {
  const h = await withAreaRun(t);
  h.display.publishGeoImport({ rows: [], hint: '', files: [] });
  await nextTick();
  const row = $(`[data-list-key="${h.onArea.runId}"]`);
  assert.equal(Boolean(row.querySelector('.run-place-link')), false);
  assert.match(text(row), /Euromax terminal · Satellite passes/);
});
