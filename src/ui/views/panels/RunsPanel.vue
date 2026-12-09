<script setup>
// Context ▸ Runs: a workflow's Setup while TOOLS has one open, else the
// session's analysis runs, newest first, and one run's detail
// (src/workflows/runs.js). The list folds and has Clear all, which asks
// first. Each row reads the run's name and one line about it: a passes
// run's next pass, a refused run's reason, else when it ran. A row opens
// the run and frames the camera as its workflow says. A run made on an area
// names it as a link in the area's colour, which opens the area's page;
// the search finds runs by name and, above them, the areas it matches.
import { computed, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { t, tn, formatNumber, translateKnown } from '../../../i18n/index.js';
import { formatRunTime, nextPassOf, runName, runStatusText, runText } from '../../../workflows/runText.js';
import { useRunsStore } from '../../stores/runs.js';
import { useAreasStore } from '../../stores/areas.js';
import { useDisplayStore } from '../../stores/display.js';
import { areaGroups, runAreaId } from '../../areaList.js';
import { DRAW_COLOR_CSS } from '../../../annotations/drawMarks.js';
import { countdownText } from '../../contextTime.js';
import { useNow } from '../../useNow.js';
import ContextListCard from '../../kit/ContextListCard.vue';
import UiButton from '../../kit/UiButton.vue';
import UiIcon from '../../kit/UiIcon.vue';
import UiSearchField from '../../kit/UiSearchField.vue';
import RunDetail from './RunDetail.vue';
import RunSetup from './RunSetup.vue';

const store = useRunsStore();
const { runs, selectedRunId, setupWorkflowId } = storeToRefs(store);
const areas = useAreasStore();
const { draw, geoImport } = storeToRefs(useDisplayStore());

const STATUS_ICONS = {
  queued: 'hourglass_empty',
  running: 'progress_activity',
  succeeded: 'check_circle',
  failed: 'error',
  cancelled: 'cancel',
};
const statusIcon = (status) => STATUS_ICONS[status];
const active = computed(() => runs.value.some((run) => run.status === 'queued' || run.status === 'running'));
const failedCount = computed(() => runs.value.filter((run) => run.status === 'failed').length);
const tone = computed(() => (active.value ? 'loading' : failedCount.value ? 'stale' : 'nominal'));
const toneText = computed(() => (active.value ? t('Running') : failedCount.value ? t('Some runs failed') : t('Done')));

// A passes run's line counts down to its next pass, by the second.
const hasPasses = computed(() => runs.value.some((run) => run.evidence.some((item) => item.window)));
const now = useNow(1000, () => hasPasses.value && !selectedRunId.value);
function lineOf(run) {
  if (run.status === 'failed') return runText(runStatusText(run));
  const pass = run.status === 'succeeded' ? nextPassOf(run, now.value) : null;
  if (pass) {
    const when = countdownText(now.value, Date.parse(pass.window.from), Date.parse(pass.window.to));
    return t('Next pass {when}', { when });
  }
  return formatRunTime(new Date(run.createdAt).toISOString());
}

// Clear all asks first: how many go, and what leaves the map with them.
const confirming = ref(false);
watch(
  () => runs.value.length,
  (count) => {
    if (!count) confirming.value = false;
  },
);
const leavingMap = computed(() => [
  ...new Set(
    runs.value.filter((run) => run.liveOn).map((run) => translateKnown(run.title)),
  ),
]);
function removeAll() {
  store.clearAll();
  confirming.value = false;
}

// Search: runs by name; above them, the first few areas it matches.
const AREAS_SHOWN = 5;
const query = ref('');
const needle = computed(() => query.value.trim().toLowerCase());
const matchesRun = (run) => runName(run).toLowerCase().includes(needle.value);
const areaRows = (search) =>
  areaGroups({ marks: draw.value?.marks ?? [], files: geoImport.value?.files ?? [], query: search }).groups.flatMap((group) => group.rows);
const foundAreas = computed(() => (needle.value ? areaRows(needle.value) : []));
// Every area by id, for the run rows' links: a removed area has none.
const areaIndex = computed(() => new Map(areaRows('').map((row) => [row.id, row])));
const areaOf = (run) => areaIndex.value.get(runAreaId(run)) ?? null;
const swatch = (color) => DRAW_COLOR_CSS[color] ?? color ?? undefined;
</script>

<template>
  <RunSetup v-if="setupWorkflowId" />
  <ContextListCard
    v-else
    id="workflow-runs"
    class="workflow-runs"
    :title="t('Runs')"
    icon="play_circle"
    collapsible
    detail-close
    :tone="tone"
    :tone-text="toneText"
    :items="runs"
    :item-key="(run) => run.runId"
    :filter="needle ? matchesRun : null"
    :query="needle"
    :force-open="Boolean(needle)"
    :row-button="false"
    :selected="selectedRunId"
    :back-title="t('All runs')"
    @select="(run) => store.openRun(run.runId)"
    @back="store.select(null)"
  >
    <template #filter>
      <UiSearchField v-if="runs.length" v-model="query" class="workflow-runs__search" data-runs-search :label="t('Search runs and areas')" :placeholder="t('Search runs and areas')" autocomplete="off" spellcheck="false" :clear-label="t('Clear search')" />
      <section v-if="foundAreas.length" class="workflow-runs__areas" data-runs-areas>
        <h5 class="nearby-lists__head">{{ t('Areas · {n}', { n: formatNumber(foundAreas.length) }) }}</h5>
        <ul>
          <li v-for="area in foundAreas.slice(0, AREAS_SHOWN)" :key="area.id">
            <UiButton class="workflow-runs__area" data-runs-area :style="{ '--area-color': swatch(area.color) }" @click="areas.openArea(area.id)">
              <UiIcon class="workflow-runs__area-icon" :name="area.icon" :size="16" />
              <span class="nearby-lists__name">{{ area.name }}</span>
            </UiButton>
          </li>
        </ul>
      </section>
      <div v-if="runs.length" class="workflow-runs__tools">
        <UiButton v-if="!confirming" variant="action" tone="danger" class="workflow-runs__clear" data-runs-action="clear-all" @click="confirming = true">{{ t('Clear all') }}</UiButton>
        <div v-else class="workflow-runs__confirm" role="alertdialog" data-runs-confirm :aria-label="t('Clear all')">
          <p class="workflow-runs__confirm-ask">{{ tn(runs.length, 'Remove the run?', 'Remove all {n} runs?', { n: formatNumber(runs.length) }) }}</p>
          <p class="workflow-runs__confirm-note">
            <template v-for="name in leavingMap" :key="name">{{ t('{name} leaves the map.', { name }) }} </template>{{ t('Drawn areas stay.') }}
          </p>
          <div class="workflow-runs__confirm-actions">
            <UiButton variant="action" tone="danger" data-runs-action="remove-all" @click="removeAll">{{ t('Remove all') }}</UiButton>
            <UiButton variant="action" data-runs-action="keep" @click="confirming = false">{{ t('Keep them') }}</UiButton>
          </div>
        </div>
      </div>
    </template>
    <template #row="{ item, select }">
      <div class="workflow-runs__row">
        <UiButton class="workflow-runs__open" data-run-open data-list-primary @click="select">
          <UiIcon class="workflow-runs__status" :name="statusIcon(item.status)" :size="16" />
          <span class="workflow-runs__text">
            <span class="workflow-runs__name">
              <span class="nearby-lists__name" :title="runText(runStatusText(item))">{{ runName(item) }}</span>
              <span v-if="item.liveOn" class="workflow-runs__live" data-run-live>{{ t('Live') }}</span>
            </span>
            <span class="nearby-lists__meta workflow-runs__line" data-run-line :data-status="item.status">{{ lineOf(item) }}</span>
          </span>
        </UiButton>
        <UiButton v-if="areaOf(item)" class="run-place-link" :style="{ '--area-color': swatch(areaOf(item).color) }" :title="t('Open {name}', { name: areaOf(item).name })" @click="areas.openArea(areaOf(item).id)">{{ areaOf(item).name }}</UiButton>
      </div>
    </template>
    <template #detail="{ item, close }"><RunDetail v-if="item" :run="item" @close="close" /></template>
    <template #empty>{{ t('No runs yet.') }}</template>
    <template #no-matches>{{ t('No matching runs') }}</template>
  </ContextListCard>
</template>
