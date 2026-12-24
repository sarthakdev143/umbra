/**
 * The post-spawn night opening, moved out of enterMatch() in main.ts.
 *
 * Once the local investigator stands in the new building, this module
 * refreshes the difficulty profile, builds the equipment and loadout, creates
 * the audio director, fills the empty slots with bots, builds the ghost's body,
 * resets the match state for the night, shows the HUD, locks the pointer, starts
 * the ambience layers and frames the night with its sounds. The host hands in
 * its state and sinks by view on each call, so this module needs nothing back
 * from main.ts.
 *
 * Order matters: the equipment is fresh before the loadout is applied, the bot
 * roster is filled before entering clears, entering is cleared before the ghost
 * avatar is built, and the phase, night state and HUD are reset before the
 * ambience and bracket cues play. The bell is a world event rung by the host in
 * Brownstone's tower, not a local cue.
 */

import type { Phase, Vec3 } from '../core/types';
import {
  applyDifficultyProfile,
  type DifficultyProfileView,
} from './difficulty-profile';
import { createEquipmentSystem } from './equipment/index.js';
import { resetCrucifixSpent } from './equipment-beat';
import { applyLoadout, type LoadoutView } from './loadout';
import { spawnBots, type SpawnBotsView } from './spawn-bots';
import { GhostAvatar } from './player/ghost-avatar';
import { bellPosition, type GhostSensesView } from './ghost-senses';

/** The audio engine slice the night's ambience is set on. */
export interface EnterMatchTailAudio {
  setAmbience(id: string, active: boolean, gain?: number): void;
}

/** The audio director the night runs its continuous layers and events through. */
export interface EnterMatchTailDirector {
  update(ctx: unknown): void;
  dispose(): void;
  readonly activeLoops: readonly string[];
}

/** The audio-director factory slice the night builds its director through. */
export interface EnterMatchTailDirectorFactory {
  createAudioDirector(audio: unknown): EnterMatchTailDirector;
}

/** The scene sink the ghost avatar's body is added to. */
export interface EnterMatchTailScene {
  add(object: GhostAvatar['group']): void;
}

/** The host state and sinks the post-spawn night opening reads or writes. */
export interface EnterMatchTailView {
  /** The difficulty profile refreshed for the new building. */
  difficultyProfile(): DifficultyProfileView;
  /** Store the fresh equipment system for this contract. */
  setEquipment(equipment: ReturnType<typeof createEquipmentSystem>): void;
  /** The loadout setup the kit and upgrades are applied through. */
  loadout(): LoadoutView;
  /** The audio director factory, when boot found it. */
  directorFactory(): EnterMatchTailDirectorFactory | null | undefined;
  /** The live audio director, kept across contracts. */
  director(): EnterMatchTailDirector | null | undefined;
  /** Store the freshly created audio director. */
  setDirector(director: EnterMatchTailDirector): void;
  /** The audio engine the ambience layers are started on. */
  audio(): EnterMatchTailAudio | null | undefined;
  /** The bot roster the empty slots are filled through. */
  spawnBots(): SpawnBotsView;
  /** Clear the entering guard once the level and player are in place. */
  setEntering(entering: boolean): void;
  /** The ghost avatar body, when one was already built. */
  ghostAvatar(): GhostAvatar | null | undefined;
  /** Store the ghost avatar body built for this match's ghost. */
  setGhostAvatar(avatar: GhostAvatar): void;
  /** The ghost id the room's match state published. */
  sessionGhostId(): string | null | undefined;
  /** The fallback ghost id from the live ghost controller. */
  ghostId(): string | undefined;
  /** The fallback ghost id from the last published ghost snapshot. */
  ghostStateId(): string | undefined;
  /** The scene the ghost avatar is added to. */
  scene(): EnterMatchTailScene | null | undefined;
  /** Move the game into the night. */
  setPhase(phase: Phase): void;
  /** Reset the contract clock for the new night. */
  setContractElapsed(value: number): void;
  /** Reset the ghost linger timer for the new building. */
  setGhostLinger(value: number): void;
  /** Forget where the ghost was last heard. */
  setLastGhostPos(pos: Vec3 | null): void;
  /** Clear the frozen ghost frame held from a failed takeover. */
  setFrozenGhostFrame(frame: null): void;
  /** Clear the photograph objective's completion flag. */
  setObjectivePhotographed(value: boolean): void;
  /** Clear the smudge objective's completion flag. */
  setObjectiveSmudged(value: boolean): void;
  /** Clear the actors corroborated for the photo objective. */
  clearPhotographedBy(): void;
  /** Clear the actors corroborated for the smudge objective. */
  clearSmudgedBy(): void;
  /** Hide a screen by id, when the interface is built. */
  hideUi(id: string): void;
  /** Show or hide the HUD. */
  showHud(on: boolean): void;
  /** Show or hide the pointer lock hint. */
  setLockHint(on: boolean): void;
  /** Ask the input manager to lock the pointer. */
  requestLock(): void;
  /** The ambience layers of the map just entered. */
  ambienceLayers(): readonly string[];
  /** Queue a local sound cue into the host's sound list. */
  cueSound(kind: string): void;
  /** The map the night is played in. */
  mapId(): string;
  /** True when this machine hosts the room. */
  isHost(): boolean | undefined;
  /** The ghost senses view the school bell position is read through. */
  ghostSenses(): GhostSensesView;
  /** Emit the school bell as a positioned world event. */
  emitBell(pos: Vec3): void;
}

/**
 * Run the post-spawn night opening for the building and investigator just
 * created.
 *
 * @param view the host state and sinks
 */
export function runEnterMatchTail(view: EnterMatchTailView): void {
  applyDifficultyProfile(view.difficultyProfile());

  // Equipment loadout.
  view.setEquipment(createEquipmentSystem());
  // A new contract is a new investigator: no crucifix is raised yet.
  resetCrucifixSpent();
  applyLoadout(view.loadout());

  // The audio director owns the continuous layers (EMF buzz, spirit box carrier,
  // heartbeat, breathing, the sanity drone) and the world-event sounds.
  if (!view.director()) {
    const factory = view.directorFactory();
    if (factory) {
      const audio = view.audio();
      if (audio) view.setDirector(factory.createAudioDirector(audio));
    }
  }

  // Fill empty slots with AI investigators so a group of one is still playable.
  spawnBots(view.spawnBots());

  view.setEntering(false);
  // The ghost needs a body so the player can see it coming — wearing THIS
  // match's ghost: every roster entry has its own silhouette, so a body
  // built for the wrong ghost is the wrong monster (CRITIQUE ship-blocker 1).
  if (!view.ghostAvatar()) {
    const scene = view.scene();
    if (scene) {
      const avatar = new GhostAvatar(
        view.sessionGhostId() ?? view.ghostId() ?? view.ghostStateId() ?? 'spirit',
      );
      view.setGhostAvatar(avatar);
      scene.add(avatar.group);
    }
  }

  view.setPhase('in_game');
  view.setContractElapsed(0);
  view.setGhostLinger(0);
  // A new building: nobody has heard anything in it yet.
  view.setLastGhostPos(null);
  view.setFrozenGhostFrame(null);
  view.setObjectivePhotographed(false);
  view.setObjectiveSmudged(false);
  view.clearPhotographedBy();
  view.clearSmudgedBy();
  view.hideUi('lobby');
  // The shop is in the truck, and the night is not: it closes with the
  // lobby it stands in front of.
  view.hideUi('shop');
  view.showHud(true);
  view.setLockHint(true);
  view.requestLock();

  // Ambience bed for this location.
  //
  // The bed is the map's own layer, not a recorded track chosen for it: the
  // engine has a bed of its own for every layer the eight maps name, and
  // rewriting the layers onto shared tracks made five of them the same
  // sound, so two buildings sounded alike.
  for (const layer of view.ambienceLayers()) {
    view.audio()?.setAmbience(layer, true);
  }

  // The night is framed by sounds: the van the investigators arrive in, the
  // radio in the truck, and the bell over Brownstone High School. The bell is
  // the school's own, so it belongs to the school and to nowhere else.
  view.cueSound('van');
  view.cueSound('truck');
  // The bell is rung in the school tower, and it is heard from there: it is a
  // world event with a position, not a cue in the player's head. The host
  // rings it, so it is rung once, and everybody hears it where it was rung.
  if (view.mapId() === 'brownstone' && view.isHost()) {
    const bell = bellPosition(view.ghostSenses());
    // The bell is a world event with a position, and the director's table is
    // what says what a kind sounds like.
    if (bell) view.emitBell(bell);
  }
  view.cueSound('contractStart');
}
