/**
 * Tests the native painter for `Panel`: it draws its StyleBox, or the
 * default-theme `panel` struct, across the whole solved rect, as `panel.cpp`'s
 * `theme_cache.panel_style->draw(ci, Rect2(Point2(), get_size()))` does.
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { StyleBoxFlatData } from '../../../../r3f/controls/native/styleBoxFlat';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { ControlCanvasWalker } from '../../../../r3f/controls/native/ControlCanvasWalker';
import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import type { ControlProperties } from '../control/types';
import { Panel } from './Component';
import { decodeStyleBoxTexture } from '../../../../resources/styles/stylebox/texture';
import { styleBoxTextureBox } from '../../../../resources/styles/stylebox/resolved';
import { referenceIn } from '../../../../resources/reading/scopedReference.testkit';
import { texture2DPlaceholder } from '../../../../resources/textures/texture2DPlaceholder';
import { subResource } from '../../../../testing/subResource';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';

const ZERO_SIDES = { left: 0, top: 0, right: 0, bottom: 0 };
const ZERO_CORNERS = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };
const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
const THEME = nativeTheme(1);

function styleBox(overrides: Partial<StyleBoxFlatData> = {}): StyleBoxFlatData {
  return {
    bgColor: { r: 0.2, g: 0.3, b: 0.4, a: 1 },
    borderColor: { r: 0, g: 0, b: 0, a: 1 },
    borderWidth: { ...ZERO_SIDES },
    cornerRadius: { ...ZERO_CORNERS },
    expandMargin: { ...ZERO_SIDES },
    contentMargin: { ...ZERO_SIDES },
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
  properties: Partial<ControlProperties> = {},
  styleBoxes: Record<string, StyleBoxFlatData> = {}
): SolveNode {
  const node: TscnNode = controlNode('MyPanel', 'Panel', { name: 'MyPanel', ...properties });
  return withThemeItems({ ...emptySolveNode(), path: 'MyPanel', node, styleBoxes });
}

const RECT = { x: 0, y: 0, w: 100, h: 50 };

describe('<Panel> (isolated painter contract)', () => {
  function textured(atlas?: Record<string, string>, style: Record<string, string> = {}, filled = false) {
    const resources = [
      subResource('Gradient', 'ramp'),
      subResource('GradientTexture2D', 'sheet', {
        width: '128',
        height: '48',
        gradient: filled ? 'SubResource("ramp")' : undefined,
      }),
      subResource('AtlasTexture', 'atlas', { atlas: 'SubResource("sheet")', ...atlas }),
    ];
    const ref = referenceIn(atlas ? 'SubResource("atlas")' : 'SubResource("sheet")', [], resources);
    const panel = styleBoxTextureBox(decodeStyleBoxTexture(style, ref));
    return (
      <Panel
        {...painterEnv()}
        solveNode={solveNode({}, { panel })}
        rect={{ x: 0, y: 0, w: 96, h: 56 }}
        renderOrder={0}
      />
    );
  }

  it('updates the nine-patch source on an empty sheet, its atlas and a loaded image', async () => {
    const renderer = await ReactThreeTestRenderer.create(textured());
    const mesh = () => renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    const map = () => (mesh().material as THREE.MeshBasicMaterial).map!;
    const uv = () => Array.from(mesh().geometry.getAttribute('uv').array);
    const full = [0, 1, 1, 1, 1, 0, 0, 0];
    const original = map();
    expect(uv()).toEqual(full);
    await renderer.update(textured({}));
    expect(uv()).toEqual([0, 1, 32, 1, 32, -11, 0, -11]);
    expect(map()).toBe(original);
    expect(map().source).toBe(texture2DPlaceholder().source);
    await renderer.update(textured({}, { region_rect: 'Rect2(0, 0, 8, 4)' }));
    expect(uv()).toEqual([0, 1, 2, 1, 2, 0, 0, 0]);
    await renderer.update(textured({}, {}, true));
    expect(map().image).toMatchObject({ width: 128, height: 48 });
    expect(uv()).toEqual(full);
    await renderer.unmount();
  });

  it('uses the declared sheet only when both atlas dimensions floor to zero', async () => {
    const renderer = await ReactThreeTestRenderer.create(textured({ region: 'Rect2(0, 0, 0.75, 0.5)' }));
    const mesh = () => renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    const uv = () => Array.from(mesh().geometry.getAttribute('uv').array);
    expect(uv()).toEqual([0, 1, 32, 1, 32, -11, 0, -11]);
    for (const region of ['Rect2(0, 0, 0.75, 4)', 'Rect2(0, 0, 4, 0.5)']) {
      await renderer.update(textured({ region }));
      expect(uv()).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
      await renderer.update(textured({ region }, { region_rect: 'Rect2(1, 1, 2, 2)' }));
      expect(uv()).toEqual([0.25, 0.75, 0.75, 0.75, 0.75, 0.25, 0.25, 0.25]);
    }
    await renderer.unmount();
  });

  it.each(['Rect2(0, 0, -0.5, 0)', 'Rect2(0, 0, 0, -0.5)'])(
    'draws the style box region when %s truncates one reported axis to zero',
    async (margin) => {
      const renderer = await ReactThreeTestRenderer.create(textured({ region: 'Rect2(1, 2, 1, 1)', margin }));
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
      expect(Array.from(mesh.geometry.getAttribute('uv').array)).toEqual([
        0.25, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25,
      ]);
      await renderer.unmount();
    }
  );

  it('clips the atlas margins before expanding the style box', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      textured(
        { region: 'Rect2(1, 0, 48, 28)', margin: 'Rect2(2, 3, 8, 4)' },
        {
          expand_margin_left: '5',
          expand_margin_top: '4',
          expand_margin_right: '3',
          expand_margin_bottom: '1',
        }
      )
    );
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.min.toArray()).toEqual([-1, 2, 0]);
    expect(mesh.geometry.boundingBox!.max.toArray()).toEqual([99, 57, 0]);
    expect(Array.from(mesh.geometry.getAttribute('uv').array)).toEqual([
      0.25, 1, 11.75, 1, 11.75, -5.25, 0.25, -5.25,
    ]);
    await renderer.unmount();
  });

  it('draws the resolved theme_override_styles/panel override, not the default fill, when one is present', async () => {
    const override = styleBox({ bgColor: { r: 0.9, g: 0.1, b: 0.1, a: 1 } });
    const renderer = await ReactThreeTestRenderer.create(
      <Panel {...painterEnv()} solveNode={solveNode({}, { panel: override })} rect={RECT} renderOrder={0} />
    );
    const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry as THREE.BufferGeometry;
    const color = geom.attributes.color as THREE.BufferAttribute;
    // Raw sRGB: the StyleBox vertex attribute stays in sRGB and the shader
    // decodes it per fragment (`StyleBoxQuad.tsx`'s own doc).
    expect(color.getX(0)).toBeCloseTo(0.9, 4);
  });

  it('falls back to the default-theme panel struct when no override resolves', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Panel {...painterEnv()} solveNode={solveNode({}, {})} rect={RECT} renderOrder={0} />
    );
    const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry as THREE.BufferGeometry;
    const color = geom.attributes.color as THREE.BufferAttribute;
    // Default-theme `panel` stylebox fill is `style_normal_color` =
    // Color(0.1, 0.1, 0.1, 0.6) (default_theme.cpp:134), read raw sRGB.
    expect(color.getX(0)).toBeCloseTo(0.1, 5);
    expect(color.getW(0)).toBeCloseTo(0.6, 5);
  });

  it('composes self_modulate onto the panel fill, in sRGB, with a single linear conversion', async () => {
    const flat = styleBox({ bgColor: { r: 0.8, g: 0.8, b: 0.8, a: 1 } });
    const renderer = await ReactThreeTestRenderer.create(
      <Panel
        {...painterEnv()}
        tint={painterTint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })}
        solveNode={solveNode({}, { panel: flat })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry as THREE.BufferGeometry;
    const color = geom.attributes.color as THREE.BufferAttribute;
    // 0.8 (bgColor) * 0.5 (tint) = 0.4, composed in sRGB and left there for
    // the shader to decode.
    expect(color.getX(0)).toBeCloseTo(0.4, 4);
  });

  it('applies the walker-composed tint to the panel fill exactly once', async () => {
    const flat = styleBox({ bgColor: { r: 1, g: 1, b: 1, a: 1 } });
    const renderer = await ReactThreeTestRenderer.create(
      <Panel
        {...painterEnv()}
        // The walker's own product: ambient(0.5) x self_modulate(0.5) = 0.25.
        tint={painterTint({ r: 0.25, g: 0.25, b: 0.25, a: 1 })}
        solveNode={solveNode({}, { panel: flat })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry as THREE.BufferGeometry;
    const color = geom.attributes.color as THREE.BufferAttribute;
    // The StyleBox's own white bgColor x tint(0.25) = 0.25, in sRGB.
    expect(color.getX(0)).toBeCloseTo(0.25, 4);
  });
});

describe('<Panel> registered through <ControlCanvasWalker> (end-to-end walker plumbing)', () => {
  it('honours visible === false on the Panel node itself (the WALKER hides the group, not this painter)', async () => {
    controlComponentRegistry.register({ typeName: 'Panel', Component: Panel });
    controlSolverRegistry.clear();
    const root = solveNode({ anchorsPreset: 15, visible: false });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const groups = renderer.scene
      .findAllByType('Group')
      .map((g) => g.instance as { visible: boolean; name: string });
    const rootGroup = groups.find((g) => g.name === 'Panel:MyPanel');
    expect(rootGroup).toBeDefined();
    expect(rootGroup!.visible).toBe(false);

    controlComponentRegistry.clear();
  });
});
