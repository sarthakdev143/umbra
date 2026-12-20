/**
 * Remote player avatars.
 *
 * A simple humanoid rig (head, torso, arms, legs) with a nameplate. It is deliberately
 * understated — in a dark room a human silhouette reading as a silhouette is more
 * convincing than a detailed character that catches the eye.
 */

import * as THREE from 'three';

export class RemoteAvatar {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private nameplate: THREE.Sprite;
  private armL!: THREE.Mesh;
  private armR!: THREE.Mesh;
  private legL!: THREE.Mesh;
  private legR!: THREE.Mesh;
  private nameTexture: THREE.CanvasTexture | null = null;
  private torchLens!: THREE.MeshStandardMaterial;
  private bodyMat!: THREE.MeshStandardMaterial;
  private headMesh!: THREE.Mesh;
  private torchGroup!: THREE.Group;
  private flashlightOn = true;
  private pitchTarget = 0;
  private pitchAmt = 0;
  private crouchTarget = 0;
  private crouchAmt = 0;
  private dead = false;
  private visibleWanted = true;
  private target = new THREE.Vector3();
  private targetYaw = 0;
  private speed = 0;

  constructor(
    private readonly color: number,
    name: string,
  ) {
    const mat = new THREE.MeshStandardMaterial({
      color: this.color,
      roughness: 0.85,
      metalness: 0.02,
    });
    this.bodyMat = mat;
    const skin = new THREE.MeshStandardMaterial({
      color: 0xb9a48c,
      roughness: 0.9,
    });
    // The reflective band on the jacket. It is the one warm colour in the
    // game and it is on the thing the player has to find in the dark: a
    // teammate has to be readable across a room without a nameplate.
    const hiVis = new THREE.MeshStandardMaterial({
      color: 0xffb454,
      roughness: 0.5,
      metalness: 0.02,
      emissive: 0x4a3110,
      emissiveIntensity: 0.7,
    });
    // The torch in the investigator's hand: a dark barrel and a lit lens.
    const torchBody = new THREE.MeshStandardMaterial({
      color: 0x2b2d31,
      roughness: 0.45,
      metalness: 0.4,
      emissive: 0x0a0b0d,
      emissiveIntensity: 0.3,
    });
    const torchLens = new THREE.MeshStandardMaterial({
      color: 0x241c10,
      roughness: 0.25,
      metalness: 0.1,
      emissive: 0xffcf86,
      emissiveIntensity: 2.4,
    });
    // The haversack on the back: the silhouette of somebody carrying
    // equipment, and the only way to tell which way they are facing.
    const bag = new THREE.MeshStandardMaterial({
      color: 0x2f3339,
      roughness: 0.92,
      metalness: 0.02,
    });

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), skin);
    head.position.y = 1.62;
    this.headMesh = head;
    head.castShadow = true;

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.42, 6, 12), mat);
    torso.position.y = 1.2;
    torso.castShadow = true;

    const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.18, 6, 10), mat);
    hips.position.y = 0.86;
    hips.castShadow = true;

    const armGeo = new THREE.CapsuleGeometry(0.055, 0.5, 4, 8);
    const armL = new THREE.Mesh(armGeo, mat);
    armL.position.set(0.24, 1.16, 0);
    armL.castShadow = true;
    const armR = new THREE.Mesh(armGeo, mat);
    armR.position.set(-0.24, 1.16, 0);
    armR.castShadow = true;

    const legGeo = new THREE.CapsuleGeometry(0.072, 0.62, 4, 8);
    const legL = new THREE.Mesh(legGeo, mat);
    legL.position.set(0.095, 0.44, 0);
    legL.castShadow = true;
    const legR = new THREE.Mesh(legGeo, mat);
    legR.position.set(-0.095, 0.44, 0);
    legR.castShadow = true;

    // The reflective band across the chest.
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.175, 0.05, 18),
      hiVis,
    );
    band.position.y = 1.33;
    band.castShadow = true;

    // The haversack, behind the shoulders.
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.14), bag);
    pack.position.set(0, 1.12, 0.16);
    pack.castShadow = true;

    // The torch, in the right hand, pointing where the investigator walks.
    // It is a child of the arm, so it swings with the walk cycle.
    const torch = new THREE.Group();
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.019, 0.14, 12),
      torchBody,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = -0.05;
    barrel.castShadow = true;
    const torchHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.027, 0.019, 0.05, 14),
      torchBody,
    );
    torchHead.rotation.x = Math.PI / 2;
    torchHead.position.z = -0.135;
    torchHead.castShadow = true;
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.008, 14),
      torchLens,
    );
    this.torchLens = torchLens;
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -0.162;
    torch.add(barrel, torchHead, lens);
    torch.position.set(0, -0.27, -0.02);
    torch.rotation.x = -0.12;
    this.torchGroup = torch;
    armR.add(torch);

    this.armL = armL;
    this.armR = armR;
    this.legL = legL;
    this.legR = legR;
    this.body.add(head, torso, hips, armL, armR, legL, legR);
    this.body.add(band, pack);
    this.group.add(this.body);

    this.nameplate = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
    );
    this.nameplate.position.y = 1.95;
    this.nameplate.scale.set(0.78, 0.2, 1);
    this.group.add(this.nameplate);
    this.setName(name);
  }

  setName(name: string): void {
    // No DOM in the headless inspectors: the plate simply stays blank
    // there instead of throwing on canvas creation.
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // The plate is drawn around the name rather than across the whole
      // canvas, so a short name does not sit on a wide black slab.
      const label = name.slice(0, 14).toUpperCase();
      ctx.font = '600 26px ui-monospace, monospace';
      const width = Math.min(248, ctx.measureText(label).width + 22);
      const left = (256 - width) / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(6, 6, 9, 0.62)';
      ctx.fillRect(left, 12, width, 40);
      ctx.fillStyle = '#ffb454';
      ctx.fillText(label, 128, 32);
    }
    this.nameTexture?.dispose();
    this.nameTexture = new THREE.CanvasTexture(canvas);
    this.nameTexture.needsUpdate = true;
    (this.nameplate.material as THREE.SpriteMaterial).map = this.nameTexture;
    (this.nameplate.material as THREE.SpriteMaterial).needsUpdate = true;
  }

  /** Set the authoritative target transform; the avatar eases toward it. */
  setTarget(x: number, y: number, z: number, yaw: number): void {
    this.target.set(x, y, z);
    this.targetYaw = yaw;
  }

  update(dt: number): void {
    const p = this.group.position;
    const dx = this.target.x - p.x;
    const dz = this.target.z - p.z;
    const dist = Math.hypot(dx, dz);
    this.speed = dist / Math.max(dt, 1e-4);
    const k = Math.min(1, dt * 14);
    p.x += dx * k;
    p.y += (this.target.y - p.y) * k;
    p.z += dz * k;

    let d = (this.targetYaw - this.group.rotation.y) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.group.rotation.y += d * Math.min(1, dt * 10);

    // Walk cycle.
    const stride = Math.min(1, this.speed / 3.2);
    const t = performance.now() * 0.001;
    const swing = Math.sin(t * 7) * 0.5 * stride;
    this.armR.rotation.x = swing;
    this.legL.rotation.x = -swing;
    this.legR.rotation.x = -swing * 0.8;
    this.armL.rotation.x = swing * 0.8;
    // Crouch is derived every frame from the replicated flag: the body
    // sinks and compresses smoothly, and stands back up on its own when
    // the flag clears instead of sticking crouched.
    this.crouchAmt += (this.crouchTarget - this.crouchAmt) * Math.min(1, dt * 10);
    this.body.position.y =
      Math.abs(Math.sin(t * 7)) * 0.035 * stride - 0.42 * this.crouchAmt;
    this.body.scale.y = 1 - 0.28 * this.crouchAmt;
    // Aim pitch is derived every frame like crouch: peer pitch>0 aims up
    // (the controller applies it as cam.rotateX(pitch)), so a positive
    // rotation.x lifts the torch with it. The head pitches around its
    // own centre; the torch pitches on its base carry angle.
    this.pitchAmt += (this.pitchTarget - this.pitchAmt) * Math.min(1, dt * 10);
    this.headMesh.rotation.x = this.pitchAmt;
    this.torchGroup.rotation.x = -0.12 + this.pitchAmt;
    // The lens follows the remote torch state, never stuck lit.
    this.torchLens.emissiveIntensity = this.flashlightOn ? 2.4 : 0.05;
    // Dead investigators are not standing in the room: visibility is
    // derived last so a caller's setVisible(true) cannot resurrect them.
    this.group.visible = this.visibleWanted && !this.dead;
  }

  /**
   * The remote investigator's identity, applied after construction when
   * the snapshot or hello finally names them: nameplate text and the
   * jacket colour both come from here, so a bot or peer is who their
   * roster entry says they are instead of the construction defaults.
   */
  setIdentity(name: string, color: number | string): void {
    this.setName(name);
    this.bodyMat.color.set(color as THREE.ColorRepresentation);
  }

  /** Whether the remote investigator's torch is on (from their frame). */
  setFlashlight(on: boolean): void {
    this.flashlightOn = on;
  }

  /**
   * Where the remote investigator is aiming (from their pose, radians;
   * positive is up, as in the controller). Clamped to ±90 degrees here
   * so a wild claim cannot fold the figure backwards.
   */
  setPitch(pitch: number): void {
    this.pitchTarget = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch));
  }

  /** Whether the remote investigator is crouching (from their pose). */
  setCrouch(crouched: boolean): void {
    this.crouchTarget = crouched ? 1 : 0;
  }

  /** Whether the remote investigator is down (from their pose). */
  setDead(dead: boolean): void {
    this.dead = dead;
  }

  setVisible(v: boolean): void {
    this.visibleWanted = v;
    this.group.visible = v && !this.dead;
  }

  dispose(): void {
    this.nameTexture?.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
