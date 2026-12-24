/**
 * Umbra — the audio director.
 *
 * The only entry point the game may import. It decides what is heard and
 * when, on top of the audio engine's synthesis and spatial playback.
 */

export { createAudioDirector } from './director.js';
export type { AudioDirector, DirectorContext, DirectorEvents } from './director.js';
export {
  LAYER_CEILINGS,
  MIX_LAYERS,
  HUNT_DUCK,
  PRESENCE_DUCK,
  PRESENCE_DISTANCE,
  StateBed,
} from './mix.js';
export type { MixLayer, MixLayerId, MixState } from './mix.js';
export { momentForEvent, voiceFor, voicesFor } from './voices.js';
export type { GhostMoment, GhostVoices } from './voices.js';
