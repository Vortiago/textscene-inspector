/**
 * The 2D canvas's multisampled frame, driven through a recording renderer: happy-dom has no WebGL,
 * and the renderer is the boundary the frame draws through.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { offscreenRendererState } from '../../nodes/viewport/subviewport/offscreenRenderer.testkit';
import { createCanvasFrame } from './canvasFrame';
import { registerCanvasGroup } from '../canvasGroup/canvasGroupPass';
import { vertexSnapInjection } from '../vertexSnap';
import { canvasColorSpaceOf, SRGB_HALF_FLOAT_CANVAS } from '../canvasColorSpace';
import { innermostStep } from '../frameProfile/frameProfile';
import { startFrameProfile } from '../frameProfile/frameProfile.testkit';
import { profiledRendererMembers } from '../frameProfile/frameProfile.testkit';
import type { RenderStep } from '../frameProfile/frameStats';

const LINEAR_CANVAS = canvasColorSpaceOf(true);

type Target = THREE.WebGLRenderTarget | null;

/** The texture a copy pass samples, read at its draw: the pass holds none after it. */
function sampledFrame(drawn: THREE.Object3D): THREE.Texture | undefined {
  const material = (drawn as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
  return material?.uniforms?.source?.value;
}

/**
 * A renderer that records each draw, the target bound for it and the frame a copy samples, and each
 * explicit clear with the number of draws that came before it. Its `autoClear` is on, as three's is.
 */
function recordingRenderer(width: number, height: number) {
  const draws: { drawn: THREE.Object3D; target: Target; sampled: THREE.Texture | undefined }[] = [];
  const clears: { target: Target; drawsBefore: number }[] = [];
  let bound: Target = null;
  const gl = {
    ...offscreenRendererState(),
    getDrawingBufferSize: (out: THREE.Vector2) => out.set(width, height),
    getRenderTarget: () => bound,
    setRenderTarget: (target: Target) => {
      bound = target;
    },
    clear: () => {
      clears.push({ target: bound, drawsBefore: draws.length });
    },
    render: (drawn: THREE.Object3D) => {
      draws.push({ drawn, target: bound, sampled: sampledFrame(drawn) });
    },
  };
  return { gl: gl as unknown as THREE.WebGLRenderer, draws, clears };
}

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera();

/** A frame at `samples`, as `useMultisampledTarget` sets them. */
function multisampledFrame(samples: number): ReturnType<typeof createCanvasFrame> {
  const frame = createCanvasFrame(canvasColorSpaceOf(false));
  frame.samples = samples;
  return frame;
}

/** The uniforms of a material that snaps its vertices. */
function snappingUniforms(): Record<string, THREE.IUniform> {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.basic;
  const shader = { vertexShader, fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
  vertexSnapInjection(true)!.onBeforeCompile.call(new THREE.MeshBasicMaterial(), shader);
  return shader.uniforms;
}

describe('createCanvasFrame', () => {
  it("holds colour alone, as Godot's render target does: a canvas draws with no depth test", () => {
    expect(createCanvasFrame(canvasColorSpaceOf(false)).depthBuffer).toBe(false);
  });

  it('names its copy to the drawing buffer as the Canvas copy step, so the frame profile shows its cost', () => {
    const { gl, draws } = recordingRenderer(64, 64);
    const stepsOfDraws: (RenderStep | null)[] = [];
    const render = gl.render.bind(gl);
    const profiled = Object.assign(gl, profiledRendererMembers(), {
      render: (drawn: THREE.Object3D, drawnCamera: THREE.Camera) => {
        stepsOfDraws.push(innermostStep(gl));
        render(drawn, drawnCamera);
      },
    });
    const profile = startFrameProfile(
      profiled,
      () => undefined,
      () => 0
    );
    profile.beginFrame(0);
    const frame = multisampledFrame(0);

    frame.render(gl, scene, camera);

    expect(draws).toHaveLength(2);
    expect(stepsOfDraws).toEqual([null, 'Canvas copy']);
    profile.stop();
    frame.dispose();
  });

  it('clears itself before the world draws when the renderer does not clear on render', () => {
    const { gl, draws, clears } = recordingRenderer(64, 64);
    gl.autoClear = false;
    const frame = multisampledFrame(0);

    frame.render(gl, scene, camera);

    expect(clears).toEqual([{ target: frame, drawsBefore: 0 }]);
    expect(draws[0]!.drawn).toBe(scene);
    frame.dispose();
  });

  it('leaves the clear to the render when the renderer clears on render', () => {
    const { gl, clears } = recordingRenderer(64, 64);
    const frame = multisampledFrame(0);

    frame.render(gl, scene, camera);

    expect(clears).toEqual([]);
    frame.dispose();
  });

  it("draws a CanvasGroup's buffer, at the frame's size, before the world draws into the frame", () => {
    const { gl, draws } = recordingRenderer(640, 360);
    const groupScene = new THREE.Scene();
    const buffer = new THREE.WebGLRenderTarget(1, 1);
    const release = registerCanvasGroup(groupScene, {
      kind: 'composite',
      window: { own: 0, from: 0, to: 1 },
      buffer,
      fit: () => new THREE.Box3(),
      fitNested: () => new THREE.Box3(),
    });
    const frame = multisampledFrame(0);

    frame.render(gl, groupScene, camera);

    expect(draws.slice(0, 2).map((draw) => draw.target)).toEqual([buffer, frame]);
    expect(buffer).toMatchObject({ width: 640, height: 360 });
    release();
    frame.dispose();
  });

  it("gives a CanvasGroup's buffer the vertex grid of its own frame, not of the frame before it", () => {
    const earlierFrame = multisampledFrame(0);
    earlierFrame.render(recordingRenderer(64, 48).gl, scene, camera);
    const { gl } = recordingRenderer(640, 360);
    const groupScene = new THREE.Scene();
    const release = registerCanvasGroup(groupScene, {
      kind: 'composite',
      window: { own: 0, from: 0, to: 1 },
      buffer: new THREE.WebGLRenderTarget(1, 1),
      fit: () => new THREE.Box3(),
      fitNested: () => new THREE.Box3(),
    });
    const uniforms = snappingUniforms();
    const gridSizes: number[][] = [];
    const render = gl.render.bind(gl);
    gl.render = (drawn, drawnCamera) => {
      gridSizes.push((uniforms.uGridSize!.value as THREE.Vector2).toArray());
      render(drawn, drawnCamera);
    };
    const frame = multisampledFrame(0);

    frame.render(gl, groupScene, camera);

    expect(gridSizes[0]).toEqual([640, 360]);
    release();
    frame.dispose();
    earlierFrame.dispose();
  });

  it('draws the world into itself at the drawing buffer size', () => {
    const { gl, draws } = recordingRenderer(640, 360);
    const frame = multisampledFrame(4);

    frame.render(gl, scene, camera);

    expect(draws[0]!.drawn).toBe(scene);
    expect(draws[0]!.target).toBe(frame);
    expect(frame).toMatchObject({ samples: 4, width: 640, height: 360 });
    frame.dispose();
  });

  it('stores sRGB-encoded values in RGBA8, so items blend in the space the drawing buffer blends in', () => {
    const frame = multisampledFrame(2);

    const texture = frame.texture;
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(texture.internalFormat).toBe('RGBA8');
    frame.dispose();
  });

  it('copies the resolved frame to the drawing buffer after the world draws', () => {
    const { gl, draws } = recordingRenderer(64, 64);
    const frame = multisampledFrame(2);

    frame.render(gl, scene, camera);

    expect(draws).toHaveLength(2);
    expect(draws[1]!.drawn).not.toBe(scene);
    expect(draws[1]!.target).toBeNull();
    frame.dispose();
  });

  it('copies its own texture when another frame on the renderer copied before it (edge case)', () => {
    const { gl, draws } = recordingRenderer(64, 64);
    const frame = multisampledFrame(4);
    const other = multisampledFrame(4);
    other.render(gl, scene, camera);

    frame.render(gl, scene, camera);

    expect(draws[3]!.sampled).toBe(frame.texture);
    other.dispose();
    frame.dispose();
  });

  it('keeps no frame in the copy pass once the copy has drawn (edge case)', () => {
    const { gl, draws } = recordingRenderer(64, 64);
    const frame = multisampledFrame(2);

    frame.render(gl, scene, camera);

    expect(sampledFrame(draws[1]!.drawn)).toBeNull();
    frame.dispose();
  });

  it('rebinds the target bound before when the world draw throws (error path)', () => {
    const { gl } = recordingRenderer(64, 64);
    const before = new THREE.WebGLRenderTarget(64, 64);
    gl.setRenderTarget(before);
    gl.render = () => {
      throw new Error('lost context');
    };
    const frame = multisampledFrame(4);

    expect(() => frame.render(gl, scene, camera)).toThrow('lost context');
    expect(gl.getRenderTarget()).toBe(before);
    frame.dispose();
  });

  it('keeps no frame in the copy pass when the copy throws (error path)', () => {
    const { gl } = recordingRenderer(64, 64);
    const copied: THREE.Object3D[] = [];
    gl.render = (drawn: THREE.Object3D) => {
      if (drawn === scene) return;
      copied.push(drawn);
      throw new Error('lost context');
    };
    const frame = multisampledFrame(4);

    expect(() => frame.render(gl, scene, camera)).toThrow('lost context');
    expect(sampledFrame(copied[0]!)).toBeNull();
    frame.dispose();
  });

  it('draws at the size of the target bound before it, as a sub-viewport pass binds its own', () => {
    const { gl, draws } = recordingRenderer(640, 360);
    const subViewportTarget = new THREE.WebGLRenderTarget(200, 100);
    gl.setRenderTarget(subViewportTarget);
    const frame = multisampledFrame(0);

    frame.render(gl, scene, camera);

    expect(frame).toMatchObject({ width: 200, height: 100 });
    expect(draws[1]!.target).toBe(subViewportTarget);
    subViewportTarget.dispose();
    frame.dispose();
  });

  it('follows the drawing buffer when the canvas resizes (edge case)', () => {
    const frame = multisampledFrame(4);
    frame.render(recordingRenderer(64, 64).gl, scene, camera);
    const resized = recordingRenderer(128, 32);

    frame.render(resized.gl, scene, camera);

    expect(resized.draws[0]!.target).toMatchObject({ width: 128, height: 32 });
    frame.dispose();
  });

  it('blends sRGB numbers in an sRGB canvas: RGBA8 under an sRGB tag, which three encodes into', () => {
    const frame = createCanvasFrame(canvasColorSpaceOf(false));
    expect(frame.texture.internalFormat).toBe('RGBA8');
    expect(frame.texture.colorSpace).toBe(THREE.SRGBColorSpace);
    frame.dispose();
  });

  it('takes its output like the drawing buffer, so a lit item writes into it in the numbers it holds', () => {
    for (const space of [canvasColorSpaceOf(false), LINEAR_CANVAS]) {
      const frame = createCanvasFrame(space);
      expect((frame as { isXRRenderTarget?: boolean }).isXRRenderTarget).toBe(true);
      frame.dispose();
    }
  });

  it('blends linear values and keeps those above 1 in a linear canvas: RGBA16F under a linear tag', () => {
    const frame = createCanvasFrame(LINEAR_CANVAS);
    expect(frame.texture.type).toBe(THREE.HalfFloatType);
    expect(frame.texture.internalFormat).toBe('RGBA16F');
    expect(frame.texture.colorSpace).toBe(THREE.LinearSRGBColorSpace);
    frame.dispose();
  });

  it('blends sRGB numbers and keeps those above 1 in an sRGB half-float canvas', () => {
    const frame = createCanvasFrame(SRGB_HALF_FLOAT_CANVAS);
    expect(frame.texture.type).toBe(THREE.HalfFloatType);
    expect(frame.texture.internalFormat).toBe('RGBA16F');
    expect(frame.texture.colorSpace).toBe(THREE.SRGBColorSpace);
    frame.dispose();
  });
});
