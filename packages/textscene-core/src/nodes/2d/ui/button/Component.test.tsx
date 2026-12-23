/**
 * `<Button>` render contract: StyleBox chrome, text and an optional icon. Structure,
 * tint and render order only. Pixels belong to the golden images and `pnpm ref:godot`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import { HorizontalAlignment } from '../../../../godot/math/alignment';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { StyleBoxFlatData } from '../../../../r3f/controls/native/styleBoxFlat';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { ControlCanvasWalker } from '../../../../r3f/controls/native/ControlCanvasWalker';
import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import type { ButtonProperties } from './types';
import { Button } from './Component';
import { texture2DPlaceholder } from '../../../../resources/textures/texture2DPlaceholder';
import { subResource } from '../../../../testing/subResource';
import * as atlasBuild from '../../../../resources/textures/atlastexture/build';
import { loadWorkerJobs } from '../../../../workers/loadWorkerJobs';
import { buttonMinimumSize } from './nativeSolver';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { TEST_SCENE_FONT_METRICS } from '../../../../r3f/controls/native/testing/sceneFontMetrics';
import * as sceneFontLoader from '../../../../r3f/controls/native/text/sceneFontLoader';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import {
  findIconMeshes,
  findTextMesh,
  gradientIcon,
  iconUploads,
  OWN_ICON_REF,
  OWN_ICON_SCOPE,
  renderUnloaded,
  renderWithOwnIcon,
  worldPosition,
} from '../../../../r3f/controls/native/testing/ownIcon';
import {
  bundledRunOf,
  bundledRunMeshes,
  bundledRuns,
  inkedGlyphCount,
  inkedGlyphCounts,
} from '../../../../r3f/controls/native/testing/bundledRunStub';
import { findCanvasTextMesh } from '../../../../r3f/controls/native/testing/canvasTextMesh';

// A run of the bundled face is a stub mesh that carries its props, so no test decodes the font.
vi.mock('../../../../r3f/controls/native/text/BundledCanvasRun', async () => ({
  default: (await import('../../../../r3f/controls/native/testing/bundledRunStub')).BundledRunStub,
}));

const ZERO_SIDES = { left: 0, top: 0, right: 0, bottom: 0 };
const ZERO_CORNERS = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };
const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
const THEME = nativeTheme(1);
const RECT: Rect2 = { x: 0, y: 0, w: 120, h: 32 };

type Rendered = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** How many glyphs of the first run of the bundled face draw ink. */
const inkedCount = (r: Rendered) => inkedGlyphCount(bundledRuns(r.scene)[0]!);

function styleBox(overrides: Partial<StyleBoxFlatData> = {}): StyleBoxFlatData {
  return {
    bgColor: { r: 0.2, g: 0.3, b: 0.4, a: 1 },
    borderColor: { r: 0, g: 0, b: 0, a: 1 },
    borderWidth: { ...ZERO_SIDES },
    cornerRadius: { ...ZERO_CORNERS },
    expandMargin: { ...ZERO_SIDES },
    contentMargin: { left: 4, top: 4, right: 4, bottom: 4 },
    drawCenter: true,
    borderBlend: false,
    antiAliased: true,
    aaSize: 1,
    cornerDetail: 8,
    skew: { x: 0, y: 0 },
    shadowColor: { r: 0, g: 0, b: 0, a: 0.6 },
    shadowSize: 0,
    shadowOffset: { x: 0, y: 0 },
    ...overrides,
  };
}

function solveNode(
  properties: Partial<ButtonProperties> = {},
  styleBoxes: Record<string, StyleBoxFlatData> = {}
): SolveNode {
  const node: TscnNode = controlNode('MyButton', 'Button', { name: 'MyButton', ...properties });
  return withThemeItems({
    ...emptySolveNode(),
    path: 'MyButton',
    node,
    styleBoxes,
    resources: OWN_ICON_SCOPE,
  });
}

/** Every `<StyleBoxQuad>` mesh carries a `color` vertex attribute, and `<TextRun>` and `<ControlQuad>` do not. */
function findChromeMesh(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .find((m) => (m.geometry as THREE.BufferGeometry).attributes.color !== undefined);
}

describe('<Button> (isolated painter contract)', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('draws the resolved theme_override_styles/normal chrome, not the default fill, when one is present', async () => {
    const override = styleBox({ bgColor: { r: 0.9, g: 0.1, b: 0.1, a: 1 } });
    const renderer = await ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({}, { normal: override })} rect={RECT} renderOrder={5} />
    );
    const mesh = findChromeMesh(renderer.scene)!;
    const color = (mesh.geometry as THREE.BufferGeometry).attributes.color as THREE.BufferAttribute;
    // Raw sRGB: the StyleBox vertex attribute is decoded per fragment (`StyleBoxQuad.tsx`).
    expect(color.getX(0)).toBeCloseTo(0.9, 4);
  });

  it('falls back to the default-theme button.normal StyleBox when no override resolves', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({}, {})} rect={RECT} renderOrder={0} />
    );
    const mesh = findChromeMesh(renderer.scene)!;
    const color = (mesh.geometry as THREE.BufferGeometry).attributes.color as THREE.BufferAttribute;
    // style_normal_color = Color(0.1, 0.1, 0.1, 0.6), raw sRGB.
    expect(color.getX(0)).toBeCloseTo(0.1, 5);
    expect(color.getW(0)).toBeCloseTo(0.6, 5);
  });

  it('switches to the default-theme button.disabled StyleBox once disabled=true', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({ disabled: true }, {})} rect={RECT} renderOrder={0} />
    );
    const mesh = findChromeMesh(renderer.scene)!;
    const color = (mesh.geometry as THREE.BufferGeometry).attributes.color as THREE.BufferAttribute;
    // style_disabled_color = Color(0.1, 0.1, 0.1, 0.3).
    expect(color.getW(0)).toBeCloseTo(0.3, 5);
  });

  it('flat=true draws NO chrome mesh at all, but still draws the text', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        solveNode={solveNode({ flat: true, text: 'Hi' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findChromeMesh(renderer.scene)).toBeUndefined();
    expect(bundledRunMeshes(renderer.scene)[0]).toBeDefined();
  });

  it('draws NO text mesh when text is absent/empty', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    expect(bundledRunMeshes(renderer.scene)[0]).toBeUndefined();
  });

  it("uses control_font_color (0.875 sRGB) for the NORMAL label, tinted the object's own colour, not an approximation", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    const mesh = bundledRunMeshes(renderer.scene)[0]!;
    const tint = bundledRunOf(mesh)!.tint;
    expect(tint.r).toBeCloseTo(0.875, 5);
    expect(tint.a).toBeCloseTo(1, 5);
  });

  it(
    'uses control_font_disabled_color (alpha 0.5) for the DISABLED label — the exact theme constant, ' +
      "not the DOM overlay's 0.6-opacity approximation comparison.md documents closing",
    async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <Button
          {...painterEnv()}
          solveNode={solveNode({ text: 'Hi', disabled: true })}
          rect={RECT}
          renderOrder={0}
        />
      );
      const mesh = bundledRunMeshes(renderer.scene)[0]!;
      const tint = bundledRunOf(mesh)!.tint;
      expect(tint.r).toBeCloseTo(0.875, 5);
      expect(tint.a).toBeCloseTo(0.5, 5);
    }
  );

  it('applies the walker-composed tint as ONE product, reaching chrome AND text alike', async () => {
    const flat = styleBox({ bgColor: { r: 1, g: 1, b: 1, a: 1 } });
    const renderer = await ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        // The walker's own product: ambient(0.5) x self_modulate(0.5) = 0.25.
        tint={painterTint({ r: 0.25, g: 0.25, b: 0.25, a: 1 })}
        solveNode={solveNode({ text: 'Hi' }, { normal: flat })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const chromeColor = (findChromeMesh(renderer.scene)!.geometry as THREE.BufferGeometry).attributes
      .color as THREE.BufferAttribute;
    // The StyleBox's own white bgColor x tint(0.25) = 0.25, in sRGB.
    expect(chromeColor.getX(0)).toBeCloseTo(0.25, 4);

    const textTint = bundledRuns(renderer.scene)[0]!.tint;
    // control_font_color(0.875) * own(0.25) = 0.21875 in sRGB, then linearised.
    expect(textTint.r).toBeCloseTo(0.21875, 5);
  });

  it('forwards renderOrder to the chrome mesh and to the text mesh', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={7} />
    );
    expect(findChromeMesh(renderer.scene)!.renderOrder).toBe(7);
    // Every mesh takes `renderOrder` itself, so no intermediate group can reset it.
    const meshes = renderer.scene.findAllByType('Mesh').map((m) => m.instance as THREE.Mesh);
    for (const mesh of meshes) expect(mesh.renderOrder).toBe(7);
  });

  it('text_overrun_behavior trims the label to the content box, minus the style margins (button.cpp:424)', async () => {
    const narrow: Rect2 = { x: 0, y: 0, w: 30, h: 32 };
    const whole = await ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        solveNode={solveNode({ text: 'AAAAAAAAAAAA' })}
        rect={{ x: 0, y: 0, w: 300, h: 32 }}
        renderOrder={0}
      />
    );
    const trimmed = await ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        solveNode={solveNode({ text: 'AAAAAAAAAAAA', overrunBehavior: 1 })}
        rect={narrow}
        renderOrder={0}
      />
    );
    expect(inkedCount(trimmed)).toBeLessThan(inkedCount(whole));
  });
});

describe('<Button>: the label is cut to its paragraph box whatever clip_text says (TextParagraph::draw, text_paragraph.cpp:925-931)', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  async function render(properties: Partial<ButtonProperties>, rect: Rect2) {
    return ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        solveNode={solveNode({ text: 'alpha bravo', ...properties })}
        rect={rect}
        renderOrder={0}
      />
    );
  }

  it('draws fewer glyphs than the whole label when the box is narrower than the text', async () => {
    const whole = await render({}, { x: 0, y: 0, w: 140, h: 32 });
    const clipped = await render({}, { x: 0, y: 0, w: 60, h: 32 });
    expect(inkedCount(clipped)).toBeLessThan(inkedCount(whole));
  });

  it('draws the whole label when the box fits it', async () => {
    const fitting = await render({ clipText: true }, { x: 0, y: 0, w: 140, h: 32 });
    const unclipped = await render({}, { x: 0, y: 0, w: 140, h: 32 });
    expect(inkedCount(fitting)).toBe(inkedCount(unclipped));
  });

  it('trims every row of an unwrapped label (text_paragraph.cpp:282-293)', async () => {
    const narrow: Rect2 = { x: 0, y: 0, w: 30, h: 64 };
    const renderer = await ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        solveNode={solveNode({ text: 'AAAAAAAAAAAA\nAAAAAAAAAAAA', overrunBehavior: 1 })}
        rect={narrow}
        renderOrder={0}
      />
    );
    expect(inkedGlyphCounts(renderer.scene)).toEqual([2, 2]);
  });

  it('trims no row of a wrapped label, which hides no line (text_paragraph.cpp:228-262)', async () => {
    const narrow: Rect2 = { x: 0, y: 0, w: 30, h: 64 };
    const renderer = await ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        solveNode={solveNode({ text: 'AAAAAAAAAAAA', overrunBehavior: 1, autowrapMode: 2 })}
        rect={narrow}
        renderOrder={0}
      />
    );
    // AUTOWRAP_WORD finds no break in one word, so the untrimmed row is only cut by the draw box.
    expect(inkedGlyphCounts(renderer.scene)).toEqual([2]);
  });
});

describe('<Button>: the label beside an expanded icon without an area (button.cpp:355-446)', () => {
  async function drawnGlyphCounts(properties: Partial<ButtonProperties>) {
    const n = solveNode({ text: 'Button', icon: OWN_ICON_REF, expandIcon: true, ...properties });
    const renderer = await ReactThreeTestRenderer.create(
      <Button
        {...painterEnv()}
        solveNode={{ ...n, textureSize: { x: 0, y: 0 } }}
        rect={RECT}
        renderOrder={0}
      />
    );
    return inkedGlyphCounts(renderer.scene);
  }

  it('draws no glyph where the 0 / 0 of the icon leaves the text no place', async () => {
    expect(await drawnGlyphCounts({})).toEqual([]);
  });

  it('draws the whole label at a left edge that the icon does not move', async () => {
    const { HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_RIGHT } = HorizontalAlignment;
    const counts = await drawnGlyphCounts({
      alignment: HORIZONTAL_ALIGNMENT_LEFT,
      iconAlignment: HORIZONTAL_ALIGNMENT_RIGHT,
    });
    expect(counts).toEqual(['Button'.length]);
  });
});

describe('<Button>: icon (ControlQuad), via ResourceLoader/SceneResources', () => {
  const buttonWith = (properties: Partial<ButtonProperties>, renderOrder = 0) => (
    <Button
      {...painterEnv()}
      solveNode={{
        ...solveNode({ icon: OWN_ICON_REF, ...properties }),
        textureSize: { x: 16, y: 16 },
      }}
      rect={RECT}
      renderOrder={renderOrder}
    />
  );
  const firstIcon = (renderer: Rendered) => findIconMeshes(renderer.scene)[0];

  it.each([false, true])(
    'retains an uploading icon only for an edit of the same resource (%s)',
    async (same) => {
      const uploads = iconUploads();
      function scene(large: boolean) {
        const themed = gradientIcon('theme', false);
        const own = gradientIcon('own', large);
        const side = large ? 1024 : 16;
        const n = {
          ...solveNode({ icon: same || large ? own.ref : undefined, flat: true }),
          resources: own.resources,
          icons: { icon: themed },
          textureSize: { x: side, y: side },
        };
        return uploads.wrap(<Button {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />);
      }
      const renderer = await ReactThreeTestRenderer.create(scene(false));
      const map = () => (firstIcon(renderer)?.material as THREE.MeshBasicMaterial | undefined)?.map;
      const first = map();
      expect(first?.image).toMatchObject({ width: 16 });
      await renderer.update(scene(true));
      expect(uploads.queue.hasPending).toBe(true);
      if (same) expect(map()).toBe(first);
      else expect(findIconMeshes(renderer.scene)).toHaveLength(0);
      await uploads.drain();
      expect(map()?.image).toMatchObject({ width: 1024 });
      expect(uploads.gpu.rowsCopied()).toBe(1024);
      expect(uploads.gpu.storageOf(map()!)?.writesPerRow.every((count) => count === 1)).toBe(true);
      await renderer.unmount();
    }
  );

  function sheetIcon(themed: boolean, atlas?: Record<string, string>, expandIcon = false, filled = false) {
    const resources = {
      externalResources: [],
      internalResources: [
        subResource('FastNoiseLite', 'generator', { seed: '9' }),
        subResource('NoiseTexture2D', 'sheet', {
          width: '128',
          height: '48',
          noise: filled ? 'SubResource("generator")' : undefined,
        }),
        subResource('AtlasTexture', 'atlas', { atlas: 'SubResource("sheet")', ...atlas }),
      ],
    };
    const ref = atlas ? 'SubResource("atlas")' : 'SubResource("sheet")';
    const node = solveNode(
      {
        icon: themed ? undefined : ref,
        iconAlignment: 1,
        expandIcon,
        flat: true,
      },
      { normal: styleBox({ contentMargin: ZERO_SIDES }) }
    );
    const solved = {
      ...node,
      resources: themed ? OWN_ICON_SCOPE : resources,
      textureSize: atlas?.margin ? { x: 56, y: 32 } : { x: 128, y: 48 },
      icons: themed ? { icon: { ref, resources, isHeldLocally: true } } : node.icons,
    };
    return (
      <Button {...painterEnv()} solveNode={solved} rect={{ x: 0, y: 0, w: 112, h: 64 }} renderOrder={7} />
    );
  }

  it.each([false, true])(
    'switches between a whole icon and an atlas in the icon scope (theme %s)',
    async (themed) => {
      const renderer = await ReactThreeTestRenderer.create(sheetIcon(themed));
      const map = () => (firstIcon(renderer)!.material as THREE.MeshBasicMaterial).map!;
      expect(map().repeat.toArray()).toEqual([1, 1]);
      await renderer.update(sheetIcon(themed, {}));
      const placed = map();
      expect(placed.repeat.toArray()).toEqual([32, 12]);
      expect(placed.offset.toArray()).toEqual([0, -11]);
      expect(placed.source).toBe(texture2DPlaceholder().source);
      await renderer.update(sheetIcon(themed, {}, true));
      expect(map()).toBe(placed);
      await loadWorkerJobs();
      await renderer.update(sheetIcon(themed, {}, true, true));
      expect(map().image).toMatchObject({ width: 128, height: 48 });
      expect(map().repeat.toArray()).toEqual([1, 1]);
      await renderer.update(sheetIcon(themed, {}));
      expect(map().repeat.toArray()).toEqual([32, 12]);
      await renderer.unmount();
    }
  );

  it('draws only the scaled region of a margined icon without rasterizing the empty cell', async () => {
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture').mockReturnValue(null);
    try {
      const renderer = await ReactThreeTestRenderer.create(
        sheetIcon(
          false,
          {
            region: 'Rect2(1, 0, 48, 28)',
            margin: 'Rect2(2, 3, 8, 4)',
            filter_clip: 'true',
          },
          true
        )
      );
      expect(crop).not.toHaveBeenCalled();
      const mesh = firstIcon(renderer)!;
      const material = mesh.material as THREE.MeshBasicMaterial;
      expect(material.map!.offset.toArray()).toEqual([0.25, -6]);
      expect(material.map!.repeat.toArray()).toEqual([12, 7]);
      expect(material.customProgramCacheKey()).toContain('godot-clip-rect-uv');
      expect((mesh.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 96, height: 56 });
      expect(worldPosition(mesh).toArray()).toEqual([52, -34, 0]);
      expect(mesh.renderOrder).toBe(7);
      await renderer.unmount();
    } finally {
      crop.mockRestore();
    }
  });

  it('draws no icon quad at all when the node has no icon reference', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    expect(firstIcon(renderer)).toBeUndefined();
  });

  it('draws the resolved icon texture as a ControlQuad once it loads', async () => {
    const renderer = await renderWithOwnIcon(buttonWith({}), { w: 16, h: 16 });
    const material = firstIcon(renderer)!.material as THREE.MeshBasicMaterial;
    expect(material.map).not.toBeNull();
  });

  it('tints the icon opaque white (icon_normal_color) in the NORMAL state', async () => {
    const renderer = await renderWithOwnIcon(buttonWith({}), { w: 16, h: 16 });
    const material = firstIcon(renderer)!.material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBeCloseTo(1, 5);
  });

  it('tints the icon to 0.4 alpha (icon_disabled_color) in the DISABLED state', async () => {
    const renderer = await renderWithOwnIcon(buttonWith({ disabled: true }), { w: 16, h: 16 });
    const material = firstIcon(renderer)!.material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBeCloseTo(0.4, 5);
  });

  it('forwards renderOrder to the icon mesh too', async () => {
    const renderer = await renderWithOwnIcon(buttonWith({}, 9), { w: 16, h: 16 });
    expect(firstIcon(renderer)!.renderOrder).toBe(9);
  });

  it("lays the label out for the solver's icon size before the texture loads", async () => {
    const painter = buttonWith({ text: 'Hi' });
    const unloaded = await renderUnloaded(painter);
    const loaded = await renderWithOwnIcon(painter, { w: 16, h: 16 });
    expect(findIconMeshes(unloaded.scene)).toHaveLength(0);
    expect(worldPosition(findTextMesh(unloaded.scene)!).x).toBe(worldPosition(findTextMesh(loaded.scene)!).x);
  });
});

describe('<Button> registered through <ControlCanvasWalker> (end-to-end walker plumbing)', () => {
  it('honours visible === false on the Button node itself (the WALKER hides the group, not this painter)', async () => {
    controlComponentRegistry.register({ typeName: 'Button', Component: Button });
    controlSolverRegistry.clear();
    controlSolverRegistry.registerMinimumSize('Button', buttonMinimumSize);
    const root = solveNode({ anchorsPreset: 15, visible: false, text: 'Hi' });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const groups = renderer.scene
      .findAllByType('Group')
      .map((g) => g.instance as { visible: boolean; name: string });
    const rootGroup = groups.find((g) => g.name === 'Button:MyButton');
    expect(rootGroup).toBeDefined();
    expect(rootGroup!.visible).toBe(false);

    controlComponentRegistry.clear();
    controlSolverRegistry.clear();
  });
});

/**
 * The scene-font (canvas-kind `FontMetrics`) path. Text placement (`button.cpp:233-456`)
 * has nothing font-kind-specific in it.
 */
describe('<Button>: scene-font (canvas-kind FontMetrics) text path', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    controlSolverRegistry.clear();
  });

  async function renderWithSceneFont() {
    vi.spyOn(sceneFontLoader, 'peekSceneFontMetrics').mockReturnValue(TEST_SCENE_FONT_METRICS);
    return ReactThreeTestRenderer.create(
      <Button {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
  }

  it('paints the label through the canvas rasteriser: one quad, and no run of the bundled face', async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene);
    expect(mesh).toBeDefined();
    expect(mesh!.geometry.getAttribute('position').count).toBe(4);
    expect(bundledRunMeshes(renderer.scene)[0]).toBeUndefined();
  });

  it('places the text at the pure button.cpp offset', async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene)!;
    // At 16px: ascent 13, descent 4, no line_spacing, so pitch 17 and natural size (16, 17).
    // Margin 4 gives (112, 24), so y = floor((24 - 17)/2 + 4) = 7. Godot never floors `text_ofs.y`,
    // but its per-glyph floor (`text_server_adv.cpp:4083`) lands on the same pixel, as ascent is
    // whole. CENTER gives x = 4 + (112 - 16)/2 = 52. three's Y is negated Godot px.
    const group = mesh.parent as THREE.Object3D;
    expect(group.position.x).toBe(52);
    expect(group.position.y).toBe(-7);
  });

  it("the quad's own top edge is the raster's fixed 4px pad, carrying no font-anchor term of its own", async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene)!;
    // Vertex order TL, TR, BL, BR. canvasTextPainter.ts's VERTICAL_PAD_PX is 4.
    expect(mesh.geometry.getAttribute('position').getY(0)).toBeCloseTo(4, 6);
  });

  // `button.cpp:271-275` swaps the text alignment side under RTL, so LEFT must
  // land exactly where RIGHT lands under LTR.
  it('places a LEFT-aligned label under RTL exactly where a RIGHT-aligned one lands under LTR', async () => {
    const labelX = async (alignment: number, rtl: boolean) => {
      const renderer = await ReactThreeTestRenderer.create(
        <Button
          {...painterEnv()}
          solveNode={{ ...solveNode({ text: 'File', alignment }), rtl }}
          rect={RECT}
          renderOrder={0}
        />
      );
      return bundledRunMeshes(renderer.scene)[0]!.parent!.position.x;
    };

    const ltrLeft = await labelX(0, false);
    const ltrRight = await labelX(2, false);
    expect(ltrRight).toBeGreaterThan(ltrLeft);
    expect(await labelX(0, true)).toBe(ltrRight);
  });
});
