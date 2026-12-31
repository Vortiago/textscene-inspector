import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { basisGetScale } from '../../../../godot/math/basis';
import { gpuParticlesCollisionHeightFieldSize } from '../../../../godot/scene/particlesCollision3d';
import { basisOfTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import { hideObjects, isEditorHelper, showObjects } from '../../../../r3f/editorHelpers';
import { isMesh } from '../../../../shaders/pipeline/drawable';
import { setAtlasRead } from '../../../../shaders/pipeline/unlitMaterials';
import { isEngineDraw } from '../../../../shaders/pipeline/engineDraw';
import { BLACK, renderToOffscreenTarget } from '../../../../r3f/offscreen/draw';
import { isParticleDraw } from '../../../../r3f/particleCollisions/particleDraw';
import { TrackedObjects } from '../../../../r3f/trackedObjects';
import { setCameraCullMask } from '../../../../r3f/visualLayers';
import type { HeightFieldProperties } from './types';
import { useFrameState } from '../../../../r3f/frameState/useFrameState';
import { isFirstLoadHeld } from '../../../../r3f/firstLoad/firstLoadGate';

/** The mirrored projection turns the winding, so the back face is kept (`projection.cpp:801`). */
const HEIGHT_MATERIAL = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  vertexShader: /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <morphtarget_pars_vertex>
void main() {
#include <skinbase_vertex>
#include <begin_vertex>
#include <morphtarget_vertex>
#include <skinning_vertex>
#include <project_vertex>
}`,
  fragmentShader: /* glsl */ `
void main() {
  gl_FragColor = vec4(1.0 - gl_FragCoord.z, 0.0, 0.0, 1.0);
}`,
});

// A material that declares no read draws every shadow map of the scene first.
setAtlasRead(HEIGHT_MATERIAL, 'unlit');

/** Godot's height field draws no particle and no editor gizmo (`renderer_scene_cull.cpp:4006`). */
function isHeightFieldMesh(object: THREE.Object3D): object is THREE.Mesh {
  if (!isMesh(object) || isEngineDraw(object)) return false;
  for (let ancestor: THREE.Object3D | null = object; ancestor; ancestor = ancestor.parent) {
    if (isEditorHelper(ancestor) || isParticleDraw(ancestor)) return false;
  }
  return true;
}

/** The height field a collision node draws of the scene, again whenever a drawn mesh joins or leaves it. */
export function useHeightFieldTexture(
  properties: HeightFieldProperties,
  transform: Transform3D | null
): THREE.Texture | null {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const [target, setTarget] = useFrameState<THREE.WebGLRenderTarget | null>(null);
  const meshes = useRef<{ tracked: TrackedObjects<THREE.Mesh>; drawnAt: number } | null>(null);
  useEffect(() => {
    const tracked = new TrackedObjects(scene, isHeightFieldMesh);
    meshes.current = { tracked, drawnAt: -1 };
    return () => tracked.dispose();
  }, [scene]);
  useEffect(() => {
    if (meshes.current) meshes.current.drawnAt = -1;
  }, [properties, transform]);
  useEffect(() => () => target?.dispose(), [target]);
  useFrame(() => {
    const drawn = meshes.current;
    if (!transform || !drawn || isFirstLoadHeld(gl)) return;
    drawn.tracked.current();
    if (drawn.tracked.version === drawn.drawnAt) return;
    // A new texture each draw: the field changed, so each paired emitter settles again.
    setTarget(drawnHeightField(gl, scene, properties, transform));
    drawn.drawnAt = drawn.tracked.version;
  });
  return target?.texture ?? null;
}

/**
 * The field in a target the caller frees.
 * @notPerFrame the field draws once for each change of its tracked version
 */
function drawnHeightField(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  { size, resolution, heightfieldMask }: HeightFieldProperties,
  transform: Transform3D
): THREE.WebGLRenderTarget {
  const [width, height] = gpuParticlesCollisionHeightFieldSize(size, resolution);
  const target = createHeightTarget(width, height);
  try {
    const camera = heightFieldCamera(size, transform);
    setCameraCullMask(camera, heightfieldMask);
    drawHeightField(gl, scene, target, camera);
  } catch (error) {
    target.dispose();
    throw error;
  }
  return target;
}

function createHeightTarget(width: number, height: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.FloatType,
    format: THREE.RedFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
}

/**
 * `RendererSceneRenderRD::render_particle_collider_heightfield` (`renderer_scene_render_rd.cpp:1479`).
 * @notPerFrame the field draws once for each change of its tracked version
 */
function drawHeightField(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  target: THREE.WebGLRenderTarget,
  camera: THREE.Camera
): void {
  const hidden = hideObjects(scene, (object) => isEditorHelper(object) || isParticleDraw(object));
  const { overrideMaterial, background } = scene;
  try {
    // three r187 has no per-render object filter, so the pass lends the scene its override.
    scene.overrideMaterial = HEIGHT_MATERIAL;
    scene.background = null;
    renderToOffscreenTarget(gl, {
      target,
      clearColor: BLACK,
      transparentBg: true,
      draw: () => {
        gl.clear(true, true, false);
        gl.render(scene, camera);
      },
    });
  } finally {
    scene.overrideMaterial = overrideMaterial;
    scene.background = background;
    showObjects(hidden);
  }
}

/**
 * Top and bottom swap for `flip_y`, so a texel's v runs along +Z (`render_forward_clustered.cpp:2865`).
 * @notPerFrame the field draws once for each change of its tracked version
 */
function heightFieldCamera(size: { x: number; y: number; z: number }, transform: Transform3D): THREE.Camera {
  const [sx, sy, sz] = basisGetScale(basisOfTransform3D(transform));
  const extents = { x: (size.x / 2) * sx, y: (size.y / 2) * sy, z: (size.z / 2) * sz };
  const camera = new THREE.OrthographicCamera(-extents.x, extents.x, -extents.z, extents.z, 0, extents.y * 2);
  const { basis_x: bx, basis_y: by, basis_z: bz, origin } = transform;
  // World Y, not the collider's own Y, as Godot offsets it (renderer_scene_render_rd.cpp:1487-1488).
  camera.position.set(origin.x, origin.y + extents.y, origin.z);
  camera.up.set(-bx.z, -by.z, -bz.z).normalize();
  camera.lookAt(camera.position.x - bx.y, camera.position.y - by.y, camera.position.z - bz.y);
  camera.updateMatrixWorld(true);
  return camera;
}
