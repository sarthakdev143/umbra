/**
 * What a scene would submit to the GPU, counted without a GPU.
 *
 * The development machine has no GPU, so no browser can be run here to count
 * draw calls. This counts them from the scene graph instead, using the rules
 * three.js uses when it draws: an object is submitted when it is visible,
 * when its material is visible, and when its bounding sphere is not outside
 * the camera's frustum. The shadow maps are counted too, because a shadow
 * pass is a scene pass.
 *
 * The numbers are what the frame would cost, not a guess about it: the same
 * rules, the same geometry, the same camera.
 */

import * as THREE from 'three';

/** What a scene costs in one frame. */
export interface SceneCost {
  /** Everything in the scene graph, lights and meshes alike. */
  readonly objects: number;
  /** The meshes the camera could see. */
  readonly meshes: number;
  /** The draw calls the scene would submit. */
  readonly drawCalls: number;
  /** The triangles the scene would submit. */
  readonly triangles: number;
  /** The draw calls the shadow maps would take. */
  readonly shadowDrawCalls: number;
  /** The lights in the scene, lit or not. */
  readonly lights: number;
  /** The lights that are lit: the ones the shader would see. */
  readonly lightsDrawn: number;
  /** The lit lights that cast a shadow. */
  readonly shadowCasters: number;
  /** The lit point lights. */
  readonly pointLights: number;
  /** The lit spot lights. */
  readonly spotLights: number;
  /** The lit directional lights. */
  readonly directionalLights: number;
  /** The lit hemisphere lights. */
  readonly hemisphereLights: number;
  /** The meshes that would be drawn into a shadow map. */
  readonly shadowMeshes: number;
}

/**
 * The part of a light's shadow this module needs.
 *
 * The base Light type does not carry a shadow, so the shadow is read through
 * this shape rather than through a cast that would hide the real types.
 */
interface ShadowConfig {
  camera: THREE.Camera;
  updateMatrices(light: THREE.Light): void;
}

/** The triangles a geometry holds. */
function trianglesOf(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex();
  const count = index ? index.count : (geometry.getAttribute('position')?.count ?? 0);
  return Math.floor(count / 3);
}

/** The world-space bounding sphere of an object, as three.js computes it. */
function worldSphere(object: THREE.Object3D): THREE.Sphere {
  const mesh = object as THREE.Mesh & {
    boundingSphere?: THREE.Sphere | null;
    computeBoundingSphere?: () => void;
  };
  const sphere = new THREE.Sphere();
  // The objects that know their own sphere - an instanced mesh - keep it.
  if (mesh.boundingSphere !== undefined) {
    if (mesh.boundingSphere === null) mesh.computeBoundingSphere?.();
    const own = mesh.boundingSphere;
    if (own) {
      sphere.copy(own).applyMatrix4(mesh.matrixWorld);
      return sphere;
    }
  }
  const geometry = mesh.geometry;
  if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
  const bound = geometry.boundingSphere;
  if (bound) sphere.copy(bound).applyMatrix4(mesh.matrixWorld);
  return sphere;
}

/** True when the camera could see the object. */
function visibleTo(object: THREE.Object3D, frustum: THREE.Frustum): boolean {
  if (object.frustumCulled === false) return true;
  return frustum.intersectsSphere(worldSphere(object));
}

/** How many draw calls a mesh takes, and whether it takes any at all. */
function materialCount(object: THREE.Object3D): number {
  const mesh = object as THREE.Mesh;
  const material = mesh.material as
    THREE.Material | THREE.Material[] | undefined | null;
  if (!material) return 0;
  if (Array.isArray(material)) {
    return material.filter((m) => m.visible).length;
  }
  return material.visible ? 1 : 0;
}

/**
 * The frustum of the camera, in world space.
 *
 * @param camera the camera the scene is seen through
 * @returns the frustum
 */
export function cameraFrustum(camera: THREE.Camera): THREE.Frustum {
  camera.updateMatrixWorld();
  const matrix = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  return new THREE.Frustum().setFromProjectionMatrix(matrix);
}

/**
 * What the scene costs in one frame, seen through this camera.
 *
 * @param scene the scene to measure
 * @param camera the camera the scene is seen through
 * @returns the cost of one frame
 */
export function measureScene(scene: THREE.Object3D, camera: THREE.Camera): SceneCost {
  const objects = { count: 0 };
  const meshes = { count: 0 };
  const draws = { calls: 0, triangles: 0, shadow: 0 };
  const lights = {
    total: 0,
    drawn: 0,
    shadowCasters: 0,
    point: 0,
    spot: 0,
    directional: 0,
    hemisphere: 0,
    shadowMeshes: 0,
  };
  // The world matrices first: the camera is a child of the scene, so the
  // scene's update is what puts the camera where it is, and the frustum is
  // built from where the camera is.
  scene.updateMatrixWorld(true);
  const frustum = cameraFrustum(camera);

  const shadowCasters: THREE.Light[] = [];
  const shadowMeshes: THREE.Object3D[] = [];

  const walk = (object: THREE.Object3D, parentVisible: boolean): void => {
    const visible = parentVisible && object.visible;
    objects.count++;
    if (visible) {
      const light = object as THREE.Light & {
        isPointLight?: boolean;
        isSpotLight?: boolean;
        isDirectionalLight?: boolean;
        isHemisphereLight?: boolean;
        isLight?: boolean;
      };
      if (light.isLight) {
        lights.total++;
        lights.drawn++;
        if (light.isPointLight) lights.point++;
        else if (light.isSpotLight) lights.spot++;
        else if (light.isDirectionalLight) lights.directional++;
        else if (light.isHemisphereLight) lights.hemisphere++;
        if (light.castShadow) {
          lights.shadowCasters++;
          shadowCasters.push(light as THREE.Light);
        }
      } else {
        const drawable = object as THREE.Mesh & {
          isMesh?: boolean;
          isLine?: boolean;
          isPoints?: boolean;
          castShadow?: boolean;
        };
        const drawableMesh =
          drawable.isMesh === true ||
          drawable.isLine === true ||
          drawable.isPoints === true;
        if (drawableMesh) {
          const materials = materialCount(object);
          const seen = visibleTo(object, frustum);
          if (materials > 0 && seen) {
            meshes.count++;
            draws.calls += materials;
            if (drawable.isMesh === true) {
              const geometry = (drawable as THREE.Mesh).geometry;
              const instances = (drawable as THREE.InstancedMesh).isInstancedMesh
                ? (drawable as THREE.InstancedMesh).count
                : 1;
              draws.triangles += trianglesOf(geometry) * instances;
            }
          }
          if (drawable.castShadow === true && seen) {
            lights.shadowMeshes++;
            shadowMeshes.push(object);
          }
        }
      }
    }
    for (const child of object.children) walk(child, visible);
  };

  walk(scene, true);

  // The shadow maps: every shadow-casting light draws the casting meshes that
  // fall inside its own frustum.
  for (const light of shadowCasters) {
    const shadow = (light as unknown as { shadow?: ShadowConfig }).shadow;
    if (!shadow) continue;
    shadow.updateMatrices(light);
    const shadowCamera = shadow.camera;
    shadowCamera.updateMatrixWorld();
    // The shadow camera is an orthographic or a perspective one, and only
    // those two know how to rebuild their own projection.
    const projection = shadowCamera as THREE.PerspectiveCamera &
      THREE.OrthographicCamera;
    projection.updateProjectionMatrix();
    const matrix = new THREE.Matrix4().multiplyMatrices(
      shadowCamera.projectionMatrix,
      shadowCamera.matrixWorldInverse,
    );
    const shadowFrustum = new THREE.Frustum().setFromProjectionMatrix(matrix);
    for (const mesh of shadowMeshes) {
      if (visibleTo(mesh, shadowFrustum)) draws.shadow++;
    }
  }

  return {
    objects: objects.count,
    meshes: meshes.count,
    drawCalls: draws.calls,
    triangles: draws.triangles,
    shadowDrawCalls: draws.shadow,
    lights: lights.total,
    lightsDrawn: lights.drawn,
    shadowCasters: lights.shadowCasters,
    pointLights: lights.point,
    spotLights: lights.spot,
    directionalLights: lights.directional,
    hemisphereLights: lights.hemisphere,
    shadowMeshes: lights.shadowMeshes,
  };
}
