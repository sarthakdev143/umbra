/**
 * The ghost's body.
 *
 * The silhouette
 * -------------
 * A shrouded, hooded figure, 1.94 m from the floorboards to the peak of the
 * cowl:
 *
 *   - a robe, lathed from one continuous profile, that narrows to 0.44 m
 *     across at the waist and flares out to a hem 0.60 m across at the floor;
 *   - shoulders 0.50 m across at 1.38 m, where the cowl rises out of them and
 *     peaks at 1.94 m;
 *   - a 60 degree gap cut into the front of the cowl, closed above the face
 *     by a brow, so what is left between them is a hollow;
 *   - a dark ellipsoid inside that hollow, so the face is a void and never a
 *     pale ball on a stick;
 *   - two cold eyes floating in the void, the only bright things on it;
 *   - two sleeves hanging at the sides, so the shape reads as a person.
 *
 * Why the old body failed
 * -----------------------
 * It was a capsule for a torso, a pale sphere for a head and a ConeGeometry
 * for a skirt. A cone with a flat base is a traffic cone and a pale sphere on
 * a stick is a lollipop: together they read as a piece of road equipment
 * rather than a presence in the room. The cone's base also floated: it stopped
 * 0.10 m above the floor and the body drifted another 0.05 m up and down, so
 * the figure hung in the air over the floorboards with a hard edge under it.
 *
 * How the hem dissolves
 * ---------------------
 * The robe reaches a little below the floor and the fragment shader fades the
 * alpha of everything below 0.22 m, so the bottom of the robe melts into the
 * floorboards instead of ending in a rim of geometry. The fade is keyed off
 * the mesh's own Y, which is why every piece of the figure is modelled at its
 * true height above the floor rather than positioned around a local origin.
 *
 * Where the floor is
 * ------------------
 * The controller copies the finished floor height of the room the ghost is in
 * (room.baseY, and the navigation grid's waypoints) into the ghost's
 * position, so the group origin sits exactly on the floorboards and local
 * y = 0 is the floor. The hem is modelled to land there.
 */

import * as THREE from 'three';

/** The robe: radius and height above the floor, hem first. */
const ROBE_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.0, -0.03],
  [0.13, -0.02],
  [0.215, 0.005],
  [0.275, 0.07],
  [0.3, 0.18],
  [0.298, 0.29],
  [0.283, 0.43],
  [0.258, 0.59],
  [0.236, 0.76],
  [0.222, 0.92],
  [0.218, 1.07],
  [0.228, 1.2],
  [0.246, 1.31],
  [0.252, 1.38],
  [0.238, 1.44],
  [0.17, 1.49],
  [0.13, 1.51],
];

/** The cowl: radius and height above the floor, shoulders first. */
const HOOD_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.215, 1.38],
  [0.222, 1.47],
  [0.22, 1.56],
  [0.206, 1.64],
  [0.182, 1.72],
  [0.15, 1.8],
  [0.108, 1.87],
  [0.055, 1.92],
  [0.0, 1.94],
];

/** Index of the cowl profile point that is the rim of the face opening. */
const COWL_RIM = 3;

/** How wide the gap cut into the front of the cowl is, in radians. */
const FACE_GAP = Math.PI / 3;

/**
 * How fast the ghost resolves when it is found, and how fast it goes away.
 *
 * The two are not the same on purpose. A ghost that appears and disappears
 * at one speed strobes: the torch beam has an edge, a ghost on that edge is
 * caught and lost several times a second, and the picture flickers. Resolving
 * quickly and dissolving slowly means the shape holds for a moment after the
 * beam has moved off it, and the beam catches it as a fade rather than as a
 * switch.
 */
const RESOLVE_RATE = 7;
const DISSOLVE_RATE = 1.6;
/**
 * The dissolve is slower during a hunt.
 *
 * A ghost that vanishes in the middle of a hunt is the Phantom's tell, and
 * the player has to see it happen.
 */
const HUNT_DISSOLVE_RATE = 0.9;

/** How opaque a ghost is that is only walking the building. */
const ROAM_OPACITY = 0.85;
/** How opaque a ghost is that is hunting. */
const HUNT_OPACITY = 0.98;

/** Within this many metres a ghost is as solid as it ever is. */
const NEAR_DISTANCE = 3;
/** Beyond this many metres a ghost is a shape rather than a body. */
const FAR_DISTANCE = 16;
/** How much of itself a ghost keeps at the far end of that distance. */
const FAR_OPACITY = 0.3;

/** Height at which the robe has faded away completely. */
const HEM_LOW = 0;

/** Height at which the robe is solid again. */
const HEM_HIGH = 0.22;

/** Turns [radius, height] pairs into the points a lathe revolves. */
function lathePoints(
  profile: ReadonlyArray<readonly [number, number]>,
): THREE.Vector2[] {
  const points: THREE.Vector2[] = [];
  for (const [radius, height] of profile) {
    points.push(new THREE.Vector2(radius, height));
  }
  return points;
}

/** A smooth 0..1 with no kink at either end. */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class GhostAvatar {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  /**
   * How resolved the ghost is right now, 0..1.
   *
   * This is the fade. The game says whether the ghost is there, and the
   * picture moves between there and not there on its own, so the ghost never
   * pops.
   */
  private resolution = 0;
  private material: THREE.MeshStandardMaterial;
  private voidMaterial: THREE.MeshStandardMaterial;
  private eyeMaterial: THREE.MeshBasicMaterial;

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
      // The cowl has to be seen from the inside: the hollow under the hood is
      // the face, and the player has to be able to look into it.
      side: THREE.DoubleSide,
    });
    // A cold light along the edges of the shape. The middle stays dark and
    // the outline catches the light, which is what makes a black figure read
    // against a dark wall.
    //
    // A glow around the whole ghost was tried first and it was wrong: a
    // sphere of light in front of a figure is a bubble, not a ghost.
    //
    // The same patch dissolves the hem. Everything below the hem band fades
    // out, so the robe melts into the floorboards instead of ending on a rim
    // of geometry. The fade is read off the mesh's own Y, which is why every
    // piece of the figure is modelled at its true height above the floor.
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uRim = { value: new THREE.Color(0x9fc6f0) };
      shader.uniforms.uHemLow = { value: HEM_LOW };
      shader.uniforms.uHemHigh = { value: HEM_HIGH };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vLocalY;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvLocalY = position.y;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform vec3 uRim;',
            'uniform float uHemLow;',
            'uniform float uHemHigh;',
            'varying float vLocalY;',
          ].join('\n'),
        )
        .replace(
          '#include <emissivemap_fragment>',
          [
            '#include <emissivemap_fragment>',
            'float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);',
            'totalEmissiveRadiance += uRim * rim * 1.7;',
          ].join('\n'),
        )
        .replace(
          '#include <alphatest_fragment>',
          [
            '#include <alphatest_fragment>',
            'diffuseColor.a *= smoothstep(uHemLow, uHemHigh, vLocalY);',
          ].join('\n'),
        );
    };

    // The hollow under the hood. It does not rim and it barely glows: the
    // face is a hole in the figure, not a mask painted on it.
    this.voidMaterial = new THREE.MeshStandardMaterial({
      color: 0x02040a,
      emissive: 0x060a12,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.9,
      roughness: 1,
      metalness: 0,
      depthWrite: false,
    });

    // Two cold eyes. They only burn when the ghost is hunting.
    this.eyeMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // The robe: one lathe, so the silhouette curves all the way from the
    // shoulders to the floor instead of meeting it in a hard edge.
    const robe = new THREE.Mesh(
      new THREE.LatheGeometry(lathePoints(ROBE_PROFILE), 24),
      this.material,
    );

    // The cowl: a shell that wraps the head with a gap at the front, and a
    // brow that closes that gap above the face. What is left between the two
    // is the hollow the eyes float in.
    const hoodShell = new THREE.Mesh(
      new THREE.LatheGeometry(
        lathePoints(HOOD_PROFILE),
        24,
        Math.PI + FACE_GAP / 2,
        Math.PI * 2 - FACE_GAP,
      ),
      this.material,
    );
    const hoodBrow = new THREE.Mesh(
      new THREE.LatheGeometry(
        lathePoints(HOOD_PROFILE.slice(COWL_RIM)),
        12,
        Math.PI - FACE_GAP / 2,
        FACE_GAP,
      ),
      this.material,
    );

    // The void in the hollow, set back inside the cowl so the opening keeps
    // its depth.
    const voidGeo = new THREE.SphereGeometry(1, 16, 12);
    voidGeo.scale(0.115, 0.15, 0.11);
    const faceVoid = new THREE.Mesh(voidGeo, this.voidMaterial);
    faceVoid.position.set(0, 1.5, 0);

    // The sleeves: the arms under the robe. They are modelled at their true
    // height so the hem fade can never reach them.
    const sleeveGeo = new THREE.CapsuleGeometry(0.045, 0.4, 4, 10);
    sleeveGeo.translate(0, 1.09, 0);
    const sleeveL = new THREE.Mesh(sleeveGeo, this.material);
    sleeveL.position.set(0.23, 0, 0);
    const sleeveR = new THREE.Mesh(sleeveGeo, this.material);
    sleeveR.position.set(-0.23, 0, 0);

    // Two cold eyes in the hollow.
    const eyeGeo = new THREE.SphereGeometry(0.022, 8, 6);
    const eyeL = new THREE.Mesh(eyeGeo, this.eyeMaterial);
    eyeL.position.set(0.045, 1.545, -0.105);
    const eyeR = new THREE.Mesh(eyeGeo, this.eyeMaterial);
    eyeR.position.set(-0.045, 1.545, -0.105);

    this.body.add(robe, hoodShell, hoodBrow, faceVoid, sleeveL, sleeveR, eyeL, eyeR);

    // These are painted in a fixed order rather than left to the depth sort:
    // the hollow over the cowl, then the eyes over the hollow.
    faceVoid.renderOrder = 1;
    eyeL.renderOrder = 2;
    eyeR.renderOrder = 2;

    this.group.add(this.body);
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

    // The fade is continuous: the ghost resolves as the beam catches it and
    // it dissolves again when the beam lets go, and it never jumps between
    // the two.
    const target = visible ? 1 : 0;
    const rate = visible ? RESOLVE_RATE : hunting ? HUNT_DISSOLVE_RATE : DISSOLVE_RATE;
    this.resolution += (target - this.resolution) * Math.min(1, dt * rate);

    // A ghost that is far away is a shape rather than a body, so the picture
    // holds it back as the distance grows.
    let falloff = 1;
    if (viewer !== undefined) {
      const d = Math.hypot(viewer.x - pos.x, viewer.z - pos.z);
      falloff =
        FAR_OPACITY +
        (1 - FAR_OPACITY) * (1 - smoothstep(NEAR_DISTANCE, FAR_DISTANCE, d));
    }

    const next = this.resolution * falloff * (hunting ? HUNT_OPACITY : ROAM_OPACITY);
    this.material.opacity = next;
    this.voidMaterial.opacity = next;
    this.eyeMaterial.opacity = next * (hunting ? 0.95 : 0.12);
    this.group.visible = next > 0.02;

    // It turns to face whoever is looking at it.
    if (viewer) {
      const dx = viewer.x - this.group.position.x;
      const dz = viewer.z - this.group.position.z;
      if (Math.hypot(dx, dz) > 0.05) {
        // The face looks down -Z, the same way the camera does.
        const wanted = Math.atan2(-dx, -dz);
        // It turns rather than snaps: a shape that spins round to face you
        // reads as a prop on a turntable.
        let delta = wanted - this.body.rotation.y;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        this.body.rotation.y += delta * Math.min(1, dt * 6);
      }
    }

    // It drifts as it moves: a small lift and a slow lean. The robe reaches
    // below the floor, so the lift never opens a gap under the figure and the
    // hem stays where the floor is.
    const drift = performance.now() * 0.0011;
    this.body.position.y = Math.sin(drift) * 0.025;
    this.body.rotation.z = Math.sin(drift * 0.63) * 0.018;
    this.body.rotation.x = Math.cos(drift * 0.47) * 0.012;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}
