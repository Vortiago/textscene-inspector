/**
 * Tests the `<RichTextLabel>` painter: one `<TextRun>` per line and style run.
 * It asserts scene-graph structure and materials, never pixels, which
 * `pnpm ref:godot` measures.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { flatStyleBox } from '../../../../r3f/controls/native/styleBoxFlat';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { ControlCanvasWalker } from '../../../../r3f/controls/native/ControlCanvasWalker';
import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { TEST_SCENE_FONT_METRICS } from '../../../../r3f/controls/native/testing/sceneFontMetrics';
import * as sceneFontLoader from '../../../../r3f/controls/native/text/sceneFontLoader';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { texture2DPlaceholder } from '../../../../resources/textures/texture2DPlaceholder';
import * as atlasBuild from '../../../../resources/textures/atlastexture/build';
import * as nativeSolver from './nativeSolver';
import { richTextLabelMinimumSize } from './nativeSolver';
import { RichTextLabel } from './Component';
import { countTintSplit, splitTints } from '../../../../r3f/controls/native/testing/tintSplit';
import { wholeKeySlot } from '../../../../r3f/canvasItemState';
import { compareKeys, nearestGroupOrder, paintKey } from '../../../../r3f/testing/paintOrder';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import {
  bundledRunOf,
  bundledRuns,
  inkedGlyphCount,
  onlyBundledRun,
  runGlyphs,
} from '../../../../r3f/controls/native/testing/bundledRunStub';

// A run of the bundled face is a stub mesh that carries its props, so no test decodes the font.
vi.mock('../../../../r3f/controls/native/text/BundledCanvasRun', async () => ({
  default: (await import('../../../../r3f/controls/native/testing/bundledRunStub')).BundledRunStub,
}));

const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
const THEME = nativeTheme(1);

function solveNode(
  path: string,
  properties: Record<string, unknown>,
  overrides: Partial<SolveNode> = {}
): SolveNode {
  const name = path.split('/').pop()!;
  // `parseRichTextLabel` fills these defaults, which the painter reads as given.
  const parsedDefaults = {
    justificationFlags: 163,
    clipContents: true,
    scrollActive: true,
    scrollFollowing: false,
    scrollFollowingVisibleCharacters: false,
  };
  const tscnNode: TscnNode = controlNode(name, 'RichTextLabel', { name, ...parsedDefaults, ...properties });
  return withThemeItems({ ...emptySolveNode(), path, node: tscnNode, ...overrides });
}

function expectedLinear(r: number, g: number, b: number): THREE.Color {
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}

/** The node's own slot at `renderOrder` 5: its vertical bar draws in it, over the text. */
const NODE_SLOT = wholeKeySlot(5);

/** The bar's track and grabber meshes, each at a canvas key of its own in the node's slot. */
function barMeshesOf(meshes: THREE.Mesh[]): { tracks: THREE.Mesh[]; grabbers: THREE.Mesh[] } {
  const inSlot = meshes.filter((m) => 5 < nearestGroupOrder(m) && nearestGroupOrder(m) < 6);
  const keys = [...new Set(inSlot.map(nearestGroupOrder))].sort((a, b) => a - b);
  return {
    tracks: inSlot.filter((m) => nearestGroupOrder(m) === keys[0]),
    grabbers: inSlot.filter((m) => keys.length > 1 && nearestGroupOrder(m) === keys.at(-1)),
  };
}

/** What a mesh draws: its glyphs, `outline` and its glyphs, `image`, or `quad` for a line or a box. */
function drawNameOf(mesh: THREE.Mesh): string {
  const run = bundledRunOf(mesh);
  if (!run) return (mesh.material as THREE.MeshBasicMaterial).map ? 'image' : 'quad';
  const text = runGlyphs(run)
    .map((glyph) => glyph.char)
    .join('')
    .replace(/[\s\u200B]+$/, '');
  return run.strokeWidthPx ? `outline ${text}` : text;
}

/** Whether a mesh draws ink. The end of a paragraph after a tag is a run of its own, with none. */
function drawsInk(mesh: THREE.Mesh): boolean {
  const run = bundledRunOf(mesh);
  return !run || inkedGlyphCount(run) > 0;
}

/** The draws under the scene in the order three paints them, mount order on a tie. */
function drawsOf(renderer: Awaited<ReturnType<typeof render>>): string[] {
  return meshesOf(renderer)
    .filter(drawsInk)
    .sort((a, b) => compareKeys(paintKey(a), paintKey(b)))
    .map(drawNameOf);
}

async function render(
  properties: Record<string, unknown>,
  rect: Rect2 = { x: 0, y: 0, w: 300, h: 200 },
  overrides: Partial<SolveNode> = {}
) {
  return ReactThreeTestRenderer.create(
    <RichTextLabel
      {...painterEnv()}
      solveNode={solveNode('RTL', properties, overrides)}
      rect={rect}
      renderOrder={5}
      slot={NODE_SLOT}
    />
  );
}

function meshesOf(renderer: Awaited<ReturnType<typeof render>>): THREE.Mesh[] {
  return renderer.scene.findAllByType('Mesh').map((m) => m.instance as THREE.Mesh);
}

describe('<RichTextLabel> (isolated painter contract)', () => {
  it('draws exactly one mesh for plain (bbcode-disabled) single-line text', async () => {
    const renderer = await render({ text: 'Hello', bbcodeEnabled: false });
    expect(meshesOf(renderer)).toHaveLength(1);
  });

  it('draws the text before a tab stop that reads as nan', async () => {
    const renderer = await render({ text: '[p tab_stops=0e999]a\tb[/p]', bbcodeEnabled: true });
    await vi.waitFor(() => expect(meshesOf(renderer).length).toBeGreaterThanOrEqual(1));
  });

  it('draws the label around an image whose region overflows to infinity', async () => {
    const renderer = await render({ text: 'a[img region=0,0,1e400,1e400]a.png[/img]', bbcodeEnabled: true });
    await vi.waitFor(() => expect(meshesOf(renderer).length).toBeGreaterThanOrEqual(1));
  });

  it('draws no mesh for empty text', async () => {
    const renderer = await render({ text: '' });
    expect(meshesOf(renderer)).toHaveLength(0);
  });

  it('draws a separate mesh per bbcode style-run on the same line', async () => {
    const renderer = await render({ text: 'plain [b]bold[/b]', bbcodeEnabled: true });
    await vi.waitFor(() => expect(meshesOf(renderer).length).toBeGreaterThanOrEqual(2));
  });

  it('draws a mesh for the marker of each [ul] item, beside the mesh of its text', async () => {
    const list = await render({ text: '[ul]a\nb[/ul]', bbcodeEnabled: true });
    const plain = await render({ text: 'a\nb', bbcodeEnabled: true });
    expect(meshesOf(list)).toHaveLength(meshesOf(plain).length + 2);
  });

  it("draws every line of a long label in the label's own slot, each piece at an order of its own", async () => {
    const LINE_COUNT = 300;
    const text = Array.from({ length: LINE_COUNT }, (_, i) => `[u]a[/u][b]${i}[/b]`).join('\n');
    const renderer = await render({ text, bbcodeEnabled: true }, { x: 0, y: 0, w: 300, h: 10_000 });
    const orders = meshesOf(renderer).map((mesh) => mesh.renderOrder);
    expect(orders.length).toBeGreaterThanOrEqual(LINE_COUNT * 3);
    expect(new Set(orders).size).toBe(orders.length);
    expect(Math.min(...orders)).toBeGreaterThan(5);
    expect(Math.max(...orders)).toBeLessThan(6);
  });

  it("draws a plain run and a [b] run, Godot's FreeType embolden, both on the bundled face", async () => {
    const renderer = await render({ text: 'plain [b]bold[/b]', bbcodeEnabled: true });
    const [plain, bold] = bundledRuns(renderer.scene).map((run) => run.layout.fontMetrics);
    expect(plain!.embolden ?? 0).toBe(0);
    expect(bold!.embolden).toBeGreaterThan(0);
  });

  it(
    "a [b] run with no bold_font_size override draws at Godot's FALLBACK font size (16px), not " +
      'normal_font_size: default_theme.cpp:1200 leaves bold_font_size at its -1 sentinel, which ' +
      'Theme::get_font_size (theme.cpp:658-661) falls through only to ThemeDB::get_fallback_font_size()',
    async () => {
      const boldFontSizePx = async (fontSizes: Record<string, number>) => {
        const renderer = await render({
          text: '[b]A[/b]',
          bbcodeEnabled: true,
          themeOverrideFontSizes: fontSizes,
        });
        return onlyBundledRun(renderer.scene).fontSizePx;
      };
      expect(await boldFontSizePx({ normal_font_size: 32 })).toBe(16);
      expect(await boldFontSizePx({ normal_font_size: 32, bold_font_size: 32 })).toBe(32);
    }
  );

  it('an [i] run draws on a sheared face, and an otherwise identical plain run on an upright one', async () => {
    const plain = await render({ text: 'AB', bbcodeEnabled: false });
    const italic = await render({ text: '[i]AB[/i]', bbcodeEnabled: true });
    expect(onlyBundledRun(plain.scene).layout.fontMetrics.skew ?? 0).toBe(0);
    expect(onlyBundledRun(italic.scene).layout.fontMetrics.skew).toBeGreaterThan(0);
  });

  it('an [u] run draws an extra underline-stroke mesh (a flat PlaneGeometry quad, not glyph geometry); a plain run draws none', async () => {
    const plain = await render({ text: 'AB', bbcodeEnabled: false });
    const underlined = await render({ text: '[u]AB[/u]', bbcodeEnabled: true });
    const strokesOf = (r: Awaited<ReturnType<typeof render>>) =>
      meshesOf(r).filter((m) => m.geometry.type === 'PlaneGeometry');
    expect(strokesOf(plain)).toHaveLength(0);
    expect(strokesOf(underlined)).toHaveLength(1);
  });

  // rich_text_label.cpp:968,1071
  it.each([
    { name: 'the underline over its glyphs', text: '[u]pp[/u]', outlineSize: 0, draws: ['pp', 'quad'] },
    {
      name: 'the outline of a line over the text and the underline of the line before',
      text: '[u]a[/u]\nb',
      outlineSize: 2,
      draws: ['outline a', 'a', 'quad', 'outline b', 'b'],
    },
    {
      name: 'the outline of every run of a line under the text of each',
      text: 'a[b]b[/b]',
      outlineSize: 2,
      draws: ['outline a', 'outline b', 'a', 'b'],
    },
    {
      name: 'the marker of an item before the outline of its text',
      text: '[ul]a[/ul]',
      outlineSize: 2,
      draws: ['outline •', '•', 'outline a', 'a'],
    },
    {
      name: 'an underline under the text after it',
      text: '[u]a[/u][b]b[/b]',
      outlineSize: 0,
      draws: ['a', 'quad', 'b'],
    },
  ])('draws $name', async ({ text, outlineSize, draws }) => {
    const constants = { outline_size: outlineSize };
    expect(drawsOf(await render({ text, bbcodeEnabled: true }, undefined, { constants }))).toEqual(draws);
  });

  // rich_text_label.cpp:1021-1035,1457
  it('gives the outline of a run the alpha of its colour, and the outline of a marker none of it', async () => {
    const faint = { r: 1, g: 1, b: 1, a: 0.5 };
    const overrides = { constants: { outline_size: 2 }, colors: { default_color: faint } };
    const text = '[outline_color=red][ul]a[/ul][/outline_color]';
    const renderer = await render({ text, bbcodeEnabled: true }, undefined, overrides);
    const outlines = bundledRuns(renderer.scene).filter((run) => run.strokeWidthPx);
    expect(outlines.map((run) => run.tint)).toEqual([
      { r: 1, g: 0, b: 0, a: 1 },
      { r: 1, g: 0, b: 0, a: 0.5 },
    ]);
  });

  it('draws the outline of a wrapped line over the text of the line before', async () => {
    const constants = { outline_size: 2 };
    const renderer = await render({ text: 'Hello world' }, { x: 0, y: 0, w: 75, h: 100 }, { constants });
    expect(drawsOf(renderer)).toEqual(['outline Hello', 'Hello', 'outline world', 'world']);
  });

  it("draws the underline below the line's own ascent, which a larger run on the line raises (rich_text_label.cpp:1571, :1737)", async () => {
    const strokeYOf = async (text: string) => {
      const renderer = await render({ text, bbcodeEnabled: true });
      const stroke = meshesOf(renderer).find((m) => m.geometry.type === 'PlaneGeometry')!;
      return stroke.getWorldPosition(new THREE.Vector3()).y;
    };
    const aloneY = await strokeYOf('[u]a[/u]');
    const besideLargeY = await strokeYOf('[font_size=32]B[/font_size][u]a[/u]');
    // Open Sans at 32 px rises about 17 px above its ascent at 16 px. Y grows upward.
    expect(aloneY - besideLargeY).toBeGreaterThan(10);
  });

  it(
    "the underline stroke's material carries the run's own colour (ControlQuad's meshBasicMaterial, sRGB-space " +
      'same as every other native chrome quad) at half its opacity ' +
      "(default_theme.cpp:1231's underline_alpha=50, rich_text_label.cpp:1237), same RGB as the text",
    async () => {
      const renderer = await render({ text: '[color=#e0a030][u]AB[/u][/color]', bbcodeEnabled: true });
      const meshes = meshesOf(renderer);
      const stroke = meshes.find((m) => m.geometry.type === 'PlaneGeometry')!;
      const { tint } = onlyBundledRun(renderer.scene);
      const strokeMat = stroke.material as THREE.MeshBasicMaterial;
      // The tint of a run is sRGB, and three converts ControlQuad's sRGB colour to linear on upload.
      const expected = expectedLinear(0xe0 / 255, 0xa0 / 255, 0x30 / 255);
      expect(strokeMat.color.r).toBeCloseTo(expected.r, 5);
      expect(strokeMat.color.g).toBeCloseTo(expected.g, 5);
      expect(strokeMat.color.b).toBeCloseTo(expected.b, 5);
      expect(tint.r).toBeCloseTo(0xe0 / 255, 5);
      expect(strokeMat.opacity).toBeCloseTo(tint.a * 0.5, 6);
    }
  );

  it('resolves a [color=#e0a030] run to that RGBA, independent of the default text colour', async () => {
    const renderer = await render({ text: '[color=#e0a030]x[/color]', bbcodeEnabled: true });
    const { tint } = onlyBundledRun(renderer.scene);
    expect(tint.r).toBeCloseTo(0xe0 / 255, 5);
    expect(tint.g).toBeCloseTo(0xa0 / 255, 5);
    expect(tint.b).toBeCloseTo(0x30 / 255, 5);
  });

  it("multiplies the walker-composed tint by each RUN's own bbcode colour, in sRGB", async () => {
    // Neither factor is white, so a painter that drops either one fails here.
    const renderer = await ReactThreeTestRenderer.create(
      <RichTextLabel
        {...painterEnv()}
        tint={painterTint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })}
        solveNode={solveNode('RTL', { text: '[color=#e0a030]x[/color]', bbcodeEnabled: true })}
        rect={{ x: 0, y: 0, w: 200, h: 200 }}
        renderOrder={0}
      />
    );
    const { tint } = onlyBundledRun(renderer.scene);
    expect(tint.r).toBeCloseTo((0.5 * 0xe0) / 255, 5);
    expect(tint.g).toBeCloseTo((0.5 * 0xa0) / 255, 5);
    expect(tint.b).toBeCloseTo((0.5 * 0x30) / 255, 5);
  });

  it('multiplies the walker-composed tint onto every run', async () => {
    const node = solveNode('RTL', { text: 'A' });
    const renderer = await ReactThreeTestRenderer.create(
      <RichTextLabel
        {...painterEnv()}
        // The walker's own product: ambient(.5,.5,.5,1) x self_modulate(.5,.5,.5,.5).
        tint={painterTint({ r: 0.25, g: 0.25, b: 0.25, a: 0.5 })}
        solveNode={node}
        rect={{ x: 0, y: 0, w: 200, h: 200 }}
        renderOrder={0}
      />
    );
    // run(sRGB) = tint(.25,.25,.25,.5) * default_color(1,1,1,1) = (.25,.25,.25,.5)
    const { tint } = onlyBundledRun(renderer.scene);
    expect(tint.r).toBeCloseTo(0.25, 6);
    expect(tint.a).toBeCloseTo(0.5, 6);
  });

  it('honours autowrap_mode: the default (WORD_SMART) wraps into more lines than OFF at the same narrow rect', async () => {
    const text = 'This label wraps across multiple lines once it runs out of horizontal space.';
    const rect: Rect2 = { x: 0, y: 0, w: 240, h: 400 };
    const off = await render({ text, autowrapMode: 0 }, rect);
    const wrapped = await render({ text }, rect);
    expect(meshesOf(off)).toHaveLength(1);
    expect(meshesOf(wrapped).length).toBeGreaterThan(1);
  });

  it('hands every run the shared clip planes (edge: empty list)', async () => {
    const renderer = await render({ text: 'plain [b]bold[/b]', bbcodeEnabled: true, clipContents: false });
    const runs = bundledRuns(renderer.scene);
    expect(runs).toHaveLength(2);
    for (const run of runs) expect(run.clippingPlanes).toEqual([]);
  });

  it('tab_stops moves the glyph after a tab onto the configured stop', async () => {
    const withStop = await render({ text: 'A\tB', autowrapMode: 0, tabStopsPx: [40] });
    const withoutStop = await render({ text: 'A\tB', autowrapMode: 0 });
    const penOfB = (r: Awaited<ReturnType<typeof render>>) =>
      runGlyphs(bundledRuns(r.scene)[0]!).find((glyph) => glyph.char === 'B')!.x;
    expect(penOfB(withStop)).toBeGreaterThan(penOfB(withoutStop));
  });

  it('a [p tab_stops] paragraph moves its own tab onto its own stop, and a bare [p] ignores the node stops', async () => {
    const penOfB = (r: Awaited<ReturnType<typeof render>>) =>
      runGlyphs(bundledRuns(r.scene)[0]!).find((glyph) => glyph.char === 'B')!.x;
    const props = { autowrapMode: 0, bbcodeEnabled: true, tabStopsPx: [40] };
    const own = await render({ ...props, text: '[p tab_stops=90]A\tB[/p]' });
    const bare = await render({ ...props, text: '[p]A\tB[/p]' });
    const node = await render({ ...props, text: 'A\tB' });
    expect(penOfB(own)).toBeGreaterThan(penOfB(node));
    expect(penOfB(bare)).toBeLessThan(penOfB(node));
  });
});

describe('<RichTextLabel> — [hr]', () => {
  const rulesOf = (r: Awaited<ReturnType<typeof render>>) =>
    meshesOf(r).filter((m) => m.geometry.type === 'PlaneGeometry');

  it('draws one solid white quad, 90 percent of the width by 2px, with no texture', async () => {
    const renderer = await render({ text: '[hr]', bbcodeEnabled: true }, { x: 0, y: 0, w: 200, h: 100 });
    const [rule] = rulesOf(renderer);
    const { width, height } = (rule!.geometry as THREE.PlaneGeometry).parameters;
    expect([rulesOf(renderer).length, width, height]).toEqual([1, 180, 2]);
    expect((rule!.material as THREE.MeshBasicMaterial).map).toBeNull();
  });

  it('tints by color= times the walker tint', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <RichTextLabel
        {...painterEnv()}
        tint={painterTint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })}
        solveNode={solveNode('RTL', { text: '[hr color=#e0a030]', bbcodeEnabled: true })}
        rect={{ x: 0, y: 0, w: 200, h: 100 }}
        renderOrder={5}
      />
    );
    const expected = expectedLinear(0.5 * (0xe0 / 255), 0.5 * (0xa0 / 255), 0.5 * (0x30 / 255));
    const { color } = rulesOf(renderer)[0]!.material as THREE.MeshBasicMaterial;
    expect([color.r, color.g, color.b].map((c) => c.toFixed(5))).toEqual(
      [expected.r, expected.g, expected.b].map((c) => c.toFixed(5))
    );
  });

  it('puts the rule on a line below the text before it', async () => {
    const renderer = await render({ text: 'a[hr]', bbcodeEnabled: true });
    const worldTopOf = (mesh: THREE.Mesh) => {
      mesh.updateWorldMatrix(true, false);
      return new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).y;
    };
    const rule = rulesOf(renderer)[0]!;
    const text = meshesOf(renderer).find((m) => m.geometry.type !== 'PlaneGeometry')!;
    expect(worldTopOf(rule)).toBeLessThan(worldTopOf(text));
  });
});

describe('<RichTextLabel> registered through <ControlCanvasWalker> (end-to-end walker plumbing)', () => {
  it('draws through the real registry entry, at the walker-solved rect, honouring fit_content minimum size', async () => {
    controlComponentRegistry.register({ typeName: 'RichTextLabel', Component: RichTextLabel });
    controlSolverRegistry.clear();
    controlSolverRegistry.registerMinimumSize('RichTextLabel', richTextLabelMinimumSize);
    const root = solveNode('Root', {
      text: 'Hi',
      fitContent: true,
      autowrapMode: 0,
      anchorLeft: 0,
      anchorTop: 0,
      anchorRight: 0,
      anchorBottom: 0,
      offsetLeft: 0,
      offsetTop: 0,
      offsetRight: 100,
      offsetBottom: 200,
    });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );
    expect(renderer.scene.findAllByType('Mesh').length).toBeGreaterThan(0);

    controlComponentRegistry.clear();
    controlSolverRegistry.clear();
  });

  it('draws the bar and the children of a long label, and its next sibling, over every line of it', async () => {
    controlComponentRegistry.register({ typeName: 'RichTextLabel', Component: RichTextLabel });
    const full = { anchorRight: 1, anchorBottom: 1 };
    const constants = { outline_size: 2 };
    const text = Array(100).fill('a').join('\n');
    const child = solveNode('Long/Child', { ...full, text: 'child' }, { constants });
    const long = solveNode('Long', { ...full, text }, { constants, children: [child] });
    long.node.children.push(child.node);
    const next = solveNode('Next', { ...full, text: 'next' }, { constants });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker
        tree={[long, next]}
        generation={0}
        viewport={VIEWPORT}
        theme={THEME}
        measurer={null}
      />
    );
    const draws = drawsOf(renderer);
    const afterLines = ['quad', 'quad', 'outline child', 'child', 'outline next', 'next'];
    const lines = draws.slice(0, -afterLines.length);
    expect(draws.slice(-afterLines.length)).toEqual(afterLines);
    expect(lines.length).toBeGreaterThan(50);
    expect(lines).toEqual(lines.map((_, i) => (i % 2 === 0 ? 'outline a' : 'a')));

    controlComponentRegistry.clear();
  });
});

/**
 * The scene-font (canvas-kind `FontMetrics`) path. A line's y is its box top,
 * so the placement carries no anchor of the font.
 */
describe('<RichTextLabel> — scene-font (canvas-kind FontMetrics) text path', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function renderWithSceneFont(properties: Record<string, unknown>) {
    vi.spyOn(sceneFontLoader, 'peekSceneFontMetrics').mockReturnValue(TEST_SCENE_FONT_METRICS);
    return render(properties);
  }

  function canvasMeshes(renderer: Awaited<ReturnType<typeof render>>): THREE.Mesh[] {
    return meshesOf(renderer).filter(
      (m) => (m.material as THREE.MeshBasicMaterial).map instanceof THREE.DataTexture
    );
  }

  it('paints each run through the canvas rasteriser: one quad per run, and no run of the bundled face', async () => {
    const renderer = await renderWithSceneFont({ text: 'Hello', bbcodeEnabled: false });
    const meshes = canvasMeshes(renderer);
    expect(meshes).toHaveLength(1);
    expect(meshes[0]!.geometry.getAttribute('position').count).toBe(4);
    expect(bundledRuns(renderer.scene)).toHaveLength(0);
  });

  it('steps line N down by exactly one linePitchPx from its own box top, with nothing added to line 0', async () => {
    const renderer = await renderWithSceneFont({ text: 'Hi\nHo', bbcodeEnabled: false });
    const meshes = canvasMeshes(renderer);
    expect(meshes).toHaveLength(2);
    // Scene font at 16px: ascentPx = ceil(800*16/1000) = 13, descentPx =
    // ceil(200*16/1000) = 4, and line_separation is 0 (default_theme.cpp:1217),
    // so linePitchPx = 17. three's Y is negated Godot px, with no offset.
    const ys = meshes.map((m) => (m.parent as THREE.Object3D).position.y);
    expect(ys[0]).toBeCloseTo(0, 10);
    expect(ys[1]).toBeCloseTo(-17, 10);
  });

  it('steps a paragraph by the line_separation and paragraph_separation of the theme (rich_text_label.cpp:2656)', async () => {
    vi.spyOn(sceneFontLoader, 'peekSceneFontMetrics').mockReturnValue(TEST_SCENE_FONT_METRICS);
    const renderer = await render({ text: 'Hi\nHo', bbcodeEnabled: false }, undefined, {
      constants: { line_separation: 8, paragraph_separation: 12 },
    });
    const ys = canvasMeshes(renderer).map((m) => m.parent!.position.y);
    expect(ys[1]! - ys[0]!).toBeCloseTo(-(17 + 8 + 12), 10);
  });

  it("each quad's own top edge is the raster's fixed 4px pad, carrying no font-anchor term of its own", async () => {
    const renderer = await renderWithSceneFont({ text: 'Hi', bbcodeEnabled: false });
    const mesh = canvasMeshes(renderer)[0]!;
    // Vertex order TL, TR, BL, BR; canvasTextPainter.ts's VERTICAL_PAD_PX is 4.
    expect(mesh.geometry.getAttribute('position').getY(0)).toBeCloseTo(4, 6);
  });
});

/**
 * `[img]`: `resolveExtResourcePath` resolves a `res://` path before any
 * `ExtResource` lookup, so these seed only the loader at the path the BBCode names.
 */
describe('<RichTextLabel> — [img]', () => {
  const IMG = 'res://logo.png';
  const ICON = `[img=10x10]${IMG}[/img]`;

  function fakeTexture(width: number, height: number): THREE.Texture {
    const tex = new THREE.Texture();
    (tex as unknown as { image: { width: number; height: number } }).image = { width, height };
    return tex;
  }

  /** What the solve tree gives a label once the image at `path` has loaded at this size. */
  function imageSlot(width: number, height: number, path = IMG): Partial<SolveNode> {
    return { textureSlots: { [path]: { x: width, y: height } } };
  }

  async function renderImage(
    text: string,
    textureSize: [number, number],
    rect: Rect2 = { x: 0, y: 0, w: 300, h: 200 },
    overrides: Partial<SolveNode> = imageSlot(...textureSize)
  ) {
    const fake = createFakeResourceLoader();
    fake.textures.seed(IMG, fakeTexture(...textureSize));
    const tree = (
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={[]}>
          <RichTextLabel
            {...painterEnv()}
            solveNode={solveNode('RTL', { text, bbcodeEnabled: true }, overrides)}
            rect={rect}
            renderOrder={5}
            slot={NODE_SLOT}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    return ReactThreeTestRenderer.create(tree);
  }

  // `.type` string, not `instanceof`: `@react-three/fiber` can construct
  // through another copy of `three`, so `instanceof THREE.MeshBasicMaterial`
  // can silently never match.
  function materialOf(mesh: THREE.Mesh): THREE.Material {
    return mesh.material as THREE.Material;
  }

  function imageMeshOf(renderer: Awaited<ReturnType<typeof renderImage>>): THREE.Mesh {
    const mesh = renderer.scene
      .findAllByType('Mesh')
      .find((m) => materialOf(m.instance as THREE.Mesh).type === 'MeshBasicMaterial');
    return mesh!.instance as THREE.Mesh;
  }

  it('draws no quad for an unauthored (natural-size) [img] when the SOLVE has not carried its size onto textureSlots yet', async () => {
    const renderer = await renderImage(`[img]${IMG}[/img]`, [64, 64], undefined, {});
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it("draws an unauthored (natural-size) [img] at the texture's own size, once buildSolveTree.ts carries it on textureSlots", async () => {
    const renderer = await renderImage(`[img]${IMG}[/img]`, [64, 64]);
    const mesh = imageMeshOf(renderer);
    const geometry = mesh.geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBe(64);
    expect(geometry.parameters.height).toBe(64);
  });

  it("draws a quad sized to the authored width×height, regardless of the texture's own natural size", async () => {
    const renderer = await renderImage(`[img=40x20]${IMG}[/img]`, [64, 64]);
    const mesh = imageMeshOf(renderer);
    const geometry = mesh.geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBe(40);
    expect(geometry.parameters.height).toBe(20);
  });

  it.each([
    { atlas: false, region: '', rect: [0, 0, 40, 20], repeat: [1, 1], offset: [0, 0] },
    { atlas: false, region: '1,1,8.75,6.75', rect: [16, 7, 8, 6], repeat: [2, 1.5], offset: [0.25, -0.75] },
    { atlas: true, region: '', rect: [19, 9, 2, 2], repeat: [0.5, 0.5], offset: [0.25, 0.5] },
    { atlas: true, region: '0,1,2,2', rect: [20, 9, 1, 2], repeat: [0.25, 0.5], offset: [0.25, 0.5] },
  ])('pads the reported image before clipping the saved atlas ($atlas, $region)', async (expected) => {
    const path = 'res://noise.tres';
    const fake = createFakeResourceLoader();
    const noise = { id: 'sheet', type: 'NoiseTexture2D', data: { width: '128', height: '48' } };
    fake.resources.seed(path, {
      resourceType: expected.atlas ? 'AtlasTexture' : noise.type,
      extResources: [],
      subResources: expected.atlas ? [noise] : [],
      properties: expected.atlas
        ? { atlas: 'SubResource("sheet")', region: 'Rect2(1,0,2,2)', margin: 'Rect2(1,1,2,2)' }
        : noise.data,
    });
    const region = expected.region && ` region=${expected.region}`;
    const text = `[img width=40 height=20 pad=true${region}]${path}[/img]`;
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture');
    try {
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={fake.loader}>
          <RichTextLabel
            {...painterEnv()}
            solveNode={solveNode('RTL', { text, bbcodeEnabled: true }, imageSlot(128, 48, path))}
            rect={{ x: 0, y: 0, w: 300, h: 200 }}
            renderOrder={5}
          />
        </ResourceLoaderProvider>
      );
      expect(crop).not.toHaveBeenCalled();
      const mesh = imageMeshOf(renderer);
      const { width, height } = (mesh.geometry as THREE.PlaneGeometry).parameters;
      const { x, y } = mesh.parent!.position;
      expect([x, -y, width, height]).toEqual(expected.rect);
      const map = (mesh.material as THREE.MeshBasicMaterial).map!;
      expect(map.source).toBe(texture2DPlaceholder().source);
      expect(map.repeat.toArray()).toEqual(expected.repeat);
      expect(map.offset.toArray()).toEqual(expected.offset);
      await renderer.unmount();
    } finally {
      crop.mockRestore();
    }
  });

  it('clears a padded region on the same loaded image without replacing its view', async () => {
    const fake = createFakeResourceLoader();
    fake.textures.seed(IMG, fakeTexture(64, 32));
    const scene = (region: string) => (
      <ResourceLoaderProvider loader={fake.loader}>
        <RichTextLabel
          {...painterEnv()}
          solveNode={solveNode(
            'RTL',
            { text: `[img width=40 height=20 pad=true${region}]${IMG}[/img]`, bbcodeEnabled: true },
            imageSlot(64, 32)
          )}
          rect={{ x: 0, y: 0, w: 300, h: 200 }}
          renderOrder={5}
        />
      </ResourceLoaderProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(scene(' region=8,4,16,8'));
    const map = () => (imageMeshOf(renderer).material as THREE.MeshBasicMaterial).map!;
    const original = map();
    expect(original.repeat.toArray()).toEqual([0.25, 0.25]);
    expect((imageMeshOf(renderer).geometry as THREE.PlaneGeometry).parameters).toMatchObject({
      width: 16,
      height: 8,
    });
    await renderer.update(scene(''));
    expect(map().uuid).toBe(original.uuid);
    expect(map().repeat.toArray()).toEqual([1, 1]);
    expect(map().offset.toArray()).toEqual([0, 0]);
    expect((imageMeshOf(renderer).geometry as THREE.PlaneGeometry).parameters).toMatchObject({
      width: 40,
      height: 20,
    });
    await renderer.unmount();
  });

  // `clip_contents` clips every glyph, image and underline to the control's own rect
  // (`control.cpp:3948`), and RichTextLabel's constructor turns it on (`rich_text_label.cpp:8225`).
  describe('clip_contents', () => {
    const TEXT = `[u]Hi[/u] [img=40x20]${IMG}[/img]`;

    async function clipPlaneCounts(properties: Record<string, unknown>): Promise<number[]> {
      const fake = createFakeResourceLoader();
      fake.textures.seed(IMG, fakeTexture(64, 64));
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={fake.loader}>
          <SceneResourcesProvider internalResources={[]} externalResources={[]}>
            <RichTextLabel
              {...painterEnv()}
              solveNode={solveNode(
                'RTL',
                { text: TEXT, bbcodeEnabled: true, ...properties },
                imageSlot(64, 64)
              )}
              rect={{ x: 0, y: 0, w: 300, h: 200 }}
              renderOrder={5}
            />
          </SceneResourcesProvider>
        </ResourceLoaderProvider>
      );
      return renderer.scene
        .findAllByType('Mesh')
        .map((found) => found.instance as THREE.Mesh)
        .map((mesh) => bundledRunOf(mesh)?.clippingPlanes ?? (mesh.material as THREE.Material).clippingPlanes)
        .map((planes) => planes?.length ?? 0);
    }

    it('gives the text, the underline and the image the label’s own four planes by default', async () => {
      const counts = await clipPlaneCounts({});
      expect(counts.length).toBeGreaterThanOrEqual(3);
      expect(new Set(counts)).toEqual(new Set([4]));
    });

    it('gives them the inherited planes, none here, with clipContents false', async () => {
      expect(new Set(await clipPlaneCounts({ clipContents: false }))).toEqual(new Set([0]));
    });
  });

  it('draws it at its natural size when the value form is a lone width and only a REGION is also present (aspect from the region, not the texture)', async () => {
    const renderer = await renderImage(`[img=40 region=0,0,80,40]${IMG}[/img]`, [64, 64]);
    const mesh = imageMeshOf(renderer);
    const geometry = mesh.geometry as THREE.PlaneGeometry;
    // region 80x40 (2:1) at width 40 -> height 20 (rich_text_label.cpp:4130-4134, float arithmetic).
    expect(geometry.parameters.width).toBe(40);
    expect(geometry.parameters.height).toBe(20);
  });

  it('draws nothing (never throws) for a sized [img] whose texture has not resolved yet', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={[]}>
          <RichTextLabel
            {...painterEnv()}
            solveNode={solveNode(
              'RTL',
              { text: `[img=10x10]${IMG}[/img]`, bbcodeEnabled: true },
              imageSlot(10, 10)
            )}
            rect={{ x: 0, y: 0, w: 300, h: 200 }}
            renderOrder={5}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('modulates by color= times the walker tint once the texture has loaded', async () => {
    const fake = createFakeResourceLoader();
    fake.textures.seed(IMG, fakeTexture(10, 10));
    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={[]}>
          <RichTextLabel
            {...painterEnv()}
            tint={painterTint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })}
            solveNode={solveNode(
              'RTL',
              { text: `[img=10x10 color=#e0a030]${IMG}[/img]`, bbcodeEnabled: true },
              imageSlot(10, 10)
            )}
            rect={{ x: 0, y: 0, w: 300, h: 200 }}
            renderOrder={5}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    const mat = imageMeshOf(renderer).material as THREE.MeshBasicMaterial;
    const expected = expectedLinear(0.5 * (0xe0 / 255), 0.5 * (0xa0 / 255), 0.5 * (0x30 / 255));
    expect(mat.color.r).toBeCloseTo(expected.r, 5);
    expect(mat.color.g).toBeCloseTo(expected.g, 5);
    expect(mat.color.b).toBeCloseTo(expected.b, 5);
  });

  it("windows region= as a UV crop, normalised against the LOADED texture's own pixel size", async () => {
    const renderer = await renderImage(`[img=20x10 region=8,4,16,8]${IMG}[/img]`, [64, 32]);
    const map = imageMeshOf(renderer).material as THREE.MeshBasicMaterial;
    const texture = map.map!;
    // repeat = region size / texture size; offset.y flips, since three's V is bottom-up and Godot's region.y top-down.
    expect(texture.repeat.x).toBeCloseTo(16 / 64, 6);
    expect(texture.repeat.y).toBeCloseTo(8 / 32, 6);
    expect(texture.offset.x).toBeCloseTo(8 / 64, 6);
    expect(texture.offset.y).toBeCloseTo(1 - (4 + 8) / 32, 6);
  });

  it('draws no text run for an [img]-only paragraph: the placeholder character never reaches TextRun', async () => {
    const renderer = await renderImage(`[img=10x10]${IMG}[/img]`, [64, 64]);
    expect(bundledRuns(renderer.scene)).toHaveLength(0);
  });

  it('draws both a preceding text run and the image on the same line', async () => {
    const renderer = await renderImage(`hi[img=10x10]${IMG}[/img]`, [64, 64]);
    const meshes = renderer.scene.findAllByType('Mesh').map((m) => m.instance as THREE.Mesh);
    expect(bundledRuns(renderer.scene)).toHaveLength(1);
    expect(meshes.some((mesh) => bundledRunOf(mesh) === undefined)).toBe(true);
  });

  // rich_text_label.cpp:1071-1073,1155,1202
  it.each([
    {
      name: 'the text over an image, whose texture can mount last',
      text: `${ICON}hi`,
      draws: ['image', 'hi'],
    },
    { name: 'the text over a rule', text: '[hr width=20]hi', draws: ['quad', 'hi'] },
    {
      name: 'an image over the outline of the text beside it',
      text: `[outline_size=8]hi[/outline_size]${ICON}`,
      draws: ['outline hi', 'image', 'hi'],
    },
    {
      name: 'an image over the text and the underline of the line before',
      text: `[u]hi[/u]\n${ICON}`,
      draws: ['hi', 'quad', 'image'],
    },
    {
      name: 'the outline and the text of a line over an image of the line before',
      text: `${ICON}\n[outline_size=8]hi[/outline_size]`,
      draws: ['image', 'outline hi', 'hi'],
    },
    {
      name: 'the underline of the text around an image over the image',
      text: `[u]a${ICON}b[/u]`,
      draws: ['image', 'a', 'b', 'quad', 'quad', 'quad'],
    },
  ])('draws $name', async ({ text, draws }) => {
    expect(drawsOf(await renderImage(text, [64, 64]))).toEqual(draws);
  });

  it('keeps the image at the canvas key of the text, which three sorts by first', async () => {
    const renderer = await renderImage(`${ICON}hi`, [64, 64]);
    const text = meshesOf(renderer).find((mesh) => bundledRunOf(mesh));
    expect(nearestGroupOrder(imageMeshOf(renderer))).toBe(nearestGroupOrder(text!));
  });
});

describe('<RichTextLabel> with a normal box (rich_text_label.cpp:2561)', () => {
  const RED = { r: 1, g: 0, b: 0, a: 1 };
  const normal = flatStyleBox(RED, { contentMargin: { left: 10, top: 12, right: 14, bottom: 5 } });
  const RECT: Rect2 = { x: 0, y: 0, w: 184, h: 60 };

  /** The world place of the first text run. */
  const textOriginOf = (renderer: Awaited<ReturnType<typeof render>>) => {
    const text = meshesOf(renderer).find((mesh) => bundledRunOf(mesh) !== undefined)!;
    const { x, y } = text.getWorldPosition(new THREE.Vector3());
    return [x, y];
  };

  it('draws the box over the whole control, before the text', async () => {
    const renderer = await render({ text: 'Hello' }, RECT, { styleBoxes: { normal } });
    const [box, text] = meshesOf(renderer);
    box!.geometry.computeBoundingBox();
    const { min, max } = box!.geometry.boundingBox!;
    expect([min.x, min.y, max.x, max.y]).toEqual([0, 0, RECT.w, RECT.h]);
    expect(bundledRunOf(text!)).toBeDefined();
  });

  it('draws the box of a label with no text', async () => {
    expect(meshesOf(await render({ text: '' }, RECT, { styleBoxes: { normal } }))).toHaveLength(1);
  });

  it('starts the text inside the margins of the box', async () => {
    const renderer = await render({ text: 'Hello' }, RECT, { styleBoxes: { normal } });
    expect(textOriginOf(renderer)).toEqual([10, -12]);
  });

  it('wraps the text beside its bar inside the margins, and keeps the bar at the edge of the control', async () => {
    const text = 'Wave rift over quiet stone and amber light';
    const renderer = await render({ text }, RECT, { styleBoxes: { normal } });
    const lines = bundledRuns(renderer.scene).map((run) => run.layout.lines[0]!.text.trim());
    expect(lines).toEqual(['Wave rift over', 'quiet stone and']);
    const [track] = barMeshesOf(meshesOf(renderer)).tracks;
    expect(track!.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(176, 6);
  });

  it('draws a rule at the exact place of its line, not on the whole pixel its glyphs floor to', async () => {
    const fractional = flatStyleBox(RED, { contentMargin: { left: 6.25, top: 4.75, right: 0, bottom: 0 } });
    const topOf = async (overrides: Partial<SolveNode>) => {
      const renderer = await render({ text: '[hr align=left]', bbcodeEnabled: true }, RECT, overrides);
      const rule = meshesOf(renderer).find((mesh) => mesh.geometry.type === 'PlaneGeometry')!;
      return rule.getWorldPosition(new THREE.Vector3()).y;
    };
    expect(await topOf({ styleBoxes: { normal: fractional } })).toBeCloseTo((await topOf({})) - 4.75, 6);
  });

  it('draws the focus box in no state a scene loads in, since no Control has the focus (rich_text_label.cpp:2563)', async () => {
    expect(meshesOf(await render({ text: 'Hello' }, RECT, { styleBoxes: { focus: normal } }))).toHaveLength(
      1
    );
  });
});

describe('<RichTextLabel> scrollbar (rich_text_label.cpp:3801-3830)', () => {
  const TALL_BOX: Rect2 = { x: 0, y: 0, w: 160, h: 40 };
  const TEXT = 'Wave rift over quiet stone and amber light';

  /** The bar's track and grabber. */
  async function barMeshes(properties: Record<string, unknown>, rect: Rect2) {
    const renderer = await render({ text: TEXT, ...properties }, rect);
    return barMeshesOf(meshesOf(renderer));
  }

  it('draws the track and the grabber when the text is taller than the rect', async () => {
    const { tracks, grabbers } = await barMeshes({}, TALL_BOX);
    expect(tracks).toHaveLength(1);
    expect(grabbers).toHaveLength(1);
    // The bar's own origin is the rect's right edge less its 8px: x 152.
    expect(tracks[0]!.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(152, 6);
  });

  it('mirrors the bar to the left edge under an RTL layout', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <RichTextLabel
        {...painterEnv()}
        solveNode={solveNode('RTL', { text: TEXT }, { rtl: true })}
        rect={TALL_BOX}
        renderOrder={5}
        slot={NODE_SLOT}
      />
    );
    const [track] = barMeshesOf(meshesOf(renderer)).tracks;
    expect(track?.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(0, 6);
  });

  it('draws no bar when scroll_active is false', async () => {
    const { tracks } = await barMeshes({ scrollActive: false }, TALL_BOX);
    expect(tracks).toHaveLength(0);
  });

  it('draws no bar when the text fits the rect', async () => {
    const { tracks } = await barMeshes({}, { x: 0, y: 0, w: 160, h: 80 });
    expect(tracks).toHaveLength(0);
  });
});

describe('<RichTextLabel> visible_characters (rich_text_label.cpp:943-947,668-671)', () => {
  const TEXT = 'Hello world';

  /** The text meshes, one per drawn line and run. */
  async function textMeshCount(properties: Record<string, unknown>, rect: Rect2) {
    const renderer = await render({ text: TEXT, ...properties }, rect);
    return bundledRuns(renderer.scene).length;
  }

  it('draws no mesh at zero characters', async () => {
    expect(await textMeshCount({ visibleCharacters: 0 }, { x: 0, y: 0, w: 300, h: 100 })).toBe(0);
  });

  it('draws the whole text at -1 characters', async () => {
    expect(await textMeshCount({ visibleCharacters: -1 }, { x: 0, y: 0, w: 75, h: 100 })).toBe(2);
  });

  // `Hello wor` fits the 75px rect on one line and `Hello world` does not. Before Shaping shapes only
  // the prefix, so it keeps one line. After Shaping wraps the whole text and hides glyphs, so "wor" stays on line two.
  it('wraps the shown prefix again under Before Shaping and not under After Shaping', async () => {
    const rect = { x: 0, y: 0, w: 75, h: 100 };
    expect(await textMeshCount({ visibleCharacters: 9, visibleCharactersBehavior: 0 }, rect)).toBe(1);
    expect(await textMeshCount({ visibleCharacters: 9, visibleCharactersBehavior: 1 }, rect)).toBe(2);
  });

  // The parser counted 12 characters (an `[img]` Godot never loaded included), the text draws 11. A ratio written
  // last takes the characters it draws: 11 * 0.82 is 9, so one line. Without the ratio, 12 shows everything.
  it('derives the characters of a ratio from the text it draws', async () => {
    const rect = { x: 0, y: 0, w: 75, h: 100 };
    const staleCount = { visibleCharacters: 12, visibleRatio: 0.82 };
    expect(await textMeshCount({ ...staleCount, visibleRatioDrives: true }, rect)).toBe(1);
    expect(await textMeshCount(staleCount, rect)).toBe(2);
  });

  // `unit-rich-text-label-visible-characters-follow.tscn`: the bar shows over text that fits.
  it('shows the bar over text that fits when scroll_following_visible_characters is set', async () => {
    const renderer = await render(
      { text: TEXT, scrollFollowingVisibleCharacters: true },
      { x: 0, y: 0, w: 300, h: 100 }
    );
    const { tracks } = barMeshesOf(meshesOf(renderer));
    expect(tracks).toHaveLength(1);
  });
});

describe('<RichTextLabel> — self_modulate', () => {
  it('tints the text with tint and the scroll bar with childTint', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <RichTextLabel
        {...painterEnv()}
        {...splitTints}
        solveNode={solveNode('RTL', { text: 'Wave rift over quiet stone and amber light' })}
        rect={{ x: 0, y: 0, w: 160, h: 40 }}
        renderOrder={5}
        slot={NODE_SLOT}
      />
    );
    const split = countTintSplit(renderer.scene);
    expect(split.own).toBeGreaterThan(0);
    // The track and the grabber.
    expect(split.child).toBe(2);
  });
});

describe('<RichTextLabel> shaping across an edit that keeps the runs', () => {
  const TEXT = 'Wave rift over quiet stone and amber light';
  const RECT: Rect2 = { x: 0, y: 0, w: 160, h: 200 };
  const AFTER_SHAPING = 1;
  const BEFORE_SHAPING = 0;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function painter(properties: Record<string, unknown>, rect: Rect2, overrides: Partial<SolveNode> = {}) {
    return (
      <RichTextLabel
        {...painterEnv()}
        solveNode={solveNode('RTL', { text: TEXT, ...properties }, overrides)}
        rect={rect}
        renderOrder={5}
        slot={NODE_SLOT}
      />
    );
  }

  /** The calls of each pass on the second render. */
  async function passesOnUpdate(first: React.JSX.Element, second: React.JSX.Element) {
    const renderer = await ReactThreeTestRenderer.create(first);
    const shapes = vi.spyOn(nativeSolver, 'shapeRichText');
    const runs = vi.spyOn(nativeSolver, 'styledTextRuns');
    await renderer.update(second);
    const passes = { shapes: shapes.mock.calls.length, runs: runs.mock.calls.length };
    await renderer.unmount();
    return passes;
  }

  /** The calls of each pass on an edit: the second render gets a new property bag and a new solve node. */
  function passesOnEdit(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    { rect = RECT, rectAfter = rect }: { rect?: Rect2; rectAfter?: Rect2 } = {}
  ) {
    return passesOnUpdate(painter(before, rect), painter(after, rectAfter));
  }

  it('builds no runs on a parent re-render that passes the same solve node', async () => {
    const node = solveNode('RTL', { text: TEXT });
    const rerendered = (renderOrder: number) => (
      <RichTextLabel
        {...painterEnv()}
        solveNode={node}
        rect={RECT}
        renderOrder={renderOrder}
        slot={NODE_SLOT}
      />
    );
    expect(await passesOnUpdate(rerendered(5), rerendered(6))).toEqual({ shapes: 0, runs: 0 });
  });

  it('shapes nothing on a visible_characters edit under a reveal after shaping', async () => {
    const reveal = { visibleCharactersBehavior: AFTER_SHAPING };
    const { shapes } = await passesOnEdit(
      { ...reveal, visibleCharacters: 5 },
      { ...reveal, visibleCharacters: 6 }
    );
    expect(shapes).toBe(0);
  });

  it('shapes nothing on a visible_ratio edit under a reveal after shaping', async () => {
    const reveal = { visibleCharactersBehavior: AFTER_SHAPING, visibleRatioDrives: true };
    const { shapes } = await passesOnEdit({ ...reveal, visibleRatio: 0.3 }, { ...reveal, visibleRatio: 0.6 });
    expect(shapes).toBe(0);
  });

  it('shapes only the shown prefix on a visible_characters edit before shaping, as Godot does', async () => {
    const reveal = { visibleCharactersBehavior: BEFORE_SHAPING };
    const { shapes } = await passesOnEdit(
      { ...reveal, visibleCharacters: 5 },
      { ...reveal, visibleCharacters: 6 }
    );
    expect(shapes).toBe(1);
  });

  it('shapes nothing before shaping when the count keeps the whole text', async () => {
    const reveal = { visibleCharactersBehavior: BEFORE_SHAPING };
    const { shapes } = await passesOnEdit(
      { ...reveal, visibleCharacters: 100 },
      { ...reveal, visibleCharacters: 200 }
    );
    expect(shapes).toBe(0);
  });

  it('shapes nothing and builds the runs once beside a scroll bar', async () => {
    const reveal = { visibleCharactersBehavior: AFTER_SHAPING };
    const tall = { rect: { x: 0, y: 0, w: 160, h: 40 } };
    const passes = await passesOnEdit(
      { ...reveal, visibleCharacters: 5 },
      { ...reveal, visibleCharacters: 6 },
      tall
    );
    expect(passes).toEqual({ shapes: 0, runs: 1 });
  });

  describe('shapes again when an input of the shape changes', () => {
    it('the text', async () => {
      expect((await passesOnEdit({}, { text: `${TEXT} too` })).shapes).toBeGreaterThan(0);
    });

    it('a [color] tag', async () => {
      const bbcode = (color: string) => ({ bbcodeEnabled: true, text: `[color=${color}]${TEXT}[/color]` });
      expect((await passesOnEdit(bbcode('red'), bbcode('blue'))).shapes).toBeGreaterThan(0);
    });

    it('theme_override_font_sizes/normal_font_size', async () => {
      const size = (px: number) => ({ themeOverrideFontSizes: { normal_font_size: px } });
      expect((await passesOnEdit(size(16), size(20))).shapes).toBeGreaterThan(0);
    });

    it('text_direction', async () => {
      expect((await passesOnEdit({}, { textDirection: 2 })).shapes).toBeGreaterThan(0);
    });

    it('the rect width', async () => {
      const wider = { rectAfter: { ...RECT, w: 200 } };
      expect((await passesOnEdit({}, {}, wider)).shapes).toBeGreaterThan(0);
    });

    it('the texture size of a %-form [img]', async () => {
      const image = 'res://logo.png';
      const loader = createFakeResourceLoader();
      loader.textures.seed(image, new THREE.Texture());
      const withTexture = (size: { x: number; y: number }) => (
        <ResourceLoaderProvider loader={loader.loader}>
          <SceneResourcesProvider internalResources={[]} externalResources={[]}>
            {painter({ bbcodeEnabled: true, text: `[img=50%]${image}[/img]` }, RECT, {
              textureSlots: { [image]: size },
            })}
          </SceneResourcesProvider>
        </ResourceLoaderProvider>
      );
      const { shapes } = await passesOnUpdate(withTexture({ x: 64, y: 64 }), withTexture({ x: 64, y: 32 }));
      expect(shapes).toBeGreaterThan(0);
    });
  });
});
