/**
 * The ghost's body.
 *
 * The ghost is a presence rather than a character: a pale, barely-there figure that
 * only resolves when it is close, in the torch beam, or hunting. It fades in and out
 * with its own visibility so the player can never be sure where it is.
 */

import * as THREE from 'three';

export class GhostAvatar {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private material: THREE.MeshStandardMaterial;
  private halo: THREE.Mesh;
  private lastY = 0;

  constructor(color = 0xd8e4f0) {
    this.material = new THREE.MeshStandardMaterial({
      color,
      emissive: 0x2a3440,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.82,
      roughness: 0.55,
      metalness: 0,
      depthWrite: false,
    });

    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.17, 0.5, 6, 12),
      this.material,
    );
    torso.position.y = 1.15;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), this.material);
    head.position.y = 1.62;

    const skirt = new THREE.Mesh(
      new THREE.ConeGeometry(0.26, 0.7, 12, 1, true),
      this.material,
    );
    skirt.position.y = 0.45;

    const armGeo = new THREE.CapsuleGeometry(0.05, 0.46, 4, 8);
    const armL = new THREE.Mesh(armGeo, this.material);
    armL.position.set(0.22, 1.12, 0);
    const armR = new THREE.Mesh(armGeo, this.material);
    armR.position.set(-0.22, 1.12, 0);

    this.body.add(torso, head, skirt, armL, armR);

    // A faint glow so the ghost reads as wrong, not just pale.
    this.halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 12, 10),
      new THREE.MeshBasicMaterial({
        color: 0x9fc4e8,
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.halo.position.y = 1.2;

    this.group.add(this.body, this.halo);
    this.group.name = 'ghost';
    this.group.visible = false;
  }

  /** Move the ghost to its simulated position and fade it in or out. */
  update(
    pos: { x: number; y: number; z: number },
    mode: string,
    visible: boolean,
    dt: number,
  ): void {
    this.group.position.set(pos.x, pos.y, pos.z);
    const hunting = mode === 'hunt';
    const target = visible ? (hunting ? 0.95 : 0.72) : 0;
    const current = this.material.opacity;
    const next = current + (target - current) * Math.min(1, dt * 3);
    this.material.opacity = next;
    (this.halo.material as THREE.MeshBasicMaterial).opacity = visible ? 0.12 : 0.02;
    this.group.visible = next > 0.03;

    // It drifts as it moves.
    this.lastY = pos.y;
    this.body.position.y = Math.sin(performance.now() * 0.0011) * 0.05;
    this.body.rotation.y += dt * (hunting ? 0.9 : 0.25);
    this.halo.scale.setScalar(1 + Math.sin(performance.now() * 0.002) * 0.08);
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}
