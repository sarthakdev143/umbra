/**
 * The loading curtain.
 *
 * The steps the game takes before the menu, and the word it shows while it
 * takes them. They are read in the first seconds of the night, before there
 * is anything else on the screen.
 */

export const LOADING = {
  /** The first step: the renderer is being built. */
  'loading.renderer': 'Starting renderer',
  /** The step that builds the physics world. */
  'loading.physics': 'Building physics',
  /** The step that loads the audio engine. */
  'loading.audio': 'Loading audio',
  /** The step that loads the night sky and the reflections. */
  'loading.environment': 'Loading environment',
  /** The step that loads the modules the menu does not need. */
  'loading.subsystems': 'Preparing subsystems',
  /** The step that builds the location behind the menu. */
  'loading.location': 'Preparing the location',
  /** The step that says the game is ready to be played. */
  'loading.ready': 'Ready',
} as const;
