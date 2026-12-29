/**
 * `<ItemList>` render contract: the panel, then each row's icon and label as
 * `packItemListRows` packs them. Structure, tint and render order only: the
 * golden images own the pixels.
 */
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { emptyIcon, sizedIcon } from '../../../../r3f/controls/native/testing/ownIcon';
import { decodeStyleBox } from '../../../../resources/styles/stylebox/decode';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { useControlClipPlanes } from '../../../../r3f/controls/native/controlClipping';
import { shapedTextSizeWidthPx } from '../../../../r3f/controls/native/text/textLayout';
import { ItemList } from './Component';
import { countTintSplit, splitTints } from '../../../../r3f/controls/native/testing/tintSplit';
import { ItemListIconMode, ItemListScrollHintMode } from '../../../../godot/scene/gui';
import { resolveNodeFontMetrics } from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import { shapeItemListText } from './itemText';

import type { ItemListRuntimeProperties } from './types';
import {
  bundledRunOf,
  bundledRunMeshes,
  bundledRuns,
  runPenExtentPx,
} from '../../../../r3f/controls/native/testing/bundledRunStub';

const { ICON_MODE_LEFT } = ItemListIconMode;

// A run of the bundled face is a stub mesh that carries its props, so no test decodes the font.
vi.mock('../../../../r3f/controls/native/text/BundledCanvasRun', async () => ({
  default: (await import('../../../../r3f/controls/native/testing/bundledRunStub')).BundledRunStub,
}));

const RECT: Rect2 = { x: 0, y: 0, w: 200, h: 100 };
const ICON_PATH = 'res://icon.png';
const SCOPE = {
  externalResources: [{ id: '1', type: 'Texture2D', path: ICON_PATH }],
  internalResources: [],
};

type Rendered = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

function solveNode(properties: Partial<ItemListRuntimeProperties>, rtl = false, iconSlots = {}): SolveNode {
  const node: TscnNode = controlNode('MyItemList', 'ItemList', {
    name: 'MyItemList',
    items: [],
    ...properties,
  });
  return withThemeItems({
    ...emptySolveNode(),
    path: 'MyItemList',
    node,
    resources: SCOPE,
    rtl,
    textureSlots: iconSlots,
  });
}

/** A `<StyleBoxQuad>` mesh: the only kind carrying a `color` vertex attribute. */
function findChromeMeshes(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter((m) => (m.geometry as THREE.BufferGeometry).attributes.color !== undefined);
}

/** `<ControlQuad>` (an item's icon): a `PlaneGeometry`, identified by its own `.parameters.width`. */
function findIconMeshes(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter(
      (m) => (m.geometry as unknown as { parameters?: { width?: number } }).parameters?.width !== undefined
    );
}

function fakeTexture(w: number, h: number): THREE.Texture {
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: w, height: h };
  return tex;
}

async function renderWithIconLoaded(properties: Partial<ItemListRuntimeProperties>, rtl = false) {
  const fake = createFakeResourceLoader();
  fake.textures.seed(ICON_PATH, fakeTexture(16, 16));
  return ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider externalResources={[{ id: '1', type: 'Texture2D', path: ICON_PATH }]}>
        <ItemList
          {...painterEnv()}
          solveNode={solveNode(properties, rtl, { item_0: { x: 16, y: 16 } })}
          rect={RECT}
          renderOrder={0}
        />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

/** Sums `position.x` up the parent chain: the control-relative x a mesh actually lands at. */
function absoluteX(object: THREE.Object3D): number {
  let x = 0;
  for (let node: THREE.Object3D | null = object; node; node = node.parent) x += node.position.x;
  return x;
}

/** The same, down the y axis: negated back into Godot's own downward-y. */
function absoluteY(object: THREE.Object3D): number {
  let y = 0;
  for (let node: THREE.Object3D | null = object; node; node = node.parent) y += node.position.y;
  return -y;
}

describe('<ItemList> — panel + rows', () => {
  function signedIcon(iconScale: number, atlas = true) {
    const icon = emptyIcon(
      atlas ? { region: 'Rect2(1, 1, 32, 16)', margin: 'Rect2(3, 2, 4, 6)' } : undefined,
      'NoiseTexture2D',
      atlas ? [128, 64] : [36, 22]
    );
    const node = solveNode({ items: [{ text: 'abcde', icon: icon.ref }], iconScale }, false, {
      item_0: { x: 36, y: 22 },
    });
    const n = {
      ...node,
      resources: icon.resources,
      styleBoxes: { ...node.styleBoxes, panel: decodeStyleBox('StyleBoxEmpty', {})! },
    };
    return <ItemList {...painterEnv()} solveNode={n} rect={{ ...RECT, w: 300, h: 180 }} renderOrder={0} />;
  }

  it.each([
    { scale: -1, atlas: true, left: 3, top: 28, width: 32, height: 16 },
    { scale: -0.5, atlas: true, left: 2.5, top: 21, width: 16, height: 8 },
    { scale: -1, atlas: false, left: 2, top: 24, width: 36, height: 22 },
  ])(
    'flips a signed icon about its declared box ($scale, atlas $atlas)',
    async ({ scale, atlas, left, top, width, height }) => {
      const renderer = await ReactThreeTestRenderer.create(signedIcon(scale, atlas));
      const [mesh] = findIconMeshes(renderer.scene);
      mesh!.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(mesh!);
      expect([box.min.x, -box.max.y, box.max.x, -box.min.y]).toEqual([left, top, left + width, top + height]);
      expect(mesh!.matrixWorld.elements[0]).toBe(-1);
      expect(mesh!.matrixWorld.elements[5]).toBe(-1);
      await renderer.update(signedIcon(1, atlas));
      const [positive] = findIconMeshes(renderer.scene);
      positive!.updateWorldMatrix(true, false);
      expect(positive!.matrixWorld.elements[0]).toBe(1);
      expect(positive!.matrixWorld.elements[5]).toBe(1);
      await renderer.unmount();
    }
  );

  it.each([0, -2])('draws no icon at zero area or on a culled row (scale %s)', async (scale) => {
    const renderer = await ReactThreeTestRenderer.create(signedIcon(scale));
    expect(findIconMeshes(renderer.scene)).toHaveLength(0);
    await renderer.unmount();
  });

  it.each(['direct', 'atlas', 'themed'])('samples the reported icon region (%s)', async (kind) => {
    const icon = emptyIcon(kind === 'direct' ? undefined : {});
    const themed = kind === 'themed';
    const item = themed ? { themedIcon: { name: 'file', vendoredUrl: 'unused' } } : { icon: icon.ref };
    const n = {
      ...solveNode({ items: [item], fixedIconSize: { x: 64, y: 24 } }, false, { item_0: { x: 128, y: 48 } }),
      ...(themed ? { icons: { file: icon } } : { resources: icon.resources }),
    };
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const mesh = findIconMeshes(renderer.scene)[0]!;
    const map = (mesh.material as THREE.MeshBasicMaterial).map!;
    expect(map.repeat.toArray()).toEqual([32, 12]);
    expect(map.offset.toArray()).toEqual([0, -11]);
    expect((mesh.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 64, height: 24 });
    await renderer.unmount();
  });

  it('fits an icon by its own scaled size, which decides the integer side', async () => {
    const icon = emptyIcon(undefined, 'NoiseTexture2D', [7, 7]);
    const node = solveNode(
      { items: [{ icon: icon.ref }], fixedIconSize: { x: 20, y: 20 }, iconScale: 0.7 },
      false,
      { item_0: { x: 7, y: 7 } }
    );
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={{ ...node, resources: icon.resources }}
        rect={RECT}
        renderOrder={0}
      />
    );
    const { parameters } = findIconMeshes(renderer.scene)[0]!.geometry as THREE.PlaneGeometry;
    expect(parameters).toMatchObject({ width: 13, height: 14 });
    await renderer.unmount();
  });

  it('draws exactly one panel chrome mesh', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'Sword' }] })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findChromeMeshes(renderer.scene).length).toBe(1);
  });

  it('draws one text mesh per item that has text', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'Sword' }, { text: '' }, { text: 'Shield' }] })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(bundledRunMeshes(renderer.scene).length).toBe(2);
  });

  it('draws no icon mesh at all when no item names one', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'Sword' }] })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findIconMeshes(renderer.scene).length).toBe(0);
  });

  it('draws the resolved icon texture once it loads', async () => {
    const renderer = await renderWithIconLoaded({ items: [{ text: 'Sword', icon: 'ExtResource("1")' }] });
    const meshes = findIconMeshes(renderer.scene);
    expect(meshes.length).toBe(1);
    expect((meshes[0]!.material as THREE.MeshBasicMaterial).map).not.toBeNull();
  });

  it("dims a disabled item's text below a non-disabled one's", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'Sword' }, { text: 'Cursed Blade', disabled: true }] })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const [normal, disabled] = bundledRunMeshes(renderer.scene);
    expect(bundledRunOf(disabled!)!.tint.a).toBeLessThan(bundledRunOf(normal!)!.tint.a);
  });

  it('forwards renderOrder to the panel chrome and every text mesh', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'Sword' }] })}
        rect={RECT}
        renderOrder={5}
      />
    );
    expect(findChromeMeshes(renderer.scene)[0]!.renderOrder).toBe(5);
    expect(bundledRunMeshes(renderer.scene)[0]!.renderOrder).toBe(5);
  });
});

describe('<ItemList> — a theme icon and a selected row (a dialog sets both)', () => {
  const VENDORED = { name: 'file', vendoredUrl: 'data:image/svg+xml;base64,PHN2Zy8+' };
  const render = (items: NonNullable<ItemListRuntimeProperties['items']>) =>
    ReactThreeTestRenderer.create(
      <ItemList {...painterEnv()} solveNode={solveNode({ items })} rect={RECT} renderOrder={0} />
    );

  it('draws the icon a row names by theme icon, with no item_N/icon', async () => {
    const renderer = await render([{ text: 'a.png', themedIcon: VENDORED }]);
    expect(findIconMeshes(renderer.scene).length).toBe(1);
  });

  it('draws a selected row on a background of its own, behind its label', async () => {
    const plain = await render([{ text: 'a.png' }]);
    const selected = await render([{ text: 'a.png', isSelected: true }]);
    expect(findChromeMeshes(selected.scene).length).toBe(findChromeMeshes(plain.scene).length + 1);
  });

  it('draws the label of a selected row in font_selected_color, white by default', async () => {
    const renderer = await render([{ text: 'a.png', isSelected: true }, { text: 'b.png' }]);
    const [selected, plain] = bundledRuns(renderer.scene);
    expect(selected!.tint).toMatchObject({ r: 1, g: 1, b: 1 });
    expect(plain!.tint).not.toMatchObject({ r: 1, g: 1, b: 1 });
  });

  it('draws the cursor box over the current row of a multi-select list', async () => {
    const items = [{ text: 'a.png', isSelected: true, isCurrent: true }];
    const single = await ReactThreeTestRenderer.create(
      <ItemList {...painterEnv()} solveNode={solveNode({ items })} rect={RECT} renderOrder={0} />
    );
    const multi = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items, selectMode: 1 })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findChromeMeshes(multi.scene).length).toBe(findChromeMeshes(single.scene).length + 1);
  });

  it('draws no cursor box over a row that is not current', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'a.png' }], selectMode: 1 })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findChromeMeshes(renderer.scene).length).toBe(1);
  });

  it('draws the icon of a row in its modulate colour', async () => {
    const renderer = await render([
      { text: 'a', themedIcon: VENDORED, iconModulate: { r: 1, g: 0, b: 0, a: 1 } },
    ]);
    const mesh = findIconMeshes(renderer.scene)[0]!;
    expect((mesh.material as THREE.MeshBasicMaterial).color.g).toBe(0);
  });
});

describe('<ItemList> — row packing', () => {
  it('places a second column item to the right of the first, under max_columns=2', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({
          items: [{ text: 'A' }, { text: 'B' }],
          maxColumns: 2,
          sameColumnWidth: true,
          fixedColumnWidth: 40,
        })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const textMeshes = bundledRunMeshes(renderer.scene);
    expect(textMeshes.length).toBe(2);
    // mesh -> its own text-offset group -> the row's own outer group.
    const rowX = (mesh: THREE.Mesh) => (mesh.parent!.parent as THREE.Object3D).position.x;
    const xs = textMeshes.map(rowX).sort((a, b) => a - b);
    expect(xs[1]).toBeGreaterThan(xs[0]!);
  });

  it('wraps to a new row once max_columns=1 (single column)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'A' }, { text: 'B' }], maxColumns: 1 })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(bundledRunMeshes(renderer.scene).length).toBe(2);
  });
});

describe('<ItemList> — RTL', () => {
  // rect.w 200, panel margin 4, h_separation/icon_margin 4, a 16x16 icon and
  // fixed_column_width 100 (so rect_cache.size.width is 100 + h_separation).
  const RTL_ITEMS: Partial<ItemListRuntimeProperties> = {
    items: [{ text: 'Sword', icon: 'ExtResource("1")' }],
    fixedColumnWidth: 100,
  };

  // item_list.cpp:1582-1584: the icon draws at 4 + h_separation/2 = 6 under
  // LTR, mirrored to `200 - 6 - 16` under RTL.
  it('mirrors the row icon inside the control own width', async () => {
    const ltr = await renderWithIconLoaded(RTL_ITEMS);
    const rtl = await renderWithIconLoaded(RTL_ITEMS, true);
    // `<ControlQuad>`'s own mesh is centred on its quad, so 16/2 sits on top.
    expect(absoluteX(findIconMeshes(ltr.scene)[0]!)).toBeCloseTo(6 + 8, 5);
    expect(absoluteX(findIconMeshes(rtl.scene)[0]!)).toBeCloseTo(178 + 8, 5);
  });

  // item_list.cpp:1664-1668: the LTR pen is 4 + (16 + 4) + 2 = 26; the RTL
  // pen is `200 - 104 + 16 - 26 + 4` = 90, and the line is then right-aligned
  // inside its own `104 - 22` wide box by the ceiled line width (text_paragraph.cpp:886,916-921).
  it('moves the row label to Godot own RTL pen, right-aligned in its box', async () => {
    const node = solveNode(RTL_ITEMS, false, { item_0: { x: 16, y: 16 } });
    const shaped = shapeItemListText({
      text: 'Sword',
      fontSizePx: nativeTheme(1).fontSize,
      fontMetrics: resolveNodeFontMetrics(node, 'font'),
      iconMode: ICON_MODE_LEFT,
      locale: '',
      maxTextLines: 1,
      widthPx: 100,
    })!;
    const ltr = await renderWithIconLoaded(RTL_ITEMS);
    const rtl = await renderWithIconLoaded(RTL_ITEMS, true);
    expect(absoluteX(bundledRunMeshes(ltr.scene)[0]!)).toBeCloseTo(26, 5);
    expect(absoluteX(bundledRunMeshes(rtl.scene)[0]!)).toBeCloseTo(
      90 + (82 - shapedTextSizeWidthPx(shaped.widthPx)),
      5
    );
  });
});

describe('<ItemList> — row-relative vertical placement', () => {
  // item_list.cpp:1556 centres the icon against the row's own height. An
  // icon-only row is `16 + v_separation` tall, so the icon sits 2px down from
  // the row top and 4 + 0 + 2 from the list's own top.
  it('centres a row icon against the row height, not its y position', async () => {
    const renderer = await renderWithIconLoaded({
      items: [{ icon: 'ExtResource("1")' }],
      fixedIconSize: { x: 16, y: 16 },
    });
    expect(absoluteY(findIconMeshes(renderer.scene)[0]!)).toBeCloseTo(6 + 8, 5);
  });

  // item_list.cpp:1649 centres the label against the same height. A text-only
  // row is `text height + v_separation` tall, so the pen sits exactly
  // `v_separation / 2` down whatever the font measures.
  it('centres a row label against the row height, not its y position', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        solveNode={solveNode({ items: [{ text: 'Sword' }] })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(absoluteY(bundledRunMeshes(renderer.scene)[0]!.parent!)).toBeCloseTo(4 + 2, 5);
  });
});

function renderList(properties: Partial<ItemListRuntimeProperties>, rect: Rect2, children?: React.ReactNode) {
  return ReactThreeTestRenderer.create(
    <ItemList {...painterEnv()} solveNode={solveNode(properties)} rect={rect} renderOrder={0}>
      {children}
    </ItemList>
  );
}

/**
 * The draw pass sets each label's width again (`item_list.cpp:1625-1661`), so a label wraps and
 * trims at the width its row has, not at the width the minimum-size pass gave it.
 */
describe('<ItemList> — labels fit their draw width', () => {
  // A 64 px list holds a 56 px panel content width, so a TOP row's box is `56 - 2` px wide (`:1629-1632`).
  it('re-wraps a TOP label at the row width, ending the last visible line in an ellipsis', async () => {
    const renderer = await renderList(
      { items: [{ text: 'Long word another' }], iconMode: ItemListIconMode.ICON_MODE_TOP, maxTextLines: 2 },
      { x: 0, y: 0, w: 64, h: 100 }
    );
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(2);
  });

  it('shows at most max_text_lines lines of a label wrapped at fixed_column_width', async () => {
    const renderer = await renderList(
      {
        items: [{ text: 'Supercalifragilistic' }],
        iconMode: ItemListIconMode.ICON_MODE_TOP,
        maxTextLines: 2,
        fixedColumnWidth: 56,
      },
      RECT
    );
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(2);
  });

  // 80 px list, 72 px content: the label box is `177 - 2 - (177 - 72)` = 70 px (`:1657-1661`).
  it('trims a LEFT label at the row width', async () => {
    const renderer = await renderList(
      { items: [{ text: 'A very long item name' }], iconMode: ICON_MODE_LEFT },
      { x: 0, y: 0, w: 80, h: 100 }
    );
    expect(runPenExtentPx(bundledRuns(renderer.scene)[0]!)).toBeLessThanOrEqual(71);
  });

  // `:1676-1688`: a fixed-width column draws no label once its icon and separation fill it.
  it('draws no LEFT label in a fixed_column_width the icon fills', async () => {
    const renderer = await renderWithIconLoaded({
      items: [{ text: 'Sword', icon: 'ExtResource("1")' }],
      fixedColumnWidth: 10,
    });
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(0);
  });
});

/** `ItemList`'s constructor calls `set_clip_contents(true)` (`item_list.cpp:2482`). */
describe('<ItemList> — clip_contents', () => {
  it('clips every label to the list rect', async () => {
    const renderer = await renderList({ items: [{ text: 'Sword' }] }, RECT);
    for (const run of bundledRuns(renderer.scene)) expect(run.clippingPlanes).toHaveLength(4);
  });

  it('clips its own panel box, which feathers half a pixel past the list rect', async () => {
    const renderer = await renderList({ items: [] }, RECT);
    const panel = renderer.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh;
    expect((panel.material as THREE.Material).clippingPlanes).toHaveLength(4);
  });

  it('clips every icon to the list rect', async () => {
    const renderer = await renderWithIconLoaded({ items: [{ text: 'Sword', icon: 'ExtResource("1")' }] });
    expect((findIconMeshes(renderer.scene)[0]!.material as THREE.Material).clippingPlanes).toHaveLength(4);
  });

  it('clips its children to the list rect', async () => {
    let planes: readonly THREE.Plane[] = [];
    await renderList({ items: [] }, RECT, <ClipProbe onPlanes={(captured) => (planes = captured)} />);
    expect(planes).toHaveLength(4);
  });

  it('draws unclipped under an authored clip_contents = false', async () => {
    let planes: readonly THREE.Plane[] = [];
    const renderer = await renderList(
      { items: [{ text: 'Sword' }], clipContents: false },
      RECT,
      <ClipProbe onPlanes={(captured) => (planes = captured)} />
    );
    expect(planes).toHaveLength(0);
    expect(bundledRuns(renderer.scene)[0]!.clippingPlanes ?? []).toHaveLength(0);
  });
});

function ClipProbe({ onPlanes }: { onPlanes: (planes: readonly THREE.Plane[]) => void }) {
  onPlanes(useControlClipPlanes());
  return null;
}

describe('<ItemList> — scrollbars', () => {
  const sixRows = Array.from({ length: 6 }, () => ({ text: 'Sword' }));
  const twoRows = sixRows.slice(0, 2);

  /** A track and a grabber per visible bar, over the panel's own chrome mesh. */
  const chromeMeshCount = async (properties: Partial<ItemListRuntimeProperties>) =>
    findChromeMeshes((await renderList(properties, RECT)).scene).length;

  /** A guide line is the only mesh with no height. */
  const guideLineWidths = async (properties: Partial<ItemListRuntimeProperties>) => {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList {...painterEnv()} solveNode={solveNode(properties)} rect={RECT} renderOrder={0} />
    );
    return renderer.scene
      .findAllByType('Mesh')
      .map(({ instance }) =>
        new THREE.Box3().setFromObject(instance as THREE.Mesh).getSize(new THREE.Vector3())
      )
      .filter((size) => size.y === 0 && size.x > 0)
      .map((size) => size.x);
  };

  it('draws the vertical bar for rows past the list height', async () => {
    expect(await chromeMeshCount({ items: sixRows })).toBe(3);
  });

  it('draws no bar while the rows fit', async () => {
    expect(await chromeMeshCount({ items: twoRows })).toBe(1);
  });

  it('draws the horizontal bar only without wraparound_items and with wider rows', async () => {
    const wide = { items: twoRows, maxColumns: 0, fixedColumnWidth: 120 };
    expect(await chromeMeshCount({ ...wide, wraparoundItems: false })).toBe(3);
    expect(await chromeMeshCount({ ...wide, wraparoundItems: true })).toBe(1);
  });

  it('draws only the rows that reach into the list, even with clip_contents = false (item_list.cpp:1493-1500)', async () => {
    const renderer = await renderList({ items: sixRows, clipContents: false }, RECT);
    // 100 px less the panel's 8 px holds four 23 px rows and the top of a fifth.
    const drawn = bundledRunMeshes(renderer.scene).length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(sixRows.length);
  });

  it('ends the guide lines before a visible vertical bar', async () => {
    const withoutBar = await guideLineWidths({ items: twoRows });
    const withBar = await guideLineWidths({ items: sixRows });
    expect(withoutBar.length).toBeGreaterThan(0);
    expect(withBar[0]).toBe(withoutBar[0]! - 8);
  });
});

/** `item_list.cpp:1708-1721` */
describe('<ItemList> — scroll hint', () => {
  const HINTED = {
    items: Array.from({ length: 12 }, () => ({ text: 'Sword' })),
    scrollHintMode: ItemListScrollHintMode.SCROLL_HINT_MODE_BOTH,
  };

  const hintMap = (hint: THREE.Mesh) => (hint.material as THREE.MeshBasicMaterial).map;

  /** The hint is the only mesh with a texture in a list without icons. */
  async function hintMesh(n: SolveNode): Promise<THREE.Mesh> {
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        tint={painterTint({ r: 0.5, g: 1, b: 1, a: 0.5 })}
        solveNode={n}
        rect={RECT}
        renderOrder={0}
      />
    );
    const hints = findIconMeshes(renderer.scene).filter(hintMap);
    expect(hints).toHaveLength(1);
    return hints[0]!;
  }

  async function hintMaterial(colors: SolveNode['colors']): Promise<THREE.MeshBasicMaterial> {
    const n = solveNode(HINTED);
    const hint = await hintMesh({ ...n, colors: { ...n.colors, ...colors } });
    return hint.material as THREE.MeshBasicMaterial;
  }

  function withThemedHint(properties: Partial<ItemListRuntimeProperties>): SolveNode {
    return {
      ...solveNode(properties, false, { scroll_hint: { x: 25, y: 40 } }),
      icons: { scroll_hint: sizedIcon([25, 40]) },
    };
  }

  it('draws scroll_hint of the theme upside down at its own height (item_list.cpp:1713,1718)', async () => {
    const hint = await hintMesh(withThemedHint(HINTED));
    hint.updateWorldMatrix(true, false);
    const top = new THREE.Vector3(0, 0.5, 0).applyMatrix4(hint.matrixWorld);
    expect(hint.geometry).toMatchObject({ parameters: { width: 200, height: 40 } });
    expect(new THREE.Vector3().setFromMatrixScale(hint.matrixWorld).y).toBe(1);
    expect(hint.matrixWorld.determinant()).toBe(-1);
    expect(top.y).toBe(-80.5);
    expect(hintMap(hint)!.repeat.toArray()).toEqual([1, 1]);
  });

  it('repeats scroll_hint over the list under tile_scroll_hint (item_list.cpp:1718)', async () => {
    const hint = await hintMesh(withThemedHint({ ...HINTED, tileScrollHint: true }));
    expect(hintMap(hint)!.repeat.toArray()).toEqual([8, 1]);
  });

  it('is black by default (default_theme.cpp:960)', async () => {
    expect((await hintMaterial({})).color.getHex()).toBe(0x000000);
  });

  it('takes scroll_hint_color times the own tint, multiplied in sRGB', async () => {
    const material = await hintMaterial({ scroll_hint_color: { r: 1, g: 0.5, b: 0, a: 0.5 } });
    expect(material.color).toEqual(new THREE.Color().setRGB(0.5, 0.5, 0, THREE.SRGBColorSpace));
    expect(material.opacity).toBe(0.25);
  });
});

describe('<ItemList> — self_modulate', () => {
  it('tints the panel and the rows with tint and both scroll bars with childTint', async () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ text: `Item ${i}` }));
    const renderer = await ReactThreeTestRenderer.create(
      <ItemList
        {...painterEnv()}
        {...splitTints}
        solveNode={solveNode({ items })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const split = countTintSplit(renderer.scene);
    expect(split.own).toBeGreaterThan(0);
    // The vertical bar's track and grabber.
    expect(split.child).toBe(2);
  });
});
