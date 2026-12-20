/**
 * The ghost's body.
 *
 * The silhouette
 * -------------
 * A shrouded, hooded figure, 1.99 m from the floorboards to the peak of the
 * cowl:
 *
 *   - a robe, lathed from one continuous profile, that narrows to 0.42 m
 *     across at the waist, flares to a hem 0.67 m across, and carries
 *     shoulders 0.57 m wide at 1.35 m;
 *   - a cowl that rises out of those shoulders narrower than them (0.41 m
 *     across) and came to a soft point at 1.99 m, so the head reads as a
 *     hood over a body rather than the top of an egg;
 *   - a 60 degree gap cut into the front of the cowl, closed above the face
 *     by a brow, so what is left between them is a hollow;
 *   - a dark ellipsoid filling that hollow, so the face is a void and never a
 *     pale ball on a stick;
 *   - two cold eyes floating in the void, the only bright things on it;
 *   - two sleeves hanging at the sides, proud of the robe, so the shape reads
 *     as a person.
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
 * Why the silhouette was a scatter of shards
 * -------------------------------------
 * The figure was five meshes: the robe, the cowl, the brow and the two
 * sleeves, each with its own cold rim around it, all of them translucent and
 * all of them drawn over each other. What the player saw was therefore a set
 * of bright-edged pieces lying on top of one another rather than a person,
 * and a player photographed shards.
 *
 * The parts are one surface and one draw call now, so the rim belongs to the
 * figure and not to its pieces. The robe is dark grey rather than black as
 * well: the cold rim is an emissive edge, and on a body that is almost black
 * it was the only thing there was to see, while the torch's light had
 * nothing to land on and the robe was a hole in the picture. A body that
 * reflects a little of the light is cloth, and cloth in a torch beam reads.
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
 *
 * How the body moves
 * -----------------
 * The ghost is simulated on the host and nowhere else, so a client never
 * decides where the ghost is: it is told. What the client was doing was
 * drawing that position as it arrived, so a position that came late or came
 * in one piece put the body in a new place in a single frame and the ghost
 * teleported across the room.
 *
 * The body is therefore given the last position it was told about and the
 * time it was seen, and it draws itself moving there: the gap between the
 * body and the position closes at a bounded pace, so the picture glides
 * whether the room speaks fifteen times a second or sixty. A gap too large
 * to be a correction is not walked at all - the body is simply there,
 * because a body that slid across the building for three seconds is worse
 * than one that blinks.
 *
 * Why the rim is front-only
 * -------------------------
 * Every lathed part has an inside as well as an outside, and the rim glow
 * used to be added to both. The inside of the cowl and the far wall of the
 * robe therefore lit up pale blue as well, and what the player saw was a
 * washed-out glowing shell rather than a dark figure with a lit outline. The
 * rim is now added only where the surface faces the viewer and only with a
 * tight falloff, so the body stays dark and the outline is what catches the
 * light. Inside the cowl the hollow is filled by a larger void so no lit
 * inner cloth shows through around the eyes.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The robe: radius and height above the floor, hem first. */
const ROBE_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.0, -0.03],
  [0.14, -0.02],
  [0.24, 0.005],
  [0.305, 0.06],
  [0.335, 0.16],
  [0.33, 0.27],
  [0.288, 0.42],
  [0.252, 0.6],
  [0.224, 0.78],
  [0.208, 0.94],
  [0.21, 1.06],
  [0.222, 1.17],
  [0.252, 1.27],
  [0.285, 1.35],
  [0.282, 1.39],
  [0.25, 1.43],
  [0.195, 1.46],
  [0.15, 1.475],
];

/** The cowl: radius and height above the floor, shoulders first. */
const HOOD_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.19, 1.4],
  [0.202, 1.48],
  [0.208, 1.56],
  [0.198, 1.64],
  [0.178, 1.73],
  [0.14, 1.82],
  [0.088, 1.9],
  [0.032, 1.965],
  [0.0, 1.99],
];

/**
 * The cowl leans forward a little over the face, like cloth with a weight on
 * the brow. The base of the cowl stays on the shoulders and the peak comes
 * forward, which breaks the symmetrical dome.
 */
const HOOD_TILT = -0.06;
const HOOD_PIVOT_Y = 1.4;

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
const ROAM_OPACITY = 0.9;
/** How opaque a ghost is that is hunting. */
const HUNT_OPACITY = 1;

/** Within this many metres a ghost is as solid as it ever is. */
const NEAR_DISTANCE = 3.5;
/** Beyond this many metres a ghost is a shape rather than a body. */
const FAR_DISTANCE = 16;
/** How much of itself a ghost keeps at the far end of that distance. */
const FAR_OPACITY = 0.35;

/**
 * Above this opacity the figure writes depth, so its near side hides its far
 * side the way a solid body does instead of every folded surface blending
 * through every other. Further out it stays see-through and reads as a shape.
 */
const SOLID_OPACITY = 0.75;

/**
 * How long the body takes to close on the position it was told about.
 *
 * The gap between the body and the position decays like this, so the body
 * is always a little behind the truth and always moving towards it. At the
 * ghost's own walking pace that is a few centimetres, which nobody can see.
 */
const FOLLOW_TAU = 0.05;

/**
 * The fastest the body may move to close the gap, in metres a second.
 *
 * This is the cap that keeps the promise: a position that arrives late, or
 * arrives all in one piece, is closed by a glide and never by a jump.
 */
const CATCH_UP_SPEED = 6;

/**
 * Inside this distance the body is put exactly on the mark.
 *
 * A body that never quite arrives chases its own tail for ever.
 */
const SNAP_DISTANCE = 0.01;

/**
 * How far the body may be behind the position it was told about before it
 * stops gliding and simply goes there.
 *
 * The ghost walks at 1.35 m/s and hunts at 3.15 m/s, so a gap of a couple of
 * metres is a correction the ghost could have made in the time the room was
 * quiet. A gap much bigger than that is not a correction: it is a teleport,
 * or a contract that changed hands, and the body has to be there at once.
 */
const TELEPORT_DISTANCE = 2.7;

/**
 * How long the room may go without saying where the ghost is before the body
 * stops chasing it, in milliseconds.
 *
 * A ghost that has stopped being heard holds the last place it was seen.
 */
const STALE_MS = 1500;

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

/**
 * Seeded, tileable value noise as a data texture, eaten into the alpha by
 * the body shader so the hem tatters. A DataTexture rather than a canvas:
 * the inspectors construct the avatar in node, where there is no document.
 * The lattice wraps, so the texture tiles with no seam at the wrap.
 */
function noiseAlphaTexture(size = 256): THREE.DataTexture {
  let state = 0x9e3779b9;
  const rand = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const octaves = [8, 16, 32].map((cells) => {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    return { cells, grid };
  });
  const sample = (u: number, v: number): number => {
    let sum = 0;
    let amp = 0.55;
    let norm = 0;
    for (const { cells, grid } of octaves) {
      const x = u * cells;
      const y = v * cells;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const at = (cx: number, cy: number): number =>
        grid[
          (((cy % cells) + cells) % cells) * cells + (((cx % cells) + cells) % cells)
        ];
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      sum += (top + (bot - top) * sy) * amp;
      norm += amp;
      amp *= 0.55;
    }
    return sum / norm;
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = Math.round(sample(x / size, y / size) * 255);
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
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
  private readonly alphaNoise: THREE.DataTexture;
  private voidMaterial: THREE.MeshStandardMaterial;
  private eyeMaterial: THREE.MeshBasicMaterial;
  /**
   * The position the body was last told about.
   *
   * It is the authoritative one: the session says where the ghost IS, and
   * the avatar's job is to draw it moving there.
   */
  private readonly target = { x: 0, y: 0, z: 0 };
  /** Where the body is drawn. */
  private readonly drawn = { x: 0, y: 0, z: 0 };
  /** True once the body has been given a position to be at. */
  private placed = false;
  /** When the room last said where the ghost was, in milliseconds. */
  private seenAt = 0;

  constructor(color = 0xd8e4f0) {
    this.alphaNoise = noiseAlphaTexture();
    // The body: dark, but not black, with a cold light in it so it is never
    // a hole in the picture.
    //
    // The colour matters: the torch's light has to land on something for the
    // robe to be cloth, and a body that is black in the middle of a beam is
    // a hole with a lit edge rather than a person standing in the light.
    this.material = new THREE.MeshStandardMaterial({
      color: 0x121922,
      emissive: 0x101b28,
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.9,
      roughness: 1,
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
      shader.uniforms.uNoise = { value: this.alphaNoise };
      shader.uniforms.uCentreAlpha = { value: 0.5 };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vLocalY;\nvarying vec2 vGhostUv;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvLocalY = position.y;\nvGhostUv = uv;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform vec3 uRim;',
            'uniform float uHemLow;',
            'uniform float uHemHigh;',
            'uniform sampler2D uNoise;',
            'uniform float uCentreAlpha;',
            'varying float vLocalY;',
            'varying vec2 vGhostUv;',
          ].join('\n'),
        )
        .replace(
          '#include <emissivemap_fragment>',
          [
            '#include <emissivemap_fragment>',
            // `normal` is view-space and already flipped for back faces, and
            // the rim is cut off on back faces: the inside of the cowl must
            // stay dark, not glow like the outside. The power keeps the glow
            // to a narrow band at the outline instead of washing the body.
            //
            // The same facing term drives the alpha, inverted: surfaces
            // looking at the player are the most transparent and the
            // silhouette edge is the most solid, so the figure is defined
            // by its outline with the room showing through its middle. The
            // still from the CI run (a solid glossy pin at flat 0.9) is
            // what a uniform alpha buys; a presence is an edge with a
            // thinning middle. Back faces contribute less again, so folded
            // cloth does not stack up opaque.
            'float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);',
            'float rim = pow(1.0 - facing, 4.0);',
            'rim *= gl_FrontFacing ? 1.0 : 0.0;',
            'totalEmissiveRadiance += uRim * rim * 1.4;',
            'diffuseColor.a *= mix(uCentreAlpha, 1.0, pow(1.0 - facing, 1.5));',
            'diffuseColor.a *= gl_FrontFacing ? 1.0 : 0.75;',
          ].join('\n'),
        )
        .replace(
          '#include <alphatest_fragment>',
          [
            '#include <alphatest_fragment>',
            'diffuseColor.a *= smoothstep(uHemLow, uHemHigh, vLocalY);',
            // Erosion: seeded noise eats the alpha, hardest at the hem
            // where the lathe would otherwise end in a clean cut, and
            // only a whisper over the rest of the body.
            'float noise = texture2D(uNoise, vGhostUv * vec2(3.0, 2.0)).g;',
            'float hemWeight = 1.0 - smoothstep(0.06, 0.55, vLocalY);',
            'diffuseColor.a *= mix(1.0, smoothstep(0.25, 0.85, noise), hemWeight);',
            'diffuseColor.a *= mix(0.88, 1.0, smoothstep(0.2, 0.9, noise));',
          ].join('\n'),
        );
    };

    // The hollow under the hood. It does not rim and it barely glows: the
    // face is a hole in the figure, not a mask painted on it.
    this.voidMaterial = new THREE.MeshStandardMaterial({
      color: 0x010309,
      emissive: 0x02050c,
      emissiveIntensity: 0.12,
      transparent: true,
      opacity: 0.9,
      roughness: 1,
      metalness: 0,
      depthWrite: false,
    });

    // Two cold eyes. They only burn when the ghost is hunting. They are not
    // tone mapped, so the additive dots stay at full brightness against the
    // black hollow instead of being compressed down with the room. The
    // colour stays under the white clip (0.85x the pale blue, not 1.5x):
    // at 1.5x they rendered as flat white discs, cartoon eyes on a shroud.
    this.eyeMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(0.85),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    });

    // The robe: one lathe, so the silhouette curves all the way from the
    // shoulders to the floor instead of meeting it in a hard edge.
    const robeGeo = new THREE.LatheGeometry(lathePoints(ROBE_PROFILE), 32);

    // The cowl: a shell that wraps the head with a gap at the front, and a
    // brow that closes that gap above the face. What is left between the two
    // is the hollow the eyes float in.
    const hoodGeo = new THREE.LatheGeometry(
      lathePoints(HOOD_PROFILE),
      32,
      Math.PI + FACE_GAP / 2,
      Math.PI * 2 - FACE_GAP,
    );
    const browGeo = new THREE.LatheGeometry(
      lathePoints(HOOD_PROFILE.slice(COWL_RIM)),
      16,
      Math.PI - FACE_GAP / 2,
      FACE_GAP,
    );
    // Lean the cowl and its brow forward over the face together, so the
    // opening stays one piece and the hood stops reading as a round dome.
    for (const geo of [hoodGeo, browGeo]) {
      geo.translate(0, -HOOD_PIVOT_Y, 0);
      geo.rotateX(HOOD_TILT);
      geo.translate(0, HOOD_PIVOT_Y, 0);
    }

    // The void in the hollow, set back inside the cowl so the opening keeps
    // its depth. It is big enough to fill the opening from side to side, so
    // no lit inner cloth shows around the eyes.
    const voidGeo = new THREE.SphereGeometry(1, 16, 12);
    voidGeo.scale(0.155, 0.14, 0.13);
    const faceVoid = new THREE.Mesh(voidGeo, this.voidMaterial);
    faceVoid.position.set(0, 1.55, 0);

    // The sleeves: the arms under the robe. They sit proud of the waist so
    // they break the outline into shoulders, arms and robe rather than one
    // smooth column. They are modelled at their true height so the hem fade
    // can never reach them.
    const sleeveLGeo = new THREE.CapsuleGeometry(0.052, 0.42, 4, 10);
    sleeveLGeo.translate(0.262, 1.1, 0);
    const sleeveRGeo = new THREE.CapsuleGeometry(0.052, 0.42, 4, 10);
    sleeveRGeo.translate(-0.262, 1.1, 0);

    // The figure is one surface and one draw call.
    //
    // The parts used to be five meshes drawn over each other, and each of
    // them carried its own cold rim, so what the player saw was a set of
    // bright-edged pieces lying on top of one another rather than a person.
    // Merged, the rim belongs to the figure and not to its pieces.
    const parts = [robeGeo, hoodGeo, browGeo, sleeveLGeo, sleeveRGeo];
    const merged = mergeGeometries(parts, false);
    const figure = new THREE.Mesh(merged ?? robeGeo, this.material);
    if (merged) {
      // The merge copied the parts into the body, so the parts themselves are
      // not kept and nothing would ever dispose of them.
      for (const part of parts) part.dispose();
    } else {
      // The merge failed, so the figure is drawn from its parts after all,
      // which is what it was before, and the game still runs.
      for (const part of parts.slice(1)) {
        figure.add(new THREE.Mesh(part, this.material));
      }
    }

    // Two cold eyes in the hollow, in one mesh. Small now (0.022 m): at
    // 0.031 m they read as cartoon discs from across the room. They sit
    // in front of the void so the dark hollow frames them.
    const eyeLGeo = new THREE.SphereGeometry(0.022, 12, 8);
    eyeLGeo.translate(0.05, 1.56, -0.13);
    const eyeRGeo = new THREE.SphereGeometry(0.022, 12, 8);
    eyeRGeo.translate(-0.05, 1.56, -0.13);
    const mergedEyes = mergeGeometries([eyeLGeo, eyeRGeo], false);
    if (mergedEyes) {
      eyeLGeo.dispose();
      eyeRGeo.dispose();
    }
    const eyes = new THREE.Mesh(mergedEyes ?? eyeLGeo, this.eyeMaterial);

    this.body.add(figure, faceVoid, eyes);

    // These are painted in a fixed order rather than left to the depth sort:
    // the hollow over the cowl, then the eyes over the hollow.
    faceVoid.renderOrder = 1;
    eyes.renderOrder = 2;

    this.group.add(this.body);
    this.group.name = 'ghost';
    this.group.visible = false;
  }

  /**
   * Move the ghost to where it is, turn it towards the viewer and fade it
   * in or out.
   *
   * The position it is given is the authoritative one. The session says
   * where the ghost IS; the avatar's job is to draw it MOVING there. The
   * body closes the gap at a bounded pace, so a position that arrives late,
   * or arrives all in one piece, is a glide and never a jump.
   *
   * @param seenAt when the position was true, in the same clock as
   * performance.now(). Left out, the avatar times the sighting itself.
   */
  update(
    pos: { x: number; y: number; z: number },
    mode: string,
    visible: boolean,
    dt: number,
    viewer?: { x: number; y: number; z: number },
    seenAt?: number,
  ): void {
    this.follow(pos, dt, performance.now(), seenAt);
    const hunting = mode === 'hunt';

    // The fade is continuous: the ghost resolves as the beam catches it and
    // it dissolves again when the beam lets go, and it never jumps between
    // the two.
    const wanted = visible ? 1 : 0;
    const rate = visible ? RESOLVE_RATE : hunting ? HUNT_DISSOLVE_RATE : DISSOLVE_RATE;
    this.resolution += (wanted - this.resolution) * Math.min(1, dt * rate);

    // A ghost that is far away is a shape rather than a body, so the picture
    // holds it back as the distance grows. The distance is measured from
    // where the body is drawn, because that is where the player sees it.
    let falloff = 1;
    if (viewer !== undefined) {
      const d = Math.hypot(
        viewer.x - this.group.position.x,
        viewer.z - this.group.position.z,
      );
      falloff =
        FAR_OPACITY +
        (1 - FAR_OPACITY) * (1 - smoothstep(NEAR_DISTANCE, FAR_DISTANCE, d));
    }

    const next = this.resolution * falloff * (hunting ? HUNT_OPACITY : ROAM_OPACITY);
    this.material.opacity = next;
    this.voidMaterial.opacity = next;
    this.eyeMaterial.opacity = next * (hunting ? 1 : 0.15);
    // Close enough to be a body, the figure hides its own far side; far out
    // it thins into a shape again.
    const solid = next > SOLID_OPACITY;
    if (this.material.depthWrite !== solid) this.material.depthWrite = solid;
    this.group.visible = next > 0.02;

    // It turns to face whoever is looking at it.
    if (viewer) {
      const dx = viewer.x - this.group.position.x;
      const dz = viewer.z - this.group.position.z;
      if (Math.hypot(dx, dz) > 0.05) {
        // The face looks down -Z, the same way the camera does.
        const facing = Math.atan2(-dx, -dz);
        // It turns rather than snaps: a shape that spins round to face you
        // reads as a prop on a turntable.
        let delta = facing - this.body.rotation.y;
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

  /**
   * Take the body off the stage entirely: hidden, unresolved, and with no
   * memory of where it was drawn. The frame loop only calls update()
   * inside a contract, so without this the body would freeze at its last
   * resolved state — visible, mid-room — through the results and lobby
   * screens after the contract ends. The next update() places it at
   * once, wherever the new contract says it is.
   */
  despawn(): void {
    this.resolution = 0;
    this.placed = false;
    this.material.opacity = 0;
    this.voidMaterial.opacity = 0;
    this.eyeMaterial.opacity = 0;
    this.group.visible = false;
  }

  /**
   * Moves the drawn body towards the position it was told about.
   *
   * The body is not the ghost: it is the picture of the ghost. The ghost
   * lives on the host and is simulated there, so nothing here decides where
   * the ghost is. This only decides how the body gets from where it was
   * drawn to where the room last said the ghost was, and it does that at a
   * pace that is bounded: the picture moves, and it never jumps.
   *
   * @param now the current time, in milliseconds.
   * @param seenAt when the position was true, in the same clock. Left out,
   * the avatar times the sighting itself.
   */
  private follow(
    pos: { x: number; y: number; z: number },
    dt: number,
    now: number,
    seenAt?: number,
  ): void {
    if (!this.placed) {
      // The first position the body is given is the position it stands at.
      // A ghost that flew in from the origin is worse than a ghost that
      // appeared where it is.
      this.placed = true;
      this.target.x = pos.x;
      this.target.y = pos.y;
      this.target.z = pos.z;
      this.drawn.x = pos.x;
      this.drawn.y = pos.y;
      this.drawn.z = pos.z;
      this.seenAt = seenAt ?? now;
    } else if (
      this.target.x !== pos.x ||
      this.target.y !== pos.y ||
      this.target.z !== pos.z
    ) {
      // A new place: this is when the room last said where the ghost was.
      this.target.x = pos.x;
      this.target.y = pos.y;
      this.target.z = pos.z;
      this.seenAt = seenAt ?? now;
    } else if (seenAt !== undefined) {
      // The same place, but the room says when it said it. A host that
      // knows how long ago it heard anything can say so, and a room that
      // has gone quiet is a room the body stops chasing.
      this.seenAt = seenAt;
    }

    const dx = this.target.x - this.drawn.x;
    const dy = this.target.y - this.drawn.y;
    const dz = this.target.z - this.drawn.z;
    const gap = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (gap <= SNAP_DISTANCE) {
      this.drawn.x = this.target.x;
      this.drawn.y = this.target.y;
      this.drawn.z = this.target.z;
    } else if (gap > TELEPORT_DISTANCE) {
      // Not a correction: the ghost is somewhere else. It is there at once,
      // because a body that slid across the building for three seconds is
      // worse than a body that blinks.
      this.drawn.x = this.target.x;
      this.drawn.y = this.target.y;
      this.drawn.z = this.target.z;
    } else if (now - this.seenAt <= STALE_MS) {
      // A correction the ghost could have walked: the body closes it at a
      // bounded pace, so the picture moves and never jumps.
      const speed = Math.min(CATCH_UP_SPEED, gap / FOLLOW_TAU);
      const step = dt > 0 ? Math.min(speed * dt, gap) : 0;
      this.drawn.x += (dx / gap) * step;
      this.drawn.y += (dy / gap) * step;
      this.drawn.z += (dz / gap) * step;
    }
    // The room has gone quiet and the body holds the last place it was
    // seen rather than sliding on towards a place nobody has confirmed.

    this.group.position.set(this.drawn.x, this.drawn.y, this.drawn.z);
  }

  dispose(): void {
    this.alphaNoise.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}
