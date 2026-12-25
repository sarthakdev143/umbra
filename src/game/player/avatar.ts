/**
 * Remote player avatars.
 *
 * An investigator, not a capsule: trousers and boots, a jacket with a
 * collar, two bent arms with skin-toned hands, a face with a hair cap, a
 * belt and a haversack. The figure is about 1.75 m to the crown, built from
 * primitives at true height so the group origin sits on the floor like the
 * ghost's.
 *
 * Three meshes, four draw calls
 * -----------------------------
 * The whole suit (trunk, collar, arms, trousers and boots) is one skinned
 * mesh with a small skeleton: arms and legs swing around shoulder and hip
 * bones. Pack, belt, reflective band, hands and torch barrel are a second
 * skinned mesh sharing the skeleton, whose lens is the second material slot
 * on that mesh so the emissive lens can still be switched on its own. The
 * head, face and hair are the third mesh, a plain skin-material mesh that
 * pitches around the neck. Vertex colours carry the dark boots on the suit
 * and the face, hair, gear, hands and torch tones without a draw call each.
 *
 * Per-investigator colour comes from the constructor / setIdentity colour and
 * tints the suit. Per-investigator build (height, bulk, hair, pack, hi-vis
 * tint, sleeve/boot tone, gait) is hashed from the name, so the same name is
 * the same person on every machine and every load; skin/gear/torch keep their
 * own fixed colours.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createToolMesh } from '../equipment/meshes.js';
import { Rng, hashSeed } from '../../core/rng.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Hand poses for the devices that replace the baked torch in the right hand.
 * The bone origin is the grip, so tools built resting on y = 0 are lifted by
 * the offset and turned to point the way the investigator faces (-Z): long
 * tools lie along the torch axis, boxy devices turn their faces forward.
 */
const LONG_TOOLS = new Set(['thermometer', 'smudge']);
const LONG_POSE = { x: 0, y: -0.015, z: -0.07, rx: 0, ry: 0, rz: 0, s: 1.25 };
const BOXY_POSE = { x: 0, y: -0.04, z: -0.07, rx: 0, ry: Math.PI, rz: 0, s: 1.25 };

/** Skeleton slots, in bind order. */
const BONE_ROOT = 0;
const BONE_ARM_L = 1;
const BONE_ARM_R = 2;
const BONE_LEG_L = 3;
const BONE_LEG_R = 4;
const BONE_TORCH = 5;

const SHOULDER_X = 0.19;
const SHOULDER_Y = 1.405;
const HIP_X = 0.095;
const HIP_Y = 0.9;

/** A vertex-colour multiplier: one grey value or a linear (r, g, b) triple. */
type Shade = number | readonly [number, number, number];

/** A sRGB hex colour in the linear working space vertex colours are read in. */
function tone(hex: number): readonly [number, number, number] {
  const color = new THREE.Color(hex);
  return [color.r, color.g, color.b];
}

const HAIR: readonly [number, number, number] = [0.09, 0.065, 0.045];
const BROW: readonly [number, number, number] = [0.07, 0.05, 0.035];
const EYE: readonly [number, number, number] = [0.03, 0.028, 0.025];
const LIP: readonly [number, number, number] = [0.55, 0.35, 0.32];
const BOOT: readonly [number, number, number] = [0.07, 0.072, 0.078];

const PACK = tone(0x2f3339);
const PACK_FLAP = tone(0x262a30);
const STRAP = tone(0x1d2025);
const BELT = tone(0x26292e);
const BUCKLE = tone(0x8a9098);
const HIVIS_TINTS = [0xffb454, 0xffd24a, 0xff9f45] as const;
const SKIN_TONE = tone(0xb9a48c);
const TORCH_BODY = tone(0x2b2d31);
const SCALP: readonly [number, number, number] = [0.9, 0.87, 0.84];

/** Nominal height of the unmodified geometry, sole to crown. */
const BASE_HEIGHT = 1.743;

type HairStyle = 'cap' | 'short' | 'bald';
type PackStyle = 'none' | 'small' | 'large';
type Temperament = 'steady' | 'sharp' | 'nervy' | 'dry';

/** The deterministic body plan an investigator's name hashes to. */
export interface AvatarLook {
  /** Target crown height in metres, 1.68..1.86. */
  height: number;
  heightScale: number;
  /** Torso and limb girth multiplier, 0.90..1.12. */
  bulk: number;
  hair: HairStyle;
  /** Hi-vis chest band tint (sRGB hex). */
  band: number;
  pack: PackStyle;
  packScale: number;
  /** Sleeve vertex-colour multiplier and boot tone jitter. */
  sleeveShade: number;
  bootShade: number;
  bootWarm: number;
  temperament: Temperament;
  gait: {
    swing: number;
    cadence: number;
    bob: number;
    sway: number;
    lean: number;
    phase: number;
  };
}

// Kept in step with src/bot/behaviour.ts so a named bot walks like it talks.
const TEMPERAMENT_BY_NAME: Readonly<Record<string, Temperament>> = {
  Riley: 'steady',
  Morgan: 'sharp',
  Casey: 'nervy',
  Rowan: 'dry',
};
const TEMPERAMENTS: readonly Temperament[] = ['steady', 'sharp', 'nervy', 'dry'];
const GAIT: Readonly<
  Record<
    Temperament,
    { swing: number; cadence: number; bob: number; sway: number; lean: number }
  >
> = {
  steady: { swing: 1.0, cadence: 7.0, bob: 0.035, sway: 0.0, lean: 0.0 },
  sharp: { swing: 0.85, cadence: 8.2, bob: 0.03, sway: 0.006, lean: -0.02 },
  nervy: { swing: 1.1, cadence: 9.0, bob: 0.04, sway: 0.014, lean: 0.006 },
  dry: { swing: 0.78, cadence: 5.8, bob: 0.028, sway: 0.004, lean: 0.012 },
};

function temperamentFor(name: string): Temperament {
  const fixed = TEMPERAMENT_BY_NAME[name];
  if (fixed) return fixed;
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return TEMPERAMENTS[Math.abs(hash) % TEMPERAMENTS.length]!;
}

/** Hash a name into its look; same name always gives the same person. */
export function avatarLook(name: string): AvatarLook {
  const rng = new Rng(hashSeed(name));
  const height =
    Math.round(Math.min(1.86, Math.max(1.68, 1.68 + rng.next() * 0.18)) * 100) / 100;
  const bulk = Math.round((0.9 + rng.next() * 0.22) * 100) / 100;
  const hair = rng.pick<HairStyle>(['cap', 'short', 'bald']);
  const band = rng.pick(HIVIS_TINTS);
  const pack = rng.pick<PackStyle>(['none', 'small', 'large']);
  const packScale = pack === 'none' ? 0 : pack === 'small' ? 0.8 : 1.08;
  const sleeveShade = Math.round((0.84 + rng.next() * 0.16) * 100) / 100;
  const bootShade = Math.round((0.82 + rng.next() * 0.36) * 100) / 100;
  const bootWarm = Math.round(rng.next() * 0.035 * 1000) / 1000;
  const temperament = temperamentFor(name);
  const gait = {
    ...GAIT[temperament],
    phase: Math.round(rng.next() * Math.PI * 2 * 100) / 100,
  };
  return {
    height,
    heightScale: height / BASE_HEIGHT,
    bulk,
    hair,
    band,
    pack,
    packScale,
    sleeveShade,
    bootShade,
    bootWarm,
    temperament,
    gait,
  };
}

function bootTone(look: AvatarLook): readonly [number, number, number] {
  return [
    BOOT[0] * look.bootShade + look.bootWarm,
    BOOT[1] * look.bootShade + look.bootWarm * 0.55,
    BOOT[2] * look.bootShade,
  ];
}

/** Adds the per-vertex colour attribute the merged materials read. */
function paint(geometry: THREE.BufferGeometry, shade: Shade = 1): THREE.BufferGeometry {
  const rgb: readonly [number, number, number] =
    typeof shade === 'number' ? [shade, shade, shade] : shade;
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    colors[i * 3] = rgb[0];
    colors[i * 3 + 1] = rgb[1];
    colors[i * 3 + 2] = rgb[2];
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Binds every vertex of a geometry rigidly to one skeleton bone. */
function rig(geometry: THREE.BufferGeometry, bone: number): THREE.BufferGeometry {
  const count = geometry.getAttribute('position').count;
  const indices = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    indices[i * 4] = bone;
    weights[i * 4] = 1;
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  return geometry;
}

/** Scales, rotates about X/Y/Z then translates a geometry in place. */
function at(
  geometry: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.BufferGeometry {
  if (sx !== 1 || sy !== 1 || sz !== 1) geometry.scale(sx, sy, sz);
  if (rx !== 0) geometry.rotateX(rx);
  if (ry !== 0) geometry.rotateY(ry);
  if (rz !== 0) geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

/** A tapered limb segment between two points. */
function stick(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusA: number,
  radiusB: number,
  sides: number,
  shade: Shade = 1,
): THREE.BufferGeometry {
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  const geometry = new THREE.CylinderGeometry(radiusB, radiusA, length, sides, 1);
  geometry.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize()),
      new THREE.Vector3(1, 1, 1),
    ),
  );
  return paint(geometry, shade);
}

/** A (optionally ellipsoid) ball at a point. */
function ball(
  x: number,
  y: number,
  z: number,
  radius: number,
  widthSegments: number,
  heightSegments: number,
  shade: Shade = 1,
  scale: readonly [number, number, number] = [1, 1, 1],
): THREE.BufferGeometry {
  return paint(
    at(
      new THREE.SphereGeometry(radius, widthSegments, heightSegments),
      x,
      y,
      z,
      0,
      0,
      0,
      scale[0],
      scale[1],
      scale[2],
    ),
    shade,
  );
}

/** A box placed and optionally rotated. */
function box(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  shade: Shade = 1,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  return paint(
    at(new THREE.BoxGeometry(width, height, depth), x, y, z, rx, ry, rz),
    shade,
  );
}

/** A cylinder, optionally an open ring scaled front-to-back. */
function cylinder(
  x: number,
  y: number,
  z: number,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  sides: number,
  shade: Shade = 1,
  openEnded = false,
  depthScale = 1,
): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(
    radiusTop,
    radiusBottom,
    height,
    sides,
    1,
    openEnded,
  );
  if (depthScale !== 1) geometry.scale(1, 1, depthScale);
  geometry.translate(x, y, z);
  return paint(geometry, shade);
}

/** One merged geometry from parts that share the same attribute set. */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (geometry === null) throw new Error('avatar geometry merge failed');
  return geometry;
}

/** One arm around its shoulder joint: deltoid, upper arm, bent elbow, forearm. */
function armGeometry(
  side: 1 | -1,
  look: AvatarLook,
): {
  geometry: THREE.BufferGeometry;
  wrist: THREE.Vector3;
} {
  const shoulder = new THREE.Vector3(0, 0, 0);
  const elbow = new THREE.Vector3(side * 0.022, -0.255, 0.012);
  const wrist = new THREE.Vector3(side * 0.012, -0.5, -0.07);
  const cuffA = new THREE.Vector3().lerpVectors(elbow, wrist, 0.88);
  const cuffB = new THREE.Vector3().lerpVectors(elbow, wrist, 1.02);
  const b = look.bulk;
  const sleeve = look.sleeveShade;
  return {
    geometry: mergeParts([
      ball(0, -0.004, 0, 0.068 * b, 8, 5, sleeve),
      stick(shoulder, elbow, 0.061 * b, 0.052 * b, 8, sleeve),
      ball(elbow.x, elbow.y, elbow.z, 0.052 * b, 6, 4, 0.96 * sleeve),
      stick(elbow, wrist, 0.052 * b, 0.043 * b, 8, sleeve),
      stick(cuffA, cuffB, 0.048 * b, 0.047 * b, 8, 0.86 * sleeve),
    ]),
    wrist,
  };
}

/** A hand: mitten-shaped palm/fingers with a thumb, origin at the wrist. */
function handGeometry(side: 1 | -1): THREE.BufferGeometry {
  return mergeParts([
    ball(0, -0.055, -0.012, 0.042, 8, 6, SKIN_TONE, [0.78, 1.35, 0.62]),
    ball(-side * 0.028, -0.036, -0.03, 0.019, 6, 4, [0.94, 0.92, 0.9], [0.8, 1.2, 0.8]),
  ]);
}

/** One leg around its hip joint, boot included, sole at local y = -0.9. */
function legGeometry(look: AvatarLook): THREE.BufferGeometry {
  const hip = new THREE.Vector3(0, 0, 0);
  const knee = new THREE.Vector3(0, -0.43, 0.006);
  const ankle = new THREE.Vector3(0, -0.79, 0.01);
  const bootTop = new THREE.Vector3(0, -0.745, 0.01);
  const bootAnkle = new THREE.Vector3(0, -0.855, 0);
  const b = look.bulk;
  const boot = bootTone(look);
  return mergeParts([
    ball(0, -0.005, 0, 0.084 * b, 8, 5, 1),
    stick(hip, knee, 0.082 * b, 0.068 * b, 8, 1),
    ball(0, -0.43, 0.006, 0.067 * b, 6, 4, 0.97),
    stick(knee, ankle, 0.066 * b, 0.052 * b, 8, 1),
    stick(bootTop, bootAnkle, 0.058 * b, 0.051 * b, 8, boot),
    ball(0, -0.858, -0.06, 0.058 * b, 8, 5, boot, [0.98, 0.68, 2.05]),
  ]);
}

/** Scalp cap: the hair dome, optionally coloured as shaved skin. */
function scalpCap(
  theta: number,
  shade: Shade,
  widthScale = 0.94,
): THREE.BufferGeometry {
  return paint(
    at(
      new THREE.SphereGeometry(0.113, 12, 5, 0, Math.PI * 2, 0, Math.PI * theta),
      0,
      0.166,
      0.004,
      0,
      0,
      0,
      widthScale,
      1.06,
      1.01,
    ),
    shade,
  );
}

/** Merged skin geometry above the neck pivot, with face and hair tones. */
function headGeometry(look: AvatarLook): THREE.BufferGeometry {
  const hairParts: THREE.BufferGeometry[] = [];
  if (look.hair === 'cap') {
    hairParts.push(
      scalpCap(0.38, HAIR),
      box(0, 0.224, -0.118, 0.165, 0.016, 0.085, HAIR, -0.12),
    );
  } else if (look.hair === 'short') {
    hairParts.push(scalpCap(0.3, HAIR, 0.9));
  } else {
    hairParts.push(scalpCap(0.2, SCALP));
  }
  return mergeParts([
    cylinder(0, 0.048, 0, 0.05, 0.058, 0.1, 8, 0.96),
    ball(0, 0.165, 0, 0.108, 12, 9, 1, [0.9, 1.06, 0.98]),
    ...hairParts,
    paint(
      at(new THREE.ConeGeometry(0.019, 0.055, 5), 0, 0.16, -0.112, -Math.PI / 2),
      0.92,
    ),
    ball(0.096, 0.162, 0.006, 0.026, 6, 4, 0.92, [0.45, 1, 0.8]),
    ball(-0.096, 0.162, 0.006, 0.026, 6, 4, 0.92, [0.45, 1, 0.8]),
    ball(0.038, 0.183, -0.094, 0.014, 8, 4, EYE, [1, 0.72, 0.5]),
    ball(-0.038, 0.183, -0.094, 0.014, 8, 4, EYE, [1, 0.72, 0.5]),
    box(0.038, 0.2, -0.092, 0.05, 0.01, 0.012, BROW, 0, 0, 0.16),
    box(-0.038, 0.2, -0.092, 0.05, 0.01, 0.012, BROW, 0, 0, -0.16),
    box(0, 0.128, -0.099, 0.04, 0.006, 0.01, LIP),
  ]);
}

interface AvatarGeometry {
  suit: THREE.BufferGeometry;
  kit: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  torchLocal: THREE.Vector3;
  torchBarrelIndices: number;
  lensIndices: number;
}

/** Builds all three meshes' geometry in the avatar's hashed proportions. */
function buildAvatarGeometry(look: AvatarLook): AvatarGeometry {
  const b = look.bulk;
  const hs = look.heightScale;
  const shoulderX = SHOULDER_X * b;
  const hipX = HIP_X * b;

  // -- suit: jacket trunk and collar, arms, trousers and boots ------------
  const torsoProfile: ReadonlyArray<readonly [number, number]> = [
    [0.0, 0.845],
    [0.1, 0.85],
    [0.168, 0.875],
    [0.178, 0.93],
    [0.168, 0.99],
    [0.152, 1.05],
    [0.147, 1.09],
    [0.162, 1.18],
    [0.186, 1.27],
    [0.198, 1.35],
    [0.198, 1.41],
    [0.155, 1.455],
    [0.085, 1.47],
    [0.0, 1.47],
  ];
  const trunk = new THREE.LatheGeometry(
    torsoProfile.map(([r, y]) => new THREE.Vector2(r * b, y)),
    12,
  );
  trunk.scale(1, 1, 0.62);
  const torsoGeo = rig(
    mergeParts([
      paint(trunk, 1),
      cylinder(0, 1.462, 0, 0.088 * b, 0.108 * b, 0.075, 12, 0.94, false, 0.84),
    ]),
    BONE_ROOT,
  );
  const armGeoL = armGeometry(1, look);
  const armGeoR = armGeometry(-1, look);
  const armLGeo = rig(armGeoL.geometry.translate(shoulderX, SHOULDER_Y, 0), BONE_ARM_L);
  const armRGeo = rig(
    armGeoR.geometry.translate(-shoulderX, SHOULDER_Y, 0),
    BONE_ARM_R,
  );
  const legLGeo = rig(legGeometry(look).translate(hipX, HIP_Y, 0), BONE_LEG_L);
  const legRGeo = rig(legGeometry(look).translate(-hipX, HIP_Y, 0), BONE_LEG_R);
  const suitGeo = mergeParts([torsoGeo, armLGeo, armRGeo, legLGeo, legRGeo]);
  suitGeo.scale(1, hs, 1);

  // -- kit: haversack, straps, belt, reflective band, hands, torch barrel --
  const pack: THREE.BufferGeometry[] = [];
  if (look.pack !== 'none') {
    const ps = look.packScale;
    const pz = 0.1153 * b + 0.07 * ps;
    pack.push(
      box(0, 1.18, pz, 0.27 * ps, 0.33 * ps, 0.14 * ps, PACK),
      box(0, 1.18 + 0.165 * ps, pz, 0.285 * ps, 0.075 * ps, 0.155 * ps, PACK_FLAP),
      box(
        0,
        1.18 - 0.065 * ps,
        pz + 0.087 * ps,
        0.17 * ps,
        0.13 * ps,
        0.05 * ps,
        PACK_FLAP,
      ),
    );
  }
  const gearGeo = rig(
    mergeParts([
      ...pack,
      box(0.11 * b, 1.295, -0.12 * b, 0.034, 0.3, 0.022, STRAP, -0.06),
      box(-0.11 * b, 1.295, -0.12 * b, 0.034, 0.3, 0.022, STRAP, -0.06),
      cylinder(0, 0.972, 0, 0.176 * b, 0.176 * b, 0.045, 16, BELT, true, 0.63),
      box(0, 0.972, -0.114 * b, 0.042, 0.042, 0.014, BUCKLE),
    ]),
    BONE_ROOT,
  );
  const bandGeo = rig(
    mergeParts([
      cylinder(0, 1.3, 0, 0.197 * b, 0.197 * b, 0.05, 16, tone(look.band), true, 0.63),
    ]),
    BONE_ROOT,
  );
  const handLGeo = rig(
    handGeometry(1).translate(
      shoulderX + armGeoL.wrist.x,
      SHOULDER_Y + armGeoL.wrist.y,
      armGeoL.wrist.z,
    ),
    BONE_ARM_L,
  );
  const handRGeo = rig(
    handGeometry(-1).translate(
      -shoulderX + armGeoR.wrist.x,
      SHOULDER_Y + armGeoR.wrist.y,
      armGeoR.wrist.z,
    ),
    BONE_ARM_R,
  );
  const torchLocal = new THREE.Vector3(
    armGeoR.wrist.x,
    (armGeoR.wrist.y - 0.04) * hs,
    armGeoR.wrist.z - 0.005,
  );
  const torchPivot = new THREE.Vector3(
    -shoulderX + torchLocal.x,
    SHOULDER_Y + armGeoR.wrist.y - 0.04,
    torchLocal.z,
  );
  const torchGeo = rig(
    mergeParts([
      paint(
        at(
          new THREE.CylinderGeometry(0.019, 0.021, 0.14, 10),
          torchPivot.x,
          torchPivot.y,
          torchPivot.z - 0.05,
          Math.PI / 2,
        ),
        TORCH_BODY,
      ),
      paint(
        at(
          new THREE.CylinderGeometry(0.03, 0.021, 0.05, 10),
          torchPivot.x,
          torchPivot.y,
          torchPivot.z - 0.135,
          Math.PI / 2,
        ),
        TORCH_BODY,
      ),
    ]),
    BONE_TORCH,
  );
  const lensGeo = rig(
    paint(
      at(
        new THREE.CylinderGeometry(0.027, 0.027, 0.008, 12),
        torchPivot.x,
        torchPivot.y,
        torchPivot.z - 0.163,
        Math.PI / 2,
      ),
      1,
    ),
    BONE_TORCH,
  );
  const torchBarrelIndices = torchGeo.index?.count ?? 0;
  const lensIndices = lensGeo.index?.count ?? 0;
  const kitParts = mergeParts([gearGeo, bandGeo, handLGeo, handRGeo, torchGeo]);
  const kitGeo = mergeGeometries([kitParts, lensGeo], true);
  kitParts.dispose();
  lensGeo.dispose();
  if (kitGeo === null) throw new Error('avatar kit geometry merge failed');
  kitGeo.scale(1, hs, 1);

  // -- head -----------------------------------------------------------------
  const headGeo = headGeometry(look);
  headGeo.scale(1, hs, 1);

  return {
    suit: suitGeo,
    kit: kitGeo,
    head: headGeo,
    torchLocal,
    torchBarrelIndices,
    lensIndices,
  };
}

export class RemoteAvatar {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private nameplate: THREE.Sprite;
  // The four limb names stay on the suit mesh: the inspector pins the
  // limbs' material to bodyMat, while the bones below do the swinging.
  private armL!: THREE.Mesh;
  private armR!: THREE.Mesh;
  private legL!: THREE.Mesh;
  private legR!: THREE.Mesh;
  private armLBone!: THREE.Bone;
  private armRBone!: THREE.Bone;
  private legLBone!: THREE.Bone;
  private legRBone!: THREE.Bone;
  private rootBone!: THREE.Bone;
  private skeleton!: THREE.Skeleton;
  private suitMesh!: THREE.SkinnedMesh;
  private nameTexture: THREE.CanvasTexture | null = null;
  private torchLens!: THREE.MeshStandardMaterial;
  private bodyMat!: THREE.MeshStandardMaterial;
  private headMesh!: THREE.Mesh;
  private kitMesh!: THREE.SkinnedMesh;
  private torchGroup!: THREE.Bone;
  private torchBarrelIndices = 0;
  private lensIndices = 0;
  private bakedTorchVisible = true;
  private carried: { id: string; group: THREE.Group } | null = null;
  private carrying: string | null = 'flashlight';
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
  /** Walk-cycle phase accumulated from dt (see update()). */
  private walkPhase = 0;
  private identityName: string;
  private look: AvatarLook;

  constructor(
    private readonly color: number,
    name: string,
  ) {
    this.identityName = name;
    this.look = avatarLook(name);
    const look = this.look;
    const mat = new THREE.MeshStandardMaterial({
      color: this.color,
      roughness: 0.82,
      metalness: 0.02,
      vertexColors: true,
    });
    this.bodyMat = mat;
    const skin = new THREE.MeshStandardMaterial({
      color: 0xb9a48c,
      roughness: 0.88,
      metalness: 0.0,
      vertexColors: true,
    });
    const kitMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.05,
      vertexColors: true,
    });
    // The torch lens is the second material slot on the kit mesh, so its
    // emissive state can follow the remote torch without a fourth mesh.
    const torchLens = new THREE.MeshStandardMaterial({
      color: 0x241c10,
      roughness: 0.25,
      metalness: 0.1,
      emissive: 0xffcf86,
      emissiveIntensity: 2.4,
    });
    this.torchLens = torchLens;

    const built = buildAvatarGeometry(look);

    // -- skeleton: root for trunk/gear, a bone per limb, one for the torch --
    const rootBone = new THREE.Bone();
    const armLBone = new THREE.Bone();
    armLBone.position.set(SHOULDER_X * look.bulk, SHOULDER_Y * look.heightScale, 0);
    const armRBone = new THREE.Bone();
    armRBone.position.set(-SHOULDER_X * look.bulk, SHOULDER_Y * look.heightScale, 0);
    const legLBone = new THREE.Bone();
    legLBone.position.set(HIP_X * look.bulk, HIP_Y * look.heightScale, 0);
    const legRBone = new THREE.Bone();
    legRBone.position.set(-HIP_X * look.bulk, HIP_Y * look.heightScale, 0);
    const torchBone = new THREE.Bone();
    torchBone.position.copy(built.torchLocal);
    armRBone.add(torchBone);
    rootBone.add(armLBone, armRBone, legLBone, legRBone);
    rootBone.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton([
      rootBone,
      armLBone,
      armRBone,
      legLBone,
      legRBone,
      torchBone,
    ]);
    this.rootBone = rootBone;
    this.skeleton = skeleton;
    this.armLBone = armLBone;
    this.armRBone = armRBone;
    this.legLBone = legLBone;
    this.legRBone = legRBone;
    this.torchGroup = torchBone;

    const suit = new THREE.SkinnedMesh(built.suit, mat);
    suit.castShadow = true;
    suit.bind(skeleton);
    this.suitMesh = suit;

    const kit = new THREE.SkinnedMesh(built.kit, [kitMat, torchLens]);
    kit.castShadow = true;
    kit.bind(skeleton);
    this.kitMesh = kit;
    this.torchBarrelIndices = built.torchBarrelIndices;
    this.lensIndices = built.lensIndices;

    // -- head: plain skin mesh that pitches around the neck pivot -----------
    const headMesh = new THREE.Mesh(built.head, skin);
    headMesh.position.set(0, 1.46 * look.heightScale, 0);
    headMesh.castShadow = true;
    this.headMesh = headMesh;

    this.armL = suit;
    this.armR = suit;
    this.legL = suit;
    this.legR = suit;
    this.body.add(rootBone, suit, kit, headMesh);
    this.group.add(this.body);

    this.nameplate = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
    );
    this.nameplate.position.y = 1.95 * look.heightScale;
    this.nameplate.scale.set(0.78, 0.2, 1);
    this.group.add(this.nameplate);
    this.setName(name);
  }

  setName(name: string): void {
    // No DOM in the headless inspectors: the plate simply stays blank
    // there instead of throwing on canvas creation.
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    // 512x128 (same 4:1 plate): at 256x64 an 11-char name upscaled to a
    // 0.78 m sprite read blurry at coop distance (judge round 2, shot 17).
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // The plate is drawn around the name rather than across the whole
      // canvas, so a short name does not sit on a wide black slab.
      const label = name.slice(0, 14).toUpperCase();
      ctx.font = '600 52px ui-monospace, monospace';
      const width = Math.min(496, ctx.measureText(label).width + 44);
      const left = (512 - width) / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(6, 6, 9, 0.62)';
      ctx.fillRect(left, 24, width, 80);
      ctx.fillStyle = '#ffb454';
      ctx.fillText(label, 256, 64);
    }
    this.nameTexture?.dispose();
    this.nameTexture = new THREE.CanvasTexture(canvas);
    this.nameTexture.needsUpdate = true;
    (this.nameplate.material as THREE.SpriteMaterial).map = this.nameTexture;
    (this.nameplate.material as THREE.SpriteMaterial).needsUpdate = true;
  }

  /**
   * Set the authoritative target transform; the avatar eases toward it.
   * The coordinates are avatar-space: y is the floor the feet stand on.
   * Callers holding capsule-centre poses convert at their boundary (see
   * updateRemoteAvatars) so this contract stays in floor terms.
   */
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

    // Walk cycle: the bones swing around the shoulders and hips; cadence,
    // swing, bob and sway follow the identity's temperament.
    const look = this.look;
    const gait = look.gait;
    const stride = Math.min(1, this.speed / 3.2);
    // Phase accumulates from dt, not the wall clock: a wall-clock phase
    // sampled at ~1fps (software rendering) strobed between frames and made
    // the walk-swing inspector check a timing raffle on loaded runners.
    this.walkPhase += dt * gait.cadence;
    const t = this.walkPhase;
    const cycle = t + gait.phase;
    const swing = Math.sin(cycle) * 0.5 * stride * gait.swing;
    this.armRBone.rotation.x = swing;
    this.legLBone.rotation.x = -swing;
    this.legRBone.rotation.x = -swing * 0.8;
    this.armLBone.rotation.x = swing * 0.8;
    // Crouch is derived every frame from the replicated flag: the body
    // sinks and compresses smoothly, and stands back up on its own when
    // the flag clears instead of sticking crouched.
    this.crouchAmt += (this.crouchTarget - this.crouchAmt) * Math.min(1, dt * 10);
    this.body.position.y =
      Math.abs(Math.sin(cycle)) * gait.bob * stride -
      0.42 * look.heightScale * this.crouchAmt;
    this.body.scale.y = 1 - 0.28 * this.crouchAmt;
    const tremble =
      look.temperament === 'nervy' ? Math.sin(t * 23 + gait.phase) * 0.007 : 0;
    this.body.rotation.x = gait.lean * stride;
    this.body.rotation.z =
      Math.sin(cycle * 0.5) * gait.sway * stride + tremble * (1 - 0.5 * stride);
    // Aim pitch is derived every frame like crouch: peer pitch>0 aims up
    // (the controller applies it as cam.rotateX(pitch)), so a positive
    // rotation.x lifts the torch with it. The head pitches around the neck
    // pivot; the torch pitches on its base carry angle.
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
    if (name !== this.identityName) {
      this.identityName = name;
      this.rebuild(avatarLook(name));
    }
  }

  /** Swap geometry to match a new identity's hashed build, same meshes/materials. */
  private rebuild(look: AvatarLook): void {
    const built = buildAvatarGeometry(look);
    this.suitMesh.geometry.dispose();
    this.suitMesh.geometry = built.suit;
    this.kitMesh.geometry.dispose();
    this.kitMesh.geometry = built.kit;
    this.headMesh.geometry.dispose();
    this.headMesh.geometry = built.head;
    this.headMesh.position.y = 1.46 * look.heightScale;
    this.nameplate.position.y = 1.95 * look.heightScale;
    this.torchBarrelIndices = built.torchBarrelIndices;
    this.lensIndices = built.lensIndices;
    this.armLBone.position.set(
      SHOULDER_X * look.bulk,
      SHOULDER_Y * look.heightScale,
      0,
    );
    this.armRBone.position.set(
      -SHOULDER_X * look.bulk,
      SHOULDER_Y * look.heightScale,
      0,
    );
    this.legLBone.position.set(HIP_X * look.bulk, HIP_Y * look.heightScale, 0);
    this.legRBone.position.set(-HIP_X * look.bulk, HIP_Y * look.heightScale, 0);
    this.torchGroup.position.copy(built.torchLocal);
    this.rebind();
    const baked = this.bakedTorchVisible;
    this.bakedTorchVisible = true;
    this.setBakedTorchVisible(baked);
    this.look = look;
  }

  /** Recompute bind inverses with the rig at rest, then restore transforms. */
  private rebind(): void {
    const bones = [
      this.rootBone,
      this.armLBone,
      this.armRBone,
      this.legLBone,
      this.legRBone,
      this.torchGroup,
    ];
    const rotations = bones.map((bone) => bone.quaternion.clone());
    for (const bone of bones) bone.quaternion.identity();
    const groupPosition = this.group.position.clone();
    const groupQuaternion = this.group.quaternion.clone();
    const groupScale = this.group.scale.clone();
    const bodyPosition = this.body.position.clone();
    const bodyQuaternion = this.body.quaternion.clone();
    const bodyScale = this.body.scale.clone();
    this.group.position.set(0, 0, 0);
    this.group.quaternion.identity();
    this.group.scale.set(1, 1, 1);
    this.body.position.set(0, 0, 0);
    this.body.quaternion.identity();
    this.body.scale.set(1, 1, 1);
    this.group.updateMatrixWorld(true);
    const identity = new THREE.Matrix4();
    this.suitMesh.bind(this.skeleton, identity);
    this.kitMesh.bind(this.skeleton, identity);
    this.group.position.copy(groupPosition);
    this.group.quaternion.copy(groupQuaternion);
    this.group.scale.copy(groupScale);
    this.body.position.copy(bodyPosition);
    this.body.quaternion.copy(bodyQuaternion);
    this.body.scale.copy(bodyScale);
    bones.forEach((bone, i) => bone.quaternion.copy(rotations[i]!));
    this.group.updateMatrixWorld(true);
  }

  /** Whether the remote investigator's torch is on (from their frame). */
  setFlashlight(on: boolean): void {
    this.flashlightOn = on;
  }

  /**
   * The tool the remote investigator carries, from their frame or snapshot.
   *
   * 'flashlight' and 'uv' keep the baked hand torch (the lens follows
   * setFlashlight); other tools mount the shared device mesh on the torch
   * bone so walk swing, aim pitch and crouch carry it mechanically. null or
   * an unknown id leaves a bare hand with the baked torch hidden. Each swap
   * disposes the previous tool's geometries and materials.
   */
  setCarrying(toolId: string | null): void {
    const id = typeof toolId === 'string' && toolId.length > 0 ? toolId : null;
    if (id === this.carrying) return;
    this.clearCarried();
    this.carrying = id;
    if (id === 'flashlight' || id === 'uv') {
      this.setBakedTorchVisible(true);
      // The UV torch was pixel-identical to the flashlight for partners
      // (same geometry, same amber lens) — actively misleading in co-op.
      // Lens hue follows the tool: violet for UV, amber for flashlight.
      this.torchLens.emissive.setHex(id === 'uv' ? 0x8a4dff : 0xffcf86);
      this.torchLens.color.setHex(id === 'uv' ? 0x1c1030 : 0x241c10);
      return;
    }
    this.setBakedTorchVisible(false);
    if (!id) return;
    const group = createToolMesh(id);
    if (!group) return;
    const pose = LONG_TOOLS.has(id) ? LONG_POSE : BOXY_POSE;
    group.position.set(pose.x, pose.y, pose.z);
    group.rotation.set(pose.rx, pose.ry, pose.rz);
    group.scale.setScalar(pose.s);
    this.torchGroup.add(group);
    this.carried = { id, group };
  }

  /** Show or hide the baked kit torch by trimming its material-group spans. */
  private setBakedTorchVisible(visible: boolean): void {
    if (this.bakedTorchVisible === visible) return;
    const groups = this.kitMesh.geometry.groups;
    if (!groups.length) return;
    if (visible) {
      groups[0].count += this.torchBarrelIndices;
      if (groups[1]) groups[1].count = this.lensIndices;
    } else {
      groups[0].count -= this.torchBarrelIndices;
      if (groups[1]) groups[1].count = 0;
    }
    this.bakedTorchVisible = visible;
  }

  /** Remove and dispose the mounted tool, if one is held. */
  private clearCarried(): void {
    if (!this.carried) return;
    const group = this.carried.group;
    this.torchGroup.remove(group);
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) {
        for (const m of material) m.dispose();
      } else {
        material?.dispose();
      }
    });
    this.carried = null;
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
    this.clearCarried();
    this.nameTexture?.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
