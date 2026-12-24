/**
 * The performance module: the budget, the measurement, the rule and the
 * governor.
 *
 * Everything the game knows about what a frame costs lives here, so the
 * overlay, the adaptive quality and the performance inspector all read the
 * same numbers.
 */

export {
  FRAME_BUDGET,
  LIGHT_BUDGET,
  QUALITY_ORDER,
  describeBudget,
  lightsAllowed,
} from './budget';
export type { FrameBudget, LightBudget } from './budget';
export { FrameMeter } from './measure';
export type { PerfReading, RenderProbe, RenderReport } from './measure';
export { AdaptiveQuality, applyAction } from './adapt';
export type { QualityAction, QualityTarget } from './adapt';
export { collectLevelLights, cullLevelLights, ruleFor } from './lights';
export type {
  LevelLight,
  LevelLightKind,
  LightCullResult,
  LightCullRule,
} from './lights';
export { measureScene } from './scene';
export type { SceneCost } from './scene';
export { formatPerf } from './overlay';
