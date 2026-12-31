import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { StatePerRender } from './statePerRender.js';

interface Region {
  readonly viewport: THREE.Vector4;
  readonly scissor: THREE.Vector4;
  scissorTest: boolean;
}

const saved = new StatePerRender(() => ({
  viewport: new THREE.Vector4(),
  scissor: new THREE.Vector4(),
  scissorTest: false,
}));

// Three exposes the canvas scissor even while drawing a target (WebGLRenderer.js:830-875).
const scissorOf = perObject((state: THREE.WebGLState) => {
  const { scissor, setScissorTest } = state;
  const active: { scissor?: THREE.Vector4; scissorTest?: boolean } = {};
  const rect = new THREE.Vector4();
  state.scissor = (value) => {
    active.scissor = rect.copy(value);
    scissor(value);
  };
  state.setScissorTest = (enabled) => {
    active.scissorTest = enabled;
    setScissorTest(enabled);
  };
  return active;
});

/** Remember the scissor three applies, including a change a host makes after binding a target. */
export const installScissorTracking = perObject((renderer: THREE.WebGLRenderer) => {
  scissorOf(renderer.state);
  renderer.domElement?.addEventListener('webglcontextrestored', () => scissorOf(renderer.state));
});

/** Copy the physical pixels of the view under way. @perFrame */
export function copyDrawRegion(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget | null,
  into: Region
): void {
  renderer.getCurrentViewport(into.viewport);
  const active = scissorOf(renderer.state);
  if (active.scissor) into.scissor.copy(active.scissor);
  else if (target) into.scissor.copy(target.scissor);
  else renderer.getScissor(into.scissor).multiplyScalar(renderer.getPixelRatio()).floor();
  into.scissorTest = active.scissorTest ?? target?.scissorTest ?? renderer.getScissorTest();
}

// Restores the target even when `draw` throws, or the next frame draws into a pass's target.
/** @perFrame */
export function drawOffscreen<T, A>(renderer: THREE.WebGLRenderer, draw: (arg: A) => T, arg?: A): T {
  const target = renderer.getRenderTarget();
  const layer = renderer.getActiveCubeFace();
  const mipmapLevel = renderer.getActiveMipmapLevel();
  const autoClear = renderer.autoClear;
  const region = target && saved.now();
  if (region) copyDrawRegion(renderer, target, region);
  saved.enter();
  renderer.autoClear = false;
  try {
    return draw(arg as A);
  } finally {
    renderer.autoClear = autoClear;
    try {
      if (target && region) restore(renderer, target, layer, mipmapLevel, region);
      else renderer.setRenderTarget(target, layer, mipmapLevel);
    } finally {
      saved.leave();
    }
  }
}

/** Three copies the target's rectangles on bind. Its setters also change the canvas. @perFrame */
function restore(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  layer: number,
  level: number,
  region: Region
): void {
  const { viewport, scissor, scissorTest } = target;
  if (
    viewport.equals(region.viewport) &&
    scissorTest === region.scissorTest &&
    scissor.equals(region.scissor)
  ) {
    renderer.setRenderTarget(target, layer, level);
    return;
  }
  target.viewport = region.viewport;
  target.scissor = region.scissor;
  target.scissorTest = region.scissorTest;
  try {
    renderer.setRenderTarget(target, layer, level);
  } finally {
    target.viewport = viewport;
    target.scissor = scissor;
    target.scissorTest = scissorTest;
  }
}
