/**
 * `<TextEdit>` render contract: chrome, per-row text, `highlight_current_line` and the
 * `draw_tabs`/`draw_spaces` icons. Structure, tint and clip only: pixels are `pnpm ref:godot`'s job.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnInternalResource, TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { TextEdit } from './Component';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { countTintSplit, splitTints } from '../../../../r3f/controls/native/testing/tintSplit';
import type { TextEditProperties } from './types';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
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

// A run of the bundled face is a stub mesh that carries its props, so no test decodes the font.
vi.mock('../../../../r3f/controls/native/text/BundledCanvasRun', async () => ({
  default: (await import('../../../../r3f/controls/native/testing/bundledRunStub')).BundledRunStub,
}));

const RECT: Rect2 = { x: 0, y: 0, w: 300, h: 100 };

type Rendered = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

function solveNode(
  properties: Partial<TextEditProperties> = {},
  internalResources: readonly TscnInternalResource[] = []
): SolveNode {
  const node: TscnNode = controlNode('MyTextEdit', 'TextEdit', { name: 'MyTextEdit', ...properties });
  return withThemeItems({
    ...emptySolveNode(),
    path: 'MyTextEdit',
    node,
    resources: { externalResources: [], internalResources },
  });
}

/** Every `<StyleBoxQuad>` mesh carries a `color` vertex attribute; text/icon quads do not. */
function findChromeMesh(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .find((m) => (m.geometry as THREE.BufferGeometry).attributes.color !== undefined);
}

function findFillColor(mesh: THREE.Mesh): { r: number; g: number; b: number; a: number } {
  const color = (mesh.geometry as THREE.BufferGeometry).attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < color.count; i++) {
    if (color.getX(i) > 0.0001) {
      return { r: color.getX(i), g: color.getY(i), b: color.getZ(i), a: color.getW(i) };
    }
  }
  throw new Error('no fill vertex found in chrome mesh');
}

/** A plain `<ControlQuad>` (highlight rect or a tab/space icon): `MeshBasicMaterial`, no `color` vertex attribute, no text run. */
function findPlainQuads(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter(
      (m) =>
        (m.geometry as THREE.BufferGeometry).attributes.color === undefined && bundledRunOf(m) === undefined
    );
}

describe('<TextEdit> — chrome', () => {
  afterEach(() => controlSolverRegistry.clear());

  it('draws the default-theme "normal" StyleBox (shared with LineEdit) while editable', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    const fill = findFillColor(findChromeMesh(renderer.scene)!);
    expect(fill.r).toBeCloseTo(0.1, 5);
    expect(fill.a).toBeCloseTo(0.6, 5);
  });

  it('switches to the "read_only" StyleBox once editable=false', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ editable: false })} rect={RECT} renderOrder={0} />
    );
    const fill = findFillColor(findChromeMesh(renderer.scene)!);
    expect(fill.a).toBeCloseTo(0.3, 5);
  });
});

describe('<TextEdit> — per-line text', () => {
  it('draws one TextRun mesh per buffer line when unwrapped (wrap_mode NONE)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'a\nb\nc' })} rect={RECT} renderOrder={0} />
    );
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(3);
  });

  it('still advances one full row for a blank buffer line — a blank line is not zero rows', async () => {
    const withBlank = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'a\n\nc' })} rect={RECT} renderOrder={0} />
    );
    const withoutBlank = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'a\nc' })} rect={RECT} renderOrder={0} />
    );
    // Every buffer line, the empty one too, draws its own TextRun mesh, so the
    // count alone cannot tell a collapsed blank line. The row Y offsets prove the
    // blank line still takes a whole row.
    expect(bundledRunMeshes(withBlank.scene)).toHaveLength(3);
    const yOffsets = (scene: Rendered['scene']) =>
      scene
        .findAllByType('Group')
        .map((g) => g.instance)
        .filter((g) => g.children.some((child) => bundledRunOf(child) !== undefined))
        .map((g) => g.position.y)
        .sort((a, b) => b - a);
    const blankRows = yOffsets(withBlank.scene);
    const denseRows = yOffsets(withoutBlank.scene);
    // three's Y is negated Godot px: row 2 ('c' after the blank line) sits a
    // whole row further down than row 1 ('c' with no blank line before it).
    expect(blankRows[2]).toBeLessThan(denseRows[1]!);
  });

  it('draw_control_chars draws a hex-code box for an unshapeable control character instead of dropping it silently', async () => {
    const dropped = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'AB' })} rect={RECT} renderOrder={0} />
    );
    const boxed = await ReactThreeTestRenderer.create(
      <TextEdit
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

  it('wraps one long line into multiple rows once wrap_mode is BOUNDARY(1)', async () => {
    const longText = 'a repeated word wrap word wrap word wrap word wrap word wrap';
    const off = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: longText })} rect={RECT} renderOrder={0} />
    );
    const wrapped = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: longText, wrapMode: 1 })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(bundledRunMeshes(off.scene)).toHaveLength(1);
    expect(bundledRunMeshes(wrapped.scene).length).toBeGreaterThan(1);
  });

  it('forwards renderOrder to the chrome mesh and every text mesh', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'a\nb' })} rect={RECT} renderOrder={9} />
    );
    expect(findChromeMesh(renderer.scene)!.renderOrder).toBe(9);
    for (const mesh of bundledRunMeshes(renderer.scene)) expect(mesh.renderOrder).toBe(9);
  });
});

describe('<TextEdit> — highlight_current_line', () => {
  it('draws no highlight rect when highlight_current_line is unset', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'a' })} rect={RECT} renderOrder={0} />
    );
    expect(findPlainQuads(renderer.scene)).toHaveLength(0);
  });

  it('draws exactly one highlight rect, at the top-left of the widget (row 0, caret is always there)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'a\nb', highlightCurrentLine: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const quads = findPlainQuads(renderer.scene);
    expect(quads).toHaveLength(1);
  });
});

describe('<TextEdit> — minimap_draw', () => {
  const RECT_240X84: Rect2 = { x: 0, y: 0, w: 240, h: 84 };

  function minimapQuads(properties: Partial<TextEditProperties>) {
    return ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode(properties)} rect={RECT_240X84} renderOrder={0} />
    ).then((renderer) => findPlainQuads(renderer.scene));
  }

  it('draws no quad without minimap_draw', async () => {
    expect(await minimapQuads({ text: 'one\ntwo' })).toHaveLength(0);
  });

  it('draws the view rectangle and one bar per word, 2 px high, at the strip', async () => {
    const quads = await minimapQuads({ text: 'one\ntwo', minimapDraw: true });
    const sizes = quads.map((quad) => {
      const { width, height } = (quad.geometry as THREE.PlaneGeometry).parameters as {
        width: number;
        height: number;
      };
      return [width, height];
    });
    expect(sizes).toEqual([
      [80, 9],
      [3, 2],
      [3, 2],
    ]);
  });
});

describe('<TextEdit> — draw_tabs / draw_spaces', () => {
  it('draws one icon quad per tab character when draw_tabs is set', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'a\tb\tc', drawTabs: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findPlainQuads(renderer.scene)).toHaveLength(2);
  });

  it('draws NO icon quads when draw_tabs/draw_spaces are both unset, even with tabs and spaces present', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'a\tb c' })} rect={RECT} renderOrder={0} />
    );
    expect(findPlainQuads(renderer.scene)).toHaveLength(0);
  });

  it('draws one icon quad per space character when draw_spaces is set', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'a b c', drawSpaces: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findPlainQuads(renderer.scene)).toHaveLength(2);
  });

  it.each([0, 4, 5, 30])(
    'centres the icon on the text of its row under a line_spacing of %i (text_edit.cpp:1713)',
    async (lineSpacing) => {
      const n = { ...solveNode({ text: 'a\tb', drawTabs: true }), constants: { line_spacing: lineSpacing } };
      const renderer = await ReactThreeTestRenderer.create(
        <TextEdit {...painterEnv()} solveNode={withThemeItems(n)} rect={RECT} renderOrder={0} />
      );
      const [icon] = findPlainQuads(renderer.scene);
      // The 8 px icon in 23 px of text, and `offset.y` of the run is the text top.
      const textTop = bundledRunMeshes(renderer.scene)[0]!.getWorldPosition(new THREE.Vector3()).y;
      expect(textTop - icon!.getWorldPosition(new THREE.Vector3()).y).toBe(8 + 8 / 2);
    }
  );
});

describe('<TextEdit> — tint composition', () => {
  it('applies the walker-composed tint to the chrome fill', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        tint={painterTint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })}
        solveNode={solveNode({})}
        rect={RECT}
        renderOrder={0}
      />
    );
    const fill = findFillColor(findChromeMesh(renderer.scene)!);
    // style_normal_color(0.1) * tint(0.5) = 0.05, in sRGB.
    expect(fill.r).toBeCloseTo(0.05, 4);
  });
});

describe('<TextEdit> — clipping', () => {
  it("clips its text to the WHOLE node rect (unlike LineEdit's content-rect-only clip)", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'a' })} rect={RECT} renderOrder={0} />
    );
    const planes = onlyBundledRun(renderer.scene).clippingPlanes!;
    expect(planes.length).toBeGreaterThanOrEqual(4);
    const insideWholeRectButPastLineEditContentMargin = new THREE.Vector3(RECT.w - 1, -1, 0);
    expect(planes.every((p) => p.distanceToPoint(insideWholeRectButPastLineEditContentMargin) >= 0)).toBe(
      true
    );
  });
});

describe('<TextEdit> — syntax_highlighter', () => {
  const CODE_HIGHLIGHTER: TscnInternalResource = {
    id: 'CH',
    type: 'CodeHighlighter',
    data: { keyword_colors: '{\n"if": Color(1, 0, 0, 1)\n}' },
  };

  it('splits a keyword-containing line into one TextRun mesh per colour run', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'if x', syntaxHighlighter: 'SubResource("CH")' }, [CODE_HIGHLIGHTER])}
        rect={RECT}
        renderOrder={0}
      />
    );
    // "if" (keyword_color) / " " (a space is `is_symbol`, so `symbol_color`) /
    // "x" (plain `font_color`): three colour changes, syntax_highlighter.cpp:391-401.
    const runs = bundledRuns(renderer.scene);
    expect(runs).toHaveLength(3);
    expect(runs[0]!.tint.r).not.toBeCloseTo(runs[2]!.tint.r, 2);
  });

  it('caps a highlighted colour at the read-only colour alpha while !editable (text_edit.cpp:1666-1668)', async () => {
    const draw = async (editable: boolean) => {
      const renderer = await ReactThreeTestRenderer.create(
        <TextEdit
          {...painterEnv()}
          solveNode={solveNode({ text: 'if x', editable, syntaxHighlighter: 'SubResource("CH")' }, [
            CODE_HIGHLIGHTER,
          ])}
          rect={RECT}
          renderOrder={0}
        />
      );
      return bundledRuns(renderer.scene)[0]!.tint.a;
    };
    expect(await draw(true)).toBe(1);
    expect(await draw(false)).toBeCloseTo(0.5, 4);
  });

  it('colours an unhighlighted run with font_color, not font_readonly_color, as the highlighter reads it (syntax_highlighter.cpp:421)', async () => {
    const draw = async (editable: boolean) => {
      const renderer = await ReactThreeTestRenderer.create(
        <TextEdit
          {...painterEnv()}
          solveNode={withThemeItems({
            ...solveNode({ text: 'if x', editable, syntaxHighlighter: 'SubResource("CH")' }, [
              CODE_HIGHLIGHTER,
            ]),
            colors: { font_readonly_color: { r: 0, g: 0, b: 1, a: 1 } },
          })}
          rect={RECT}
          renderOrder={0}
        />
      );
      return bundledRuns(renderer.scene)[2]!.tint;
    };
    const readOnly = await draw(false);
    const editable = await draw(true);
    expect([readOnly.r, readOnly.g, readOnly.b]).toEqual([editable.r, editable.g, editable.b]);
  });

  it('paints one plain-font_color run per row when no syntax_highlighter is set', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'if x' })} rect={RECT} renderOrder={0} />
    );
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(1);
  });

  it('tints a drawn tab/space icon with the SAME per-glyph colour as the text, not a fixed font_color (text_edit.cpp:1674,1714)', async () => {
    // A tab is `is_symbol` too, so it colours through `symbol_color` (left at its
    // near-black default here) rather than inheriting the preceding keyword's.
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'if\tx', drawTabs: true, syntaxHighlighter: 'SubResource("CH")' }, [
          CODE_HIGHLIGHTER,
        ])}
        rect={RECT}
        renderOrder={0}
      />
    );
    const tabIcon = findPlainQuads(renderer.scene)[0]!;
    expect((tabIcon.material as THREE.MeshBasicMaterial).color.r).toBeLessThan(0.05);
  });

  it('ignores an unresolvable syntax_highlighter ref and falls back to one plain run', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'if x', syntaxHighlighter: 'SubResource("missing")' }, [])}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(1);
  });
});

describe('<TextEdit> — RTL layout', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('places each row by its OWN width from the trailing edge (text_edit.cpp:1490-1494)', async () => {
    // The two rows differ in length, so a single mirrored band value cannot
    // produce both: each must step back by its own shaped width.
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={{ ...solveNode({ text: 'Wave rift over quiet stone\nAmber' }), rtl: true }}
        rect={RECT}
        renderOrder={0}
      />
    );
    const xs = bundledRunMeshes(renderer.scene).map((m) => m.getWorldPosition(new THREE.Vector3()).x);
    expect(xs.length).toBe(2);
    expect(xs[0]).toBeLessThan(xs[1]!);
    expect(xs[1]).toBeLessThan(RECT.w);
  });

  it('stacks every row flush at the band start under LTR', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: 'Wave rift over quiet stone\nAmber' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const xs = bundledRunMeshes(renderer.scene).map((m) => m.getWorldPosition(new THREE.Vector3()).x);
    expect(xs[0]).toBeCloseTo(xs[1]!, 5);
  });
});

describe('<TextEdit> — text clip band', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('clips the text to the control itself, wherever the control sits', async () => {
    // `useWorldClipPlanes` composes its argument with the anchor's own world
    // matrix, so the band must be control-local: a rect carrying the control's
    // offset would clip at twice that offset and hide the text outright.
    const planesOf = async (rect: Rect2) => {
      const renderer = await ReactThreeTestRenderer.create(
        <TextEdit
          {...painterEnv()}
          solveNode={solveNode({ text: 'Wave rift' })}
          rect={rect}
          renderOrder={0}
        />
      );
      const mesh = bundledRunMeshes(renderer.scene)[0]!;
      return ((mesh.material as THREE.ShaderMaterial).clippingPlanes ?? []).map((p) => p.constant);
    };
    expect(await planesOf({ x: 0, y: 200, w: 300, h: 100 })).toEqual(
      await planesOf({ x: 0, y: 0, w: 300, h: 100 })
    );
  });
});

describe('<TextEdit> — placeholder_text', () => {
  afterEach(() => controlSolverRegistry.clear());

  const opacityOf = (mesh: THREE.Mesh) => bundledRunOf(mesh)!.tint.a;

  async function render(properties: Partial<TextEditProperties>, node: Partial<SolveNode> = {}) {
    return ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={{ ...solveNode(properties), ...node }}
        rect={RECT}
        renderOrder={0}
      />
    );
  }

  it('draws an empty buffer as its placeholder at font_placeholder_color (text_edit.cpp:1350-1352)', async () => {
    const meshes = bundledRunMeshes((await render({ text: '', placeholderText: 'Type here' })).scene);
    expect(meshes).toHaveLength(1);
    const tint = bundledRunOf(meshes[0]!)!.tint;
    expect(tint.r).toBeCloseTo(0.875, 5);
    expect(opacityOf(meshes[0]!)).toBeCloseTo(0.6, 5);
  });

  it('draws real text at font_color and no placeholder once the buffer holds text', async () => {
    const meshes = bundledRunMeshes((await render({ text: 'Ada', placeholderText: 'Type here' })).scene);
    expect(meshes).toHaveLength(1);
    expect(opacityOf(meshes[0]!)).toBeCloseTo(1, 5);
  });

  it('keeps font_placeholder_color while read-only: the placeholder test wins over editable (:1350-1352)', async () => {
    const meshes = bundledRunMeshes((await render({ placeholderText: 'x', editable: false })).scene);
    expect(opacityOf(meshes[0]!)).toBeCloseTo(0.6, 5);
  });

  it('breaks a placeholder at its newline into one row each', async () => {
    expect(bundledRunMeshes((await render({ placeholderText: 'a\nb' })).scene)).toHaveLength(2);
  });

  it('wraps a placeholder at wrap_mode BOUNDARY (text_edit.cpp:3333)', async () => {
    const placeholderText = 'a repeated word wrap word wrap word wrap word wrap word wrap';
    expect(bundledRunMeshes((await render({ placeholderText })).scene)).toHaveLength(1);
    expect(bundledRunMeshes((await render({ placeholderText, wrapMode: 1 })).scene).length).toBeGreaterThan(
      1
    );
  });

  it('paints the placeholder past a syntax_highlighter, whose colour map is empty for an empty line', async () => {
    const highlighter: TscnInternalResource = {
      id: 'CH',
      type: 'CodeHighlighter',
      data: { keyword_colors: '{\n"if": Color(1, 0, 0, 1)\n}' },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ placeholderText: 'if x', syntaxHighlighter: 'SubResource("CH")' }, [
          highlighter,
        ])}
        rect={RECT}
        renderOrder={0}
      />
    );
    const meshes = bundledRunMeshes(renderer.scene);
    expect(meshes).toHaveLength(1);
    expect(opacityOf(meshes[0]!)).toBeCloseTo(0.6, 5);
  });

  it('draws a tab icon over a placeholder tab in the placeholder colour', async () => {
    const icons = findPlainQuads((await render({ placeholderText: 'a\tb', drawTabs: true })).scene);
    const iconOpacities = icons.map((quad) => (quad.material as THREE.MeshBasicMaterial).opacity);
    expect(iconOpacities).toContain(0.6);
  });

  it('places a placeholder row from the trailing edge under RTL, as buffer text is', async () => {
    const x = (mesh: THREE.Mesh) => mesh.getWorldPosition(new THREE.Vector3()).x;
    const ltr = bundledRunMeshes((await render({ placeholderText: 'Amber' })).scene);
    const rtl = bundledRunMeshes((await render({ placeholderText: 'Amber' }, { rtl: true })).scene);
    expect(x(rtl[0]!)).toBeGreaterThan(x(ltr[0]!));
  });
});

describe('<TextEdit> — glyphs past the end margin', () => {
  afterEach(() => controlSolverRegistry.clear());

  const glyphCount = (scene: Rendered['scene']) =>
    bundledRuns(scene).reduce((sum, run) => sum + inkedGlyphCount(run), 0);

  async function render(text: string) {
    return ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text })} rect={RECT} renderOrder={0} />
    );
  }

  it('drops the glyphs of an overflowing row that Godot skips (text_edit.cpp:1724)', async () => {
    const fits = 'abcdefghij';
    expect(glyphCount((await render(fits)).scene)).toBe(fits.length);
    expect(glyphCount((await render(fits.repeat(10))).scene)).toBeLessThan(fits.length * 10);
  });

  it('draws no tab icon past the glyph where the walk stops', async () => {
    const text = `${'a'.repeat(60)}\t`;
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text, drawTabs: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(findPlainQuads(renderer.scene)).toHaveLength(0);
  });
});

/** Every `<StyleBoxQuad>` mesh: the panel, and a track and a grabber for each scroll bar. */
function chromeMeshCount(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter((m) => (m.geometry as THREE.BufferGeometry).attributes.color !== undefined).length;
}

const PANEL_MESHES = 1;
const BAR_MESHES = 2;
const SIX_LINES = 'one\ntwo\nthree\nfour\nfive\nsix';

describe('<TextEdit> — scroll bars (text_edit.cpp:8587-8656)', () => {
  it('draws one vertical bar, a track and a grabber, for six rows in 100 px', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: SIX_LINES })} rect={RECT} renderOrder={0} />
    );
    expect(chromeMeshCount(renderer.scene)).toBe(PANEL_MESHES + BAR_MESHES);
  });

  it('draws no bar for two rows', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} solveNode={solveNode({ text: 'one\ntwo' })} rect={RECT} renderOrder={0} />
    );
    expect(chromeMeshCount(renderer.scene)).toBe(PANEL_MESHES);
  });

  it('draws no bar under scroll_fit_content_height', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        solveNode={solveNode({ text: SIX_LINES, fitContentHeight: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(chromeMeshCount(renderer.scene)).toBe(PANEL_MESHES);
  });
});

describe('<TextEdit> — self_modulate', () => {
  it('tints the box with tint and the text, caret and current line with childTint', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit
        {...painterEnv()}
        {...splitTints}
        solveNode={solveNode({
          text: 'hello',
          highlightCurrentLine: true,
          caretDrawWhenEditableDisabled: true,
          editable: false,
        })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(countTintSplit(renderer.scene)).toEqual({ own: 1, child: 3 });
  });
});

describe('<TextEdit> — caret', () => {
  async function renderCaret(caretWidth: number, scale: number, drawnWidthPx: number, rect: Rect2 = RECT) {
    const base = solveNode({ text: 'hello', caretDrawWhenEditableDisabled: true, editable: false });
    const node = { ...base, constants: { ...base.constants, caret_width: caretWidth } };
    const renderer = await ReactThreeTestRenderer.create(
      <TextEdit {...painterEnv()} theme={nativeTheme(scale)} solveNode={node} rect={rect} renderOrder={0} />
    );
    const caret = renderer.scene
      .findAllByType('Mesh')
      .map((found) => found.instance as THREE.Mesh)
      .find((mesh) => (mesh.geometry as THREE.PlaneGeometry).parameters?.width === drawnWidthPx);
    return { caret, run: bundledRunMeshes(renderer.scene)[0] };
  }

  it('sorts the caret after the row text, over its first glyph (text_edit.cpp:1764)', async () => {
    const { caret, run } = await renderCaret(4, 1, 4);
    expect(caret!.renderOrder).toBeGreaterThan(run!.renderOrder);
  });

  it('scales caret_width by the theme scale (text_edit.cpp:1766): 3 at scale 2 draws 6 px', async () => {
    const { caret } = await renderCaret(3, 2, 6);
    expect(caret).toBeDefined();
  });

  it('clips the caret to the node rect, as `text_ci` clips it (text_edit.cpp:932-936)', async () => {
    const { caret } = await renderCaret(4, 1, 4, { x: 0, y: 0, w: 200, h: 10 });
    const planes = (caret!.material as THREE.Material).clippingPlanes ?? [];
    const belowTheNode = new THREE.Vector3(10, -15, 0);
    expect(planes.some((plane) => plane.distanceToPoint(belowTheNode) < 0)).toBe(true);
  });
});
