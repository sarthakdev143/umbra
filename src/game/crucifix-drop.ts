/**
 * Dropping a remote investigator's raised crucifix, moved out of main.ts.
 *
 * The host hands in a view of the raised-crucifix registry, so this module
 * owns the drop order and needs nothing back from main.ts. The registry array
 * itself stays main-owned: session acts push raises onto it, teardown clears
 * it and the ghost context reads it, so those readers and the drop share one
 * list. Only presence peer-leave and the crucifix down-report call the drop.
 */

import type { Vec3 } from '../core/types';

/** One raised crucifix the host is protecting against. */
export interface RemoteCrucifix {
  pos: Vec3;
  radius: number;
  by: string;
}

/** The host state the crucifix drop reads and removes from. */
export interface CrucifixDropView {
  /** The live list of raised remote crucifixes on the host. */
  remoteCrucifix(): RemoteCrucifix[];
}

/**
 * Take an investigator's raised crucifix off the host's list.
 *
 * The list holds what the investigators are holding right now. A crucifix
 * that was put away, or that burned down near the ghost, is not on it any
 * more, and the ghost must not be held off by it.
 *
 * @param view the host state holding the registry
 * @param playerId the investigator whose crucifix is no longer raised
 */
export function dropRemoteCrucifix(view: CrucifixDropView, playerId: string): void {
  const list = view.remoteCrucifix();
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].by === playerId) list.splice(i, 1);
  }
}
