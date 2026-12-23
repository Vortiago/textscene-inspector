/**
 * Tests the `<LineEdit>` render contract: StyleBox chrome and one clipped run of placeholder, text or
 * secret echo, with no selection or IME. It asserts structure, tint, clip and render order only:
 * pixels belong to the golden images and `pnpm ref:godot`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import { LineEditExpandMode } from '../../../../godot/scene/gui';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { StyleBoxFlatData } from '../../../../r3f/controls/native/styleBoxFlat';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { ControlCanvasWalker } from '../../../../r3f/controls/native/ControlCanvasWalker';
import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { ControlClipProvider } from '../../../../r3f/controls/native/controlClipping';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import type { LineEditProperties } from './types';
import { LineEdit } from './Component';
import { lineEditMinimumSize } from './nativeSolver';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { TEST_SCENE_FONT_METRICS } from '../../../../r3f/controls/native/testing/sceneFontMetrics';
import * as sceneFontLoader from '../../../../r3f/controls/native/text/sceneFontLoader';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import {
  bundledRunOf,
  bundledRunMeshes,
  bundledRuns,
  inkedGlyphCount,
  onlyBundledRun,
  runGlyphs,
} from '../../../../r3f/controls/native/testing/bundledRunStub';
import { findCanvasTextMesh } from '../../../../r3f/controls/native/testing/canvasTextMesh';
import {
  emptyIcon,
  gradientIcon,
  iconUploads,
  oversizedIcon,
} from '../../../../r3f/controls/native/testing/ownIcon';
import { subResource } from '../../../../testing/subResource';
import * as atlasBuild from '../../../../resources/textures/atlastexture/build';

// A run of the bundled face is a stub mesh that carries its props, so no test decodes the font.
vi.mock('../../../../r3f/controls/native/text/BundledCanvasRun', async () => ({
  default: (await import('../../../../r3f/controls/native/testing/bundledRunStub')).BundledRunStub,
}));

const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
const THEME = nativeTheme(1);
const RECT: Rect2 = { x: 0, y: 0, w: 200, h: 30 };

type Rendered = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

function solveNode(
  properties: Partial<LineEditProperties> = {},
  styleBoxes: Record<string, StyleBoxFlatData> = {}
): SolveNode {
  const node: TscnNode = controlNode('MyLineEdit', 'LineEdit', { name: 'MyLineEdit', ...properties });
  return withThemeItems({ ...emptySolveNode(), path: 'MyLineEdit', node, styleBoxes });
}

const ZERO_SIDES = { left: 0, top: 0, right: 0, bottom: 0 };
const ZERO_CORNERS = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };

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

/** Every `<StyleBoxQuad>` mesh carries a `color` vertex attribute; `<TextRun>` does not. */
function findChromeMesh(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .find((m) => (m.geometry as THREE.BufferGeometry).attributes.color !== undefined);
}

/**
 * The fill colour of a chrome mesh. LineEdit's stylebox draws its bottom border before the fill
 * (`styleBoxFlatGeometry.ts`'s `drawRoundedRectangle`), so vertex 0 can be the border. The fixtures'
 * borders are black and their fills never have `r` = 0, so the first non-zero-`r` vertex is the fill.
 */
function findFillColor(mesh: THREE.Mesh): { r: number; g: number; b: number; a: number } {
  const color = (mesh.geometry as THREE.BufferGeometry).attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < color.count; i++) {
    if (color.getX(i) > 0.0001) {
      return { r: color.getX(i), g: color.getY(i), b: color.getZ(i), a: color.getW(i) };
    }
  }
  throw new Error('no fill vertex found in chrome mesh');
}

/** The `<group position=[x,-y,0]>` wrapping the text mesh, whose local x and y give the pen offset. */
function findTextGroup(scene: Rendered['scene']) {
  return scene
    .findAllByType('Group')
    .map((g) => g.instance)
    .find((g) => g.children.some((child) => bundledRunOf(child) !== undefined));
}

describe('<LineEdit> — chrome (StyleBoxQuad)', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('draws the default-theme "normal" StyleBox (with its bottom border) while editable', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    const mesh = findChromeMesh(renderer.scene)!;
    const fill = findFillColor(mesh);
    // style_normal_color = Color(0.1, 0.1, 0.1, 0.6), read raw: the StyleBox vertex attribute is
    // decoded per fragment (`StyleBoxQuad.tsx`).
    expect(fill.r).toBeCloseTo(0.1, 5);
    expect(fill.a).toBeCloseTo(0.6, 5);
  });

  it('switches to the default-theme "read_only" StyleBox once editable=false', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ editable: false })} rect={RECT} renderOrder={0} />
    );
    const mesh = findChromeMesh(renderer.scene)!;
    const fill = findFillColor(mesh);
    // style_disabled_color = Color(0.1, 0.1, 0.1, 0.3).
    expect(fill.a).toBeCloseTo(0.3, 5);
  });

  it('draws a resolved theme_override_styles/normal chrome, not the default fill, when one is present', async () => {
    const override = styleBox({ bgColor: { r: 0.9, g: 0.1, b: 0.1, a: 1 } });
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({}, { normal: override })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const mesh = findChromeMesh(renderer.scene)!;
    const fill = findFillColor(mesh);
    expect(fill.r).toBeCloseTo(0.9, 4);
  });

  it('flat=true draws NO chrome mesh at all, but still draws the text', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ flat: true, text: 'Hi' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findChromeMesh(renderer.scene)).toBeUndefined();
    expect(bundledRunMeshes(renderer.scene)[0]).toBeDefined();
  });

  it('forwards renderOrder to the chrome mesh and the text mesh', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={7} />
    );
    expect(findChromeMesh(renderer.scene)!.renderOrder).toBe(7);
    expect(bundledRunMeshes(renderer.scene)[0]!.renderOrder).toBe(7);
  });
});

describe('<LineEdit> — text: placeholder vs text vs secret echo', () => {
  it('draws NO text mesh when text and placeholder_text are both absent', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    expect(bundledRunMeshes(renderer.scene)[0]).toBeUndefined();
  });

  it('draws the placeholder at font_placeholder_color (alpha 0.6) when text is empty', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ placeholderText: 'Enter text' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const tint = bundledRuns(renderer.scene)[0]!.tint;
    expect(tint.r).toBeCloseTo(0.875, 5);
    expect(tint.a).toBeCloseTo(0.6, 5);
  });

  it('draws real text at font_color (alpha 1) when editable, even with a placeholder also set', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Ada', placeholderText: 'Enter text' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const tint = bundledRuns(renderer.scene)[0]!.tint;
    expect(tint.a).toBeCloseTo(1, 5);
  });

  it('draws real text at font_uneditable_color (alpha 0.5) once editable=false', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Read only', editable: false })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const tint = bundledRuns(renderer.scene)[0]!.tint;
    expect(tint.a).toBeCloseTo(0.5, 5);
  });

  it('a non-editable EMPTY field still shows its placeholder (not font_uneditable_color) — using_placeholder wins', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ editable: false, placeholderText: 'Enter text' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const tint = bundledRuns(renderer.scene)[0]!.tint;
    expect(tint.a).toBeCloseTo(0.6, 5);
  });

  it('draw_control_chars draws a hex-code box for an unshapeable control character instead of dropping it silently', async () => {
    const dropped = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'AB' })} rect={RECT} renderOrder={0} />
    );
    const boxed = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'AB', drawControlChars: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const controlGlyphs = (renderer: Rendered) =>
      runGlyphs(onlyBundledRun(renderer.scene)).filter((glyph) => glyph.controlCodepoint !== undefined);
    expect(controlGlyphs(dropped)).toHaveLength(0);
    expect(controlGlyphs(boxed)).toHaveLength(1);
  });

  it('secret=true substitutes an ASCII secret_character repeated to the text length (one glyph per character)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'hunter2', secret: true, secretCharacter: '*' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(runGlyphs(onlyBundledRun(renderer.scene)).map((glyph) => glyph.char)).toEqual(Array(7).fill('*'));
  });

  it(
    'the DEFAULT secret character — U+2022 BULLET, what LineEdit ships with when the scene overrides nothing — ' +
      'draws one glyph per character, exactly like an ASCII override',
    async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <LineEdit
          {...painterEnv()}
          solveNode={solveNode({ text: 'hunter2', secret: true })}
          rect={RECT}
          renderOrder={0}
        />
      );
      expect(runGlyphs(onlyBundledRun(renderer.scene)).map((glyph) => glyph.char)).toEqual(
        Array(7).fill('\u2022')
      );
    }
  );
});

describe('<LineEdit> — alignment', () => {
  it('CENTER places the text run further right than LEFT (the default) for the same string', async () => {
    const leftRenderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    const centerRenderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Hi', alignment: 1 })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const leftX = findTextGroup(leftRenderer.scene)!.position.x;
    const centerX = findTextGroup(centerRenderer.scene)!.position.x;
    expect(centerX).toBeGreaterThan(leftX);
  });
});

describe('<LineEdit> — tint composition', () => {
  it('applies the walker-composed tint as ONE product, reaching chrome AND text alike', async () => {
    const flat = styleBox({ bgColor: { r: 1, g: 1, b: 1, a: 1 } });
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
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
});

describe('<LineEdit> — glyphs past ofs_max', () => {
  const glyphCount = (renderer: Rendered) => inkedGlyphCount(onlyBundledRun(renderer.scene));

  it('draws no glyph that ends past ofs_max, and no clip plane of its own', async () => {
    const narrow: Rect2 = { x: 0, y: 0, w: 40, h: 30 };
    const long = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Hello world' })}
        rect={narrow}
        renderOrder={0}
      />
    );
    const fits = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'Hello' })} rect={RECT} renderOrder={0} />
    );
    expect(onlyBundledRun(long.scene).clippingPlanes).toHaveLength(0);
    expect(glyphCount(long)).toBeLessThan(glyphCount(fits));
  });

  it('keeps the clip planes it inherited from an ancestor', async () => {
    const inheritedPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    const renderer = await ReactThreeTestRenderer.create(
      <ControlClipProvider value={{ planes: [inheritedPlane], rect: null }}>
        <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
      </ControlClipProvider>
    );
    expect(onlyBundledRun(renderer.scene).clippingPlanes).toContain(inheritedPlane);
  });
});

describe('<LineEdit> registered through <ControlCanvasWalker> (end-to-end walker plumbing)', () => {
  it('honours visible === false on the LineEdit node itself (the WALKER hides the group, not this painter)', async () => {
    controlComponentRegistry.register({ typeName: 'LineEdit', Component: LineEdit });
    controlSolverRegistry.clear();
    controlSolverRegistry.registerMinimumSize('LineEdit', lineEditMinimumSize);
    const root = solveNode({ anchorsPreset: 15, visible: false, text: 'Hi' });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const groups = renderer.scene
      .findAllByType('Group')
      .map((g) => g.instance as { visible: boolean; name: string });
    const rootGroup = groups.find((g) => g.name === 'LineEdit:MyLineEdit');
    expect(rootGroup).toBeDefined();
    expect(rootGroup!.visible).toBe(false);

    controlComponentRegistry.clear();
    controlSolverRegistry.clear();
  });
});

/**
 * The scene-font path (canvas-kind `FontMetrics`) end to end. LineEdit's placement
 * (`line_edit.cpp:1392-1427`'s `x_ofs`/`y_ofs`) has nothing font-kind-specific.
 */
describe('<LineEdit> — scene-font (canvas-kind FontMetrics) text path', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    controlSolverRegistry.clear();
  });

  async function renderWithSceneFont() {
    vi.spyOn(sceneFontLoader, 'peekSceneFontMetrics').mockReturnValue(TEST_SCENE_FONT_METRICS);
    return ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
  }

  it('paints the run through the canvas rasteriser: one quad, and no run of the bundled face', async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene);
    expect(mesh).toBeDefined();
    expect(mesh!.geometry.getAttribute('position').count).toBe(4);
    expect(bundledRunMeshes(renderer.scene)[0]).toBeUndefined();
  });

  it('places the text at the pure line_edit.cpp offset', async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene)!;
    // Scene font at 16px: ascentPx = ceil(800*16/1000) = 13, descentPx = ceil(200*16/1000) = 4, and
    // LineEdit sets no line_spacing, so textHeightPx = 17. With contentMargin 4, y_area = 22,
    // y_ofs = trunc(4 + (22-17)/2) = 6 and x_ofs = 4 (LEFT). three's Y is negated Godot px.
    const group = mesh.parent as THREE.Object3D;
    expect(group.position.x).toBe(4);
    expect(group.position.y).toBe(-6);
  });

  it("the quad's own top edge is the raster's fixed 4px pad, carrying no font-anchor term of its own", async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene)!;
    // Vertex order TL, TR, BL, BR; canvasTextPainter.ts's VERTICAL_PAD_PX is 4.
    expect(mesh.geometry.getAttribute('position').getY(0)).toBeCloseTo(4, 6);
  });
});

/**
 * A plain-colour `<ControlQuad>` mesh: `meshBasicMaterial`, matched by `.type` because the test
 * renderer's THREE instance differs from this file's import, with no vertex `color` (unlike chrome)
 * and no text run.
 */
function findControlQuadMeshes(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter((m) => {
      const geo = m.geometry as THREE.BufferGeometry;
      const mat = m.material as THREE.MeshBasicMaterial;
      return (
        geo.attributes.color === undefined &&
        mat.type === 'MeshBasicMaterial' &&
        bundledRunOf(m) === undefined
      );
    });
}

const TEX = 'res://icon.png';
const ICON_SCOPE = { externalResources: [{ id: '1', type: 'Texture2D', path: TEX }], internalResources: [] };

function fakeIconTexture(w: number, h: number): THREE.Texture {
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: w, height: h };
  return tex;
}

describe('<LineEdit> — right_icon', () => {
  afterEach(() => controlSolverRegistry.clear());

  it('withholds the right icon while its upload replaces a themed clear button', async () => {
    const uploads = iconUploads();
    const clear = gradientIcon('clear', false);
    const right = gradientIcon('right', true);
    function scene(clearButtonEnabled: boolean) {
      const n = {
        ...solveNode({ rightIcon: right.ref, text: 'x', clearButtonEnabled }, { normal: styleBox() }),
        resources: right.resources,
        icons: { clear },
        textureSlots: { right_icon: { x: 1024, y: 1024 }, clear: { x: 16, y: 16 } },
      };
      return uploads.wrap(<LineEdit {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />);
    }
    const renderer = await ReactThreeTestRenderer.create(scene(true));
    const map = () =>
      (findControlQuadMeshes(renderer.scene)[0]?.material as THREE.MeshBasicMaterial | undefined)?.map;
    expect(map()?.image).toMatchObject({ width: 16 });
    expect(uploads.gpu.allocated()).toBe(0);
    await renderer.update(scene(false));
    expect(uploads.queue.hasPending).toBe(true);
    expect(findControlQuadMeshes(renderer.scene)).toHaveLength(0);
    await renderer.update(scene(true));
    expect(map()?.image).toMatchObject({ width: 16 });
    expect(uploads.queue.hasPending).toBe(false);
    expect(uploads.gpu.allocated()).toBe(0);
    await renderer.update(scene(false));
    expect(findControlQuadMeshes(renderer.scene)).toHaveLength(0);
    await uploads.drain();
    expect(map()?.image).toMatchObject({ width: 1024 });
    expect(uploads.gpu.rowsCopied()).toBe(1024);
    await renderer.unmount();
    expect(uploads.gpu.allocated()).toBe(0);
  });

  it('places only the active icon against the integer control width', async () => {
    function scene(clear: boolean) {
      const unused = clear ? emptyIcon({ region: 'Rect2(0, 0, 4096, 2048)' }) : oversizedIcon();
      const active = emptyIcon({}, 'GradientTexture2D');
      const right = clear ? unused : active;
      const n = {
        ...solveNode({ rightIcon: right.ref, text: 'x', clearButtonEnabled: clear }, { normal: styleBox() }),
        resources: right.resources,
        icons: { clear: clear ? active : unused },
        textureSlots: { right_icon: { x: 128, y: 48 }, clear: { x: 128, y: 48 } },
      };
      return (
        <LineEdit {...painterEnv()} solveNode={n} rect={{ ...RECT, w: 200.75, h: 68 }} renderOrder={0} />
      );
    }
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture').mockReturnValue(null);
    try {
      const renderer = await ReactThreeTestRenderer.create(scene(true));
      for (const clear of [true, false]) {
        await renderer.update(scene(clear));
        expect(crop).not.toHaveBeenCalled();
        const [mesh] = findControlQuadMeshes(renderer.scene);
        expect(mesh!.parent!.position.x).toBe(68);
        expect((mesh!.material as THREE.MeshBasicMaterial).map!.repeat.toArray()).toEqual([32, 12]);
      }
      await renderer.unmount();
    } finally {
      crop.mockRestore();
    }
  });

  async function renderWithIcon(raw: Partial<LineEditProperties>, rect: Rect2, iconSize = { x: 32, y: 16 }) {
    const fake = createFakeResourceLoader();
    fake.textures.seed(TEX, fakeIconTexture(iconSize.x, iconSize.y));
    const node: TscnNode = controlNode('MyLineEdit', 'LineEdit', {
      name: 'MyLineEdit',
      rightIcon: 'ExtResource("1")',
      ...raw,
    });
    const n: SolveNode = withThemeItems({
      ...emptySolveNode(),
      path: 'MyLineEdit',
      node,
      resources: ICON_SCOPE,
      textureSlots: { right_icon: iconSize },
    });
    return ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={ICON_SCOPE.externalResources}>
          <LineEdit {...painterEnv()} solveNode={n} rect={rect} renderOrder={0} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
  }

  it('centres a floating Point2 icon within the integer control height', async () => {
    const renderer = await renderWithIcon({}, { ...RECT, h: 69.75 }, { x: 25, y: 15 });
    const icon = findControlQuadMeshes(renderer.scene).find(
      (m) => (m.material as THREE.MeshBasicMaterial).map
    );
    expect(icon!.parent!.position.y).toBe(-26.5);
    await renderer.unmount();
  });

  it('mirrors an icon of negative width at its position past the right margin', async () => {
    const sheet = subResource('PlaceholderTexture2D', 'sheet', { size: 'Vector2(-48, 32)' });
    const n = {
      ...solveNode({ rightIcon: 'SubResource("sheet")', text: 'x' }, { normal: styleBox() }),
      resources: { internalResources: [sheet], externalResources: [] },
      textureSlots: { right_icon: { x: -48, y: 32 } },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={n} rect={{ ...RECT, w: 200, h: 68 }} renderOrder={0} />
    );
    const [mesh] = findControlQuadMeshes(renderer.scene);
    mesh!.updateWorldMatrix(true, false);
    const { min, max } = new THREE.Box3().setFromObject(mesh!);
    const rightMargin = 4;
    // line_edit.cpp:1457
    const left = 200 - -48 - rightMargin;
    expect([min.x, max.x, max.y, min.y]).toEqual([left, left + 48, -18, -50]);
    await renderer.unmount();
  });

  it.each([
    ['no height', { x: 30, y: 0 }],
    ['no area', { x: 0, y: 0 }],
  ])('draws neither text nor icon for a fitted icon with %s', async (_name, iconSize) => {
    const fitted = { text: 'Hi', iconExpandMode: LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT };
    const renderer = await renderWithIcon(fitted, { ...RECT, w: 512.5, h: 40 }, iconSize);
    expect(findControlQuadMeshes(renderer.scene)).toEqual([]);
    expect(inkedGlyphCount(onlyBundledRun(renderer.scene))).toBe(0);
    await renderer.unmount();
  });

  it('draws a textured quad once the icon resolves', async () => {
    const renderer = await renderWithIcon({ text: 'Hi' }, RECT);
    const quads = findControlQuadMeshes(renderer.scene);
    expect(quads.some((m) => (m.material as THREE.MeshBasicMaterial).map != null)).toBe(true);
  });

  it("ends the drawn glyphs at the icon's own (ORIGINAL_SIZE) width inside the right margin", async () => {
    const wide: Rect2 = { x: 0, y: 0, w: 60, h: 30 };
    const glyphCount = (rendered: Rendered) => inkedGlyphCount(onlyBundledRun(rendered.scene));
    const withIcon = await renderWithIcon({ text: 'Hello' }, wide);
    const without = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'Hello' })} rect={wide} renderOrder={0} />
    );
    expect(glyphCount(withIcon)).toBeLessThan(glyphCount(without));
  });
});

describe('<LineEdit> — clear_button_enabled', () => {
  it('draws NO icon at all with no text (display_clear_icon requires !using_placeholder)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ clearButtonEnabled: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const quads = findControlQuadMeshes(renderer.scene);
    expect(quads.some((m) => (m.material as THREE.MeshBasicMaterial).map != null)).toBe(false);
  });

  it('draws the clear icon once the field has text', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Hi', clearButtonEnabled: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const quads = findControlQuadMeshes(renderer.scene);
    expect(quads.some((m) => (m.material as THREE.MeshBasicMaterial).map != null)).toBe(true);
  });

  it('puts the clear icon at the LEFT margin under RTL (line_edit.cpp:1455-1460)', async () => {
    // `icon_pos = Point2(width - icon_w - margin_right, ...); if (rtl) icon_pos.x =
    // style->get_margin(SIDE_LEFT);`: the RTL arm replaces the x outright.
    const iconXFor = async (rtl: boolean) => {
      const renderer = await ReactThreeTestRenderer.create(
        <LineEdit
          {...painterEnv()}
          solveNode={{ ...solveNode({ text: 'Hi', clearButtonEnabled: true }), rtl }}
          rect={RECT}
          renderOrder={0}
        />
      );
      const icon = findControlQuadMeshes(renderer.scene).find(
        (m) => (m.material as THREE.MeshBasicMaterial).map != null
      )!;
      return icon.getWorldPosition(new THREE.Vector3()).x;
    };
    const ltrX = await iconXFor(false);
    const rtlX = await iconXFor(true);
    expect(rtlX).toBeLessThan(ltrX);
    expect(rtlX).toBeLessThan(RECT.w / 2);
    expect(ltrX).toBeGreaterThan(RECT.w / 2);
  });

  it('draws no clear icon once editable=false, even with text', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Hi', clearButtonEnabled: true, editable: false })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const quads = findControlQuadMeshes(renderer.scene);
    expect(quads.some((m) => (m.material as THREE.MeshBasicMaterial).map != null)).toBe(false);
  });
});

describe('<LineEdit> — caret_force_displayed', () => {
  it('draws no caret quad when caret_force_displayed is unset (the pre-existing "no caret" behaviour)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    const quads = findControlQuadMeshes(renderer.scene).filter(
      (m) => (m.material as THREE.MeshBasicMaterial).map == null
    );
    expect(quads).toHaveLength(0);
  });

  it('draws exactly one caret quad, at the left-margin pen start, for a LEFT-aligned field with text', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Hi', caretForceDisplayed: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const quads = findControlQuadMeshes(renderer.scene).filter(
      (m) => (m.material as THREE.MeshBasicMaterial).map == null
    );
    expect(quads).toHaveLength(1);
    const group = quads[0]!.parent as THREE.Object3D;
    expect(group.position.x).toBe(4); // style margin left, default theme.
  });

  it('draws the caret at the left margin even for an EMPTY field (the fallback branch, no text and no placeholder)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ caretForceDisplayed: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const quads = findControlQuadMeshes(renderer.scene).filter(
      (m) => (m.material as THREE.MeshBasicMaterial).map == null
    );
    expect(quads).toHaveLength(1);
    expect((quads[0]!.parent as THREE.Object3D).position.x).toBe(4);
  });

  it('draws the caret caret_width times the theme scale wide (line_edit.cpp:1550): 1 at scale 2 draws 2 px', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        theme={nativeTheme(2)}
        solveNode={solveNode({ caretForceDisplayed: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const [caret] = findControlQuadMeshes(renderer.scene).filter(
      (m) => (m.material as THREE.MeshBasicMaterial).map == null
    );
    expect((caret!.geometry as THREE.PlaneGeometry).parameters.width).toBe(2);
  });
});

describe('<LineEdit> — selection (line_edit.cpp:1491-1506)', () => {
  const plainQuads = (renderer: Rendered) =>
    findControlQuadMeshes(renderer.scene).filter((m) => (m.material as THREE.MeshBasicMaterial).map == null);

  it('draws no selection quad without a selection', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit {...painterEnv()} solveNode={solveNode({ text: 'a.png' })} rect={RECT} renderOrder={0} />
    );
    expect(plainQuads(renderer)).toHaveLength(0);
  });

  it('draws one quad behind the selected glyphs, from the pen origin', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LineEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'a.png', selection: { begin: 0, end: 1 } })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const quads = plainQuads(renderer);
    expect(quads).toHaveLength(1);
    expect((quads[0]!.parent as THREE.Object3D).position.x).toBe(4);
  });
});
