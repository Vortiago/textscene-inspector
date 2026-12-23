import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { SfntOutlines } from '../../../r3f/controls/native/text/sfntOutlines';
import { TRIANGLE_OUTLINES } from '../../../r3f/controls/native/testing/triangleOutlines';
import LabelGlyphs from './LabelGlyphs';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { withGeometryInstance } from '../../../r3f/visibilityRange/geometryInstance';
import type { Label3DProperties } from './types';
import { labelProperties } from './testing/labelProperties';
import { mountedGlyphSlots } from './testing/mountedGlyphSlots';
import { HorizontalAlignment, VerticalAlignment } from '../../../godot/math/alignment';
import { AutowrapMode } from '../../../godot/text/textServerEnums';
import { AlphaCutMode } from '../../../godot/rendering/materials/alphaCut';
import { CullMode } from '../../../godot/rendering/materials/cullMode';
import { ShadingMode } from '../../../godot/rendering/materials/shadingMode';
import { TextureFilter } from '../../../godot/rendering/materials/textureFilter';
import { Transparency } from '../../../godot/rendering/materials/transparency';
import { textureParameterOf } from '../../../shaders/material/materialParameters';
import { drawPlaceOf, surfaceIndexAt } from '../../../shaders/pipeline/drawPlace';

/** The painter's fixed anti-aliasing pad on each vertical raster edge, CSS px. */
const CANVAS_TEXT_VERTICAL_PAD_PX = 4;

/** The pad the quad reaches past the ink on the left and the right (`canvasTextPainter.ts`), CSS px. */
const INK_SLACK_LEFT_PX = 2;
const INK_SLACK_RIGHT_PX = 1;

const PIXEL_SIZE = labelProperties().pixel_size;
const ALBEDO_SAMPLER = textureParameterOf('albedo_texture')!;

vi.mock('../../../r3f/materials/BaseMaterialSlot', async () => ({
  BaseMaterialSlot: (await import('./testing/mountedGlyphSlots')).RecordingBaseMaterialSlot,
}));

// One triangle for each glyph of the bundled font, so no test decodes the font. Undefined holds the load open.
const bundledOutlines = vi.hoisted(() => ({ value: undefined as SfntOutlines | undefined }));
vi.mock('../../../r3f/controls/native/text/sceneFontOutlines', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  peekOutlines: () => bundledOutlines.value,
}));

beforeEach(() => {
  bundledOutlines.value = TRIANGLE_OUTLINES;
});

/** The size of the mesh in font pixels: its vertices hold them scaled by `pixel_size`. */
function boundingSize(mesh: THREE.Mesh): THREE.Vector3 {
  return boundingBox(mesh).getSize(new THREE.Vector3());
}

function boundingBox(mesh: THREE.Mesh): THREE.Box3 {
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox!;
  return new THREE.Box3(min.clone().divideScalar(PIXEL_SIZE), max.clone().divideScalar(PIXEL_SIZE));
}

/** The glyphs inside their node's GeometryInstance3D scope, as `Component.tsx` mounts them. */
const ScopedGlyphs = withGeometryInstance(({ node }: NodeComponentProps) => (
  <LabelGlyphs nodeRef={{ current: null }} properties={node.properties as Label3DProperties} />
));

async function render(p: Label3DProperties) {
  const node = { name: 'L', type: 'Label3D', rawProperties: {}, children: [], properties: p };
  mountedGlyphSlots.length = 0;
  return ReactThreeTestRenderer.create(<ScopedGlyphs node={node} />);
}

type Rendered = Awaited<ReturnType<typeof render>>;

/** The one glyph mesh of a single-line label. */
function meshOf(renderer: Rendered): THREE.Mesh {
  return renderer.scene.findByType('Mesh').instance as THREE.Mesh;
}

/** The glyph meshes of the label, one for each surface of each line. */
function meshesOf(renderer: Rendered): THREE.Mesh[] {
  return renderer.scene.findAllByType('Mesh').map((m) => m.instance as THREE.Mesh);
}

/** The raster the glyph surface at `surface` of the slots samples. */
function rasterOf(surface = 0): THREE.Texture {
  return mountedGlyphSlots[surface]!.values![ALBEDO_SAMPLER] as THREE.Texture;
}

/** The StandardMaterial3D properties each glyph surface asks Godot's shader for. */
function materialPropertiesOf(surface = 0): Record<string, string> {
  return mountedGlyphSlots[surface]!.material.properties;
}

/** The render priority a surface sorts at, which the alpha order adds to its material's. */
function renderPriorityOf(mesh: THREE.Mesh): number {
  return mesh.renderOrder;
}

/** `value` in font pixels, without the float error of the `pixel_size` scale. */
const roundedPx = (value: number) => Number(value.toFixed(4)) + 0;

const centreYOf = (mesh: THREE.Mesh) => boundingBox(mesh).getCenter(new THREE.Vector3()).y;

describe('<LabelGlyphs> — the canvas rasteriser gate', () => {
  it('samples a glyph raster through the albedo texture of its material', async () => {
    await render(labelProperties({ text: 'Hi' }));
    expect(rasterOf()).toBeInstanceOf(THREE.Texture);
  });

  it('paints nothing at all while the outlines of the bundled font load', async () => {
    bundledOutlines.value = undefined;
    const renderer = await render(labelProperties({ text: 'Hi' }));
    expect(renderer.scene.findAllByType('Mesh').length).toBe(0);
  });
});

describe('<LabelGlyphs> — the glyph raster', () => {
  // Rasterises at `font_size` and no larger: `label_3d.cpp:345-350`, `text_server_adv.h:406-413`.
  it.each([16, 32, 128])('has one texel per font pixel at font_size %i', async (fontSize) => {
    const mesh = meshOf(
      await render(labelProperties({ text: 'Hello', font_size: fontSize, outline_size: 0 }))
    );
    const raster = rasterOf().image as HTMLCanvasElement;
    const quad = boundingSize(mesh);
    expect([raster.width, raster.height]).toEqual([Math.round(quad.x), Math.round(quad.y)]);
  });

  // Godot's glyph atlas has no mip chain unless the font sets `generate_mipmaps`,
  // which defaults off (`text_server_adv.h:333`, `font.cpp:1426`, `text_server_adv.cpp:3528`).
  it('builds no mip chain for the default LINEAR_WITH_MIPMAPS filter', async () => {
    await render(labelProperties({ text: 'Hello' }));
    expect(rasterOf().generateMipmaps).toBe(false);
  });
});

describe('<LabelGlyphs>', () => {
  it('renders a Mesh with a non-empty BufferGeometry for non-empty text', async () => {
    const renderer = await render(labelProperties({ text: 'Hi' }));
    const mesh = meshOf(renderer);
    expect(mesh.geometry.type).toBe('BufferGeometry');
    expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(0);
  });

  it('renders no glyph ink for empty text — a zero-width content box, no throw', async () => {
    const renderer = await render(labelProperties({ text: '' }));
    const mesh = meshOf(renderer);
    // The raster painter always emits its one quad. "No ink" is the quad at
    // the one pixel a canvas must have, since with no outline stroke
    // and no skew no horizontal pad widens it.
    expect(boundingSize(mesh).x).toBeCloseTo(1, 4);
  });

  it('scales glyph geometry with font_size — to within the whole-pixel advance round, which is not proportional', async () => {
    const small = await render(labelProperties({ text: 'Hello', font_size: 32 }));
    const large = await render(labelProperties({ text: 'Hello', font_size: 64 }));
    const smallMesh = meshOf(small);
    const largeMesh = meshOf(large);
    const smallSize = boundingSize(smallMesh);
    const largeSize = boundingSize(largeMesh);
    // Both sizes are above SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE, so each advance
    // rounds to a whole pixel with the remainder carried (`text_server_adv.cpp:7079-7084`),
    // independently at each size. Doubling the size does not exactly double the
    // pen extent: the residual is bounded by the rounding. The quad reaches 2 fixed pixels past the ink
    // on the left and 1 on the right (`canvasTextPainter.ts`'s INK_SLACK_LEFT_PX and INK_SLACK_RIGHT_PX),
    // which do not scale.
    const slackPx = 3;
    expect(Math.abs(largeSize.x - slackPx - (smallSize.x - slackPx) * 2)).toBeLessThan(2);
    // The quad's vertical anti-aliasing pad is fixed, so the content box is what
    // grows, and only near-proportionally: ascent and descent each ceil to a
    // whole pixel independently at each size (`text_server_adv.cpp:1515-1516`).
    const contentHeight = (size: THREE.Vector3) => size.y - 2 * CANVAS_TEXT_VERTICAL_PAD_PX;
    expect(Math.abs(contentHeight(largeSize) - contentHeight(smallSize) * 2)).toBeLessThan(3);
  });

  it("tints the quad with modulate's alpha and bakes its rgb into the raster", async () => {
    const renderer = await render(labelProperties({ modulate: { r: 0.5, g: 0.5, b: 0.5, a: 0.5 } }));
    const colour = meshOf(renderer).geometry.getAttribute('color');
    expect(colour.getW(0)).toBeCloseTo(0.5, 2);
    expect(rasterOf().colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it('blends the glyph material over what is behind it, by default', async () => {
    await render(labelProperties());
    expect(materialPropertiesOf().transparency).toBe(String(Transparency.ALPHA));
  });

  it.each([true, false])('passes no_depth_test=%s to the glyph material', async (noDepthTest) => {
    await render(labelProperties({ no_depth_test: noDepthTest }));
    expect(materialPropertiesOf().no_depth_test).toBe(String(noDepthTest));
  });

  it.each([
    [true, CullMode.DISABLED],
    [false, CullMode.BACK],
  ])('maps double_sided=%s to the cull mode of the glyph material', async (doubleSided, cullMode) => {
    await render(labelProperties({ double_sided: doubleSided }));
    expect(materialPropertiesOf().cull_mode).toBe(String(cullMode));
  });

  describe('shaded', () => {
    // `get_material_for_2d` sets `SHADING_MODE_PER_PIXEL` for a shaded label and
    // `SHADING_MODE_UNSHADED` otherwise (`material.cpp:3045`), for the fill and outline alike.
    const outlined = { outline_size: 12, outline_modulate: { r: 0, g: 0, b: 0, a: 1 } };
    const shadingOfRuns = async (shaded: boolean) => {
      await render(labelProperties({ ...outlined, shaded }));
      return mountedGlyphSlots.map((slot) => slot.material.properties.shading_mode);
    };

    it('draws both runs of an unshaded label unlit', async () => {
      expect(await shadingOfRuns(false)).toEqual([
        String(ShadingMode.UNSHADED),
        String(ShadingMode.UNSHADED),
      ]);
    });

    it('draws both runs of a shaded label lit per pixel', async () => {
      expect(await shadingOfRuns(true)).toEqual([
        String(ShadingMode.PER_PIXEL),
        String(ShadingMode.PER_PIXEL),
      ]);
    });

    it('gives the lit quad the normal +Z on every vertex (label_3d.cpp:422-423)', async () => {
      const mesh = meshOf(await render(labelProperties({ shaded: true })));
      const normal = mesh.geometry.getAttribute('normal');
      const normals = Array.from({ length: normal.count }, (_, i) => [
        normal.getX(i),
        normal.getY(i),
        normal.getZ(i),
      ]);
      expect(normals).toEqual(Array.from({ length: normal.count }, () => [0, 0, 1]));
    });

    it('receives shadows on a shaded label', async () => {
      expect(meshOf(await render(labelProperties({ shaded: true }))).receiveShadow).toBe(true);
    });
  });

  describe('outline pass', () => {
    // Godot emits the outline glyphs as their own surfaces before the fill
    // (`label_3d.cpp:610-621`), both `TRANSPARENCY_ALPHA` (`:386`) on one cached
    // shader (`:396`), `blend_mix, depth_draw_opaque` (`material.cpp:775-812`),
    // ordered by `material_set_render_priority` (`:402`).

    it('draws the outline as its own surface BEFORE the fill, at outline_render_priority then render_priority', async () => {
      const renderer = await render(
        labelProperties({ outline_size: 12, outline_modulate: { r: 0, g: 0, b: 0, a: 1 } })
      );
      const meshes = meshesOf(renderer);
      expect(meshes.length).toBe(2);
      expect(meshes.map(renderPriorityOf)).toEqual([-1, 0]);
    });

    it('places the outline at the first surface of its mesh and the fill at the second', async () => {
      const renderer = await render(
        labelProperties({ outline_size: 12, outline_modulate: { r: 0, g: 0, b: 0, a: 1 } })
      );

      expect(meshesOf(renderer).map((mesh) => surfaceIndexAt(drawPlaceOf(mesh), null))).toEqual([0, 1]);
    });

    it('carries outline_modulate alpha on the outline surface and modulate alpha on the fill', async () => {
      const renderer = await render(
        labelProperties({
          outline_size: 12,
          outline_modulate: { r: 1, g: 0, b: 0, a: 0.25 },
          modulate: { r: 1, g: 1, b: 1, a: 0.75 },
        })
      );
      const [outline, fill] = meshesOf(renderer).map((mesh) => mesh.geometry.getAttribute('color').getW(0));
      expect(outline).toBeCloseTo(0.25, 2);
      expect(fill).toBeCloseTo(0.75, 2);
    });

    it('draws the fill alone when outline_size is 0', async () => {
      const renderer = await render(labelProperties({ outline_size: 0 }));
      const meshes = meshesOf(renderer);
      expect(meshes.length).toBe(1);
      expect(meshes[0]!.renderOrder).toBe(0);
    });

    it('draws the fill alone when outline_modulate.a is 0, even with outline_size > 0', async () => {
      const renderer = await render(
        labelProperties({ outline_size: 12, outline_modulate: { r: 0, g: 0, b: 0, a: 0 } })
      );
      expect(renderer.scene.findAllByType('Mesh').length).toBe(1);
    });

    it("takes both surfaces' paint order from the authored priorities, not a hardcoded pair", async () => {
      const renderer = await render(
        labelProperties({ outline_size: 12, render_priority: 5, outline_render_priority: 3 })
      );
      expect(meshesOf(renderer).map(renderPriorityOf)).toEqual([3, 5]);
    });
  });

  describe('texture_filter', () => {
    // `label_3d.h:140` defaults to LINEAR_WITH_MIPMAPS. The enum's even members
    // are the NEAREST ones (`material.h:172-177`).
    const rasterFilters = async (overrides: Partial<Label3DProperties> = {}) => {
      await render(labelProperties(overrides));
      return { mag: rasterOf().magFilter, min: rasterOf().minFilter };
    };

    it('defaults to linear filtering', async () => {
      expect(await rasterFilters()).toEqual({ mag: THREE.LinearFilter, min: THREE.LinearFilter });
    });

    it('NEAREST magnifies the raster without smoothing', async () => {
      expect(await rasterFilters({ texture_filter: TextureFilter.NEAREST })).toEqual({
        mag: THREE.NearestFilter,
        min: THREE.NearestFilter,
      });
    });

    it('reads the nearest/linear bit of every mipmap variant, not just the two plain ones', async () => {
      const nearestMip = await rasterFilters({
        texture_filter: TextureFilter.NEAREST_WITH_MIPMAPS_ANISOTROPIC,
      });
      const linearMip = await rasterFilters({
        texture_filter: TextureFilter.LINEAR_WITH_MIPMAPS_ANISOTROPIC,
      });
      expect(nearestMip.mag).toBe(THREE.NearestFilter);
      expect(linearMip.mag).toBe(THREE.LinearFilter);
    });
  });

  describe('alpha_cut', () => {
    // `label_3d.cpp:401-405,417-420`: a render priority only while alpha_cut is disabled, else vertex Z.
    const surfaceZ = (renderer: Rendered) =>
      meshesOf(renderer).map((mesh) => roundedPx(boundingBox(mesh).min.z));

    it('DISABLED (default) orders by priority and leaves every surface at z=0', async () => {
      const renderer = await render(labelProperties({ outline_size: 12 }));
      expect(surfaceZ(renderer)).toEqual([0, 0]);
      expect(meshesOf(renderer).map(renderPriorityOf)).toEqual([-1, 0]);
    });

    it('DISCARD shifts each surface in Z by its own priority and stops ordering by it', async () => {
      const renderer = await render(labelProperties({ outline_size: 12, alpha_cut: AlphaCutMode.DISCARD }));
      expect(surfaceZ(renderer)).toEqual([-1, 0]);
      expect(meshesOf(renderer).map(renderPriorityOf)).toEqual([0, 0]);
    });

    it('shifts by the AUTHORED priorities, not the defaults', async () => {
      const renderer = await render(
        labelProperties({
          outline_size: 12,
          alpha_cut: AlphaCutMode.HASH,
          render_priority: 4,
          outline_render_priority: -3,
        })
      );
      expect(surfaceZ(renderer)).toEqual([-3, 4]);
    });

    // `label_3d.cpp:386-393` picks the material's transparency from the same property.
    it.each([
      [AlphaCutMode.DISABLED, Transparency.ALPHA],
      [AlphaCutMode.DISCARD, Transparency.ALPHA_SCISSOR],
      [AlphaCutMode.HASH, Transparency.ALPHA_HASH],
      [AlphaCutMode.OPAQUE_PREPASS, Transparency.ALPHA_DEPTH_PRE_PASS],
    ])('maps alpha_cut %s to the transparency of the glyph material', async (alphaCut, transparency) => {
      await render(labelProperties({ alpha_cut: alphaCut }));
      expect(materialPropertiesOf().transparency).toBe(String(transparency));
    });

    it('hands the authored cut parameters to the glyph material', async () => {
      await render(
        labelProperties({
          alpha_cut: AlphaCutMode.DISCARD,
          alpha_scissor_threshold: 0.25,
          alpha_hash_scale: 0.3,
          alpha_antialiasing_edge: 0.5,
        })
      );
      expect(materialPropertiesOf()).toMatchObject({
        alpha_scissor_threshold: '0.25',
        alpha_hash_scale: '0.3',
        alpha_antialiasing_edge: '0.5',
      });
    });
  });

  describe('multi-line text', () => {
    it('renders one mesh per newline-separated line, each exactly one linePitchPx apart', async () => {
      const renderer = await render(labelProperties({ text: 'A\nB\nC', font_size: 32 }));
      const meshes = meshesOf(renderer);
      expect(meshes.length).toBe(3);
      // Each line is its own mesh, not one quad whose height grows, so each sits one line pitch lower.
      const step0 = centreYOf(meshes[0]!) - centreYOf(meshes[1]!);
      const step1 = centreYOf(meshes[1]!) - centreYOf(meshes[2]!);
      expect(step0).toBeGreaterThan(0);
      expect(step0).toBeCloseTo(step1, 4);
    });

    it('sizes each line from ITS OWN width, not the concatenated string — the widest line bounds the whole label', async () => {
      const oneLine = await render(labelProperties({ text: 'ABCDEFG' }));
      const twoLines = await render(labelProperties({ text: 'AB\nCDEFG' }));
      const oneMesh = meshOf(oneLine);
      // "AB\nCDEFG" has the same 7 glyphs as "ABCDEFG", so one merged geometry
      // would report one width for both. Each line is its own mesh, so no line
      // of the two-line render may be as wide as the one-line render.
      const oneWidth = boundingSize(oneMesh).x;
      for (const mesh of meshesOf(twoLines)) {
        expect(boundingSize(mesh).x).toBeLessThan(oneWidth);
      }
    });

    it('counts a trailing newline as an empty final line, like Godot', async () => {
      const plain = await render(labelProperties({ text: 'A' }));
      const trailing = await render(labelProperties({ text: 'A\n' }));
      expect(meshesOf(plain).length).toBe(1);
      expect(meshesOf(trailing).length).toBe(2);
    });
  });

  describe('autowrap_mode', () => {
    it('breaks a line that passes width into one mesh per line', async () => {
      const renderer = await render(
        labelProperties({ text: 'aaa bbb ccc', width: 140, autowrap_mode: AutowrapMode.AUTOWRAP_WORD })
      );
      expect(meshesOf(renderer).length).toBe(2);
    });
  });

  describe('vertical_alignment and offset', () => {
    it('hangs a TOP label below the origin, moved up by a positive offset y', async () => {
      const renderer = await render(
        labelProperties({
          text: 'Hi',
          vertical_alignment: VerticalAlignment.VERTICAL_ALIGNMENT_TOP,
          offset: { x: 5, y: 10 },
        })
      );
      const box = boundingBox(meshOf(renderer));
      expect([box.min.x + INK_SLACK_LEFT_PX, box.max.y].map(roundedPx)).toEqual([
        5 - 33 / 2,
        10 + CANVAS_TEXT_VERTICAL_PAD_PX,
      ]);
    });
  });

  describe('horizontal_alignment', () => {
    it('FILL stretches a line to width, centred on the origin (label_3d.cpp:538-557)', async () => {
      const fill = await render(
        labelProperties({
          text: 'Hi Ho',
          width: 300,
          horizontal_alignment: HorizontalAlignment.HORIZONTAL_ALIGNMENT_FILL,
        })
      );
      expect(roundedPx(boundingBox(meshOf(fill)).min.x + INK_SLACK_LEFT_PX)).toBe(-150);
    });
    it('LEFT starts a line at x=0; RIGHT ends a line at x=0', async () => {
      const left = await render(
        labelProperties({ text: 'Hi', horizontal_alignment: HorizontalAlignment.HORIZONTAL_ALIGNMENT_LEFT })
      );
      const right = await render(
        labelProperties({ text: 'Hi', horizontal_alignment: HorizontalAlignment.HORIZONTAL_ALIGNMENT_RIGHT })
      );
      expect(roundedPx(boundingBox(meshOf(left)).min.x + INK_SLACK_LEFT_PX)).toBe(0);
      expect(roundedPx(boundingBox(meshOf(right)).max.x - INK_SLACK_RIGHT_PX)).toBe(0);
    });
  });
});
