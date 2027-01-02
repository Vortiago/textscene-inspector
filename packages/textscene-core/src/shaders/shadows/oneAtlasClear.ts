import * as THREE from 'three';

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

  private atlas: THREE.WebGLRenderTarget | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.clear = renderer.clear;
  }

  /**
   * Runs above the other hooks so a profile counts only clears that reach the GPU.
   * @perFrame
   */
  start(atlas: THREE.WebGLRenderTarget | null, whole = true, colour = true): void {
    this.atlas = atlas;
    this.whole = whole;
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
    this.atlas = null;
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
    if (!target || target !== this.atlas) return this.drawBuffers(target, framebuffer);
    this.drawBuffers(DEPTH_ONLY, framebuffer);
    // Chromium can still report COLOR_ATTACHMENT0 for DRAW_BUFFER0 after drawBuffers([]).
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    gl.drawBuffers(NO_OUTPUT);
  };

  /** @perFrame */
  private readonly clearOnce: THREE.WebGLRenderer['clear'] = (color, depth, stencil) => {
    const target = this.renderer.getRenderTarget();
    if (!target || target !== this.atlas) return this.clear.call(this.renderer, color, depth, stencil);
    if (this.isCleared) return;
    // A clear obeys the write masks, which a depth-only caster draw leaves off.
    if (!this.colour) color = false;
    this.renderer.state.buffers.color.setMask(this.colour);
    this.renderer.state.buffers.depth.setMask(true);
    if (!this.whole) return this.clear.call(this.renderer, color, depth, stencil);
    this.isCleared = true;
    this.renderer.state.setScissorTest(false);
    try {
      this.clear.call(this.renderer, color, depth, stencil);
    } finally {
      this.renderer.state.setScissorTest(target.scissorTest);
    }
  };
}
