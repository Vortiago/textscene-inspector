import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/**
 * Maps the unit plane onto NDC, and hands the fragment shader the target's uv, 0 to 1, as `vUv`.
 * A shader that needs the NDC position repeats `position.xy * 2.0`.
 */
export const FULL_SCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy + 0.5;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}
`;

const quadCamera = new THREE.Camera();

/**
 * The quad a renderer draws every pass with, one per renderer like each pass. Three leaves a
 * dispose listener that closes over the renderer on each geometry and material it draws, so one
 * quad or pass shared by every renderer would keep each renderer that drew it alive.
 */
const quadFor = perObject<THREE.WebGLRenderer, THREE.Mesh>(() => {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
  // The quad ignores every matrix, so its bounds say nothing about where it lands.
  quad.frustumCulled = false;
  return quad;
});

/**
 * A pass that overwrites its target with `fragmentShader`, reading `uniforms`.
 *
 * @canonical A full-screen pass
 * @perFrame
 */
export function fullScreenPass(
  name: string,
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name,
    uniforms,
    vertexShader: FULL_SCREEN_VERTEX,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
}

/** `pass`, made to declare its own outputs, one per attachment of a multiple-target draw. */
export function multipleTargetPass(pass: THREE.ShaderMaterial): THREE.ShaderMaterial {
  pass.glslVersion = THREE.GLSL3;
  return pass;
}

/**
 * Draws `pass` into `layer` (a cube face or a 3D slice) and `mip` of `target`. A null `target` is
 * the drawing buffer.
 *
 * @canonical A full-screen pass
 * @perFrame
 */
export function drawFullScreen(
  renderer: THREE.WebGLRenderer,
  pass: THREE.ShaderMaterial,
  target: THREE.WebGLRenderTarget | null,
  layer = 0,
  mip = 0
): void {
  drawCovering(quadFor(renderer), renderer, pass, target, layer, mip);
}

/** @perFrame */
function drawCovering(
  mesh: THREE.Mesh,
  renderer: THREE.WebGLRenderer,
  pass: THREE.ShaderMaterial,
  target: THREE.WebGLRenderTarget | null,
  layer = 0,
  mip = 0
): void {
  mesh.material = pass;
  renderer.setRenderTarget(target, layer, mip);
  renderer.render(mesh, quadCamera);
}
