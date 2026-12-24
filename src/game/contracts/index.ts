/**
 * Public surface of the contract generator.
 *
 * This is the only entry point the rest of the game may import.
 *
 * The generator builds a whole contract at once - a building, a ghost, a
 * tier, a kind of contract, the readings the ghost leaves and the money the
 * night pays - and refuses to hand over one it cannot prove:
 *
 *   finishable  the objective can be completed in that building
 *   solvable    the readings name that ghost and no other one
 *   hauntable   the ghost has a room of its own there, or the contract says
 *               plainly that it has not
 *   paid        the award is exactly what the rules pay for that night
 *
 * A caller asks for a contract and gets one of two answers: a contract with
 * its four proofs attached, or a refusal with the reason in plain words.
 */

export { clearContractLevels, generateContract } from './generator.js';
export type { ContractOptions, ContractRequest } from './generator.js';

export {
  canWalkTo,
  clearOfProps,
  entranceRoom,
  proveFinishable,
  reachFailure,
  roomAtHeight,
} from './finishing.js';
export type { FinishInput, FinishResult } from './finishing.js';

export {
  identifyingReadings,
  obtainableReadings,
  readingObstacle,
  readingObstacles,
  toolForReading,
  toolsForReadings,
} from './readings.js';

export type {
  Contract,
  ContractItem,
  ContractProof,
  ContractRefusal,
  ContractResult,
  ProofId,
  RefusalCode,
} from './types.js';
