import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import type { PositionalShadowSlot } from '../../../godot/rendering/lights/positionalShadowAtlas';
import { AtlasOmniShadow } from './atlasOmniShadow';
import { OmniShadowCopy } from './omniShadowCopy';
import { installGodotShading } from '../../godotShading.js';
import { testRenderer } from '../../../testing/recordingWebGL.js';
import { wrapSceneRender } from '../../pipeline/drawScope.js';
import { holdPositionalShadowAtlas, positionalShadowAtlas } from './shadowAtlasTarget';

holdPositionalShadowAtlas({}, 4096);

interface Draw {
  viewport: number[];
  scissor: number[];
  uniforms: Record<string, unknown>;
  autoClear: boolean;
  autoReset: boolean;
  colorWrite: boolean;
  blending: THREE.Blending;
}

async function recordingRenderer(copy: OmniShadowCopy, withNodes = true) {
  const { renderer } = await testRenderer();
  if (withNodes) installGodotShading(renderer);
  const draws: Draw[] = [];
  onTestFinished(() => copy.dispose());
  onTestFinished(
    wrapSceneRender(renderer, (render) => (quad, camera) => {
      const target = renderer.getRenderTarget()!;
      expect(quad).toBeInstanceOf(THREE.Mesh);
      expect((quad as THREE.Mesh).material).toBe(copy.pass.material);
      const material = copy.pass.material;
      draws.push({
        viewport: renderer.getCurrentViewport(new THREE.Vector4()).toArray(),
        scissor: target.scissor.toArray(),
        uniforms: Object.fromEntries(Object.entries(copy.pass.uniforms).map(([k, u]) => [k, u.value])),
        autoClear: renderer.autoClear,
        autoReset: renderer.info.autoReset,
        colorWrite: material.colorWrite,
        blending: material.blending,
      });
      return render(quad, camera);
    })
  );
  return { renderer, draws };
}

/** An omni light whose shadow holds a 256 cube, as three leaves it after a pass with range 8. */
function renderedLight(): THREE.PointLight & { shadow: AtlasOmniShadow } {
  const shadow = new AtlasOmniShadow();
  onTestFinished(() => shadow.dispose());
  shadow.fitCube(256);
  shadow.camera.near = 0.025;
  shadow.camera.far = 8;
  const light = new THREE.PointLight(0xffffff, 1, 8);
  light.shadow = shadow;
  light.updateMatrixWorld();
  return Object.assign(light, { shadow });
}

const pair: PositionalShadowSlot = { x: 2048, y: 0, size: 512, paraboloidStep: [1, 0] };

describe('OmniShadowCopy.copy', () => {
  it('writes the -Z paraboloid into the first slot and the +Z one into the next', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy);
    copy.copy(renderer, renderedLight(), pair);
    expect(draws.map((draw) => draw.viewport)).toEqual([
      [2048, 0, 512, 512],
      [2560, 0, 512, 512],
    ]);
    expect(draws.map((draw) => draw.scissor)).toEqual(draws.map((draw) => draw.viewport));
    expect(draws.map((draw) => draw.uniforms.paraboloidSign)).toEqual([-1, 1]);
    expect(positionalShadowAtlas().scissorTest).toBe(true);
  });

  it('reads the cube with the planes three rendered it with, and insets by one slot texel', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy);
    const light = renderedLight();
    copy.copy(renderer, light, pair);
    const { uniforms } = draws[0]!;
    expect(uniforms.cube).toBe(light.shadow.map!.depthTexture);
    expect([uniforms.zNear, uniforms.zFar, uniforms.faceSize]).toEqual([0.025, 8, 256]);
    expect(uniforms.texelSize).toBe(1 / 512);
  });

  it('puts the second paraboloid at the start of the next row for a pair that wraps (edge case)', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy);
    copy.copy(renderer, renderedLight(), {
      x: 1536,
      y: 0,
      size: 512,
      paraboloidStep: [-3, 1],
    });
    expect(draws[1]!.viewport).toEqual([0, 512, 512, 512]);
  });

  it('disables automatic clears for both draws and preserves the frame counters', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy);
    const light = renderedLight();
    copy.copy(renderer, light, pair);
    const before = renderer.info.render.calls;
    expect(before).toBe(2);
    draws.length = 0;
    copy.copy(renderer, light, pair);
    expect(renderer.info.render.calls).toBe(before + 2);
    expect(draws).toHaveLength(2);
    expect(draws.every((draw) => !draw.autoClear && !draw.autoReset)).toBe(true);
    expect([renderer.autoClear, renderer.info.autoReset]).toEqual([true, true]);
  });

  it('leaves the render target as it found it', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy);
    const before = new THREE.WebGLRenderTarget(8, 4);
    onTestFinished(() => before.dispose());
    const right = new THREE.Vector4(4, 0, 4, 4);
    renderer.setRenderTarget(before);
    renderer.setViewport(right);
    copy.copy(renderer, renderedLight(), pair);
    expect(draws).toHaveLength(2);
    expect(renderer.getRenderTarget()).toBe(before);
    expect(renderer.getCurrentViewport(new THREE.Vector4())).toEqual(right);
  });

  it('enables unblended atlas colour writes for both halves of a blocker search', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy);
    copy.copy(renderer, renderedLight(), pair);
    expect(draws).toHaveLength(2);
    expect(draws.every((draw) => draw.colorWrite && draw.blending === THREE.NoBlending)).toBe(true);
  });

  it('writes each texel’s depth through the material’s depth node, which the program emits', () => {
    const { material } = new OmniShadowCopy().pass;
    expect(material.depthNode).not.toBeNull();
    expect([material.depthFunc, material.depthWrite]).toEqual([THREE.AlwaysDepth, true]);
  });

  it('draws nothing on a renderer that cannot draw a node material yet (edge case)', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy, false);
    copy.copy(renderer, renderedLight(), pair);
    expect(draws).toEqual([]);
  });

  it('draws nothing for a spot slot or a light without a cube (error case)', async () => {
    const copy = new OmniShadowCopy();
    const { renderer, draws } = await recordingRenderer(copy);
    copy.copy(renderer, renderedLight(), { ...pair, paraboloidStep: null });
    const cubeless = renderedLight();
    cubeless.shadow.dispose();
    copy.copy(renderer, cubeless, pair);
    expect(draws).toEqual([]);
  });
});
