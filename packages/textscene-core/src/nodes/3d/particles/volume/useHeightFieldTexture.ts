import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { basisGetScale } from '../../../../godot/math/basis';
import { gpuParticlesCollisionHeightFieldTexels } from '../../../../godot/scene/particlesCollision3d';
import { basisOfTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import { hideObjects, isEditorHelper } from '../../../../r3f/editorHelpers';
import { isMesh } from '../../../../r3f/drawable';
import { BLACK, renderToOffscreenTarget } from '../../../../r3f/offscreen/draw';
import { isParticleDraw } from '../../../../r3f/particleCollisions/particleDraw';
import { TrackedObjects } from '../../../../r3f/trackedObjects';
import { isInMask } from '../../../../r3f/visualLayers';
import type { HeightFieldProperties } from './types';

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

/** Godot's height field draws no particle and no editor gizmo (`renderer_scene_cull.cpp:4006`). */
function isHeightFieldMesh(object: THREE.Object3D): object is THREE.Mesh {
  if (!isMesh(object)) return false;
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
  const [target, setTarget] = useState<THREE.WebGLRenderTarget | null>(null);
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
    if (!transform || !drawn) return;
    drawn.tracked.current();
    if (drawn.tracked.version === drawn.drawnAt) return;
    drawn.drawnAt = drawn.tracked.version;
    const [width, height] = heightFieldSize(properties.size, properties.resolution);
    // A new target is a new texture to every consumer, which restarts each paired emitter's settle.
    const reused = target?.width === width && target.height === height ? target : null;
    const drawnTarget = reused ?? createHeightTarget(width, height);
    drawHeightField(
      gl,
      scene,
      drawnTarget,
      properties.heightfieldMask,
      heightFieldCamera(properties.size, transform)
    );
    if (!reused) setTarget(drawnTarget);
  });
  return target?.texture ?? null;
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

/** `RendererSceneRenderRD::render_particle_collider_heightfield` (`renderer_scene_render_rd.cpp:1479`). */
function drawHeightField(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  target: THREE.WebGLRenderTarget,
  heightfieldMask: number,
  camera: THREE.Camera
): void {
  const restore = hideObjects(
    scene,
    (object) =>
      isEditorHelper(object) ||
      isParticleDraw(object) ||
      (isMesh(object) && !isInMask(object, heightfieldMask))
  );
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
    restore();
  }
}

/** From the unscaled extents (`particles_storage.cpp:1817-1824`). */
function heightFieldSize(size: { x: number; z: number }, resolution: number): [number, number] {
  const texels = gpuParticlesCollisionHeightFieldTexels(resolution);
  if (size.x > size.z) return [texels, Math.trunc((size.z / size.x) * texels)];
  return [Math.trunc((size.x / size.z) * texels), texels];
}

/** Top and bottom swap for `flip_y`, so a texel's v runs along +Z (`render_forward_clustered.cpp:2865`). */
function heightFieldCamera(size: { x: number; y: number; z: number }, transform: Transform3D): THREE.Camera {
  const [sx, sy, sz] = basisGetScale(basisOfTransform3D(transform));
  const extents = { x: (size.x / 2) * sx, y: (size.y / 2) * sy, z: (size.z / 2) * sz };
  const camera = new THREE.OrthographicCamera(-extents.x, extents.x, -extents.z, extents.z, 0, extents.y * 2);
  const { basis_x: bx, basis_y: by, basis_z: bz, origin } = transform;
  camera.position.set(origin.x, origin.y + extents.y, origin.z);
  camera.up.set(-bx.z, -by.z, -bz.z).normalize();
  camera.lookAt(camera.position.x - bx.y, camera.position.y - by.y, camera.position.z - bz.y);
  camera.updateMatrixWorld(true);
  return camera;
}
