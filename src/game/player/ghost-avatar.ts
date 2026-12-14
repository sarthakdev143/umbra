/**
 * The ghost's body.
 *
 * The ghost is a presence rather than a character, but it still has to read.
 * A pale figure on a pale wall is nothing at all, so the shape is nearly black:
 * what the player sees is a dark silhouette with a pale face and two cold eyes,
 * the way the thing is meant to be seen. It turns to face whoever is looking,
 * because a ghost that is always looking away is only a shape.
 */

import * as THREE from 'three';

export class GhostAvatar {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private material: THREE.MeshStandardMaterial;
  private faceMaterial: THREE.MeshStandardMaterial;
  private eyeMaterial: THREE.MeshBasicMaterial;
  private halo: THREE.Mesh;
  private lastY = 0;

  constructor(color = 0xd8e4f0) {
    // The body: almost black, with a cold light in it so it is never a hole
    // in the picture.
    this.material = new THREE.MeshStandardMaterial({
      color: 0x070a10,
      emissive: 0x16222f,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.9,
      roughness: 0.9,
      metalness: 0,
      depthWrite: false,
    });

    // The face: the one pale thing in the room.
    this.faceMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: 0x6d8296,
      emissiveIntensity: 0.28,
      transparent: true,
      opacity: 0.9,
      roughness: 0.6,
      metalness: 0,
      depthWrite: false,
    });

    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.17, 0.5, 6, 12),
      this.material,
    );
    torso.position.y = 1.15;

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 14, 12),
      this.faceMaterial,
    );
    head.position.set(0, 1.62, 0);
    head.scale.set(0.86, 1.05, 0.92);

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

    // Two cold eyes. They only burn when the ghost is hunting.
    this.eyeMaterial = new THREE.MeshBasicMaterial({
      color: 0xd6e8ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const eyeGeo = new THREE.SphereGeometry(0.022, 8, 6);
    const eyeL = new THREE.Mesh(eyeGeo, this.eyeMaterial);
    eyeL.position.set(0.045, 1.645, -0.115);
    const eyeR = new THREE.Mesh(eyeGeo, this.eyeMaterial);
    eyeR.position.set(-0.045, 1.645, -0.115);
    this.body.add(eyeL, eyeR);

    // A faint glow so the ghost reads as wrong, not just dark.
    //
    // The glow is a rim and not a ball. A plain sphere of light is a solid
    // disc of colour with a hard circular edge, which put a bubble around the
    // ghost and hid the figure inside it. The rim catches the light at the
    // edge of the shape and leaves the middle dark, so the ghost reads as a
    // silhouette with a cold outline.
    this.halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 20, 14),
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0x8fbde8) },
          uOpacity: { value: 0.5 },
        },
        vertexShader: [
          'varying vec3 vNormal;',
          'varying vec3 vView;',
          'void main() {',
          '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
          '  vNormal = normalize(normalMatrix * normal);',
          '  vView = normalize(-mv.xyz);',
          '  gl_Position = projectionMatrix * mv;',
          '}',
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor;',
          'uniform float uOpacity;',
          'varying vec3 vNormal;',
          'varying vec3 vView;',
          'void main() {',
          '  float rim = pow(',
          '    1.0 - abs(dot(normalize(vNormal), normalize(vView))),',
          '    2.2',
          '  );',
          '  gl_FragColor = vec4(uColor, uOpacity * rim);',
          '}',
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    );
    this.halo.position.y = 1.2;

    this.group.add(this.body, this.halo);
    this.group.name = 'ghost';
    this.group.visible = false;
  }

  /**
   * Move the ghost to its simulated position, turn it towards the viewer and
   * fade it in or out.
   */
  update(
    pos: { x: number; y: number; z: number },
    mode: string,
    visible: boolean,
    dt: number,
    viewer?: { x: number; y: number; z: number },
  ): void {
    this.group.position.set(pos.x, pos.y, pos.z);
    const hunting = mode === 'hunt';
    const target = visible ? (hunting ? 0.98 : 0.85) : 0;
    const current = this.material.opacity;
    const next = current + (target - current) * Math.min(1, dt * 3);
    this.material.opacity = next;
    this.faceMaterial.opacity = next;
    this.eyeMaterial.opacity = next * (hunting ? 0.95 : 0.12);
    (this.halo.material as THREE.ShaderMaterial).uniforms.uOpacity.value = visible
      ? 0.5
      : 0.05;
    this.group.visible = next > 0.03;

    // It turns to face whoever is looking at it.
    if (viewer) {
      const dx = viewer.x - this.group.position.x;
      const dz = viewer.z - this.group.position.z;
      if (Math.hypot(dx, dz) > 0.05) {
        // The face looks down -Z, the same way the camera does.
        this.body.rotation.y = Math.atan2(-dx, -dz);
      }
    }

    // It drifts as it moves.
    this.lastY = pos.y;
    this.body.position.y = Math.sin(performance.now() * 0.0011) * 0.05;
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
