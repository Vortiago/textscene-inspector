import * as THREE from 'three';
import type { PositionalShadowSlot } from '../../godot/rendering/lights/positionalShadowAtlas.js';

// Only the attachment count goes to three's state cache. This target never gets a framebuffer.
const DEPTH_ONLY = new THREE.WebGLRenderTarget(1, 1, { count: 0 });
const NO_OUTPUT = [0]; // WebGL2RenderingContext.NONE
type DrawBuffers = THREE.WebGLRenderer['state']['drawBuffers'];

/** Lets one unscissored atlas clear through per pass. three clears per light (`WebGLShadowMap.js:340`). */
export class OneAtlasClear {
  private clear: THREE.WebGLRenderer['clear'];
  private isCleared = false;
  private whole = true;
  private colour = true;
  private drawBuffers!: DrawBuffers;
  private readonly square = new THREE.Vector4();
  private borders: readonly PositionalShadowSlot[] | undefined;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly isAtlas: (target: THREE.WebGLRenderTarget | null) => boolean
  ) {
    this.clear = renderer.clear;
  }

  /** On top of every other clear hook, so a frame profile counts only the clears that reach the GPU. */
  /** @perFrame */
  start(whole = true, colour = true, borders?: readonly PositionalShadowSlot[]): void {
    this.whole = whole;
    this.borders = !whole && colour && borders?.length ? borders : undefined;
    this.colour = colour;
    if (!colour) {
      this.drawBuffers = this.renderer.state.drawBuffers;
      this.renderer.state.drawBuffers = this.depthOnly;
    }
    this.clear = this.renderer.clear;
    this.isCleared = false;
    this.renderer.clear = this.clearOnce;
  }

  /** @perFrame */
  end(): void {
    if (this.renderer.clear === this.clearOnce) this.renderer.clear = this.clear;
    if (!this.colour) {
      if (this.renderer.state.drawBuffers === this.depthOnly)
        this.renderer.state.drawBuffers = this.drawBuffers;
      // No caster may have drawn after the clear. Three's next colour clear obeys this mask.
      this.renderer.state.buffers.color.setMask(true);
    }
  }

  // Three restores the framebuffer's outputs on the next colour bind (WebGLState.js:513-560).
  /** @perFrame */
  private readonly depthOnly: DrawBuffers = (target, framebuffer) => {
    if (!this.isAtlas(target)) return this.drawBuffers(target, framebuffer);
    this.drawBuffers(DEPTH_ONLY, framebuffer);
    // Chromium can still report COLOR_ATTACHMENT0 for DRAW_BUFFER0 after drawBuffers([]).
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    gl.drawBuffers(NO_OUTPUT);
  };

  /** @perFrame */
  private readonly clearOnce: THREE.WebGLRenderer['clear'] = (color, depth, stencil) => {
    const target = this.renderer.getRenderTarget();
    if (!this.isAtlas(target)) return this.clear.call(this.renderer, color, depth, stencil);
    if (this.isCleared) return;
    // A clear obeys the write masks, which a depth-only caster draw leaves off.
    if (!this.colour) color = false;
    this.renderer.state.buffers.color.setMask(this.colour);
    this.renderer.state.buffers.depth.setMask(true);
    if (!this.whole) {
      if (this.borders) this.clearBorders(this.borders, target!.scissor);
      return this.clear.call(this.renderer, color, depth, stencil);
    }
    this.isCleared = true;
    this.renderer.state.setScissorTest(false);
    try {
      this.clear.call(this.renderer, color, depth, stencil);
    } finally {
      this.renderer.state.setScissorTest(target!.scissorTest);
    }
  };

  /**
   * The inset halves can touch. Clear both owned colour squares before either draws.
   * @perFrame
   */
  private clearBorders(pairs: readonly PositionalShadowSlot[], scissor: THREE.Vector4): void {
    this.borders = undefined;
    const { state } = this.renderer;
    try {
      for (let index = 0; index < pairs.length; index++) {
        const { x, y, size, paraboloidStep } = pairs[index]!;
        state.scissor(this.square.set(x, y, size, size));
        this.clear.call(this.renderer, true, false, false);
        // render_forward_clustered.cpp:2676-2701
        this.square.x = x + paraboloidStep![0] * size;
        this.square.y = y + paraboloidStep![1] * size;
        state.scissor(this.square);
        this.clear.call(this.renderer, true, false, false);
      }
    } finally {
      state.scissor(scissor);
    }
  }
}
