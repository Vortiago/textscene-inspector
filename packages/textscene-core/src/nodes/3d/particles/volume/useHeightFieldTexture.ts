import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { basisGetScale } from '../../../../godot/math/basis';
import { gpuParticlesCollisionHeightFieldTexels } from '../../../../godot/scene/particlesCollision3d';
import { basisOfTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import { hideObjects, isEditorHelper } from '../../../../r3f/editorHelpers';
import { isParticleDraw } from '../../../../r3f/particleCollisions/particleDraw';
import { TrackedObjects } from '../../../../r3f/trackedObjects';
import { isInMask } from '../../../../r3f/visualLayers';
import type { HeightFieldProperties } from './types';

/**
 * Writes the height fraction Godot's reversed depth holds (`projection.cpp:801`): 1 at the top of the
 * box, 0 at its floor and where nothing draws. The mirrored projection turns the winding, so the back
 * face is the one Godot's shadow pass keeps.
 */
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

const isMesh = (object: THREE.Object3D): object is THREE.Mesh => (object as THREE.Mesh).isMesh === true;

/** The height field a collision node draws of the scene, again whenever a mesh joins or leaves it. */
export function useHeightFieldTexture(
  properties: HeightFieldProperties,
  transform: Transform3D | null
): THREE.Texture | null {
  const { gl, scene } = useThree((state) => ({ gl: state.gl, scene: state.scene }));
  const [target, setTarget] = useState<THREE.WebGLRenderTarget | null>(null);
  const meshes = useRef<{ tracked: TrackedObjects<THREE.Mesh>; drawnAt: number } | null>(null);
  useEffect(() => {
    const tracked = new TrackedObjects(scene, isMesh);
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
    setTarget(drawHeightField(gl, scene, properties, transform));
  });
  return target?.texture ?? null;
}

/** `RendererSceneRenderRD::render_particle_collider_heightfield` (`renderer_scene_render_rd.cpp:1479`). */
function drawHeightField(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  { size, resolution, heightfieldMask }: HeightFieldProperties,
  transform: Transform3D
): THREE.WebGLRenderTarget {
  const [width, height] = heightFieldSize(size, resolution);
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.FloatType,
    format: THREE.RedFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
  const camera = heightFieldCamera(size, transform);
  const restore = hideObjects(
    scene,
    (object) =>
      isEditorHelper(object) ||
      isParticleDraw(object) ||
      (isMesh(object) && !isInMask(object, heightfieldMask))
  );
  const { overrideMaterial, background } = scene;
  const previousTarget = gl.getRenderTarget();
  const clearColor = gl.getClearColor(new THREE.Color());
  const clearAlpha = gl.getClearAlpha();
  try {
    scene.overrideMaterial = HEIGHT_MATERIAL;
    scene.background = null;
    gl.setRenderTarget(target);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, true, false);
    gl.render(scene, camera);
  } finally {
    gl.setRenderTarget(previousTarget);
    gl.setClearColor(clearColor, clearAlpha);
    scene.overrideMaterial = overrideMaterial;
    scene.background = background;
    restore();
  }
  return target;
}

/** `particles_collision_get_heightfield_framebuffer` (`particles_storage.cpp:1817-1824`), from the unscaled extents. */
export function heightFieldSize(size: { x: number; z: number }, resolution: number): [number, number] {
  const texels = gpuParticlesCollisionHeightFieldTexels(resolution);
  if (size.x > size.z) return [texels, Math.trunc((size.z / size.x) * texels)];
  return [Math.trunc((size.x / size.z) * texels), texels];
}

/**
 * Godot's camera looks down the world, along the node's -Y, with -Z up. Top and bottom swap for
 * `flip_y` (`render_forward_clustered.cpp:2865`), so a texel's v runs along the node's +Z as Godot samples it.
 */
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
