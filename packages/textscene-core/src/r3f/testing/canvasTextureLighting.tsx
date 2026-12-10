/**
 * A lit canvas whose items draw a CanvasTexture of flat grey maps. A test reads which light list
 * each item registers for: `apart` for a normal-mapped item, `plain` for one without a normal map.
 */
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import {
  CanvasLighting2DContext,
  INERT_CANVAS_LIGHTING,
  type CanvasLighting2D,
} from '../lighting2d/lightPassContext';
import type { ItemPlacement, LitItemRead } from '../lighting2d/itemLightList';
import type { TscnInternalResource, TscnNode } from '../../parser/types';
import { subResource } from '../../testing/subResource';
import { createSceneGraphFromTscnScene } from '../../core/SceneGraph.testkit';
import { renderDispatched2D } from './DispatchedScene';
import { CanvasItemTextureFilter } from '../../godot/scene/canvasItem';
import { mountedSlots, settleSlots, type RecordedSlot } from '../canvasShader/slotProps.testkit';
import '../nodes/index';

/** `SubResource("CanvasTexture_1")`, the CanvasTexture `canvasTexture` builds. */
export const CANVAS_TEXTURE_REF = 'SubResource("CanvasTexture_1")';

/** The flat grey 8x8 GradientTexture2D every map of the CanvasTexture names. */
export const FLAT_GREY_REF = 'SubResource("GradientTexture2D_grey")';

const FLAT_GREY: readonly TscnInternalResource[] = [
  subResource('Gradient', 'Gradient_grey', { colors: 'PackedColorArray(0.5, 0.5, 0.5, 1)' }),
  subResource('GradientTexture2D', 'GradientTexture2D_grey', {
    gradient: 'SubResource("Gradient_grey")',
    width: '8',
    height: '8',
  }),
];

/** A CanvasTexture whose diffuse is the flat grey texture, with `data` laid over it. */
export function canvasTexture(data: Record<string, string>): TscnInternalResource {
  return subResource('CanvasTexture', 'CanvasTexture_1', { diffuse_texture: FLAT_GREY_REF, ...data });
}

/**
 * Renders `item` on a lit canvas with the flat grey texture and `resources` in the scene. The
 * canvas spies on the reads the item declares, and `lists` gives the light list of every placement.
 * `update` swaps the item.
 */
export async function renderOnLitCanvas(
  item: ReactElement,
  resources: readonly TscnInternalResource[],
  lists: CanvasLighting2D['lists'] = INERT_CANVAS_LIGHTING.lists
) {
  const registerItem = vi.fn((_placement: ItemPlacement, _read: LitItemRead) => () => {});
  const lighting: CanvasLighting2D = { ...INERT_CANVAS_LIGHTING, lists, registerItem };
  const loader = createFakeResourceLoader().loader;
  const onLitCanvas = (drawn: ReactElement) => (
    <ResourceLoaderProvider loader={loader}>
      <SceneResourcesProvider internalResources={[...FLAT_GREY, ...resources]} externalResources={[]}>
        <CanvasLighting2DContext.Provider value={lighting}>{drawn}</CanvasLighting2DContext.Provider>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(onLitCanvas(item));
  /** Renders `next` in place of the item, on the same canvas. */
  const update = (next: ReactElement) => renderer.update(onLitCanvas(next));
  return { renderer, update, registerItem };
}

/** `renderOnLitCanvas` for a node mounted through the dispatcher, as a scene root with `resources`. */
export async function renderLitScene(node: TscnNode, resources: readonly TscnInternalResource[]) {
  const registerItem = vi.fn((_placement: ItemPlacement, _read: LitItemRead) => () => {});
  const lighting: CanvasLighting2D = { ...INERT_CANVAS_LIGHTING, registerItem };
  const sceneGraph = createSceneGraphFromTscnScene({
    nodes: [node],
    internalResources: [...FLAT_GREY, ...resources],
  });
  const renderer = await renderDispatched2D(sceneGraph, createFakeResourceLoader().loader, lighting);
  return { renderer, registerItem };
}

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** Whether the CanvasTexture of each slot names a normal map. */
const hasNormalMap = (slots: readonly RecordedSlot[]) =>
  slots.map(({ canvasTexture: drawn }) => Boolean(drawn?.slot.normalTexture));

/** What every item that draws a CanvasTexture does: the normal map it names or not, and its own filter. */
export function describeCanvasTextureItem(
  title: string,
  render: (wrapper: TscnInternalResource) => Promise<{ renderer: Renderer }>
): void {
  describe(`${title} with a CanvasTexture`, () => {
    const mounted: Renderer[] = [];
    // A slot that mounts late must not record into the next test.
    afterEach(async () => {
      await Promise.all(mounted.splice(0).map((renderer) => renderer.unmount()));
    });

    /** Renders the wrapper and waits for the item to mount its slot. */
    async function slotsAfterRender(wrapper: TscnInternalResource) {
      mounted.push((await render(wrapper)).renderer);
      await settleSlots();
      await vi.waitFor(() => expect(mountedSlots()).not.toHaveLength(0));
      return mountedSlots();
    }

    it('hands the slot a CanvasTexture that names a normal map', async () => {
      const slots = await slotsAfterRender(canvasTexture({ normal_texture: FLAT_GREY_REF }));
      expect(hasNormalMap(slots)).toContain(true);
    });

    it('hands the slot a CanvasTexture that names no normal map', async () => {
      const slots = await slotsAfterRender(canvasTexture({}));
      expect(hasNormalMap(slots)).toEqual([false]);
    });

    it("samples with the CanvasTexture's own filter", async () => {
      const slots = await slotsAfterRender(canvasTexture({ texture_filter: '1' }));
      expect(slots.map(({ sampler }) => sampler.filter)).toEqual([CanvasItemTextureFilter.NEAREST]);
    });
  });
}

/**
 * The wiring check of a drawer that renders `CanvasMeshBody`, whose own test holds the rest of
 * `describeCanvasTextureItem`: the drawer hands the body the CanvasTexture its `texture` names, so
 * a normal map in it makes the item normal-mapped.
 */
export function itHandsTheBodyItsCanvasTexture(
  render: (wrapper: TscnInternalResource) => Promise<{ registerItem: ReturnType<typeof vi.fn> }>
): void {
  it('hands the canvas mesh body the CanvasTexture its texture names', async () => {
    const { registerItem } = await render(canvasTexture({ normal_texture: FLAT_GREY_REF }));
    await vi.waitFor(() => expect(registerItem).toHaveBeenLastCalledWith(expect.anything(), 'apart'));
  });
}
