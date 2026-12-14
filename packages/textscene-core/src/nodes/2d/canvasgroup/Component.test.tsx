import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { offscreenRendererState } from '../../viewport/subviewport/offscreenRenderer.testkit';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { CanvasGroup } from './Component';
import { parseCanvasGroup } from './parser';
import { useEnclosingCanvasState } from '../../../r3f/canvasItemPass/inheritedCanvasState';
import { PaintRun } from '../../../r3f/testing/PaintRun';
import { canvasRenderOrder, layerRankOf, layerRanks } from '../../../r3f/canvasPaintOrder';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import {
  CanvasLighting2DContext,
  INERT_CANVAS_LIGHTING,
  type CanvasLighting2D,
} from '../../../r3f/lighting2d/lightPassContext';
import type { CanvasClip } from '../../../r3f/lighting2d/lightPassHost';
import { drawCanvasGroups } from '../../../r3f/canvasGroup/canvasGroupPass';
import { canvasGroupRectTag } from '../../../r3f/canvasGroup/keyedScene';
import { mountedSlots, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import type { CanvasShaderCommand } from '../../../r3f/canvasShader/canvasCommands';
import type { Rgba } from '../../../godot/math/math';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

/** The commands the pass placed, in order. */
const placedRects = vi.hoisted(() => [] as CanvasShaderCommand[]);

vi.mock('../../../r3f/canvasGroup/groupRectCommand', async (importActual) => {
  const actual = await importActual<typeof import('../../../r3f/canvasGroup/groupRectCommand')>();
  return {
    ...actual,
    fitGroupRectInto: (...args: Parameters<typeof actual.fitGroupRectInto>) => {
      const commands = actual.fitGroupRectInto(...args);
      placedRects.push(commands[0]);
      return commands;
    },
  };
});

beforeEach(() => {
  placedRects.length = 0;
});

const WORLD_RANK = layerRankOf(layerRanks([]), 0);
const RUN = { base: 10, size: 4 };
/** A key inside the group's run, where a child item draws. */
const CHILD_KEY = canvasRenderOrder({ layerRank: WORLD_RANK, zFinal: 0, sequence: RUN.base + 1 });
/** A key outside it, where a child at another `z_final` draws. */
const ESCAPED_KEY = canvasRenderOrder({ layerRank: WORLD_RANK, zFinal: 1, sequence: RUN.base + 1 });

/** The root canvas, 1152x648 at the origin. */
const ROOT_CLIP: CanvasClip = { rect: { x: 0, y: -648, w: 1152, h: 648 }, scale: { x: 1, y: 1 } };
const LIGHTING: CanvasLighting2D = {
  ...INERT_CANVAS_LIGHTING,
  registerPassStep: (step) => {
    step(new THREE.OrthographicCamera(), ROOT_CLIP);
    return () => {};
  },
};

function groupNode(props: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name: 'Group',
    type: 'CanvasGroup',
    children: [],
    properties: parseCanvasGroup({ type: 'node', attributes: { type: 'CanvasGroup', name: 'Group' } }, props),
  };
}

/** A 100x100 square at Godot (x, 0)-(x + 100, 100) under a wrapper at `key`, as a child item draws. */
function ChildSquare({ keyed = CHILD_KEY, x = 0 }: { keyed?: number; x?: number }) {
  return (
    <group renderOrder={keyed}>
      <mesh position={[x + 50, -50, 0]} geometry={new THREE.PlaneGeometry(100, 100)} />
    </group>
  );
}

/** Parks the modulate the children inherit on a mesh's `userData`. */
function ModulateReader() {
  return <object3D name="modulate-reader" userData={{ modulate: useEnclosingCanvasState().modulate }} />;
}

const MATERIAL: TscnInternalResource = { id: 'Add', type: 'CanvasItemMaterial', data: { blend_mode: '1' } };

interface Canvas {
  lighting?: CanvasLighting2D;
  /** The camera the frame draws through, the default ortho one framing (-1, -1)-(1, 1). */
  camera?: THREE.OrthographicCamera;
}

async function renderGroup(
  props: Record<string, string> = {},
  child: ReactNode = <ChildSquare />,
  { lighting = LIGHTING, camera = new THREE.OrthographicCamera() }: Canvas = {}
) {
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={[MATERIAL]} externalResources={[]}>
      <CanvasLighting2DContext.Provider value={lighting}>
        <PaintRun value={RUN}>
          <CanvasGroup node={groupNode(props)}>
            {child}
            <ModulateReader />
          </CanvasGroup>
        </PaintRun>
      </CanvasLighting2DContext.Provider>
    </SceneResourcesProvider>
  );
  await settleSlots();
  const scene = renderer.scene.instance as THREE.Object3D;
  const gl = {
    ...offscreenRendererState(),
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    clear: () => {},
    render: () => {},
  } as unknown as THREE.WebGLRenderer;
  drawCanvasGroups(gl, scene, camera, { width: 64, height: 64, texture: new THREE.Texture() }, () => {});
  return { renderer, scene };
}

/** Whether `object` carries the tag of a group's rect mesh. */
function isCanvasGroupRect(object: THREE.Object3D): boolean {
  return Object.entries(canvasGroupRectTag()).every(([key, value]) => object.userData[key] === value);
}

/** The group's two rect sides: the composite, which reads the group buffer, and the plain one. */
function rects(scene: THREE.Object3D) {
  const sides: THREE.Object3D[] = [];
  scene.traverse((object) => {
    if (isCanvasGroupRect(object)) sides.push(object);
  });
  const [composite, plain] = sides;
  return { composite: composite!, plain: plain! };
}

/** The rect the pass placed last, in the group's pixels. */
function placedRect() {
  const command = placedRects.at(-1)!;
  if (command.kind !== 'rect') throw new Error(`expected a rect command, got ${command.kind}`);
  return command.region.rect;
}

function inherited(renderer: Awaited<ReturnType<typeof renderGroup>>['renderer']): Rgba {
  return renderer.scene.findByProps({ name: 'modulate-reader' }).instance.userData.modulate as Rgba;
}

describe('<CanvasGroup>', () => {
  it('composites over the children grown by fit_margin', async () => {
    const { scene } = await renderGroup();
    const { composite, plain } = rects(scene);

    expect(composite.visible).toBe(true);
    expect(plain.visible).toBe(false);
    expect(placedRect()).toEqual({ x: -10, y: -10, w: 120, h: 120 });
  });

  it('fits the rect in the clip of the frame camera where no light pass frames the canvas', async () => {
    // The default camera frames 2 units over the 64-pixel frame, so the 10-pixel margin is 10/32.
    const { scene } = await renderGroup({}, <ChildSquare />, { lighting: INERT_CANVAS_LIGHTING });
    const { composite } = rects(scene);

    expect(composite.visible).toBe(true);
    expect(placedRect()).toEqual({ x: -0.3125, y: -0.3125, w: 100.625, h: 100.625 });
  });

  it("composites a child past Godot's viewport that the panned stage shows, as it draws outside a group", async () => {
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100);
    camera.position.set(3050, -50, 0);
    const { scene } = await renderGroup({}, <ChildSquare x={3000} />, { camera });
    const { composite } = rects(scene);

    expect(composite.visible).toBe(true);
    expect(placedRect()).toEqual({ x: 2990, y: -10, w: 120, h: 120 });
  });

  it('fits the rect to the children alone at fit_margin 0', async () => {
    await renderGroup({ fit_margin: '0' });

    expect(placedRect()).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });

  it('draws nothing with no child at its z_final, as a child at another z escapes the group', async () => {
    const { scene } = await renderGroup({}, <ChildSquare keyed={ESCAPED_KEY} />);
    const { composite, plain } = rects(scene);

    expect([composite.visible, plain.visible]).toEqual([false, false]);
  });

  it('colours the rect by modulate and self_modulate, and passes modulate alone to the children', async () => {
    const { renderer } = await renderGroup({
      modulate: 'Color(1, 1, 1, 0.5)',
      self_modulate: 'Color(1, 0.5, 1, 0.5)',
    });

    expect(mountedSlots()[0]!.finalModulate).toEqual({ r: 1, g: 0.5, b: 1, a: 0.25 });
    expect(inherited(renderer).a).toBe(0.5);
  });

  it('keeps self_modulate off the children', async () => {
    const { renderer } = await renderGroup({ self_modulate: 'Color(1, 1, 1, 0.5)' });

    expect(inherited(renderer).a).toBe(1);
  });

  it('draws a plain rect of the group colour, not the composite, with a CanvasItemMaterial in force', async () => {
    const { scene } = await renderGroup({
      material: 'SubResource("Add")',
      self_modulate: 'Color(1, 1, 1, 0.5)',
    });
    const { composite, plain } = rects(scene);

    expect([composite.visible, plain.visible]).toEqual([false, true]);
  });

  it('draws as a plain Node2D when y-sorted, as Godot groups nothing then', async () => {
    const { scene } = await renderGroup({ y_sort_enabled: 'true' });
    const meshes: THREE.Object3D[] = [];
    scene.traverse((object) => isCanvasGroupRect(object) && meshes.push(object));

    expect(meshes).toEqual([]);
  });
});
