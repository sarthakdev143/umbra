/**
 * Public voice chat API. This is the only entry point the rest of the game may import.
 */

export { createVoiceController } from './controller.js';
export type { VoiceController, VoicePeer } from './controller.js';
