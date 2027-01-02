import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { StatePerRender } from './statePerRender.js';

interface Region {
  readonly viewport: THREE.Vector4;
  readonly scissor: THREE.Vector4;
  scissorTest: boolean;
}

function region(): Region {
  return { viewport: new THREE.Vector4(), scissor: new THREE.Vector4(), scissorTest: false };
}

function copyRegion(from: Region, into: Region): void {
  into.viewport.copy(from.viewport);
  into.scissor.copy(from.scissor);
  into.scissorTest = from.scissorTest;
}

/** Three has no active scissor getter. A host can already have a crop when it installs the shader package. */
class DrawRegions {
  private readonly current = region();
  private hasViewport = false;
  private hasScissor = false;
  private hasScissorTest = false;
  private readonly stack = new StatePerRender(region);
  private binding: Region | undefined;

  /** @notPerFrame once when the host installs the package and once per context restore */
  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const { state } = renderer;
    const { viewport, scissor, setScissorTest, reset } = state;
    const { current } = this;
    // WebGLRenderer.js:3067-3097
    state.viewport = (next) => {
      if (this.binding) next.copy(this.binding.viewport);
      this.hasViewport = true;
      current.viewport.copy(next);
      viewport(next);
    };
    state.scissor = (next) => {
      if (this.binding) next.copy(this.binding.scissor);
      this.hasScissor = true;
      current.scissor.copy(next);
      scissor(next);
    };
    state.setScissorTest = (enabled) => {
      this.hasScissorTest = true;
      current.scissorTest = this.binding?.scissorTest ?? enabled;
      setScissorTest(current.scissorTest);
    };
    state.reset = () => {
      reset();
      // WebGLState.js:1210-1258
      const { canvas } = renderer.getContext();
      this.hasViewport = this.hasScissor = this.hasScissorTest = true;
      current.viewport.set(0, 0, canvas.width, canvas.height);
      current.scissor.copy(current.viewport);
      current.scissorTest = false;
    };
  }

  /** @perFrame */
  copyInto(into: Region): void {
    if (!this.hasViewport || !this.hasScissor || !this.hasScissorTest) this.readInitialRegion();
    copyRegion(this.current, into);
  }

  /** @notPerFrame at most once per context, only if the first bind predates the hooks */
  private readInitialRegion(): void {
    const gl = this.renderer.getContext();
    const { current } = this;
    // A lost context returns null. The restore installs a new tracker.
    if (!this.hasViewport) {
      const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array | null;
      if (viewport) current.viewport.fromArray(viewport);
    }
    if (!this.hasScissor) {
      const scissor = gl.getParameter(gl.SCISSOR_BOX) as Int32Array | null;
      if (scissor) current.scissor.fromArray(scissor);
    }
    if (!this.hasScissorTest) current.scissorTest = gl.getParameter(gl.SCISSOR_TEST) === true;
    this.hasViewport = this.hasScissor = this.hasScissorTest = true;
  }

  /** @perFrame */
  save(): void {
    this.copyInto(this.stack.now(1));
    this.stack.enter();
  }

  /** On bind, three passes its current rectangles apart from the target and canvas defaults. @perFrame */
  restore(
    renderer: THREE.WebGLRenderer,
    target: THREE.WebGLRenderTarget | null,
    layer: number,
    level: number
  ): void {
    this.binding = this.stack.leave();
    try {
      renderer.setRenderTarget(target, layer, level);
    } finally {
      this.binding = undefined;
    }
  }
}

const regionsOf = perObject((_renderer: THREE.WebGLRenderer): { active?: DrawRegions } => ({}));

/** Track the renderer's rectangles from installation and again after a restore. */
export const installDrawRegions = perObject((renderer: THREE.WebGLRenderer) => {
  const regions = regionsOf(renderer);
  const install = () => {
    regions.active = new DrawRegions(renderer);
  };
  install();
  renderer.domElement?.addEventListener('webglcontextrestored', install);
  return regions;
});

/** Copy the physical pixels of the view under way. @perFrame */
export function copyDrawRegion(renderer: THREE.WebGLRenderer, into: Region): void {
  installDrawRegions(renderer).active!.copyInto(into);
}

/** Restore the host's target even when `draw` throws. @perFrame */
export function drawOffscreen<T, A>(renderer: THREE.WebGLRenderer, draw: (arg: A) => T, arg?: A): T {
  const target = renderer.getRenderTarget();
  const layer = renderer.getActiveCubeFace();
  const mipmapLevel = renderer.getActiveMipmapLevel();
  const autoClear = renderer.autoClear;
  const { active } = regionsOf(renderer);
  active?.save();
  renderer.autoClear = false;
  try {
    return draw(arg as A);
  } finally {
    renderer.autoClear = autoClear;
    if (active) active.restore(renderer, target, layer, mipmapLevel);
    else renderer.setRenderTarget(target, layer, mipmapLevel);
  }
}
