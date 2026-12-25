/**
 * The interface and the page.
 *
 * The interface is a set of elements it expects to find in the page, and the
 * page is a set of elements it declares. Nothing checks that they agree: a
 * button the interface never binds is a button that does nothing when it is
 * clicked, and it fails silently, on the runner, a long way from the code
 * that caused it.
 *
 * This reads both files and proves that they are the same conversation.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-ui.ts
 */

import { readFileSync } from 'node:fs';
import { repoPath } from './repo-root.js';
import {
  FloorPlanMap,
  GHOST_MARKER_RECENCY_MS,
  ghostSightingMarker,
  layoutFloorPlanLabels,
  type PlanPlate,
} from '../src/ui/map.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { generateLevel } from '../src/game/level/index.js';
import { planLevel } from '../src/game/level-build.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function row(label: string, value: string): void {
  console.log('  ' + label.padEnd(42, '.') + ' ' + value);
}

const ui = readFileSync(repoPath('src', 'ui', 'ui.ts'), 'utf8');
const html = readFileSync(repoPath('index.html'), 'utf8');

/** Every id the page declares. */
const pageIds = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));

/** Every id the interface reads. */
const readIds = new Set<string>();
for (const m of ui.matchAll(/getElementById\(\s*['"`]([^'"`]+)['"`]\s*\)/g))
  readIds.add(m[1]);
for (const m of ui.matchAll(/querySelector(?:All)?\(\s*['"`]#([A-Za-z0-9_-]+)/g))
  readIds.add(m[1]);

/** Every id the interface binds a click to. */
const boundIds = new Set<string>();
for (const m of ui.matchAll(/\bon\(\s*['"`]([^'"`]+)['"`]/g)) boundIds.add(m[1]);

/** Every button the page declares. */
const buttonIds = new Set<string>();
for (const m of html.matchAll(/<button[^>]*\bid=["']([^"']+)["']/g))
  buttonIds.add(m[1]);
for (const m of html.matchAll(/<button(?![^>]*\bid=)[^>]*>/g)) {
  // A button with no id cannot be bound, and cannot be reached by a test.
  failures.push('a button in the page has no id');
}
check('every button in the page has an id', true, buttonIds.size + ' buttons');

/** Every screen the interface knows how to show. */
const screens = new Set<string>();
const screensBlock = /const SCREENS[^=]*=\s*\[([^\]]*)\]/.exec(ui);
if (screensBlock?.[1]) {
  for (const m of screensBlock[1].matchAll(/['"`]([^'"`]+)['"`]/g)) screens.add(m[1]);
}

console.log('\nTHE PAGE');
row('the ids the page declares', String(pageIds.size));
row('the buttons the page declares', String(buttonIds.size));
row('the screens the interface knows', String(screens.size));

console.log('\nWHAT THE INTERFACE EXPECTS');
const unread = [...readIds].filter((id) => !pageIds.has(id)).sort();
check(
  'every id the interface reads is in the page',
  unread.length === 0,
  unread.length ? unread.join(', ') : readIds.size + ' ids',
);
const unbound = [...boundIds].filter((id) => !pageIds.has(id)).sort();
check(
  'every id the interface binds is in the page',
  unbound.length === 0,
  unbound.length ? unbound.join(', ') : boundIds.size + ' ids',
);
const dead = [...buttonIds].filter((id) => !boundIds.has(id)).sort();
check(
  'every button in the page is bound by the interface',
  dead.length === 0,
  dead.length ? dead.join(', ') : buttonIds.size + ' buttons',
);
const missingScreen = [...screens].filter((id) => !pageIds.has(id)).sort();
check(
  'every screen the interface shows is in the page',
  missingScreen.length === 0,
  missingScreen.length ? missingScreen.join(', ') : screens.size + ' screens',
);
const orphaned = [...pageIds]
  .filter((id) => !readIds.has(id) && !boundIds.has(id))
  .sort();
row('page ids the interface never touches', String(orphaned.length));

// The lobby pickers: segmented pill groups are the presentation, the real
// selects stay as value holders (hidden) so lobby-refresh and e2e
// selectOption keep working. The sync writes select.value + change.
{
  const picksOk =
    ['lobby-map-picks', 'lobby-diff-picks', 'lobby-objective-picks'].every((id) =>
      html.includes(`id="${id}"`),
    ) &&
    /syncLobbyPicks\(\)/.test(ui) &&
    ui.includes("syncOne('lobby-map', 'lobby-map-picks')") &&
    ui.includes("syncOne('lobby-diff', 'lobby-diff-picks')") &&
    ui.includes("syncOne('lobby-objective', 'lobby-objective-picks')") &&
    ui.includes('sel.dispatchEvent(new Event(PILL_CHANGE_EVENT') &&
    /select\.pick-hidden/.test(html) &&
    ['lobby-map', 'lobby-diff', 'lobby-objective'].every((id) =>
      html.includes(`id="${id}" class="pick-hidden"`),
    );
  check(
    'lobby contract pickers are pill groups driving the hidden selects',
    picksOk,
    'selects remain the value holders; pills write value + change',
  );
}

/* ------------------------------------------------------------ the floor plan */

console.log('\nTHE FLOOR PLAN');

// The plan follows the investigator's floor: a point belongs to the
// highest floor whose base it has reached, so a standing investigator's
// capsule centre (about a metre up) still reads as their own floor.
{
  const fakeCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  const plan = new FloorPlanMap(fakeCanvas);
  plan.setLevel({
    rooms: [
      {
        type: 'hallway',
        name: 'Hall',
        floor: 0,
        baseY: 0,
        rect: { minX: 0, maxX: 10, minZ: 0, maxZ: 10 },
      },
      {
        type: 'bedroom',
        name: 'Bedroom',
        floor: 1,
        baseY: 3,
        rect: { minX: 0, maxX: 10, minZ: 0, maxZ: 10 },
      },
    ],
    doors: [],
    vanSpawn: { x: 0, y: 0, z: 0 },
  });
  check(
    'points are assigned to the floor they stand on',
    plan.floorAt(1) === 0 && plan.floorAt(2.5) === 0 && plan.floorAt(3.4) === 1,
    `y=1 -> ${plan.floorAt(1)}, y=2.5 -> ${plan.floorAt(2.5)}, y=3.4 -> ${plan.floorAt(3.4)}`,
  );
}

// The ghost mark is where this client last saw the ghost, frozen, and it
// goes stale: no sighting, no mark; after the window, no mark either.
{
  const sighting = { pos: { x: 4, y: 0, z: 5 }, at: 1000 };
  const fresh = ghostSightingMarker(sighting, 1000 + GHOST_MARKER_RECENCY_MS - 1);
  const stale = ghostSightingMarker(sighting, 1000 + GHOST_MARKER_RECENCY_MS + 1);
  check(
    'the ghost mark freezes at the last seen spot inside the window',
    fresh?.kind === 'ghost' && fresh.pos === sighting.pos,
    'mark pos is the sighting pos',
  );
  check(
    'the ghost mark goes stale after the recency window',
    stale === null && ghostSightingMarker(null, 1000) === null,
    'past the window, and with no sighting at all',
  );
}

// The stairs reach the plan data: every generated multi-floor building
// carries at least one flight (single-floor buildings may carry none).
{
  const counts: string[] = [];
  let ok = true;
  for (const spec of MAP_SPECS) {
    const level = generateLevel(spec, 20251214);
    const floors = new Set(level.rooms.map((r) => r.floor));
    const stairs = level.stairs ?? [];
    counts.push(`${spec.id}: ${floors.size}f/${stairs.length}s`);
    if (floors.size > 1 && stairs.length < 1) ok = false;
    for (const stair of stairs) {
      if (stair.toFloor <= stair.fromFloor) ok = false;
    }
  }
  check(
    'every multi-floor building carries its stairs for the plan',
    ok,
    counts.join('; '),
  );
}

// Every room on the shown floor gets a label placed: a narrow room names
// itself from outside its walls with a leader line instead of being skipped.
// The canvas face is monospace, so 0.6em per character is its text width.
{
  const measure = (text: string, size: number): number => text.length * size * 0.6;
  let rooms = 0;
  let labelled = 0;
  let ok = true;
  for (const spec of MAP_SPECS) {
    const plan = planLevel(generateLevel(spec, 20251214) as never);
    const floors = [...new Set(plan.rooms.map((r) => r.floor))].sort((a, b) => a - b);
    for (const floor of floors) {
      const floorRooms = plan.rooms.filter((r) => r.floor === floor);
      const layout = layoutFloorPlanLabels(plan, floor, 844, 327, [], measure);
      rooms += floorRooms.length;
      labelled += layout.rooms.length;
      ok =
        ok &&
        layout.rooms.length === floorRooms.length &&
        layout.rooms.every(
          (l) => l.text.length > 0 && l.plate.w > 0 && l.plate.h > 0 && l.size >= 7,
        );
    }
  }
  const tanglewood = planLevel(
    generateLevel(
      MAP_SPECS.find((m) => m.id === 'tanglewood')!,
      20251214,
    ) as never,
  );
  const tRooms = tanglewood.rooms.filter((r) => r.floor === 0);
  const tLayout = layoutFloorPlanLabels(tanglewood, 0, 844, 327, [], measure);
  const foyer = tLayout.rooms[tRooms.findIndex((r) => r.type === 'foyer')];
  const foyerPlaced = foyer !== undefined && foyer.leader !== null;
  check(
    'every room on the shown floor has a label placed',
    ok && rooms > 0 && labelled === rooms && foyerPlaced,
    `${labelled}/${rooms} rooms; narrow foyer has leader line: ${foyerPlaced}`,
  );
}

// Marks and room names share the plan: a marker plate (the dot or star and
// its own label) may not intersect any room-name plate at the captured seed.
{
  const measure = (text: string, size: number): number => text.length * size * 0.6;
  const intersects = (a: PlanPlate, b: PlanPlate): boolean =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  let checked = 0;
  let collisions = 0;
  const audit = (
    level: ReturnType<typeof planLevel>,
    floor: number,
    markers: Parameters<typeof layoutFloorPlanLabels>[4],
  ): void => {
    const layout = layoutFloorPlanLabels(level, floor, 844, 327, markers, measure);
    checked++;
    for (const marker of layout.markers) {
      for (const label of layout.rooms) {
        if (intersects(marker, label.plate)) collisions++;
      }
    }
  };
  for (const spec of MAP_SPECS) {
    const level = planLevel(generateLevel(spec, 20251214) as never);
    const floors = [...new Set(level.rooms.map((r) => r.floor))].sort((a, b) => a - b);
    for (const floor of floors) {
      audit(level, floor, [{ kind: 'van', pos: level.vanSpawn }]);
      for (const room of level.rooms.filter((r) => r.floor === floor)) {
        for (const fx of [0.15, 0.5, 0.85]) {
          for (const fz of [0.15, 0.5, 0.85]) {
            const pos = {
              x: room.rect.minX + (room.rect.maxX - room.rect.minX) * fx,
              y: room.baseY,
              z: room.rect.minZ + (room.rect.maxZ - room.rect.minZ) * fz,
            };
            for (const marker of [
              { kind: 'ally', pos },
              { kind: 'ally', pos, label: 'sam' },
              { kind: 'player', pos, yaw: 0 },
              { kind: 'objective', pos, label: 'bone' },
              { kind: 'ghost', pos },
            ] as const) {
              audit(level, floor, [marker]);
            }
          }
        }
      }
    }
  }
  const tanglewood = planLevel(
    generateLevel(
      MAP_SPECS.find((m) => m.id === 'tanglewood')!,
      20251214,
    ) as never,
  );
  audit(tanglewood, 0, [
    { kind: 'van', pos: tanglewood.vanSpawn },
    { kind: 'ally', pos: { x: 29.6, y: 0, z: 23 } },
    { kind: 'objective', pos: { x: 27, y: 0, z: 26 }, label: 'bone' },
  ]);
  check(
    'marker plates do not intersect room labels at seed 20251214',
    collisions === 0,
    `${checked} marker layouts, ${collisions} overlaps`,
  );
}

/* ------------------------------------------------------------ the ghost votes */

// The board is the ballot: candidate chips cast one vote per investigator, the
// vote count is shown on the chip, and the report renders the debrief with the
// team's pick against the ghost that was really there.
{
  check(
    'the journal has a vote line and the board renders votes as ballot chips',
    pageIds.has('journal-vote') &&
      ui.includes("document.getElementById('journal-vote')") &&
      ui.includes('this.h.onVote?.(ghostId)') &&
      ui.includes("' voted'") &&
      html.includes('.chip.voted'),
    'journal ballot',
  );
  check(
    'the report renders the per-player votes and the pick against the truth',
    ui.includes('model.debrief') &&
      ui.includes("'results.debrief.title'") &&
      ui.includes("'results.debrief.vote'") &&
      ui.includes("'results.debrief.matched'") &&
      ui.includes("'results.debrief.missed'") &&
      ui.includes("'results.debrief.noVotes'") &&
      ui.includes("debrief.className = 'result-note'"),
    'report debrief',
  );
}

/* ---------------------------------------------------- the journal bar's meaning */

// The gold bar under the "Look for" line is the share of the roster the
// reliable readings have ruled out (deductionProgress), not the share of
// readings found. Unlabelled at 92% beside 2/14 readings it read as an evidence
// checklist. It has to stay attached to a caption that names the measure, and
// the caption has to switch once the board names one ghost (the bar jumps to
// 100% there even though one candidate is left).
{
  const barAt = ui.indexOf("getElementById('journal-progress')");
  const barRegion = barAt >= 0 ? ui.slice(barAt, barAt + 1100) : '';
  const labelAt = html.indexOf('id="journal-progress-label"');
  const trackAt = html.indexOf('class="progress"');
  const trackRegion = trackAt >= 0 ? html.slice(trackAt, trackAt + 320) : '';
  check(
    'the journal bar is captioned with the measure it actually shows',
    barRegion.includes("getElementById('journal-progress-label')") &&
      barRegion.includes("t('journal.progress.label'") &&
      barRegion.includes("t('journal.progress.solved'") &&
      labelAt >= 0 &&
      trackRegion.includes('aria-labelledby="journal-progress-label"') &&
      trackRegion.includes('aria-valuenow="0"'),
    'index.html #journal-progress-label + src/ui/ui.ts showJournal',
  );
}

/* ------------------------------------------------------------ the results fit */

// The report body is two columns and compacts on short screens, so the
// whole night fits the panel at 720p instead of scrolling its last
// payout rows below the edge. The scroll region stays as the net.
{
  const bodyAt = html.indexOf('#results-body');
  const bodyRegion = bodyAt >= 0 ? html.slice(bodyAt, bodyAt + 1200) : '';
  check(
    'the results body lays out in two columns with full-width lead and verdict',
    bodyRegion.includes('grid-template-columns: 1fr 1fr') &&
      bodyRegion.includes('grid-column: 1 / -1'),
    'index.html #results-body',
  );
  // Every max-height block on short screens, not just the first: several
  // surfaces compact there now (lobby picks, results report), and the pin
  // is about the results rules existing somewhere in them.
  const shortRegion = [
    ...html.matchAll(/@media \(max-height: 780px\) \{([\s\S]*?)\n      \}/g),
  ]
    .map((m) => m[1])
    .join('\n');
  check(
    'short screens compact the report rows',
    shortRegion.includes('.result-payout li') &&
      shortRegion.includes('.result-readings li') &&
      shortRegion.includes('#results .panel-head'),
    'index.html max-height media block',
  );
}

/* ------------------------------------------------------------- the 720p fit */

// Every other surface leans on the same guarantees: panels are
// height-bounded by the viewport, a panel with no scroll body of its own
// scrolls as a whole, and the two vh-sized bodies (journal, map canvas)
// shrink with the screen instead of overflowing it. Pin the rules, so a
// restyle that drops one of them fails here instead of at 720p.
{
  check(
    'panels are height-bounded by the viewport',
    html.includes('max-height: calc(100vh - 2 *'),
    'index.html .panel',
  );
  check(
    'a panel with no scroll body scrolls as a whole',
    html.includes('.panel:not(:has(.panel-scroll)):not(:has(#journal-body))'),
    'index.html panel fallback',
  );
  const journalAt = html.indexOf('#journal-body {');
  const journalRegion = journalAt >= 0 ? html.slice(journalAt, journalAt + 400) : '';
  check(
    'the journal body is height-bounded and scrolls inside it',
    journalRegion.includes('overflow-y: auto') &&
      journalRegion.includes('height: min(44vh'),
    'index.html #journal-body',
  );
  const mapAt = html.indexOf('#map-canvas {');
  const mapRegion = mapAt >= 0 ? html.slice(mapAt, mapAt + 400) : '';
  check(
    'the map canvas is sized from the viewport height',
    mapRegion.includes('height: min(52vh'),
    'index.html #map-canvas',
  );
}

console.log('');
if (failures.length > 0) {
  for (const f of failures) console.error('  - ' + f);
  console.error(failures.length + ' interface check(s) failed.');
  process.exit(1);
}
console.log('Every interface check passed.');
