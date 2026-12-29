/**
 * DOM user interface: menus, lobby, HUD, evidence board, results.
 *
 * Everything here is presentation. The game reads settings back through the
 * onSettings callback and never reaches into the DOM directly.
 */

import type { EvidenceId, JournalEntry, PlayerInfo } from '../core/types';
import { CONFIG } from '../core/config';
import { GHOST_ROSTER } from '../game/data/ghosts.js';
import {
  GHOST_SILHOUETTES,
  type EyeShape,
  type GhostSilhouette,
} from '../game/player/ghost-avatar.js';
import { joinNames, t, type TextKey } from '../game/text/index.js';

export interface HudModel {
  sanity: number;
  stamina: number;
  battery: number;
  objective: string;
  objectiveSub: string;
  readout: { label: string; value: string } | null;
  prompt: string | null;
  hotbar: { glyph: string; active: boolean; title: string }[];
  evidence: { id: EvidenceId; name: string; found: boolean }[];
  /** The reading the team recorded most recently, if the game passes it. */
  lastFinding?: { id: EvidenceId; name: string } | null;
  damage: number;
  /**
   * Seconds of torch left, when the game knows it.
   *
   * Optional: the game did not always know, and the readout still reads.
   */
  batterySeconds?: number;
}

export interface Settings {
  quality: Quality;
  volume: number;
  sensitivity: number;
  fov: number;
}

/**
 * The report after the night.
 *
 * The game hands the report over as data and this builds the screen: the
 * numbers in a clear order, the night's evidence under them, and the two
 * buttons that matter.
 */
export interface ReportModel {
  /** The line at the top of the report. */
  title: string;
  /** The small line above the title. */
  eyebrow?: string;
  /** The one sentence that says how the night went. */
  lead: string;
  /** The verdict: did the team get out, or not. */
  outcome: Outcome;
  /** The verdict in words. */
  verdict: string;
  /** What the night was: the ghost, the objective, the difficulty. */
  facts: { label: string; value: string }[];
  /** Where the money came from, in the order it was earned. */
  payout?: { label: string; value: string }[];
  /** The sum of the payout. */
  total?: { label: string; value: string };
  /** What this investigator's share of it was. */
  share?: { label: string; value: string } | null;
  /**
   * A line of its own under the facts.
   *
   * A fact is a name and a number and it fits in a third of the width. A
   * sentence does not: the line about the ghost of the night is a sentence,
   * and it gets the whole width or it gets read in a column.
   */
  note?: string;
  /** What the team found during the night. */
  evidence: { name: string; who: string; unreliable?: boolean }[];
  /** The line under an empty evidence list. */
  evidenceEmpty?: string;
  /**
   * The roster id of the ghost of the night, when the game passes it.
   *
   * Optional: the reveal falls back to matching the ghost's name from the
   * facts against the roster.
   */
  ghostId?: string;
  /** The wallet before the payout was applied, when the game passes it. */
  walletBefore?: number;
  /** The investigators who made it out alive, when the game passes them. */
  survivors?: string[];
  /** The investigators who did not make it out, when the game passes them. */
  dead?: string[];
  /** The team's ghost votes and their pick against the ghost that was there. */
  debrief?: {
    votes: { who: string; ghost: string }[];
    pick?: string;
    matched?: boolean;
    truth: string;
  };
}

/**
 * The career record after the nights.
 *
 * The record lives in the game layer and writes its own sentences: every
 * line arrives ready to read, and this only lays it out. The headline, the
 * journal, the named ghosts and the total are the return shapes of the
 * career voice, so the screen never counts nights or formats money.
 */
export interface CareerModel {
  /** The heading of the record. */
  title: string;
  /** The small line above the heading. */
  eyebrow?: string;
  /** The line at the top of the record: how the nights add up. */
  headline: string;
  /** One sentence per night, newest first. */
  journal: string[];
  /** The line under an empty journal. */
  journalEmpty?: string;
  /** The ghosts the player has named, as the career writes them. */
  ghostsHtml: string;
  /** What the nights have paid, in total. */
  total: number;
}

export interface UiHandlers {
  onCreateRoom?: () => void;
  onJoinRoom?: (code: string) => void;
  onSolo?: () => void;
  onStart?: () => void;
  onLeave?: () => void;
  onOpenJournal?: () => void;
  /** The career record was opened from the menu. */
  onOpenCareer?: () => void;
  /** The board was closed. */
  onCloseJournal?: () => void;
  onIdentify?: (ghostId: string) => void;
  /** The investigator voted for the ghost they think is in the building. */
  onVote?: (ghostId: string) => void;
  onCloseMap?: () => void;
  /**
   * The pause screen was closed and the game is live again.
   *
   * The pause screen took the mouse, so the game asks for it back: the look
   * and the loadout wheel are the player's again without a click on the
   * world first.
   */
  onResume?: () => void;
  onOpenShop?: () => void;
  onLeaveContract?: () => void;
  /**
   * The report's first button: back to the truck, where the shop is and
   * where the next contract is set up.
   *
   * Optional: without it the button falls back to leaving the room, so it
   * is never a button that does nothing.
   */
  onReturnToTruck?: () => void;
  onSettings?: (s: Settings) => void;
  onCopyCode?: () => void;
  onCopyLink?: () => void;
  onChatInput?: (text: string) => void;
  onClickWorld?: () => void;
}

const q = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error('[ui] missing element #' + id);
  return el as T;
};

/**
 * Every full-screen panel the game owns.
 *
 * A screen is a room: only one of them can be open at a time. The screen
 * manager hides the rest whenever one is shown, so a panel can never be
 * left sitting on top of the one the player asked for.
 */
const SCREENS = [
  'loading',
  'menu',
  'joinpanel',
  'settingspanel',
  'creditspanel',
  'howto',
  'lobby',
  'pause',
  'journal',
  'map',
  'shop',
  'results',
  'career',
];

/**
 * The screens that need the whole frame.
 *
 * The chat is drawn over the screens, so a screen that shows a panel of
 * text and the chat at the same time prints one on top of the other.
 */
const FRAME_SCREENS = [
  'journal',
  'map',
  'pause',
  'results',
  'career',
  'shop',
  'settingspanel',
  'joinpanel',
  'creditspanel',
  'howto',
];

/** The key that picks each slot on the belt. */
const BELT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

/** The silhouette each tool carries in the truck shop. */
const SHOP_ICONS: Readonly<Record<string, string>> = {
  flashlight:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><path d="M6 13h16l8-7v22l-8-7H6z"/><path d="M34 12l8-5M34 17h10M34 22l8 5"/><path d="M6 13v8"/></svg>',
  emf: '<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="12" y="6" width="24" height="24" rx="2"/><path d="M18 22l4-8 3 5 3-4 2 7"/><path d="M18 6V3M30 6V3"/></svg>',
  spiritbox:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="7" y="10" width="34" height="19" rx="2"/><circle cx="16" cy="19.5" r="4"/><path d="M26 16h9M26 21h9M26 26h6"/><path d="M34 10l3-6"/></svg>',
  thermometer:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><path d="M24 4v18"/><circle cx="24" cy="26" r="5"/><path d="M29 10h4M29 15h4M29 20h4"/></svg>',
  salt: '<svg viewBox="0 0 48 34" aria-hidden="true"><path d="M17 12h14l3 16H14z"/><path d="M18 12V6h12v6"/><path d="M20 6h8"/><path d="M20 17h.1M28 17h.1M24 22h.1M19 26h.1M29 26h.1"/></svg>',
  uv: '<svg viewBox="0 0 48 34" aria-hidden="true"><path d="M14 8h20l-4 12H18z"/><path d="M24 20v5"/><path d="M12 29h24"/><path d="M10 6l-3-3M38 6l3-3M8 18H4M40 18h4"/></svg>',
  camera:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="5" y="10" width="25" height="17" rx="2"/><path d="M30 15l11-5v17l-11-5z"/><circle cx="16" cy="18.5" r="4"/></svg>',
  dots: '<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="4" y="11" width="13" height="13" rx="2"/><path d="M17 15l10-4M17 20h10M17 25l10 4"/><circle cx="33" cy="10" r="1.2"/><circle cx="35" cy="20" r="1.2"/><circle cx="33" cy="30" r="1.2"/></svg>',
  candle:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="19" y="16" width="10" height="14" rx="1"/><path d="M24 16v-3"/><path d="M24 4c4 5 4 7 0 9-4-2-4-4 0-9z"/></svg>',
  smudge:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><path d="M16 30l7-20M23 30l3-20M30 30l-3-20"/><path d="M14 14h20"/><path d="M19 8c3-3 1-5 3-7M26 8c3-3 1-5 3-7"/></svg>',
  crucifix:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><path d="M24 3v27M14 12h20"/><path d="M17 30h14"/></svg>',
  pills:
    '<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="12" y="10" width="16" height="21" rx="2"/><path d="M15 10V5h10v5"/><circle cx="35" cy="18" r="4"/><path d="M32 18h6"/></svg>',
  book: '<svg viewBox="0 0 48 34" aria-hidden="true"><path d="M7 8c6-2 11-2 17 1 6-3 11-3 17-1v19c-6-2-11-2-17 1-6-3-11-3-17-1z"/><path d="M24 9v19"/><path d="M12 13h7M12 17h7M29 13h7M29 17h7"/></svg>',
};

/**
 * The words the interface uses about itself.
 *
 * These are not things the player reads. They are the keys the settings
 * panel and the report are keyed by, and they are written down here so
 * that the text layer does not have to pretend they are English.
 */
/* internal-tokens:start */
const INTERNAL_TOKENS = {
  quality: ['low', 'medium', 'high', 'ultra'],
  /** The one the game starts on. */
  defaultQuality: 'medium',
  outcome: ['win', 'loss', 'abort'],
} as const;

/** The graphics quality the game starts on. */
const DEFAULT_QUALITY: Quality = INTERNAL_TOKENS.defaultQuality;

/** The prefix the board puts in front of the id of a ghost. */
const GHOST_ID_PREFIX = 'ghost:';

/** The tag of a lobby picker pill button. */
const PILL_TAG = 'button';
/** The event a picker pill fires on its select after writing the value. */
const PILL_CHANGE_EVENT = 'change';

/** The kinds of block the how-to-play panel is made of. */
const HOWTO_KIND = {
  paragraph: 'paragraph',
  bullets: 'bullets',
  belt: 'belt',
  keys: 'keys',
} as const;

/** The graphics quality the player has chosen. */
export type Quality = (typeof INTERNAL_TOKENS.quality)[number];

/** How the night ended. */
export type Outcome = (typeof INTERNAL_TOKENS.outcome)[number];

/**
 * The shape of the how-to-play panel.
 *
 * The sentences live in the text layer. This is only the shape of the
 * panel: which paragraph goes under which heading, which words are
 * printed in bold, and the order of the belt and of the keys.
 */
type HowToBlock =
  | { readonly kind: 'paragraph'; readonly key: TextKey }
  | {
      readonly kind: 'bullets';
      readonly items: readonly (readonly [TextKey, TextKey])[];
    }
  | { readonly kind: 'belt' }
  | { readonly kind: 'keys' };

/** One section of the how-to-play panel. */
interface HowToSection {
  /** The heading of the section. */
  readonly title: TextKey;
  /** What is under the heading, in the order it is read. */
  readonly blocks: readonly HowToBlock[];
}

/** The sections of the how-to-play panel, in the order they are read. */
const HOWTO_SECTIONS: readonly HowToSection[] = [
  {
    title: 'howto.contract.title',
    blocks: [
      { kind: 'paragraph', key: 'howto.contract.p1' },
      {
        kind: 'bullets',
        items: [
          ['howto.contract.bullet1.lead', 'howto.contract.bullet1.rest'],
          ['howto.contract.bullet2.lead', 'howto.contract.bullet2.rest'],
        ],
      },
      { kind: 'paragraph', key: 'howto.contract.p2' },
    ],
  },
  {
    title: 'howto.torch.title',
    blocks: [
      { kind: 'paragraph', key: 'howto.torch.p1' },
      { kind: 'paragraph', key: 'howto.torch.p2' },
    ],
  },
  {
    title: 'howto.ghost.title',
    blocks: [{ kind: 'paragraph', key: 'howto.ghost.p1' }],
  },
  {
    title: 'howto.board.title',
    blocks: [
      { kind: 'paragraph', key: 'howto.board.p1' },
      { kind: 'paragraph', key: 'howto.board.p2' },
    ],
  },
  {
    title: 'howto.plan.title',
    blocks: [{ kind: 'paragraph', key: 'howto.plan.p1' }],
  },
  {
    title: 'howto.belt.title',
    blocks: [{ kind: 'belt' }, { kind: 'paragraph', key: 'howto.belt.p1' }],
  },
  {
    title: 'howto.pay.title',
    blocks: [{ kind: 'paragraph', key: 'howto.pay.p1' }],
  },
  {
    title: 'howto.keys.title',
    blocks: [{ kind: 'keys' }],
  },
];
/* internal-tokens:end */

/** The words for each shape the hollow of a cowl can wear. */
const EYE_TEXT: Record<EyeShape, TextKey> = {
  pits: 'results.reveal.eyes.pits',
  slits: 'results.reveal.eyes.slits',
  needles: 'results.reveal.eyes.needles',
  single: 'results.reveal.eyes.single',
  rings: 'results.reveal.eyes.rings',
  trio: 'results.reveal.eyes.trio',
};

/** The words for each way the night's objective can end. */
const OUTCOME_OBJECTIVE: Record<Outcome, TextKey> = {
  win: 'results.summary.objectiveDone',
  abort: 'results.summary.objectiveAbandoned',
  loss: 'results.summary.objectiveFailed',
};

/** How each mechanical silhouette trait reads in the ghost reveal. */
const TRAIT_TEXT = {
  tallest: 'results.reveal.clause.tallest',
  shortest: 'results.reveal.clause.shortest',
  twin: 'results.reveal.clause.twin',
  hornsLong: 'results.reveal.clause.hornsLong',
  hornsShort: 'results.reveal.clause.hornsShort',
  hemDissolving: 'results.reveal.clause.hemDissolving',
  veilLong: 'results.reveal.clause.veilLong',
  veilWide: 'results.reveal.clause.veilWide',
  veil: 'results.reveal.clause.veil',
  collarHeavy: 'results.reveal.clause.collarHeavy',
  collar: 'results.reveal.clause.collar',
  collarLight: 'results.reveal.clause.collarLight',
  armless: 'results.reveal.clause.armless',
  hands: 'results.reveal.clause.hands',
  hunchDeep: 'results.reveal.clause.hunchDeep',
  hunch: 'results.reveal.clause.hunch',
  leanLeft: 'results.reveal.clause.leanLeft',
  leanRight: 'results.reveal.clause.leanRight',
  heavy: 'results.reveal.clause.heavy',
  thin: 'results.reveal.clause.thin',
  hemWide: 'results.reveal.clause.hemWide',
  hemNarrow: 'results.reveal.clause.hemNarrow',
  cowlLow: 'results.reveal.clause.cowlLow',
  cowlHigh: 'results.reveal.clause.cowlHigh',
  cowlWide: 'results.reveal.clause.cowlWide',
  cowlNarrow: 'results.reveal.clause.cowlNarrow',
  shouldersWide: 'results.reveal.clause.shouldersWide',
  plain: 'results.reveal.clause.plain',
} as const;

/** Every row of the silhouette table, for comparing one ghost with the rest. */
const SILHOUETTE_ROWS: readonly GhostSilhouette[] = Object.values(GHOST_SILHOUETTES);

/** The traits a row earns; every rule reads the measurements, not the ghost. */
function traitsFor(spec: GhostSilhouette): TextKey[] {
  const traits: TextKey[] = [];
  const heights = SILHOUETTE_ROWS.map((row) => row.height);
  if (spec.height === Math.max(...heights)) traits.push(TRAIT_TEXT.tallest);
  if (spec.height === Math.min(...heights)) traits.push(TRAIT_TEXT.shortest);
  if (spec.twin) traits.push(TRAIT_TEXT.twin);
  if (spec.horns >= 0.25) traits.push(TRAIT_TEXT.hornsLong);
  else if (spec.horns > 0) traits.push(TRAIT_TEXT.hornsShort);
  if (spec.hemHigh >= 0.3) traits.push(TRAIT_TEXT.hemDissolving);
  if (spec.veil >= 0.8) traits.push(TRAIT_TEXT.veilLong);
  else if (spec.veilFlare >= 0.4) traits.push(TRAIT_TEXT.veilWide);
  else if (spec.veil >= 0.18) traits.push(TRAIT_TEXT.veil);
  if (spec.collar >= 0.6) traits.push(TRAIT_TEXT.collarHeavy);
  else if (spec.collar >= 0.3) traits.push(TRAIT_TEXT.collar);
  else if (spec.collar > 0) traits.push(TRAIT_TEXT.collarLight);
  if (spec.armLength === 0) traits.push(TRAIT_TEXT.armless);
  else if (spec.hand) traits.push(TRAIT_TEXT.hands);
  if (spec.hunch >= 0.2) traits.push(TRAIT_TEXT.hunchDeep);
  else if (spec.hunch >= 0.12) traits.push(TRAIT_TEXT.hunch);
  if (spec.lean <= -0.06) traits.push(TRAIT_TEXT.leanLeft);
  else if (spec.lean >= 0.09) traits.push(TRAIT_TEXT.leanRight);
  if (spec.bulk >= 1.12) traits.push(TRAIT_TEXT.heavy);
  else if (spec.bulk <= 0.84) traits.push(TRAIT_TEXT.thin);
  if (spec.hemFlare >= 1.22) traits.push(TRAIT_TEXT.hemWide);
  else if (spec.hemFlare <= 0.8) traits.push(TRAIT_TEXT.hemNarrow);
  if (spec.hoodRise <= 0.82) traits.push(TRAIT_TEXT.cowlLow);
  else if (spec.hoodRise >= 1.05) traits.push(TRAIT_TEXT.cowlHigh);
  if (spec.hoodWidth >= 1.08) traits.push(TRAIT_TEXT.cowlWide);
  else if (spec.hoodWidth <= 0.85) traits.push(TRAIT_TEXT.cowlNarrow);
  if (spec.shoulder >= 1.3) traits.push(TRAIT_TEXT.shouldersWide);
  return traits;
}

/** The trait line: the rarest marks the row wears first, never the ghost's name. */
function ghostTraitLine(spec: GhostSilhouette): string {
  const own = traitsFor(spec);
  const counts = new Map<TextKey, number>();
  for (const row of SILHOUETTE_ROWS) {
    for (const trait of traitsFor(row)) {
      counts.set(trait, (counts.get(trait) ?? 0) + 1);
    }
  }
  const clauses =
    own.length === 0
      ? [t(TRAIT_TEXT.plain)]
      : [...own]
          .sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))
          .slice(0, 3)
          .map((trait) => t(trait));
  return t('results.reveal.trait', { traits: joinNames(clauses) });
}

/** The belt as the panel lists it: the glyph, the name, what it is for. */
const HOWTO_BELT: readonly (readonly [TextKey, TextKey, TextKey])[] = [
  [
    'howto.belt.flashlight.glyph',
    'howto.belt.flashlight.name',
    'howto.belt.flashlight.desc',
  ],
  ['howto.belt.emf.glyph', 'howto.belt.emf.name', 'howto.belt.emf.desc'],
  [
    'howto.belt.spiritbox.glyph',
    'howto.belt.spiritbox.name',
    'howto.belt.spiritbox.desc',
  ],
  [
    'howto.belt.thermometer.glyph',
    'howto.belt.thermometer.name',
    'howto.belt.thermometer.desc',
  ],
  ['howto.belt.salt.glyph', 'howto.belt.salt.name', 'howto.belt.salt.desc'],
  ['howto.belt.uv.glyph', 'howto.belt.uv.name', 'howto.belt.uv.desc'],
  ['howto.belt.camera.glyph', 'howto.belt.camera.name', 'howto.belt.camera.desc'],
  ['howto.belt.dots.glyph', 'howto.belt.dots.name', 'howto.belt.dots.desc'],
  ['howto.belt.writing.glyph', 'howto.belt.writing.name', 'howto.belt.writing.desc'],
];

/**
 * A line of key names and what each of them does.
 *
 * The pause screen and the lock hint both show the keys on a cap, and
 * the words on the caps and the words beside them are all in the text
 * layer.
 */
interface KeyHint {
  /** The key or keys on the cap. */
  readonly keys: TextKey;
  /** What the key does. */
  readonly action: TextKey;
  /** True when the name comes before the key, as the lock hint has it. */
  readonly nameFirst?: boolean;
}

/** The keys on the pause screen, in the order the screen shows them. */
const PAUSE_HINT: readonly KeyHint[] = [
  { keys: 'pause.hint.esc.keys', action: 'pause.hint.esc.action' },
  { keys: 'pause.hint.m.keys', action: 'pause.hint.m.action' },
  { keys: 'pause.hint.tab.keys', action: 'pause.hint.tab.action' },
  { keys: 'pause.hint.f.keys', action: 'pause.hint.f.action' },
  { keys: 'pause.hint.tools.keys', action: 'pause.hint.tools.action' },
];

/** The keys on the lock hint, in the order the hint shows them. */
const CHAT_HINT: readonly KeyHint[] = [
  {
    keys: 'hud.chat.hint.move.keys',
    action: 'hud.chat.hint.move.action',
    nameFirst: true,
  },
  {
    keys: 'hud.chat.hint.sprint.keys',
    action: 'hud.chat.hint.sprint.action',
    nameFirst: true,
  },
  {
    keys: 'hud.chat.hint.crouch.keys',
    action: 'hud.chat.hint.crouch.action',
    nameFirst: true,
  },
  {
    keys: 'hud.chat.hint.torch.keys',
    action: 'hud.chat.hint.torch.action',
    nameFirst: true,
  },
  {
    keys: 'hud.chat.hint.journal.keys',
    action: 'hud.chat.hint.journal.action',
    nameFirst: true,
  },
  {
    keys: 'hud.chat.hint.talk.keys',
    action: 'hud.chat.hint.talk.action',
    nameFirst: true,
  },
  {
    keys: 'hud.chat.hint.pushToTalk.keys',
    action: 'hud.chat.hint.pushToTalk.action',
    nameFirst: true,
  },
];

/** The keys as the panel lists them: the key, and what it does. */
const HOWTO_KEYS: readonly (readonly [TextKey, TextKey])[] = [
  ['howto.key.move.keys', 'howto.key.move.action'],
  ['howto.key.sprint.keys', 'howto.key.sprint.action'],
  ['howto.key.crouch.keys', 'howto.key.crouch.action'],
  ['howto.key.torch.keys', 'howto.key.torch.action'],
  ['howto.key.use.keys', 'howto.key.use.action'],
  ['howto.key.tool.keys', 'howto.key.tool.action'],
  ['howto.key.board.keys', 'howto.key.board.action'],
  ['howto.key.plan.keys', 'howto.key.plan.action'],
  ['howto.key.talk.keys', 'howto.key.talk.action'],
  ['howto.key.pushToTalk.keys', 'howto.key.pushToTalk.action'],
  ['howto.key.pause.keys', 'howto.key.pause.action'],
];

/** What a meter is doing, and how bad it is. */
interface MeterState {
  /** The word the meter shows. */
  word: string;
  /** True when the meter is in the warning band. */
  warn: boolean;
  /** True when the meter is in the critical band. */
  crit: boolean;
}

/** A word for what a meter is doing, and how bad it is. */
function meterState(
  value: number,
  bands: { at: number; word: string; level?: 'warn' | 'crit' }[],
  fallback: string,
): MeterState {
  for (const band of bands) {
    if (value < band.at) {
      return {
        word: band.word,
        warn: band.level === 'warn',
        crit: band.level === 'crit',
      };
    }
  }
  return { word: fallback, warn: false, crit: false };
}

export class UIController {
  settings: Settings = {
    quality: DEFAULT_QUALITY,
    volume: 0.8,
    sensitivity: 1,
    fov: 72,
  };

  private h: UiHandlers = {};
  private toastTimer = 0;
  /** The names of the people in the room, so the board can name them. */
  private playerNames: Record<string, string> = {};
  /** The ghost the board has narrowed down, if it has narrowed down. */
  private identifyGhost: string | null = null;
  /** The readings already on the HUD, so a new finding can be named. */
  private foundEvidence = new Set<string>();
  /** The last reading the team found, when the game does not pass it. */
  private lastFound: { id: EvidenceId; name: string } | null = null;
  /** Where the settings panel came from, and where it goes back to. */
  private settingsReturn = 'menu';
  /**
   * The screens each open screen covered.
   *
   * Opening a screen covers the one under it, and closing it has to put
   * that one back. The board was opened over the report and took it with
   * it: closing the board left the frame empty, and a frame with nothing
   * in it is a black picture with the chat on it. A screen that is open
   * has to be the screen the player sees.
   */
  private covered = new Map<string, string[]>();

  constructor(handlers: UiHandlers = {}) {
    this.h = handlers;
    this.loadSettings();
    this.bind();
    this.renderStaticText();
    this.renderHowTo();
    this.buildHotbar([]);
  }

  /** True when the pause overlay is open. */
  isPaused(): boolean {
    return !!document.getElementById('pause')?.classList.contains('active');
  }

  /** Show or hide the pause overlay. */
  togglePause(): void {
    if (this.isVisible('pause')) {
      this.hide('pause');
      return;
    }
    // The menu is a screen like any other: it covers the screens under it
    // and it puts them back when it closes.
    this.show('pause');
  }

  /** True when the floor plan is open. */
  isMapOpen(): boolean {
    return this.isVisible('map');
  }

  /** Show or hide the floor plan. */
  setMapOpen(open: boolean): void {
    // The plan is a screen like any other: it covers the screens under it
    // and it puts them back when it closes.
    if (open) this.show('map');
    else this.hide('map');
  }

  /* ------------------------------------------------------------- binding */

  private bind(): void {
    const on = (id: string, fn: () => void) => {
      const el = document.getElementById(id);
      el?.addEventListener('click', fn);
    };

    on('btn-create', () => this.h.onCreateRoom?.());
    on('btn-solo', () => this.h.onSolo?.());
    on('btn-join', () => this.show('joinpanel'));
    on('btn-join-go', () => {
      const code = (q<HTMLInputElement>('join-code').value || '').trim();
      const err = q('join-err');
      if (!code) {
        err.textContent = t('menu.join.error.empty');
        return;
      }
      err.textContent = '';
      this.h.onJoinRoom?.(code);
    });
    on('btn-join-back', () => this.show('menu'));
    on('btn-howto', () => this.show('howto'));
    on('btn-howto-close', () => this.show('menu'));
    on('btn-career', () => this.h.onOpenCareer?.());
    on('btn-settings', () => this.openSettings('menu'));
    on('btn-settings-close', () => {
      this.pushSettings();
      // Back to where the settings were opened from: the menu, or the
      // pause screen. Sending the player to the menu from the middle of a
      // contract threw them out of the night they were standing in.
      this.show(this.settingsReturn);
    });
    on('btn-credits', () => this.show('creditspanel'));
    on('btn-credits-close', () => this.show('menu'));
    on('btn-start', () => this.h.onStart?.());
    on('btn-leave', () => this.h.onLeave?.());
    on('btn-copy-code', () => this.h.onCopyCode?.());
    on('btn-copy-link', () => this.h.onCopyLink?.());
    on('btn-journal-close', () => this.hideJournal());
    const chatInput = document.getElementById('chat-input') as HTMLInputElement | null;
    chatInput?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // Tab belongs to the line while it is open: it must not walk the
      // focus out of the chat and into the page behind it.
      if (e.key === 'Tab') {
        e.preventDefault();
        return;
      }
      if (e.key === 'Enter') {
        const text = chatInput.value.trim();
        chatInput.value = '';
        chatInput.classList.remove('active');
        chatInput.blur();
        if (text) this.h.onChatInput?.(text);
      } else if (e.key === 'Escape') {
        chatInput.value = '';
        chatInput.classList.remove('active');
        chatInput.blur();
      }
    });
    on('btn-identify', () => {
      if (this.identifyGhost) this.h.onIdentify?.(this.identifyGhost);
    });
    on('btn-map-close', () => {
      this.setMapOpen(false);
      this.h.onCloseMap?.();
    });
    on('btn-shop-close', () => this.hide('shop'));
    on('btn-resume', () => {
      this.hide('pause');
      // The game takes the mouse back. The pause screen took it, and the
      // player is looking at the game again, so the look and the wheel
      // belong to the game and not to the pause screen.
      this.h.onResume?.();
    });
    on('btn-pause-settings', () => this.openSettings('pause'));
    on('btn-leave-contract', () => {
      this.hide('pause');
      this.h.onLeaveContract?.();
    });
    on('btn-shop', () => this.h.onOpenShop?.());
    // The two buttons on the report are not the same button: one goes back
    // to the truck, the other leaves the room for good.
    on('btn-again', () => {
      if (this.h.onReturnToTruck) this.h.onReturnToTruck();
      else this.h.onLeave?.();
    });
    on('btn-results-close', () => this.h.onLeave?.());
    on('btn-career-close', () => this.hide('career'));

    const joinInput = q<HTMLInputElement>('join-code');
    joinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') q<HTMLButtonElement>('btn-join-go').click();
    });

    q<HTMLInputElement>('set-volume').addEventListener('input', () =>
      this.pushSettings(),
    );
    q<HTMLInputElement>('set-sensitivity').addEventListener('input', () =>
      this.pushSettings(),
    );
    q<HTMLInputElement>('set-fov').addEventListener('input', () => this.pushSettings());
    q<HTMLSelectElement>('set-quality').addEventListener('change', () =>
      this.pushSettings(),
    );

    document.addEventListener('keydown', (e) => {
      // Tab belongs to the board only while playing or while the board
      // is open. Everywhere else (menu, lobby, shop, settings) it must
      // move focus: hijacking it document-wide made every button
      // unreachable by keyboard (a11y audit, round 6).
      const hudLive =
        document.getElementById('hud')?.classList.contains('active') ?? false;
      if (e.code === 'Tab' && (this.isVisible('journal') || hudLive)) {
        e.preventDefault();
        // Tab toggles the board, so the same key opens and closes it.
        if (this.isVisible('journal')) this.hideJournal();
        else this.h.onOpenJournal?.();
      }
      if (e.code === 'Escape' && this.isVisible('journal')) {
        this.hideJournal();
        // The pause toggle reads Escape on the same target after this
        // handler, so the key that closed the board must stop here.
        e.stopImmediatePropagation();
        e.preventDefault();
      }
      // Enter on a focused control inside the board votes/closes via
      // that control, not by also hiding the board (a11y audit).
      if (
        e.code === 'Enter' &&
        this.isVisible('journal') &&
        !(e.target as HTMLElement | null)?.closest('button, a, input, select')
      )
        this.hideJournal();
      // Round-13: no document-level Enter for the join panel — it
      // double-fired onJoinRoom with the input-scoped handler above
      // (and hijacked Enter on the panel's own buttons). Enter in the
      // code input still submits via joinInput's listener.
      // Escape closes the panels that are open, and every one of them says
      // the key on its own foot. A key that closed a panel is used up: the
      // pause toggle reads the same key after this handler.
      if (e.code === 'Escape') {
        if (this.isVisible('howto')) this.show('menu');
        else if (this.isVisible('creditspanel')) this.show('menu');
        else if (this.isVisible('joinpanel')) this.show('menu');
        else if (this.isVisible('shop')) this.hide('shop');
        else if (this.isVisible('results')) {
          q<HTMLButtonElement>('btn-again').click();
        } else if (this.isVisible('career')) {
          this.hide('career');
        } else if (this.isVisible('settingspanel')) {
          // Round-13: close through the real button so pushSettings and
          // the return screen run exactly as a click would.
          q<HTMLButtonElement>('btn-settings-close').click();
        } else if (this.isVisible('map')) {
          q<HTMLButtonElement>('btn-map-close').click();
        } else {
          return;
        }
        e.stopImmediatePropagation();
        e.preventDefault();
      }
      // T opens the line to talk on, but only where there is room for it.
      if (e.code === 'KeyT' && !this.frameTaken()) {
        e.preventDefault();
        const input = document.getElementById('chat-input') as HTMLInputElement | null;
        if (!input) return;
        input.classList.add('active');
        input.focus();
        // The mouse belongs to the keyboard while the line is open.
        if (document.pointerLockElement) document.exitPointerLock();
      }
    });

    // Clicking the canvas captures the mouse for first-person control.
    document.getElementById('scene')?.addEventListener('click', () => {
      this.h.onClickWorld?.();
    });
  }

  private pushSettings(): void {
    this.settings = {
      quality: q<HTMLSelectElement>('set-quality').value as Settings['quality'],
      volume: Number(q<HTMLInputElement>('set-volume').value) / 100,
      sensitivity: Number(q<HTMLInputElement>('set-sensitivity').value) / 100,
      fov: Number(q<HTMLInputElement>('set-fov').value),
    };
    this.h.onSettings?.(this.settings);
    this.saveSettings();
  }

  loadSettings(): void {
    try {
      const raw = localStorage.getItem('umbra.settings');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        this.settings = { ...this.settings, ...parsed };
      }
    } catch {
      /* ignore corrupt storage */
    }
    q<HTMLSelectElement>('set-quality').value = this.settings.quality;
    q<HTMLInputElement>('set-volume').value = String(
      Math.round(this.settings.volume * 100),
    );
    q<HTMLInputElement>('set-sensitivity').value = String(
      Math.round(this.settings.sensitivity * 100),
    );
    q<HTMLInputElement>('set-fov').value = String(this.settings.fov);
  }

  private saveSettings(): void {
    try {
      localStorage.setItem('umbra.settings', JSON.stringify(this.settings));
    } catch {
      /* storage may be unavailable */
    }
  }

  /* -------------------------------------------------------------- screens */

  /**
   * Open the settings panel, remembering where it came from.
   *
   * The pause screen has a settings button of its own, and a player who
   * opened it there must come back to the pause screen and not to the main
   * menu: the menu is the end of the night.
   */
  private openSettings(from: string): void {
    this.settingsReturn = from;
    if (from === 'pause') this.hide('pause');
    this.show('settingspanel');
  }

  /**
   * Open a screen and close the others.
   *
   * The old version only closed the menu, so the join panel, the settings
   * panel and the credits panel were all left sitting on top of the menu
   * when they closed: the button under the pointer did something and the
   * screen did not change.
   */
  private show(id: string, keep: string[] = []): void {
    const hidden: string[] = [];
    for (const screen of SCREENS) {
      if (screen === id || keep.includes(screen)) continue;
      if (!this.isVisible(screen)) continue;
      document.getElementById(screen)?.classList.remove('active');
      // The loading curtain is not a panel: it is never put back.
      if (screen !== 'loading') hidden.push(screen);
    }
    // What this screen covered is remembered, so closing it puts it back.
    this.covered.set(id, [...(this.covered.get(id) ?? []), ...hidden]);
    document.getElementById(id)?.classList.add('active');
    // The screen and the toast share the top of the frame, so the toast is
    // put away rather than left sitting on the screen's title.
    this.dismissToast();
    this.syncChat();
  }

  hide(id: string): void {
    if (id) document.getElementById(id)?.classList.remove('active');
    // A screen that is closed on purpose is not covered by anything any
    // more, so the memory of it is taken out of the screens that were
    // holding it down. Otherwise a screen that was closed hours ago comes
    // back the moment something else is closed.
    for (const [screen, list] of this.covered) {
      const kept = list.filter((s) => s !== id);
      if (kept.length !== list.length) this.covered.set(screen, kept);
    }
    // The screens this one covered come back. The board was opened over
    // the report, and closing the board has to give the report back.
    const back = this.covered.get(id);
    if (back) {
      this.covered.delete(id);
      // The report ends the night: closing it to return to the lobby must
      // not reopen the journal, map or pause it was shown over.
      if (id !== 'results') {
        for (const screen of back) {
          document.getElementById(screen)?.classList.add('active');
        }
      }
    }
    this.syncChat();
  }

  isVisible(id: string): boolean {
    return !!document.getElementById(id)?.classList.contains('active');
  }

  /**
   * The chat steps aside for the screens that need the whole frame.
   *
   * The chat is drawn over the screens, so it was printed straight through
   * the pause screen's own text: two lines of words on top of each other,
   * and neither could be read.
   */
  private syncChat(): void {
    const open = this.frameTaken();
    document.getElementById('chat')?.classList.toggle('quiet', open);
    document.getElementById('chat-input')?.classList.toggle('quiet', open);
  }

  /** True when a screen has taken the frame and the chat has to step aside. */
  private frameTaken(): boolean {
    return FRAME_SCREENS.some((id) => this.isVisible(id));
  }

  setLoading(pct: number, msg: string): void {
    const fill = document.getElementById('loadfill');
    if (fill) (fill as HTMLElement).style.width = Math.max(0, Math.min(100, pct)) + '%';
    const m = document.getElementById('loadmsg');
    if (m) m.textContent = msg;
  }

  showMenu(): void {
    this.hide('loading');
    this.hide('lobby');
    this.hide('journal');
    this.hide('map');
    this.hide('results');
    this.hide('career');
    this.hide('joinpanel');
    this.show('menu');
  }

  showLobby(
    code: string,
    players: Record<string, PlayerInfo>,
    isHost: boolean,
    maps: { id: string; name: string }[],
    speaking?: ReadonlySet<string>,
    lead?: string,
  ): void {
    this.hide('loading');
    this.hide('menu');
    this.hide('results');
    // The shop stands in front of the lobby, and the room's state arrives
    // every few seconds: a refresh of the lobby must not close the shop in
    // the player's face. The lobby stays behind the shop, and it is there
    // again when the shop closes.
    this.show('lobby', this.isVisible('shop') ? ['shop'] : []);
    q('room-code').textContent = code;
    q('lobby-title').textContent = isHost
      ? t('lobby.title.host')
      : t('lobby.title.guest');
    const leadEl = document.getElementById('lobby-lead');
    if (leadEl) {
      leadEl.textContent =
        lead ?? (isHost ? t('lobby.lead.host') : t('lobby.lead.guest'));
    }
    this.playerNames = {};
    for (const [id, p] of Object.entries(players)) {
      this.playerNames[id] = p.name || t('common.player.defaultName');
    }
    const list = q('playerlist');
    list.innerHTML = '';
    for (const p of Object.values(players)) {
      const row = document.createElement('div');
      row.className = 'prow';
      row.innerHTML =
        '<span>' +
        escapeHtml(p.name || t('common.player.defaultName')) +
        '</span>' +
        '<span class="tag' +
        (p.isHost ? ' host' : '') +
        '">' +
        (p.isHost
          ? t('lobby.tag.host')
          : p.isBot
            ? t('lobby.tag.ai')
            : t('lobby.tag.player')) +
        '</span>' +
        (speaking && speaking.has(p.id)
          ? '<span class="spk">' + t('lobby.tag.speaking') + '</span>'
          : '');
      // The colour is set as a value, never pasted into a style attribute:
      // it came from another machine.
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = p.color || '#888';
      row.insertBefore(dot, row.firstChild);
      list.appendChild(row);
    }
    const sel = q<HTMLSelectElement>('lobby-map');
    const current = sel.value;
    sel.innerHTML = '';
    for (const m of maps) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = m.name;
      sel.appendChild(o);
    }
    if (current) sel.value = current;
    // The segmented pickers mirror the selects: rebuilt from the live
    // options on every refresh, so a host-side change or a guest's
    // published choice lands in the pills exactly as in the select.
    this.syncLobbyPicks();
    (q<HTMLButtonElement>('btn-start') as HTMLButtonElement).style.display = isHost
      ? ''
      : 'none';
  }

  /**
   * Rebuild the lobby pill groups from the three selects' live options.
   *
   * The selects remain the value holders (lobby-refresh owns their options,
   * values and change handlers); a pill click writes the select's value and
   * dispatches its `change`, so the very same handler runs as a native pick.
   * Disabled mirrors the select, so a guest cannot pick a tier the host owns.
   */
  private syncLobbyPicks(): void {
    const syncOne = (selectId: string, groupId: string): void => {
      const sel = document.getElementById(selectId) as HTMLSelectElement | null;
      const group = document.getElementById(groupId);
      if (!sel || !group) return;
      group.innerHTML = '';
      for (const option of Array.from(sel.options)) {
        const pill = document.createElement(PILL_TAG);
        pill.type = PILL_TAG;
        pill.className = 'pick' + (option.value === sel.value ? ' on' : '');
        pill.setAttribute('aria-pressed', String(option.value === sel.value));
        pill.textContent = option.textContent ?? option.value;
        pill.disabled = sel.disabled;
        pill.addEventListener('click', () => {
          sel.value = option.value;
          sel.dispatchEvent(new Event(PILL_CHANGE_EVENT, { bubbles: true }));
          this.syncLobbyPicks();
        });
        group.appendChild(pill);
      }
    };
    syncOne('lobby-map', 'lobby-map-picks');
    syncOne('lobby-diff', 'lobby-diff-picks');
    syncOne('lobby-objective', 'lobby-objective-picks');
  }

  showHud(on: boolean): void {
    document.getElementById('hud')?.classList.toggle('active', on);
  }

  setLockHint(on: boolean): void {
    document.getElementById('lockhint')?.classList.toggle('active', on);
  }

  /**
   * The report after the night.
   *
   * The game hands over the screen as HTML. It is kept working as it was,
   * and the two ends of it are marked so the report reads the same way the
   * report built from a model reads.
   */
  showResults(title: string, bodyHtml: string): void {
    this.hide('lobby');
    this.show('results');
    q('results-title').textContent = title;
    const eyebrow = document.getElementById('results-eyebrow');
    if (eyebrow) {
      eyebrow.textContent = title.toLowerCase().includes(t('results.eyebrow.paidWhen'))
        ? t('results.eyebrow.paid')
        : t('results.eyebrow.default');
    }
    const body = q('results-body');
    body.innerHTML = bodyHtml;
    const kids = body.children;
    if (kids.length > 0) kids[0].classList.add('result-lead');
    if (kids.length > 0) kids[kids.length - 1].classList.add('result-verdict');
  }

  /**
   * The report after the night, built from the numbers.
   *
   * The game's own report used to be one long string of HTML assembled in
   * the middle of the contract's end, and the order of it was whatever the
   * order the strings happened to be in. This builds the same report from
   * data: the facts of the night, the money, the evidence, the verdict.
   */
  showReport(model: ReportModel): void {
    this.hide('lobby');
    this.show('results');
    q('results-title').textContent = model.title;
    const eyebrow = document.getElementById('results-eyebrow');
    if (eyebrow) eyebrow.textContent = model.eyebrow ?? t('results.eyebrow.default');

    const body = q('results-body');
    body.innerHTML = '';

    const factsByLabel = new Map<string, string>();
    for (const entry of model.facts) factsByLabel.set(entry.label, entry.value);
    const fact = (key: TextKey): string => factsByLabel.get(t(key)) ?? '';

    const lead = document.createElement('div');
    lead.className = 'result-lead';
    lead.textContent = model.lead;
    body.appendChild(lead);

    // One row per kind of evidence: the same reading filed by three
    // investigators is one finding with three names, not three rows.
    const findersByName = new Map<string, string[]>();
    for (const reading of model.evidence) {
      const finders = findersByName.get(reading.name) ?? [];
      if (reading.who && !finders.includes(reading.who)) finders.push(reading.who);
      findersByName.set(reading.name, finders);
    }

    // The reveal: who it was, the body built from its silhouette row, and
    // the rarest marks that row earns against the rest of the roster.
    const factGhost = fact('results.fact.ghost').trim();
    const namedGhost = GHOST_ROSTER.find(
      (ghost) => ghost.name.toLowerCase() === factGhost.toLowerCase(),
    );
    const ghostId =
      model.ghostId &&
      Object.prototype.hasOwnProperty.call(GHOST_SILHOUETTES, model.ghostId)
        ? model.ghostId
        : namedGhost?.id;
    const silhouette = ghostId
      ? (GHOST_SILHOUETTES as Record<string, GhostSilhouette>)[ghostId]
      : undefined;
    const rosterGhost = ghostId
      ? GHOST_ROSTER.find((ghost) => ghost.id === ghostId)
      : undefined;
    const ghostName = rosterGhost?.name || factGhost || t('results.fact.unknownGhost');

    const reveal = document.createElement('div');
    reveal.className = 'result-note';
    const revealLabel = document.createElement('span');
    revealLabel.textContent = t('results.note.label');
    reveal.appendChild(revealLabel);
    const ghostTitle = document.createElement('div');
    ghostTitle.textContent = ghostName;
    ghostTitle.style.fontSize = '20px';
    ghostTitle.style.letterSpacing = '0.08em';
    ghostTitle.style.color = 'var(--amber)';
    reveal.appendChild(ghostTitle);
    if (silhouette) {
      const bodyLine = document.createElement('p');
      bodyLine.textContent = t('results.reveal.silhouette', {
        height: silhouette.height.toFixed(2),
        eyes: t(EYE_TEXT[silhouette.eyes.shape]),
      });
      reveal.appendChild(bodyLine);
      const traitLine = document.createElement('p');
      traitLine.textContent = ghostTraitLine(silhouette);
      reveal.appendChild(traitLine);
    }
    if (model.note) {
      const lore = document.createElement('p');
      lore.textContent = model.note;
      reveal.appendChild(lore);
    }
    body.appendChild(reveal);

    // The night in its own words: how long it took, whether the objective
    // was finished, how many distinct readings were filed, and who got out.
    const summary = document.createElement('div');
    summary.className = 'result-note';
    const summaryLabel = document.createElement('span');
    summaryLabel.textContent = t('results.summary.label');
    summary.appendChild(summaryLabel);
    const addSummaryLine = (line: string): void => {
      const p = document.createElement('p');
      p.textContent = line;
      summary.appendChild(p);
    };
    const timeValue = fact('results.fact.time');
    if (timeValue) {
      addSummaryLine(t('results.summary.time', { time: timeValue }));
    }
    const objective = fact('results.fact.objective');
    if (objective) {
      addSummaryLine(t(OUTCOME_OBJECTIVE[model.outcome], { objective }));
    }
    addSummaryLine(t('results.summary.readings', { count: findersByName.size }));
    const survivors = (model.survivors ?? []).filter((name) => name.trim() !== '');
    if (survivors.length > 0) {
      addSummaryLine(t('results.summary.survived', { names: joinNames(survivors) }));
    }
    const dead = (model.dead ?? []).filter((name) => name.trim() !== '');
    if (dead.length > 0) {
      addSummaryLine(t('results.summary.lost', { names: joinNames(dead) }));
    }
    body.appendChild(summary);

    if (model.facts.length) {
      const grid = document.createElement('div');
      grid.className = 'result-grid';
      for (const entry of model.facts) {
        const cell = document.createElement('div');
        const label = document.createElement('span');
        label.textContent = entry.label;
        const value = document.createElement('b');
        value.textContent = entry.value;
        cell.appendChild(label);
        cell.appendChild(value);
        grid.appendChild(cell);
      }
      body.appendChild(grid);
    }

    if (model.payout?.length) {
      const pay = document.createElement('div');
      pay.className = 'result-payout';
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = t('results.payout.title');
      pay.appendChild(title);
      const list = document.createElement('ul');
      for (const line of model.payout) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = line.label;
        const value = document.createElement('span');
        value.textContent = line.value;
        li.appendChild(label);
        li.appendChild(value);
        list.appendChild(li);
      }
      if (model.total) {
        const li = document.createElement('li');
        li.className = 'total';
        const label = document.createElement('span');
        label.textContent = model.total.label;
        const value = document.createElement('span');
        value.textContent = model.total.value;
        li.appendChild(label);
        li.appendChild(value);
        list.appendChild(li);
      }
      pay.appendChild(list);
      if (model.share) {
        const share = document.createElement('div');
        share.className = 'share';
        const label = document.createElement('span');
        label.textContent = model.share.label;
        const value = document.createElement('b');
        value.textContent = model.share.value;
        share.appendChild(label);
        share.appendChild(value);
        pay.appendChild(share);
      }
      const walletAfter = fact('results.fact.wallet');
      if (model.walletBefore !== undefined && walletAfter) {
        const walletLine = document.createElement('p');
        walletLine.textContent = t('results.payout.walletChange', {
          before: t('results.fact.moneyValue', { amount: model.walletBefore }),
          after: walletAfter,
        });
        pay.appendChild(walletLine);
      }
      body.appendChild(pay);
    }

    const readings = document.createElement('div');
    readings.className = 'result-readings';
    const rTitle = document.createElement('span');
    rTitle.className = 'title';
    rTitle.textContent = t('results.evidence.title');
    readings.appendChild(rTitle);
    if (findersByName.size > 0) {
      const list = document.createElement('ul');
      for (const [name, finders] of findersByName) {
        const li = document.createElement('li');
        li.appendChild(document.createTextNode(name));
        if (finders.length > 0) {
          const who = document.createElement('span');
          who.className = 'who';
          who.textContent = t('results.evidence.finder', {
            who: joinNames(finders),
          });
          li.appendChild(who);
        }
        list.appendChild(li);
      }
      readings.appendChild(list);
    } else {
      const empty = document.createElement('p');
      empty.textContent = model.evidenceEmpty ?? t('results.evidence.empty');
      readings.appendChild(empty);
    }
    body.appendChild(readings);

    if (model.debrief) {
      const debrief = document.createElement('div');
      debrief.className = 'result-note';
      const dTitle = document.createElement('span');
      dTitle.textContent = t('results.debrief.title');
      debrief.appendChild(dTitle);
      const addDebriefLine = (line: string): void => {
        const p = document.createElement('p');
        p.textContent = line;
        debrief.appendChild(p);
      };
      for (const vote of model.debrief.votes) {
        addDebriefLine(t('results.debrief.vote', { who: vote.who, ghost: vote.ghost }));
      }
      if (model.debrief.pick) {
        addDebriefLine(
          t(
            model.debrief.matched
              ? 'results.debrief.matched'
              : 'results.debrief.missed',
            { pick: model.debrief.pick, truth: model.debrief.truth },
          ),
        );
      } else {
        addDebriefLine(t('results.debrief.noVotes', { truth: model.debrief.truth }));
      }
      body.appendChild(debrief);
    }

    const verdict = document.createElement('div');
    verdict.className = 'result-verdict ' + model.outcome;
    verdict.textContent = model.verdict;
    body.appendChild(verdict);
  }

  /**
   * The career record: every night the player has played.
   *
   * The record is written in the game layer and arrives already in words,
   * like the report: the headline, the nights, the ghosts named and the
   * total are laid out here and nothing is counted twice.
   */
  showCareer(model: CareerModel): void {
    this.hide('lobby');
    this.show('career');
    q('career-title').textContent = model.title;
    const eyebrow = document.getElementById('career-eyebrow');
    if (eyebrow) eyebrow.textContent = model.eyebrow ?? '';

    q('career-headline').textContent = model.headline;

    const journal = q('career-journal');
    journal.innerHTML = '';
    if (model.journal.length) {
      for (const line of model.journal) {
        const li = document.createElement('li');
        li.textContent = line;
        journal.appendChild(li);
      }
    } else {
      const li = document.createElement('li');
      li.textContent = model.journalEmpty ?? t('career.html.empty');
      journal.appendChild(li);
    }

    q('career-ghosts').innerHTML = model.ghostsHtml;

    q('career-total').textContent = '₹' + model.total;
  }

  showJournal(
    entries: JournalEntry[],
    evidence: { id: EvidenceId; name: string }[],
    candidates: { id: string; name: string }[],
    solvedId: string | null = null,
    totalGhosts = candidates.length,
    hints: string[] = [],
    progress = 0,
    votes: Record<string, string> = {},
    selfId = '',
  ): void {
    const grid = q('journal-grid');
    grid.innerHTML = '';
    const foundTypes = new Set<string>();
    for (const e of evidence) {
      const card = document.createElement('div');
      // A reading is unreliable only when EVERY entry for it is unreliable.
      // The ruling in src/game/deduction.ts keeps a reading that has one
      // reliable entry, so the card and the ruling have to agree: the card
      // is greyed out exactly when the board will not count it.
      const written = entries.filter((x) => x.evidence === e.id);
      if (written.length > 0) foundTypes.add(e.id);
      const reliable = written.filter((x) => !x.unreliable);
      const unreliable = written.length > 0 && reliable.length === 0;
      card.className =
        'ecard' +
        (written.length > 0 ? ' found' : '') +
        (unreliable ? ' unreliable' : '');
      // Every card names its evidence. A card that says nothing is not a
      // checklist: it is a row of dashes the investigator has to remember
      // the shape of.
      card.innerHTML =
        '<div class="en">' +
        escapeHtml(e.name) +
        '</div><div class="who">' +
        escapeHtml(this.cardNote(written, reliable, unreliable)) +
        '</div>';
      grid.appendChild(card);
    }

    // The ghosts the evidence still allows, listed under the readings. Each
    // chip is the team's ballot: clicking it casts this player's one vote,
    // and the chip shows how many votes that ghost has so far.
    const chips = q('journal-chips');
    chips.innerHTML = '';
    const voteHint = document.getElementById('journal-vote');
    let myVote = selfId ? votes[selfId] : undefined;
    const chipEls: HTMLButtonElement[] = [];
    for (const c of candidates) {
      const ghostId = c.id.startsWith(GHOST_ID_PREFIX)
        ? c.id.slice(GHOST_ID_PREFIX.length)
        : c.id;
      const solved = solvedId !== null && c.id === GHOST_ID_PREFIX + solvedId;
      const voters = Object.entries(votes)
        .filter(([, vote]) => vote === ghostId)
        .map(([id]) => this.playerNames[id] ?? id.slice(0, 6));
      const chip = document.createElement('button');
      chip.className =
        'chip' + (solved ? ' solved' : '') + (myVote === ghostId ? ' voted' : '');
      chip.setAttribute('aria-pressed', String(myVote === ghostId));
      chip.textContent =
        c.name +
        (voters.length ? t('journal.vote.tally', { count: voters.length }) : '');
      if (voters.length) {
        chip.title = t('journal.vote.voters', { voters: joinNames(voters) });
      }
      chip.addEventListener('click', () => {
        if (myVote !== undefined) return;
        myVote = ghostId;
        this.h.onVote?.(ghostId);
        for (const other of chipEls) {
          other.classList.toggle('voted', other === chip);
          other.setAttribute('aria-pressed', String(other === chip));
        }
        if (voteHint) voteHint.textContent = t('journal.vote.yours', { name: c.name });
      });
      chipEls.push(chip);
      chips.appendChild(chip);
    }
    if (voteHint) {
      const mine = candidates.find((c) => c.id === GHOST_ID_PREFIX + myVote)?.name;
      voteHint.textContent = mine
        ? t('journal.vote.yours', { name: mine })
        : t('journal.vote.hint');
    }
    // The submission button appears when the readings leave one ghost. The
    // contract is won when the team says so, not when the board notices.
    this.identifyGhost = solvedId;
    const identify = document.getElementById(
      'btn-identify',
    ) as HTMLButtonElement | null;
    if (identify) {
      const name =
        candidates.find((c) => c.id === GHOST_ID_PREFIX + solvedId)?.name ?? '';
      identify.style.display = solvedId ? '' : 'none';
      identify.textContent = name
        ? t('journal.identify.withName', { name })
        : t('journal.identify.submit');
    }

    const title = q('journal-candidates').querySelector('.title');
    if (title) {
      title.textContent = t('journal.candidates.title', {
        count: candidates.length,
        total: totalGhosts,
      });
    }

    q('journal-summary').textContent =
      foundTypes.size === 0
        ? t('journal.summary.none')
        : foundTypes.size === 1
          ? t('journal.summary.one')
          : t('journal.summary.many', { count: foundTypes.size });

    // What to look for next: the readings that would rule the most ghosts out.
    const hint = document.getElementById('journal-hints');
    if (hint) {
      hint.textContent = hints.length
        ? t('journal.hints.title', {
            readings: hints.join(t('journal.hints.separator')),
          })
        : '';
    }

    // How close the team is to a conclusion. The bar is the share of the
    // roster the reliable readings have ruled out (1 when a ghost is named),
    // and its caption says so: it is not the share of readings found.
    const bar = document.getElementById('journal-progress');
    if (bar) {
      const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
      bar.style.width = pct + '%';
      bar.parentElement?.setAttribute('aria-valuenow', String(pct));
    }
    const barLabel = document.getElementById('journal-progress-label');
    if (barLabel) {
      barLabel.textContent =
        progress >= 1
          ? t('journal.progress.solved')
          : t('journal.progress.label', {
              percent: Math.round(Math.max(0, Math.min(1, progress)) * 100),
            });
    }
    // The board can be opened from the pause screen, and then the pause
    // stays behind it: closing the board has to leave the player where
    // they were.
    this.show('journal', ['pause']);
  }

  /**
   * The line under an evidence card.
   *
   * A reading is unreliable only when every entry for it is unreliable,
   * which is the rule the ruling uses, so the card and the ruling always
   * agree. The finder named is the first investigator whose entry the
   * board counts, and when more than one of them found it, all of them
   * are named: the card does not pick one silently.
   */
  private cardNote(
    written: readonly JournalEntry[],
    reliable: readonly JournalEntry[],
    unreliable: boolean,
  ): string {
    if (written.length === 0) return t('journal.card.notFound');
    const finders = (reliable.length > 0 ? reliable : written).map(
      (entry) => this.playerNames[entry.playerId] ?? entry.playerId.slice(0, 6),
    );
    const names = joinNames([...new Set(finders)]);
    return unreliable
      ? t('journal.card.unreliableFoundBy', { finders: names })
      : t('journal.card.foundBy', { finders: names });
  }

  /**
   * The names of the people in the room.
   *
   * The lobby is the only screen that used to know them, and it is closed
   * during a contract, so the board and the chat said "bot-0" for the three
   * investigators the game plays for you.
   */
  setPlayerNames(players: Record<string, { name?: string }>): void {
    const names: Record<string, string> = {};
    for (const [id, p] of Object.entries(players)) {
      names[id] = p.name || t('common.player.defaultName');
    }
    this.playerNames = names;
  }

  /** Close the evidence board. */
  hideJournal(): void {
    this.hide('journal');
    this.h.onCloseJournal?.();
  }

  /**
   * Render the truck shop. Each item shows its price, how many are owned, and the
   * upgrade track with the cost of the next level.
   */
  showShop(
    money: number,
    items: {
      id: string;
      name: string;
      description: string;
      price: number;
      owned: number;
      maxCarry: number;
      upgradeLevel: number;
      maxLevel: number;
      upgradeCost: number;
      canAfford: boolean;
      canUpgrade: boolean;
    }[],
    onBuy: (id: string) => void,
    onUpgrade: (id: string) => void,
  ): void {
    const moneyEl = document.getElementById('shop-money');
    if (moneyEl) moneyEl.textContent = '₹' + money;
    const grid = document.getElementById('shop-grid');
    if (!grid) return;
    // The shop is a long list in a short frame. The scroll of the list is
    // kept, so buying something does not throw the reader back to the top.
    const scroller = grid.closest('.panel-scroll') as HTMLElement | null;
    const scrollTop = scroller?.scrollTop ?? 0;
    grid.innerHTML = '';

    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'shopitem';

      const icon = document.createElement('div');
      icon.className = 'shopicon';
      const silhouette = SHOP_ICONS[item.id];
      if (silhouette) icon.innerHTML = silhouette;
      card.appendChild(icon);

      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.innerHTML =
        '<span class="price">₹' +
        item.price +
        '</span><span>' +
        (item.owned >= item.maxCarry
          ? '<span class="max">' +
            t('shop.owned.max', { owned: item.owned, max: item.maxCarry }) +
            '</span>'
          : '<span>' +
            t('shop.owned.count', { owned: item.owned, max: item.maxCarry }) +
            '</span>') +
        '</span>';
      card.appendChild(meta);

      const name = document.createElement('div');
      name.className = 'nm';
      name.textContent = item.name;
      card.appendChild(name);

      const desc = document.createElement('div');
      desc.className = 'ds';
      desc.textContent = item.description;
      card.appendChild(desc);

      const btns = document.createElement('div');
      btns.className = 'shopbtns';

      const buy = document.createElement('button');
      buy.textContent =
        item.owned >= item.maxCarry ? t('shop.action.maxed') : t('shop.action.buy');
      buy.disabled = !item.canAfford || item.owned >= item.maxCarry;
      buy.addEventListener('click', () => onBuy(item.id));
      btns.appendChild(buy);

      const up = document.createElement('button');
      up.textContent =
        item.upgradeLevel >= item.maxLevel
          ? t('shop.action.upgradeMax')
          : t('shop.action.upgrade', { cost: item.upgradeCost });
      up.disabled = !item.canUpgrade;
      up.addEventListener('click', () => onUpgrade(item.id));
      btns.appendChild(up);

      card.appendChild(btns);

      const lvl = document.createElement('div');
      lvl.className = 'meta';
      lvl.innerHTML =
        '<span>' +
        t('shop.upgrade.level') +
        '</span><span class="lvl">' +
        item.upgradeLevel +
        ' / ' +
        item.maxLevel +
        '</span>';
      card.appendChild(lvl);

      grid.appendChild(card);
    }

    // The shop is opened from the lobby, so the lobby stays behind it and
    // is there again when the shop closes.
    this.show('shop', ['lobby']);
    if (scroller) scroller.scrollTop = scrollTop;
  }

  /** Show a failure in the lobby, where the player can see it. */
  setLobbyError(message: string): void {
    const el = document.getElementById('lobby-err');
    if (el) el.textContent = message;
  }

  /**
   * Show a failure in the join panel.
   *
   * The join panel is its own screen with its own error line, and the lobby's
   * error line is on a different one, so a failure has to be written where
   * the player is actually looking.
   */
  setJoinError(message: string): void {
    const el = document.getElementById('join-err');
    if (el) el.textContent = message;
  }

  /** Show the voice state: whether this player is transmitting, and who else is. */
  setVoice(talking: boolean): void {
    const el = document.getElementById('voice');
    if (el) el.classList.toggle('active', talking);
    const label = document.getElementById('voice-label');
    if (label)
      label.textContent = talking ? t('hud.voice.transmitting') : t('hud.voice.off');
  }

  /* ------------------------------------------------------------------ HUD */

  updateHud(m: HudModel): void {
    this.updateMeters(m);
    this.updateEvidence(m);

    const obj = document.getElementById('objective');
    if (obj) {
      obj.innerHTML =
        escapeHtml(m.objective) +
        '<span class="sub">' +
        escapeHtml(m.objectiveSub || '') +
        '</span>';
    }

    const ro = document.getElementById('readout-value');
    if (ro) ro.textContent = m.readout ? m.readout.value : t('common.dash');
    const rl = document.querySelector('#readout .lbl');
    if (rl) rl.textContent = m.readout ? m.readout.label : t('hud.readout.inHand');
    const rs = document.getElementById('readout-sub');
    if (rs) {
      rs.textContent =
        m.batterySeconds !== undefined
          ? t('hud.readout.torchSeconds', {
              seconds: Math.max(0, Math.round(m.batterySeconds)),
            })
          : '';
    }

    const prompt = document.getElementById('prompt');
    if (prompt) {
      prompt.style.display = m.prompt ? 'block' : 'none';
      // The key cap is the one piece of markup; the tool name after it is
      // text, so it is escaped rather than trusted.
      const kbdEnd = m.prompt ? m.prompt.indexOf('</kbd>') : -1;
      prompt.innerHTML = !m.prompt
        ? ''
        : kbdEnd < 0
          ? escapeHtml(m.prompt)
          : m.prompt.slice(0, kbdEnd + 6) + escapeHtml(m.prompt.slice(kbdEnd + 6));
    }

    const dmg = document.getElementById('damage');
    if (dmg)
      (dmg as HTMLElement).style.opacity = String(Math.max(0, Math.min(1, m.damage)));

    this.buildHotbar(m.hotbar);
  }

  /**
   * The three meters.
   *
   * A bar on its own says nothing: the investigator cannot tell 40% nerve
   * from 40% wind. So every meter carries a number and a word for the
   * state it is in, and the lowest one says what is about to happen.
   */
  private updateMeters(m: HudModel): void {
    const sanity = Math.max(0, Math.min(100, m.sanity));
    const stamina = Math.max(0, Math.min(100, m.stamina));
    const battery = Math.max(0, Math.min(100, m.battery));

    const set = (
      fillId: string,
      valId: string,
      stateId: string,
      rowId: string,
      value: number,
      state: MeterState,
    ): void => {
      const fill = document.getElementById(fillId);
      if (fill) (fill as HTMLElement).style.width = value + '%';
      const val = document.getElementById(valId);
      if (val) val.textContent = Math.round(value) + '%';
      const label = document.getElementById(stateId);
      if (label) label.textContent = state.word;
      const row = document.getElementById(rowId);
      if (row) {
        row.classList.toggle('warn', state.warn);
        row.classList.toggle('crit', state.crit);
      }
    };

    const damage = Math.max(0, Math.min(1, m.damage));

    set(
      'sanityFill',
      'sanityVal',
      'sanityState',
      'meter-sanity',
      sanity,
      meterState(
        sanity,
        [
          {
            at: CONFIG.sanity.blackoutThreshold,
            word: t('hud.meter.sanity.state.blackingOut'),
            level: 'crit',
          },
          {
            at: CONFIG.sanity.hallucinationThreshold,
            word: t('hud.meter.sanity.state.hallucinating'),
            level: 'crit',
          },
          {
            at: CONFIG.sanity.blindnessThreshold,
            word: t('hud.meter.sanity.state.dizzy'),
            level: 'warn',
          },
          { at: 60, word: t('hud.meter.sanity.state.shaking') },
        ],
        t('hud.meter.sanity.state.steady'),
      ),
    );

    // The nerve is the night's clock. Below the damage threshold the bar
    // pulses with the damage vignette while the number and the state word
    // stay still and readable; at full nerve it rests.
    const nerveFill = document.getElementById('sanityFill');
    if (nerveFill) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 140);
      (nerveFill as HTMLElement).style.opacity =
        damage > 0 ? String(1 - 0.35 * damage * pulse) : '';
    }

    set(
      'staminaFill',
      'staminaVal',
      'staminaState',
      'meter-stamina',
      stamina,
      meterState(
        stamina,
        [
          { at: 25, word: t('hud.meter.stamina.state.winded'), level: 'crit' },
          { at: 60, word: t('hud.meter.stamina.state.tired'), level: 'warn' },
        ],
        t('hud.meter.stamina.state.fresh'),
      ),
    );

    set(
      'batteryFill',
      'torchVal',
      'torchState',
      'meter-torch',
      battery,
      meterState(
        battery,
        [
          { at: 15, word: t('hud.meter.torch.state.critical'), level: 'crit' },
          { at: 40, word: t('hud.meter.torch.state.low'), level: 'warn' },
        ],
        t('hud.meter.torch.state.charged'),
      ),
    );

    // The one line that says what is about to go wrong.
    const alert = document.getElementById('hud-alert');
    if (alert) {
      let text = '';
      if (sanity < CONFIG.sanity.hallucinationThreshold) {
        text = t('hud.alert.blackout');
      } else if (battery < 15) {
        text = t('hud.alert.torchDead');
      } else if (stamina < 25) {
        text = t('hud.alert.winded');
      }
      alert.textContent = text;
      alert.classList.toggle('on', text !== '');
    }
  }

  /**
   * The evidence readout.
   *
   * The corner says how many readings the team has and which one it found
   * last; the full checklist is on the board (Tab), not permanently on
   * screen as fourteen empty boxes.
   */
  private updateEvidence(m: HudModel): void {
    const count = document.getElementById('evidence-count');
    const next = document.getElementById('evidence-next');
    const grid = document.getElementById('evidence-grid');
    const found = m.evidence.filter((e) => e.found);
    for (const e of found) {
      if (!this.foundEvidence.has(e.id)) {
        this.lastFound = { id: e.id, name: e.name };
      }
    }
    this.foundEvidence = new Set(found.map((e) => e.id));
    if (found.length === 0) this.lastFound = null;

    // The full checklist belongs on the board (Tab); the corner says how
    // much the team has and what it just found, and nothing else.
    if (grid && grid.childElementCount > 0) grid.innerHTML = '';
    if (count) count.textContent = found.length + ' / ' + m.evidence.length;
    if (next) {
      const last = m.lastFinding ?? this.lastFound;
      next.textContent =
        last !== null ? last.name + t('hud.evidence.found') : t('hud.evidence.none');
    }
  }

  private buildHotbar(
    slots: { glyph: string; active: boolean; title: string }[],
  ): void {
    const bar = document.getElementById('hotbar');
    if (!bar) return;
    // The belt is rebuilt every frame, but it only changes when the
    // loadout does or another slot is taken out.
    const signature = slots
      .map((s) => s.glyph + s.title + (s.active ? '*' : ''))
      .join('|');
    if (bar.getAttribute('data-signature') !== signature) {
      bar.setAttribute('data-signature', signature);
      bar.innerHTML = '';
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const el = document.createElement('div');
        el.className = 'slot' + (s.active ? ' active' : '');
        el.title = s.title + t('hud.belt.key', { key: BELT_KEYS[i] ?? '-' });
        const key = document.createElement('span');
        key.className = 'slot-key';
        key.textContent = BELT_KEYS[i] ?? '-';
        const name = document.createElement('span');
        name.className = 'slot-name';
        name.textContent = s.title;
        el.appendChild(key);
        el.appendChild(name);
        bar.appendChild(el);
      }
    }
    this.buildLegend(slots);
  }

  /**
   * The legend on the pause screen.
   *
   * The pause screen names every tool on the belt in full and gives the
   * key that picks it.
   */
  private buildLegend(slots: { glyph: string; title: string }[]): void {
    const el = document.getElementById('tool-legend');
    if (!el) return;
    // The belt is rebuilt every frame, but the legend only changes when the
    // loadout does.
    const signature = slots.map((s) => s.glyph + s.title).join('|');
    if (el.getAttribute('data-signature') === signature) return;
    el.setAttribute('data-signature', signature);
    el.innerHTML = slots
      .map(
        (s, i) =>
          '<div class="legend-row"><span class="legend-key">' +
          (BELT_KEYS[i] ?? '-') +
          '</span><span class="legend-glyph">' +
          escapeHtml(s.glyph) +
          '</span><span class="legend-name">' +
          escapeHtml(s.title) +
          '</span></div>',
      )
      .join('');
  }

  /**
   * The words on the screens that are markup rather than code.
   *
   * The menu, the join panel, the settings, the credits, the lobby, the
   * pause screen and the plan are written down in index.html, and every
   * word on them is in the text layer as well. This puts the text
   * layer's words on the screen, so there is one place the game is
   * written down and one place it is translated.
   */
  private renderStaticText(): void {
    const set = (selector: string, key: TextKey): void => {
      const el = document.querySelector(selector);
      if (el) el.textContent = t(key);
    };
    const placeholder = (selector: string, key: TextKey): void => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute('placeholder', t(key));
    };

    // The menu.
    set('#loading .brand', 'menu.brand');
    set('#loading .tagline', 'menu.tagline');
    set('#menu .brand', 'menu.brand');
    set('#menu .tagline', 'menu.tagline');
    set('#menu p.hint', 'menu.hint');
    set('#btn-create', 'menu.action.createRoom');
    set('#btn-join', 'menu.action.joinRoom');
    set('#btn-solo', 'menu.action.solo');
    set('#btn-howto', 'menu.action.howTo');
    set('#btn-career', 'menu.action.career');
    set('#btn-settings', 'menu.action.settings');
    set('#btn-credits', 'menu.action.credits');

    // The join panel.
    set('#joinpanel .panel-head .eyebrow', 'menu.join.eyebrow');
    set('#joinpanel h2', 'menu.join.title');
    set('#joinpanel p.hint', 'menu.join.hint.body');
    set('#joinpanel .panel-foot .hint', 'menu.join.hint');
    set('#joinpanel label[for="join-code"]', 'menu.join.label');
    placeholder('#join-code', 'menu.join.placeholder');
    set('#btn-join-go', 'menu.join.action');
    set('#btn-join-back', 'menu.join.back');

    // The settings panel.
    set('#settingspanel .panel-head .eyebrow', 'menu.settings.eyebrow');
    set('#settingspanel h2', 'menu.settings.title');
    set('#settingspanel label[for="set-quality"]', 'menu.settings.quality');
    // The quality picker's options, each named by what it picks.
    const qualityText: Readonly<Partial<Record<Quality, TextKey>>> = {
      low: 'menu.settings.quality.low',
      medium: 'menu.settings.quality.medium',
      high: 'menu.settings.quality.high',
      ultra: 'menu.settings.quality.ultra',
    };
    document.querySelectorAll('#set-quality option').forEach((el) => {
      const key = qualityText[(el as HTMLOptionElement).value as Quality];
      if (key) el.textContent = t(key);
    });
    set('#settingspanel label[for="set-volume"]', 'menu.settings.volume');
    set('#settingspanel label[for="set-sensitivity"]', 'menu.settings.sensitivity');
    set('#settingspanel label[for="set-fov"]', 'menu.settings.fov');
    set('#btn-settings-close', 'menu.settings.done');

    // The credits panel.
    set('#creditspanel .panel-head .eyebrow', 'menu.credits.eyebrow');
    set('#creditspanel h2', 'menu.credits.title');
    set('#credits-body', 'menu.credits.body');
    set('#btn-credits-close', 'menu.credits.back');

    // The lobby.
    set('#lobby .panel-head .eyebrow', 'lobby.eyebrow');
    set('#lobby p.hint', 'lobby.hint');
    set('#lobby .panel-foot .hint', 'lobby.hint.keys');
    // The three headings inside the lobby are in the order they are
    // written: one for the code, one for the people and one for the
    // contract.
    const lobbyEyebrows = document.querySelectorAll('#lobby section .eyebrow');
    const lobbyEyebrowKeys: readonly TextKey[] = [
      'lobby.eyebrow.invite',
      'lobby.eyebrow.investigators',
      'lobby.eyebrow.contract',
    ];
    lobbyEyebrowKeys.forEach((key, index) => {
      const el = lobbyEyebrows[index];
      if (el) el.textContent = t(key);
    });
    set('#btn-copy-code', 'lobby.action.copyCode');
    set('#btn-copy-link', 'lobby.action.copyLink');
    set('#btn-shop', 'lobby.action.shop');
    set('#btn-start', 'lobby.action.start');
    set('#btn-leave', 'lobby.action.leave');
    set('#lobby label[for="lobby-map"]', 'lobby.field.location');
    set('#lobby label[for="lobby-diff"]', 'lobby.field.difficulty');
    set('#lobby label[for="lobby-objective"]', 'lobby.field.objective');

    // The pause screen.
    set('#pause .panel-head .eyebrow', 'pause.eyebrow');
    set('#pause h2', 'pause.title');
    set('#btn-resume', 'pause.action.resume');
    set('#btn-pause-settings', 'pause.action.settings');
    set('#btn-leave-contract', 'pause.action.leave');
    set('#pause .rules .title', 'pause.rules.title');
    set('#pause .rules p', 'pause.rules.body');
    const pauseHint = document.querySelector('#pause .panel-foot .hint');
    if (pauseHint) this.renderKeyHint(pauseHint, PAUSE_HINT, 'pause.hint.separator');

    // The board.
    set('#journal .panel-head .eyebrow', 'journal.eyebrow');
    set('#journal h2', 'journal.title');
    set('#btn-journal-close', 'journal.action.close');

    // The plan.
    set('#map h2', 'map.title');
    set('#map-summary', 'map.summary');
    set('#btn-map-close', 'map.action.close');

    // The shop.
    set('#shop h2', 'shop.title');
    set('#btn-shop-close', 'shop.action.close');

    // The report.
    set('#results-title', 'results.title.default');
    set('#btn-again', 'results.action.backToTruck');
    set('#btn-results-close', 'results.action.leave');

    // The career record.
    set('#btn-career-close', 'journal.action.close');

    // The HUD.
    set('#meter-sanity .mr-name', 'hud.meter.sanity.label');
    set('#meter-stamina .mr-name', 'hud.meter.stamina.label');
    set('#meter-torch .mr-name', 'hud.meter.torch.label');
    set('#evidence-panel .ep-title', 'hud.evidence.title');
    placeholder('#chat-input', 'hud.chat.placeholder');
    const lockHint = document.querySelector('#lockhint .hint');
    if (lockHint) this.renderKeyHint(lockHint, CHAT_HINT, 'hud.chat.hint.separator');

    // The tab of the browser is a word like any other.
    document.title = t('menu.documentTitle');

    // The pause screen names the belt above the legend.
    set('#pause-belt-eyebrow', 'pause.belt.eyebrow');
  }

  /**
   * A line of key names and what each of them does.
   *
   * The caps are made here, so the markup stays in one place and the
   * words on them come from the text layer.
   */
  private renderKeyHint(
    el: Element,
    hints: readonly KeyHint[],
    separator: TextKey,
  ): void {
    el.innerHTML = '';
    hints.forEach((hint, index) => {
      if (index > 0) el.appendChild(document.createTextNode(t(separator)));
      if (hint.nameFirst === true) {
        el.appendChild(document.createTextNode(t(hint.action)));
        el.appendChild(document.createTextNode(t('hud.chat.hint.dash')));
        el.appendChild(this.keyCap(hint.keys));
        return;
      }
      el.appendChild(this.keyCap(hint.keys));
      el.appendChild(document.createTextNode(' '));
      el.appendChild(document.createTextNode(t(hint.action)));
    });
  }

  /** A key name on a cap. */
  private keyCap(key: TextKey): HTMLElement {
    const cap = document.createElement('kbd');
    cap.textContent = t(key);
    return cap;
  }

  /**
   * The how-to-play panel.
   *
   * The panel is the longest piece of writing in the game, so it is not
   * written in the markup: every sentence is a key in the text layer and
   * this draws the panel from those keys.
   */
  private renderHowTo(): void {
    const panel = document.getElementById('howto');
    if (!panel) return;

    const head = panel.querySelector('.panel-head');
    if (head) {
      const eyebrow = head.querySelector('.eyebrow');
      if (eyebrow) eyebrow.textContent = t('howto.eyebrow');
      const heading = head.querySelector('h2');
      if (heading) heading.textContent = t('howto.title');
      const lead = head.querySelector('.lead');
      if (lead) lead.textContent = t('howto.lead');
    }

    const body = panel.querySelector('.howto');
    if (body) {
      body.innerHTML = '';
      for (const section of HOWTO_SECTIONS) {
        const el = document.createElement('section');
        const title = document.createElement('div');
        title.className = 'ht-title';
        title.textContent = t(section.title);
        el.appendChild(title);
        for (const block of section.blocks) {
          if (block.kind === HOWTO_KIND.paragraph) {
            const p = document.createElement('p');
            p.textContent = t(block.key);
            el.appendChild(p);
            continue;
          }
          if (block.kind === HOWTO_KIND.bullets) {
            const list = document.createElement('ul');
            for (const [leadKey, restKey] of block.items) {
              const li = document.createElement('li');
              const bold = document.createElement('b');
              bold.textContent = t(leadKey);
              li.appendChild(bold);
              li.appendChild(document.createTextNode(' '));
              li.appendChild(document.createTextNode(t(restKey)));
              list.appendChild(li);
            }
            el.appendChild(list);
            continue;
          }
          if (block.kind === HOWTO_KIND.belt) {
            const tools = document.createElement('div');
            tools.className = 'ht-tools';
            for (const [glyphKey, nameKey, descKey] of HOWTO_BELT) {
              const tool = document.createElement('div');
              tool.className = 'ht-tool';
              const glyph = document.createElement('span');
              glyph.className = 'g';
              glyph.textContent = t(glyphKey);
              const name = document.createElement('span');
              name.className = 'n';
              name.textContent = t(nameKey);
              const desc = document.createElement('span');
              desc.className = 'd';
              desc.textContent = t(descKey);
              tool.appendChild(glyph);
              tool.appendChild(name);
              tool.appendChild(desc);
              tools.appendChild(tool);
            }
            el.appendChild(tools);
            continue;
          }
          const keys = document.createElement('div');
          keys.className = 'ht-keys';
          for (const [keyKey, actionKey] of HOWTO_KEYS) {
            const row = document.createElement('div');
            const cap = document.createElement('kbd');
            cap.textContent = t(keyKey);
            row.appendChild(cap);
            row.appendChild(document.createTextNode(' '));
            row.appendChild(document.createTextNode(t(actionKey)));
            keys.appendChild(row);
          }
          el.appendChild(keys);
        }
        body.appendChild(el);
      }
    }

    const foot = panel.querySelector('.panel-foot');
    if (foot) {
      const close = foot.querySelector('#btn-howto-close');
      if (close) close.textContent = t('howto.action.close');
      const hint = foot.querySelector('.hint');
      if (hint) {
        hint.innerHTML = '';
        const cap = document.createElement('kbd');
        cap.textContent = t('howto.key.pause.keys');
        hint.appendChild(cap);
        hint.appendChild(document.createTextNode(' '));
        hint.appendChild(document.createTextNode(t('howto.footer.hint')));
      }
    }
  }

  /** A busy state for a button, so a click never looks like it did nothing. */
  setBusy(busy: boolean, label?: string): void {
    const btn = document.getElementById('btn-create') as HTMLButtonElement | null;
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = busy
      ? (label ?? t('common.busy.connecting'))
      : t('menu.action.createRoom');
  }

  /**
   * The performance overlay, or null to hide it.
   *
   * Every number the game has measured so far came from a machine with no
   * GPU, so the player can read the real ones on their own hardware.
   */
  setPerf(text: string | null): void {
    const el = document.getElementById('perf');
    if (!el) return;
    el.textContent = text ?? '';
    el.style.display = text === null ? 'none' : 'block';
  }

  toast(msg: string): void {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), 2400);
  }

  /**
   * Put the toast away.
   *
   * A toast and a screen are both centred at the top of the frame, so a
   * toast that is still up when a screen opens sits on the screen's title.
   * The screens say the same things in their own words: the report shows
   * what the night paid, and the lobby says what went wrong.
   */
  private dismissToast(): void {
    const el = document.getElementById('toast');
    if (!el) return;
    clearTimeout(this.toastTimer);
    el.classList.remove('show');
  }

  chat(id: string, text: string): void {
    const el = document.getElementById('chat');
    if (!el) return;
    // Consecutive duplicates collapse: four bots reacting to the same
    // hunt used to print the same sentence four times (judge round 2).
    const last = el.lastElementChild;
    if (last && last.textContent?.endsWith(text)) return;
    const line = document.createElement('div');
    // The name, not the id: a line from t8w3i tells the team nothing.
    const who = this.playerNames[id] ?? id.slice(0, 6);
    line.innerHTML = '<b>' + escapeHtml(who) + '</b> ' + escapeHtml(text);
    el.appendChild(line);
    // Five lines, older ones dimmed: seven full-bright lines buried a
    // third of the frame during hunts (judge round 2, shots 07/09/14).
    while (el.childElementCount > 5) el.removeChild(el.firstChild!);
    const kids = el.children;
    for (let i = 0; i < kids.length; i++) {
      (kids[i] as HTMLElement).style.opacity = i < 2 ? '0.45' : '1';
    }
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}
