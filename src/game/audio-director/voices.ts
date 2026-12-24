/**
 * Umbra — the ghost's own voice.
 *
 * The roster gives every ghost three sound ids: the voice it has when it is
 * around, the cry it comes with, and the sound it makes when it does
 * something in the world. The engine turns those ids into sound (see
 * src/audio/ghost-voices.ts), and this module is the lookup that says which
 * of the three a given moment wants.
 *
 * The world already names the ghost's voice in the events it raises — a hunt
 * carries `sound: <voice-token>-hunt` — but not in all of them. The ghost
 * writing on the wall names the ghost and nothing else, so the moment has to
 * be read from the kind of the event.
 *
 * Depends only on the ghost roster.
 */

import { GHOST_ROSTER } from '../data/ghosts.js';

/** The three moments a ghost has a voice for. */
export type GhostMoment = 'idle' | 'hunt' | 'event';

/** The three sound ids the roster gives a ghost. */
export interface GhostVoices {
  readonly idle: string;
  readonly hunt: string;
  readonly event: string;
}

const VOICES = new Map<string, GhostVoices>();
for (const ghost of GHOST_ROSTER) {
  VOICES.set(ghost.id, ghost.sound);
}

/** The three sound ids of a ghost, or null when the ghost is unknown. */
export function voicesFor(ghostId: string | undefined): GhostVoices | null {
  if (!ghostId) return null;
  return VOICES.get(ghostId) ?? null;
}

/** The sound id of one of a ghost's three moments. */
export function voiceFor(
  ghostId: string | undefined,
  moment: GhostMoment,
): string | null {
  const voices = voicesFor(ghostId);
  if (!voices) return null;
  return voices[moment];
}

/**
 * Which moment a ghost event is.
 *
 * A scream is the hunt voice. Writing is the idle voice — the ghost is
 * around and it is making a mark. Everything else it does in the world is
 * its event voice.
 */
export function momentForEvent(type: string | undefined): GhostMoment {
  switch ((type ?? '').trim().toLowerCase()) {
    case 'scream':
    case 'hunt':
    case 'huntstart':
      return 'hunt';
    case 'writing':
    case 'whisper':
      return 'idle';
    default:
      return 'event';
  }
}
