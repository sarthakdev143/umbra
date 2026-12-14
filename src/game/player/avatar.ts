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
    const skin = new THREE.MeshStandardMaterial({
      color: 0xb9a48c,
      roughness: 0.9,
    });

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), skin);
    head.position.y = 1.62;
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

    this.armL = armL;
    this.armR = armR;
    this.legL = legL;
    this.legR = legR;
    this.body.add(head, torso, hips, armL, armR, legL, legR);
    this.group.add(this.body);

    this.nameplate = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
    );
    this.nameplate.position.y = 1.95;
    this.nameplate.scale.set(0.9, 0.22, 1);
    this.group.add(this.nameplate);
    this.setName(name);
  }

  setName(name: string): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.font = '600 28px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 8, 256, 48);
      ctx.fillStyle = '#ffb454';
      ctx.fillText(name.slice(0, 14).toUpperCase(), 128, 40);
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
    this.body.position.y = Math.abs(Math.sin(t * 7)) * 0.035 * stride;
  }

  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  dispose(): void {
    this.nameTexture?.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
