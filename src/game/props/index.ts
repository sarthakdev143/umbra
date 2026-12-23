/**
 * Spawnable props: the objects the game layer puts into the world at runtime.
 *
 * The level generator bakes its furniture into merged meshes, so anything the
 * ghost does to the world mid-match — a ball that rolls, a candle that goes
 * out, a doll that appears in a room — has to exist as its own object. These
 * are those objects.
 *
 * See ./manifest.ts for the registry and ./doll.ts, ./candle.ts and ./ball.ts
 * for the models.
 */

export { createDoll } from './doll.js';
export { createCandle } from './candle.js';
export { createBall } from './ball.js';
export { PROP_FACTORIES } from './manifest.js';
export type { CandleProp } from './candle.js';
export type { SpawnableProp } from './manifest.js';
