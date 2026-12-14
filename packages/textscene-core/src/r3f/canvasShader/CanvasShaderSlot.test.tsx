import { act, StrictMode, type ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { CanvasTextureBinding } from '../../shaders/canvas/canvasTexture';
import { CanvasShaderSlot } from './CanvasShaderSlot';
import { loadCanvasShaderDraw } from './loadCanvasShaderDraw';
import { fakeTiledUploads } from '../tiledUpload/fakeTiledUploads.testkit';
import { CanvasItemInstanceValues } from '../instanceUniforms/canvasInstanceValues';
import { globalShaderUniformsOf } from '../../shaders/uniforms/globalShaderUniforms';
import { useThree } from '@react-three/fiber';
import { CanvasFrameStepsProvider, createCanvasFrameSteps } from '../world2D/canvasFrameSequence';

const nodesHandler = vi.hoisted(() => ({ state: 'ready' as 'ready' | 'loading' }));
vi.mock('../canvasRenderer/canvasNodesHandler', () => ({ useNodesHandler: () => nodesHandler.state }));
const shaderOptions = vi.hoisted(() => ({}));
vi.mock('../projectShaderOptions', () => ({ useProjectShaderOptions: () => shaderOptions }));

const REFUSED = 'shader_type canvas_item;\nvoid fragment() { COLOR = 1; }\n';
const RECT = { x: 0, y: 0, w: 8, h: 4 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

function shaderOf(code: string): ShaderText {
  return { code, file: 'res://a.gdshader', parameters: {}, textures: {} };
}

const COMPILED = 'shader_type canvas_item;\nvoid fragment() { COLOR = vec4(1.0); }\n';
const SAMPLER = { filter: 0, repeat: 0 };
const TEXTURE = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);

function slotOf(shader: ShaderText, rectX = 0, texture = TEXTURE) {
  return (
    <CanvasShaderSlot
      shader={shader}
      commands={[
        {
          kind: 'rect',
          region: { rect: { ...RECT, x: rectX }, source: RECT, clipUv: false },
          modulate: WHITE,
        },
      ]}
      texture={texture}
      canvasTexture={undefined}
      sampler={SAMPLER}
      finalModulate={WHITE}
      firstOrder={0}
    />
  );
}

async function renderSlot(code: string) {
  return ReactThreeTestRenderer.create(slotOf(shaderOf(code)));
}

function drawn(renderer: Awaited<ReturnType<typeof renderSlot>>): string[] {
  return renderer.scene.children.map((child) => `${child.type}:${child.props.name ?? ''}`);
}

/** Waits for the slot's draw module, the import the slot itself starts, and the render it causes. */
async function settle() {
  await import('./canvasShaderDraw');
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  nodesHandler.state = 'ready';
});

async function mountTiled(slot: ReactNode) {
  await loadCanvasShaderDraw();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return ReactThreeTestRenderer.create(slot);
}

async function finishLinks() {
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

describe('CanvasShaderSlot', () => {
  it('cancels an unfinished link on a shader save even if the texture has already arrived', async () => {
    const { wrapper: Uploads, pending } = fakeTiledUploads();
    const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
    const render = (code: string) => <Uploads>{slotOf(shaderOf(code))}</Uploads>;
    const renderer = await mountTiled(render(COMPILED));
    expect(pending).toHaveLength(1);
    await act(async () => {
      pending[0]!.finish(true);
      await vi.advanceTimersToNextTimerAsync();
    });
    expect(bind).not.toHaveBeenCalled();
    expect(drawn(renderer)).toEqual([]);
    await renderer.update(render(COMPILED.replace('1.0', '0.25')));
    expect(pending[0]!.cancelled).toBe(true);
    expect(pending).toHaveLength(2);
    await finishLinks();
    expect(drawn(renderer)).toEqual([]);
    await act(async () => {
      pending[1]!.finish(true);
    });
    expect(drawn(renderer)).toEqual(['Object3D:']);
    expect(new Set(bind.mock.contexts).size).toBe(1);
    await renderer.unmount();
  });

  it('keeps a changing command list off screen until the bound copy has every row', async () => {
    const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
    queue.needsTiling = (texture) => (texture.image as { width: number }).width === 8;
    const shader = shaderOf(COMPILED);
    const render = (x: number, source = TEXTURE) => <Uploads>{slotOf(shader, x, source)}</Uploads>;
    const renderer = await mountTiled(render(0));
    expect(drawn(renderer)).toEqual([]);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.texture).not.toBe(TEXTURE);
    expect(pending[0]!.texture.flipY).toBe(false);
    await renderer.update(render(2));
    expect(pending).toHaveLength(1);
    const edit = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
    await renderer.update(render(3, edit));
    await finishLinks();
    expect(pending[0]!.cancelled).toBe(true);
    expect(pending).toHaveLength(2);
    await act(async () => {
      pending[0]!.finish(true);
    });
    expect(drawn(renderer)).toEqual([]);
    await act(async () => {
      pending[1]!.finish(true);
    });
    expect(drawn(renderer)).toEqual(['Object3D:']);
    await renderer.update(render(1, edit));
    expect(pending).toHaveLength(2);
    expect(drawn(renderer)).toEqual(['Object3D:']);
    await renderer.unmount();
  });

  it('keeps the last complete sheet bound through two saves and releases it after the swap', async () => {
    const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
    const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
    queue.needsTiling = (texture) => (texture.image as { width: number }).width === 8;
    const shader = shaderOf(COMPILED);
    const render = (source: THREE.DataTexture) => <Uploads>{slotOf(shader, 0, source)}</Uploads>;
    const renderer = await mountTiled(render(TEXTURE));
    await finishLinks();
    await act(async () => {
      pending[0]!.finish(true);
    });
    const binding = bind.mock.contexts.find((value) => value instanceof CanvasTextureBinding);
    if (!(binding instanceof CanvasTextureBinding)) throw Error('No canvas texture binding');
    const first = pending[0]!.texture;
    const disposed = vi.fn();
    first.addEventListener('dispose', disposed);
    expect(binding.boundTextures[0]).toBe(first);
    const next = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
    const resized = new THREE.DataTexture(new Uint8Array(8 * 3 * 4), 8, 3);
    await renderer.update(render(next));
    await renderer.update(render(resized));
    expect(pending[1]!.cancelled).toBe(true);
    expect(drawn(renderer)).toEqual(['Object3D:']);
    expect(binding.boundTextures[0]).toBe(first);
    expect(disposed).not.toHaveBeenCalled();
    await act(async () => {
      pending[2]!.finish(true);
    });
    expect(binding.boundTextures[0]).toBe(pending[2]!.texture);
    expect(disposed).toHaveBeenCalledOnce();
    await renderer.unmount();
    expect(binding.boundTextures).toHaveLength(0);
  });

  // Three's node handler, not the module: another file in the worker may have loaded the module already.
  it('draws nothing while the translator loads', async () => {
    nodesHandler.state = 'loading';
    const renderer = await renderSlot('shader_type canvas_item;\n');
    await settle();

    expect(drawn(renderer)).toEqual([]);
  });

  it("draws Godot's default canvas shader for a shader the translator refuses", async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const renderer = await renderSlot(REFUSED);
    await settle();

    expect(drawn(renderer)).toEqual(['Object3D:']);
  });

  it('draws the shader mesh for a shader the translator compiles', async () => {
    const renderer = await renderSlot(COMPILED);
    await settle();

    expect(drawn(renderer)).toEqual(['Object3D:']);
  });

  it('keeps its draw for commands of the same layout, as the next frame of an animation gives', async () => {
    const shader = shaderOf(COMPILED);
    const renderer = await ReactThreeTestRenderer.create(slotOf(shader));
    await settle();
    const first = renderer.scene.children[0]!.instance;

    await renderer.update(slotOf(shader, 3));
    await settle();

    expect(renderer.scene.children[0]!.instance).toBe(first);
  });

  it('keeps a memoised shader and draw across effect replays and frees both on a file edit', async () => {
    const warm = await renderSlot(COMPILED);
    await settle();
    await warm.unmount();
    const materials = vi.spyOn(THREE.Material.prototype, 'dispose');
    const geometries = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const shown = (code: string) => <StrictMode>{slotOf(shaderOf(code))}</StrictMode>;
    const view = await ReactThreeTestRenderer.create(shown(COMPILED));
    await settle();
    const batch = () => view.scene.children[0]!.instance.children[0] as THREE.Mesh;
    const first = batch();
    const counts = (mesh: THREE.Mesh) => [
      materials.mock.contexts.filter((material) => material === mesh.material).length,
      geometries.mock.contexts.filter((geometry) => geometry === mesh.geometry).length,
    ];
    expect(counts(first)).toEqual([0, 0]);
    await view.update(shown(COMPILED.replace('1.0', '0.5')));
    await settle();
    expect(counts(first)).toEqual([1, 1]);
    const edited = batch();
    expect(counts(edited)).toEqual([0, 0]);
    await view.unmount();
    await settle();
    expect(counts(edited)).toEqual([1, 1]);
  });

  describe('instance uniforms', () => {
    const TINTED =
      'shader_type canvas_item;\ninstance uniform float strength = 1.0;\nvoid fragment() { COLOR = vec4(strength); }\n';

    /** The word `instance_uniforms_ofs` of each slot's first record, word 27, the fourth of attrib_G. */
    function instanceUniformsWords(renderer: Awaited<ReturnType<typeof renderSlot>>): number[] {
      const words: number[] = [];
      renderer.scene.instance.traverse((object) => {
        const attribute = (object as THREE.Mesh).geometry?.getAttribute('attrib_G') as
          THREE.InterleavedBufferAttribute | undefined;
        if (attribute) words.push(attribute.getW(0));
      });
      return words;
    }

    const instanceUniformsWord = (renderer: Awaited<ReturnType<typeof renderSlot>>) =>
      instanceUniformsWords(renderer)[0] ?? Number.NaN;

    /** Renders `slot` in a canvas and runs the record writes the canvas runs before it draws. */
    async function drawnSlot(slot: ReactNode) {
      const steps = createCanvasFrameSteps();
      const renderer = await ReactThreeTestRenderer.create(
        <CanvasFrameStepsProvider steps={steps}>{slot}</CanvasFrameStepsProvider>
      );
      await settle();
      for (const write of steps.recordWriters) write();
      return renderer;
    }

    /** Hands out the test canvas's WebGL context, whose buffer the slots allocate in. */
    function ContextProbe({ into }: { into: { current: WebGL2RenderingContext | null } }) {
      into.current = useThree((state) => state.gl).getContext() as WebGL2RenderingContext;
      return null;
    }

    it("writes the item's slots of the global buffer in its record, holding the item's value", async () => {
      const context = { current: null as WebGL2RenderingContext | null };
      const renderer = await drawnSlot(
        <CanvasItemInstanceValues values={{ strength: '0.25' }}>
          <ContextProbe into={context} />
          {slotOf(shaderOf(TINTED))}
        </CanvasItemInstanceValues>
      );
      const words = globalShaderUniformsOf(context.current!).words;

      expect(new Float32Array(words.buffer, instanceUniformsWord(renderer) * 16, 1)[0]).toBe(0.25);
    });

    it("shares one canvas item's slots between its shader draws, as Godot gives an item one allocation", async () => {
      const renderer = await drawnSlot(
        <CanvasItemInstanceValues values={{ strength: '0.25' }}>
          {slotOf(shaderOf(TINTED))}
          {slotOf(shaderOf(TINTED), 3)}
        </CanvasItemInstanceValues>
      );
      const [first, second] = instanceUniformsWords(renderer);

      expect(second).toBe(first);
    });

    it('gives each draw outside a canvas item slots of its own (edge case)', async () => {
      const renderer = await drawnSlot(
        <>
          {slotOf(shaderOf(TINTED))}
          {slotOf(shaderOf(TINTED), 3)}
        </>
      );
      const [first, second] = instanceUniformsWords(renderer);

      expect(second).not.toBe(first);
    });

    it('writes no slots for a shader with no instance uniforms', async () => {
      const renderer = await drawnSlot(slotOf(shaderOf(COMPILED)));

      expect(instanceUniformsWord(renderer)).toBe(0xffffffff);
    });
  });
});
