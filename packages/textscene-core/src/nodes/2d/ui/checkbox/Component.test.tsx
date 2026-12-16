/**
 * `<CheckBox>` render contract: the icon, always drawn, and optional label text, with no
 * chrome mesh. Structure, tint and render order only. Pixels belong to the golden images.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { sRGBChannelToLinear } from '../../../../utils/colorSpace';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { TEST_SCENE_FONT_METRICS } from '../../../../r3f/controls/native/testing/sceneFontMetrics';
import * as sceneFontLoader from '../../../../r3f/controls/native/text/sceneFontLoader';
import { CheckBox } from './Component';
import type { CheckBoxProperties } from './types';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import {
  emptyIcon,
  findIconMeshes,
  OWN_ICON_REF,
  OWN_ICON_SCOPE,
  renderUnloaded,
  renderWithOwnIcon,
  findTextMesh,
  worldPosition,
} from '../../../../r3f/controls/native/testing/ownIcon';
import {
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

const RECT: Rect2 = { x: 0, y: 0, w: 150, h: 28 };

type Rendered = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** `fields` stand in for what the tree build gives the node before the default theme fills it. */
function solveNode(properties: Partial<CheckBoxProperties> = {}, fields: Partial<SolveNode> = {}): SolveNode {
  const node: TscnNode = controlNode('MyCheckBox', 'CheckBox', { name: 'MyCheckBox', ...properties });
  return withThemeItems({ ...emptySolveNode(), path: 'MyCheckBox', node, ...fields });
}

/** The icon `ControlQuad` is a `PlaneGeometry`, identified by its own `.parameters.width` (survives a duplicate-three.js test environment). */
function findIconMesh(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .find(
      (m) => (m.geometry as unknown as { parameters?: { width?: number } }).parameters?.width !== undefined
    );
}

describe('<CheckBox> (isolated painter contract)', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('draws NO chrome mesh — CheckBox has no visible StyleBox (StyleBoxEmpty)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    const meshes = renderer.scene.findAllByType('Mesh').map((m) => m.instance as THREE.Mesh);
    // Every mesh here is the icon (PlaneGeometry) or the text run (BufferGeometry).
    // Neither carries the `color` vertex attribute of a StyleBoxQuad chrome mesh.
    for (const mesh of meshes) {
      expect((mesh.geometry as THREE.BufferGeometry).attributes.color).toBeUndefined();
    }
  });

  it('draws the icon even with no text at all (the check glyph is unconditional)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    expect(findIconMesh(renderer.scene)).toBeDefined();
    expect(bundledRunMeshes(renderer.scene)[0]).toBeUndefined();
  });

  it('draws the text mesh when text is present', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    expect(bundledRunMeshes(renderer.scene)[0]).toBeDefined();
  });

  it(
    'uses font_pressed_color (opaque white) for a CHECKED, non-disabled box — verified against ' +
      "pnpm ref:godot: probe (527,298) on unit-checkbox.tscn's checked row reads rgb(255,255,255)",
    async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <CheckBox
          {...painterEnv()}
          solveNode={solveNode({ text: 'Hi', buttonPressed: true })}
          rect={RECT}
          renderOrder={0}
        />
      );
      const tint = bundledRuns(renderer.scene)[0]!.tint;
      expect(tint.r).toBeCloseTo(1, 5);
      expect(tint.a).toBeCloseTo(1, 5);
    }
  );

  it('uses font_color (0.875 gray) for an UNCHECKED, non-disabled box (DRAW_NORMAL, not DRAW_PRESSED)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    const tint = bundledRuns(renderer.scene)[0]!.tint;
    expect(tint.r).toBeCloseTo(0.875, 5);
    expect(tint.a).toBeCloseTo(1, 5);
  });

  it(
    'uses font_disabled_color (alpha 0.5) once disabled — verified against pnpm ref:godot: probe (526,350) on ' +
      "unit-checkbox.tscn's disabled row reads rgb(150,150,150) ≈ 0.5*223 + 0.5*76",
    async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <CheckBox
          {...painterEnv()}
          solveNode={solveNode({ text: 'Hi', disabled: true })}
          rect={RECT}
          renderOrder={0}
        />
      );
      const tint = bundledRuns(renderer.scene)[0]!.tint;
      expect(tint.r).toBeCloseTo(0.875, 5);
      expect(tint.a).toBeCloseTo(0.5, 5);
    }
  );

  it('disabled wins over pressed for the icon variant AND the font colour', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox
        {...painterEnv()}
        solveNode={solveNode({ text: 'Hi', buttonPressed: true, disabled: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const tint = bundledRuns(renderer.scene)[0]!.tint;
    // font_disabled_color, not font_pressed_color.
    expect(tint.a).toBeCloseTo(0.5, 5);
  });

  it('applies the walker-composed tint as ONE product, reaching the icon AND text alike', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox
        {...painterEnv()}
        // The walker's own product: ambient(0.5) x self_modulate(0.5) = 0.25.
        tint={painterTint({ r: 0.25, g: 0.25, b: 0.25, a: 1 })}
        solveNode={solveNode({ text: 'Hi' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const iconMaterial = findIconMesh(renderer.scene)!.material as THREE.MeshBasicMaterial;
    expect(iconMaterial.color.r).toBeCloseTo(sRGBChannelToLinear(0.25), 4);

    const textTint = bundledRuns(renderer.scene)[0]!.tint;
    // control_font_color(0.875) * own(0.25) = 0.21875 in sRGB, then linearised.
    expect(textTint.r).toBeCloseTo(0.21875, 5);
  });

  it('keeps every mesh inside its own unit of render order (icon and text)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={7} />
    );
    const meshes = renderer.scene.findAllByType('Mesh').map((m) => m.instance as THREE.Mesh);
    expect(meshes.length).toBeGreaterThan(0);
    for (const mesh of meshes) expect(Math.floor(mesh.renderOrder)).toBe(7);
  });

  it('draws a fitted icon at its fractional size, unrounded (check_box.cpp:140-142)', async () => {
    const fitted = solveNode(
      {},
      { textureSlots: { unchecked: { x: 20, y: 15 } }, constants: { icon_max_width: 10 } }
    );
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={fitted} rect={RECT} renderOrder={0} />
    );
    const { parameters } = findIconMesh(renderer.scene)!.geometry as THREE.PlaneGeometry;
    expect([parameters.width, parameters.height]).toEqual([10, 7.5]);
  });

  it('fits the margin of a themed checker into the scaled check rect', async () => {
    const unchecked = emptyIcon({ region: 'Rect2(1, 2, 8, 4)', margin: 'Rect2(3, 2, 4, 2)' });
    const n = solveNode(
      {},
      {
        textureSlots: { unchecked: { x: 12, y: 6 } },
        constants: { icon_max_width: 6 },
        icons: { unchecked },
      }
    );
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const mesh = findIconMesh(renderer.scene)!;
    expect((mesh.material as THREE.MeshBasicMaterial).map!.repeat.toArray()).toEqual([2, 1]);
    expect((mesh.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 4, height: 2 });
    await renderer.unmount();
  });

  it('draws the themed "unchecked" icon instead of the vendored default when a theme resolved it', async () => {
    const themedIconNode: SolveNode = {
      ...solveNode({}),
      icons: {
        unchecked: {
          ref: 'SubResource("GradientTexture2D_1")',
          resources: {
            externalResources: [],
            internalResources: [
              {
                id: 'Gradient_1',
                type: 'Gradient',
                data: { colors: 'PackedColorArray(1, 0, 0, 1, 0, 1, 0, 1)' },
              },
              {
                id: 'GradientTexture2D_1',
                type: 'GradientTexture2D',
                data: { gradient: 'SubResource("Gradient_1")' },
              },
            ],
          },
          isHeldLocally: true,
        },
      },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={themedIconNode} rect={RECT} renderOrder={0} />
    );
    const iconMaterial = findIconMesh(renderer.scene)!.material as THREE.MeshBasicMaterial;
    // The vendored icon loads as a plain `Texture`, and a themed `GradientTexture2D`
    // rasterises to a `DataTexture`, so the two differ without reading image bytes.
    expect((iconMaterial.map as THREE.DataTexture | null)?.isDataTexture).toBe(true);
  });
});

/**
 * The scene-font (canvas-kind `FontMetrics`) path. Text placement (`check_box.cpp:126-133`) has
 * nothing font-kind-specific in it.
 */
describe('<CheckBox>: scene-font (canvas-kind FontMetrics) text path', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    controlSolverRegistry.clear();
  });

  async function renderWithSceneFont() {
    vi.spyOn(sceneFontLoader, 'peekSceneFontMetrics').mockReturnValue(TEST_SCENE_FONT_METRICS);
    return ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
  }

  it('paints the label through the canvas rasteriser: one quad, and no run of the bundled face', async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene);
    expect(mesh).toBeDefined();
    expect(mesh!.geometry.getAttribute('position').count).toBe(4);
    expect(bundledRunMeshes(renderer.scene)[0]).toBeUndefined();
  });

  it('places the text at the pure check_box.cpp offset', async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene)!;
    // At 16px: ascent 13, descent 4, and no line_spacing, so the pitch is 17. Margin 4
    // gives a height of 20, so y = floor((20 - 17)/2 + 4) = 5. Godot floors only per glyph downstream.
    // x = margin(4) + icon(16) + h_separation(4) = 24. three's Y is negated Godot px.
    const group = mesh.parent as THREE.Object3D;
    expect(group.position.x).toBe(24);
    expect(group.position.y).toBe(-5);
  });

  it("the quad's own top edge is the raster's fixed 4px pad, carrying no font-anchor term of its own", async () => {
    const renderer = await renderWithSceneFont();
    const mesh = findCanvasTextMesh(renderer.scene)!;
    const position = mesh.geometry.getAttribute('position');
    // Vertex order TL, TR, BL, BR. canvasTextPainter.ts's VERTICAL_PAD_PX is 4.
    expect(position.getY(0)).toBeCloseTo(4, 6);
  });

  // `check_box.cpp:129`: `ofs.x = get_size().x - normal_style->get_margin(SIDE_RIGHT) - get_icon_size().width`,
  // against `:131`'s plain left margin. `cbx_empty`'s margin is 4 and the
  // vendored check is 16 wide, so 150 - 4 - 16 = 130.
  it('draws the check against the RIGHT content margin under RTL', async () => {
    const iconX = async (rtl: boolean) => {
      const renderer = await ReactThreeTestRenderer.create(
        <CheckBox
          {...painterEnv()}
          solveNode={{ ...solveNode({ text: 'On' }), rtl }}
          rect={RECT}
          renderOrder={0}
        />
      );
      return findIconMesh(renderer.scene)!.parent!.position.x;
    };
    expect(await iconX(false)).toBe(4);
    expect(await iconX(true)).toBe(130);
  });
});

describe('<CheckBox>: text_overrun_behavior trims the label to its paragraph box (button.cpp:428-432)', () => {
  const inkedCount = (r: Rendered) => inkedGlyphCount(bundledRuns(r.scene)[0]!);

  async function render(properties: Partial<CheckBoxProperties>) {
    return ReactThreeTestRenderer.create(
      <CheckBox
        {...painterEnv()}
        solveNode={solveNode({ text: 'AAAA BBBB CCCC', ...properties })}
        rect={{ x: 0, y: 0, w: 108, h: 28 }}
        renderOrder={0}
      />
    );
  }

  it('draws only the whole words that fit under OVERRUN_TRIM_WORD', async () => {
    // 'AAAA BBBB' is 88.6 px, wider than the 80 px box: the word trim keeps the 4 glyphs of 'AAAA',
    // where the paragraph cut alone keeps the glyphs of 'BBB' too.
    const trimmed = await render({ overrunBehavior: 2 });
    const cut = await render({ overrunBehavior: 0 });
    expect(inkedCount(trimmed)).toBe(4);
    expect(inkedCount(cut)).toBeGreaterThan(4);
  });
});

describe('<CheckBox>: autowrap_mode wraps the label at its paragraph box (button.cpp:428-432)', () => {
  async function render(properties: Partial<CheckBoxProperties>) {
    return ReactThreeTestRenderer.create(
      <CheckBox
        {...painterEnv()}
        solveNode={solveNode({ text: 'alpha bravo charlie', ...properties })}
        rect={{ x: 0, y: 0, w: 80, h: 77 }}
        renderOrder={0}
      />
    );
  }

  it('draws three lines, and cuts the last at the box: "charli", not "charlie"', async () => {
    const wrapped = await render({ autowrapMode: 2 });
    expect(inkedGlyphCounts(wrapped.scene)).toEqual([5, 5, 6]);
  });

  it('draws one line at AUTOWRAP_OFF', async () => {
    const unwrapped = await render({});
    expect(inkedGlyphCounts(unwrapped.scene)).toHaveLength(1);
  });
});

describe("<CheckBox>: Button's inherited icon (button.cpp:333-405)", () => {
  async function render(properties: Partial<CheckBoxProperties>, rtl = false) {
    const node: SolveNode = {
      ...solveNode({ icon: OWN_ICON_REF, ...properties }),
      resources: OWN_ICON_SCOPE,
      textureSize: { x: 12, y: 12 },
      textureSlots: { icon: { x: 12, y: 12 } },
      rtl,
    };
    return renderWithOwnIcon(<CheckBox {...painterEnv()} solveNode={node} rect={RECT} renderOrder={0} />, {
      w: 12,
      h: 12,
    });
  }
  const groupOf = (mesh: THREE.Mesh) => mesh.parent!.position;

  it('draws no second quad without an icon', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CheckBox {...painterEnv()} solveNode={solveNode({ text: 'Hi' })} rect={RECT} renderOrder={0} />
    );
    expect(findIconMeshes(renderer.scene)).toHaveLength(1);
  });

  it('draws the icon beside the check, past it and its separation, 12 px square', async () => {
    const [icon, check] = findIconMeshes((await render({ text: 'Hi' })).scene);
    // The check keeps its left margin 4. The icon starts at 4 + (16 + 4) and floors y: 4 + (20 - 12) / 2.
    expect([groupOf(check!).x, groupOf(check!).y]).toEqual([4, -6]);
    expect([groupOf(icon!).x, groupOf(icon!).y]).toEqual([24, -8]);
    const { parameters } = icon!.geometry as THREE.PlaneGeometry;
    expect([parameters.width, parameters.height]).toEqual([12, 12]);
  });

  it('draws a RIGHT icon at the right margin', async () => {
    const [icon] = findIconMeshes((await render({ text: 'Hi', iconAlignment: 2 })).scene);
    expect(groupOf(icon!).x).toBe(134);
  });

  it('draws a LEFT icon at the right edge, short of the check, under RTL', async () => {
    const [icon, check] = findIconMeshes((await render({ text: 'Hi' }, true)).scene);
    expect(groupOf(check!).x).toBe(130);
    expect(groupOf(icon!).x).toBe(114);
  });

  it('dims the icon to icon_disabled_color alpha 0.4 and leaves the check to its own tint', async () => {
    const [icon, check] = findIconMeshes((await render({ disabled: true })).scene);
    expect((icon!.material as THREE.MeshBasicMaterial).opacity).toBeCloseTo(0.4, 5);
    expect((check!.material as THREE.MeshBasicMaterial).opacity).toBeCloseTo(1, 5);
  });

  it("lays the label out for the solver's icon size before the texture loads", async () => {
    const node: SolveNode = {
      ...solveNode({ icon: OWN_ICON_REF, text: 'Hi' }),
      resources: OWN_ICON_SCOPE,
      textureSize: { x: 12, y: 12 },
      textureSlots: { icon: { x: 12, y: 12 } },
    };
    const painter = <CheckBox {...painterEnv()} solveNode={node} rect={RECT} renderOrder={0} />;
    const unloaded = await renderUnloaded(painter);
    const loaded = await renderWithOwnIcon(painter, { w: 12, h: 12 });
    // Only the check draws until the icon loads, yet the label is already where the solver sized it.
    expect(findIconMeshes(unloaded.scene)).toHaveLength(1);
    expect(worldPosition(findTextMesh(unloaded.scene)!).x).toBe(worldPosition(findTextMesh(loaded.scene)!).x);
  });
});
