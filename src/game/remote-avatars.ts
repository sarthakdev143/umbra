/**
 * The remote investigators' avatars: built on first sight, driven by the
 * room's last-heard poses and advanced each frame.
 *
 * The host hands in a view of the state each field reads or writes (the pose
 * source, this machine's own id, the avatar map it owns and the scene), so
 * this module needs nothing back from main.ts. The map stays in the host
 * because teardown, the peer-leave handler and the snapshot existence check
 * read it.
 */

import type { Scene } from 'three';
import type { RemotePose } from './session';
import { RemoteAvatar } from './player/avatar';
import { t } from './text';

/** The host state the remote avatar beat reads and writes. */
export interface RemoteAvatarsView {
  /** Other machines' last-heard poses, keyed by player id. */
  remotePoses(): Readonly<Record<string, RemotePose>>;
  /** This machine's own player id. */
  selfId(): string;
  /** The remote avatars by player id, owned by the host. */
  avatars(): Map<string, RemoteAvatar>;
  /** The scene each avatar mounts into. */
  scene(): Scene | null | undefined;
}

/** The avatar for a remote investigator, built on first sight hidden in the scene. */
export function ensureAvatar(view: RemoteAvatarsView, id: string): RemoteAvatar {
  const avatars = view.avatars();
  let a = avatars.get(id);
  if (!a) {
    a = new RemoteAvatar(0x8fa3b8, t('common.player.defaultName'));
    a.group.visible = false;
    view.scene()?.add(a.group);
    avatars.set(id, a);
  }
  return a;
}

/**
 * Apply the room's last-heard poses to their avatars, then advance every
 * avatar's animation. A dead investigator's avatar hides itself on update.
 */
export function updateRemoteAvatars(view: RemoteAvatarsView, dt: number): void {
  const poses = view.remotePoses();
  const selfId = view.selfId();
  for (const id in poses) {
    if (id === selfId) continue;
    const a = ensureAvatar(view, id);
    const p = poses[id] as RemotePose;
    a.setTarget(p.x, p.y, p.z, p.yaw);
    a.setCrouch(p.crouch);
    a.setDead(p.dead);
    a.setPitch(p.pitch);
    a.setFlashlight(p.flashlightOn);
    a.setCarrying(p.carryingTool ?? null);
    a.setVisible(true);
  }
  for (const a of view.avatars().values()) a.update(dt);
}
