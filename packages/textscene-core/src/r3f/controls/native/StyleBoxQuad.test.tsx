/**
 * `<StyleBoxQuad>` draws `styleBoxFlatGeometry` as a mesh with the flat 2D
 * material: `meshBasicMaterial`, `vertexColors`, `transparent`,
 * `depthWrite={false}` and `THREE.DoubleSide`.
 */
import { referenceIn } from '../../../resources/reading/scopedReference.testkit';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { mayDrawStyleBox, StyleBoxQuad } from './StyleBoxQuad';
import { flatStyleBox } from './styleBoxFlat';
import { canvasColorSpaceOf, CanvasColorSpaceProvider } from '../../canvasColorSpace';
import { InheritedFrom, inheritedState } from '../../testing/inheritedFrom';
import { CanvasItemTextureFilter } from '../../../godot/scene/canvasItem';
import type { StyleBoxFlatData } from './styleBoxFlat';
import { styleBoxEmptyBox, type StyleBoxLineBox, type StyleBoxTextureBox } from './parseStyleBox';
import { sRGBChannelToLinear } from '../../../utils/colorSpace';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { isLocalToScene } from '../../../resources/textures/viewporttexture/localToScene';

const LINEAR_CANVAS = canvasColorSpaceOf(true);

const ZERO_SIDES = { left: 0, top: 0, right: 0, bottom: 0 };
const ZERO_CORNERS = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };

function box(overrides: Partial<StyleBoxFlatData>): StyleBoxFlatData {
  return {
    bgColor: { r: 1, g: 0, b: 0, a: 1 },
    borderColor: { r: 0, g: 1, b: 0, a: 1 },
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

describe('<StyleBoxQuad>', () => {
  it("builds an indexed BufferGeometry matching styleBoxFlatGeometry's vertex/index counts", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <StyleBoxQuad styleBox={box({})} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
    );
    const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
    // Sharp rect, draw_center only: 8 vertices, 6 triangles (see
    // styleBoxFlatGeometry.test.ts's "a sharp rect" case for the derivation).
    expect(geom.attributes.position!.count).toBe(8);
    expect(geom.getIndex()!.count).toBe(18);
    expect(geom.attributes.color!.count).toBe(8);
    expect(geom.attributes.color!.itemSize).toBe(4);
  });

  it('applies the house material recipe: vertex colours, transparent, no depth write, double-sided', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <StyleBoxQuad styleBox={box({})} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
    );
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    const mat = mesh.material as THREE.MeshBasicMaterial;
    expect(mat.type).toBe('MeshBasicMaterial');
    expect(mat.vertexColors).toBe(true);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.side).toBe(THREE.DoubleSide);
  });

  it('forces a single pass, so the rings paint in index order rather than split by facing', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <StyleBoxQuad styleBox={box({})} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
    );
    const mat = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    // `WebGLRenderer` draws a transparent `DoubleSide` material twice, back then
    // front, unless it opts out. The rings alternate winding, so each pass would
    // keep one triangle per ring quad and reorder shadow after border.
    expect(mat.forceSinglePass).toBe(true);
  });

  it('uploads vertex colours in raw sRGB, leaving the transfer function to the shader', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <StyleBoxQuad
        styleBox={box({ bgColor: { r: 1, g: 0.5, b: 0, a: 1 } })}
        rect={{ x: 0, y: 0, w: 100, h: 50 }}
        renderOrder={0}
      />
    );
    const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
    const color = geom.attributes.color as THREE.BufferAttribute;
    // Godot ramps a `border_blend` in sRGB, and the rasterizer interpolates
    // vertex attributes, so the attribute stays sRGB, not
    // sRGBChannelToLinear(0.5) ≈ 0.2140.
    expect(color.getX(0)).toBeCloseTo(1, 4);
    expect(color.getY(0)).toBeCloseTo(0.5, 4);
    expect(color.getZ(0)).toBeCloseTo(0, 4);
    expect(color.getW(0)).toBeCloseTo(1, 4);
    expect(color.getY(0)).not.toBeCloseTo(sRGBChannelToLinear(0.5), 3);
  });

  it('decodes those sRGB vertex colours in the fragment shader, after the interpolation', async () => {
    // The define selects the sRGB multiply in three's colour chunk (`canvasSrgbMultiply.ts`).
    const renderer = await ReactThreeTestRenderer.create(
      <StyleBoxQuad styleBox={box({})} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
    );
    const mat = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(mat.defines).toEqual({ CANVAS_SRGB_MULTIPLY: '' });
  });

  describe('in a linear canvas', () => {
    /** A StyleBoxFlat draws a triangle array, whose colours convert apart from the modulate (`canvas.glsl:176-178`). */
    const inLinearCanvas = (color: { r: number; g: number; b: number; a: number }) =>
      ReactThreeTestRenderer.create(
        <CanvasColorSpaceProvider value={LINEAR_CANVAS}>
          <StyleBoxQuad
            styleBox={box({ bgColor: { r: 1, g: 0.5, b: 0, a: 1 } })}
            color={color}
            rect={{ x: 0, y: 0, w: 100, h: 50 }}
            renderOrder={0}
          />
        </CanvasColorSpaceProvider>
      );
    const halfGrey = { r: 0.5, g: 0.5, b: 0.5, a: 0.5 };

    it('keeps the box colours in the vertex colours, untinted', async () => {
      const renderer = await inLinearCanvas(halfGrey);
      const color = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry.attributes
        .color as THREE.BufferAttribute;
      expect([color.getX(0), color.getY(0), color.getW(0)]).toEqual([1, 0.5, 1]);
    });

    it('draws the tint as the linear material colour and opacity', async () => {
      const renderer = await inLinearCanvas(halfGrey);
      const mat = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      expect(mat.color.r).toBeCloseTo(sRGBChannelToLinear(0.5), 5);
      expect(mat.opacity).toBe(0.5);
    });

    it('decodes each vertex colour on its own', async () => {
      const renderer = await inLinearCanvas(halfGrey);
      const mat = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      expect(mat.defines).toEqual(LINEAR_CANVAS.defines);
    });
  });

  it('renders nothing (no mesh) when the stylebox draws no geometry (draw_center false, no border)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <StyleBoxQuad
        styleBox={box({ drawCenter: false })}
        rect={{ x: 0, y: 0, w: 100, h: 50 }}
        renderOrder={0}
      />
    );
    expect(() => renderer.scene.findByType('Mesh')).toThrow();
  });

  it('disposes the previous geometry when the stylebox changes', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <StyleBoxQuad styleBox={box({})} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
    );
    const firstGeom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
    const disposeSpy = vi.spyOn(firstGeom, 'dispose');

    await renderer.update(
      <StyleBoxQuad
        styleBox={box({ bgColor: { r: 0, g: 0, b: 1, a: 1 } })}
        rect={{ x: 0, y: 0, w: 100, h: 50 }}
        renderOrder={0}
      />
    );

    expect(disposeSpy).toHaveBeenCalled();
  });

  describe('color override', () => {
    it('composes the tint into bg_color/border_color in raw sRGB — 0.5 * 0.5 = 0.25, not 0.125', async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <StyleBoxQuad
          styleBox={box({ bgColor: { r: 0.5, g: 0.5, b: 0.5, a: 1 } })}
          rect={{ x: 0, y: 0, w: 100, h: 50 }}
          color={{ r: 0.5, g: 0.5, b: 0.5, a: 1 }}
          renderOrder={0}
        />
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      const color = geom.attributes.color as THREE.BufferAttribute;

      // Composed in sRGB and left there: 0.5 * 0.5 = 0.25. Composing in
      // LINEAR instead would give sRGBChannelToLinear(0.5) ** 2 ≈ 0.0334,
      // which the shader's own decode could never recover.
      const composedInLinear = sRGBChannelToLinear(0.5) * sRGBChannelToLinear(0.5);
      expect(0.25).not.toBeCloseTo(composedInLinear, 3);

      expect(color.getX(0)).toBeCloseTo(0.25, 5);
      expect(color.getY(0)).toBeCloseTo(0.25, 5);
      expect(color.getZ(0)).toBeCloseTo(0.25, 5);
    });

    it('tints borderColor the same way as bgColor', async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <StyleBoxQuad
          styleBox={box({
            borderColor: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
            borderWidth: { left: 5, top: 5, right: 5, bottom: 5 },
          })}
          rect={{ x: 0, y: 0, w: 100, h: 50 }}
          color={{ r: 0.5, g: 0.5, b: 0.5, a: 1 }}
          renderOrder={0}
        />
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      const color = geom.attributes.color as THREE.BufferAttribute;
      // Vertex 1 is the border ring's first outer (border_color) vertex, by the
      // even/odd ordering styleBoxFlatGeometry.test.ts pins.
      expect(color.getX(1)).toBeCloseTo(0.25, 5);
    });

    it('defaults to no tint (opaque white) when the prop is omitted, matching pre-existing behaviour', async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <StyleBoxQuad
          styleBox={box({ bgColor: { r: 0.8, g: 0.8, b: 0.8, a: 1 } })}
          rect={{ x: 0, y: 0, w: 100, h: 50 }}
          renderOrder={0}
        />
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      const color = geom.attributes.color as THREE.BufferAttribute;
      expect(color.getX(0)).toBeCloseTo(0.8, 5);
    });

    it('multiplies alpha too (tint.a composes into the vertex alpha channel)', async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <StyleBoxQuad
          styleBox={box({ bgColor: { r: 1, g: 1, b: 1, a: 0.8 } })}
          rect={{ x: 0, y: 0, w: 100, h: 50 }}
          color={{ r: 1, g: 1, b: 1, a: 0.5 }}
          renderOrder={0}
        />
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      const color = geom.attributes.color as THREE.BufferAttribute;
      expect(color.getW(0)).toBeCloseTo(0.4, 5);
    });
  });

  describe('line StyleBox kind', () => {
    function lineBox(overrides: Partial<StyleBoxLineBox['line']> = {}): StyleBoxLineBox {
      return {
        ...box({}),
        styleBoxKind: 'line',
        line: {
          color: { r: 0, g: 1, b: 0, a: 1 },
          thickness: 4,
          vertical: false,
          growBegin: 0,
          growEnd: 0,
          margin: { left: 0, top: 0, right: 0, bottom: 0 },
          ...overrides,
        },
      };
    }

    it("draws a solid rect at StyleBoxLine::draw's own grow/thicken rect, coloured by the line's own colour", async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <StyleBoxQuad styleBox={lineBox()} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      geom.computeBoundingBox();
      const bb = geom.boundingBox!;
      expect(bb.min.x).toBeCloseTo(0);
      expect(bb.max.x).toBeCloseTo(100);
      expect(bb.min.y).toBeCloseTo(0);
      expect(bb.max.y).toBeCloseTo(4);

      const color = geom.attributes.color as THREE.BufferAttribute;
      expect(color.getX(0)).toBeCloseTo(0, 5);
      expect(color.getY(0)).toBeCloseTo(1, 5);
      expect(color.getZ(0)).toBeCloseTo(0, 5);
    });

    it('grows the rect by grow_begin/grow_end, independent of the rect it is handed', async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <StyleBoxQuad
          styleBox={lineBox({ growBegin: 2, growEnd: 3 })}
          rect={{ x: 0, y: 0, w: 100, h: 50 }}
          renderOrder={0}
        />
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      geom.computeBoundingBox();
      const bb = geom.boundingBox!;
      // x -= growBegin (2); w += growBegin + growEnd (2 + 3 = 5) → 100 - 2 + 5 = 103.
      expect(bb.min.x).toBeCloseTo(-2);
      expect(bb.max.x).toBeCloseTo(103);
    });

    it('composes the CanvasItem tint into the line colour, in raw sRGB', async () => {
      const renderer = await ReactThreeTestRenderer.create(
        <StyleBoxQuad
          styleBox={lineBox({ color: { r: 0.5, g: 0.5, b: 0.5, a: 1 } })}
          rect={{ x: 0, y: 0, w: 100, h: 50 }}
          color={{ r: 0.5, g: 0.5, b: 0.5, a: 1 }}
          renderOrder={0}
        />
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      const color = geom.attributes.color as THREE.BufferAttribute;
      expect(color.getX(0)).toBeCloseTo(0.25, 5);
    });
  });

  describe('texture StyleBox kind', () => {
    const TEX = 'res://stylebox-quad-test.png';
    const SCOPE = { externalResources: [{ id: '1', type: 'Texture2D', path: TEX }], internalResources: [] };

    function textureBox(overrides: Partial<StyleBoxTextureBox['texture']> = {}): StyleBoxTextureBox {
      return {
        ...box({}),
        styleBoxKind: 'texture',
        texture: {
          texture: referenceIn('ExtResource("1")', SCOPE.externalResources, SCOPE.internalResources),
          margin: { left: 0, top: 0, right: 0, bottom: 0 },
          contentMargin: { left: 0, top: 0, right: 0, bottom: 0 },
          expandMargin: { left: 0, top: 0, right: 0, bottom: 0 },
          regionRect: undefined,
          axisStretchHorizontal: 0,
          axisStretchVertical: 0,
          drawCenter: true,
          modulateColor: { r: 1, g: 1, b: 1, a: 1 },
          ...overrides,
        },
      };
    }

    function fakeTexture(): THREE.Texture {
      const tex = new THREE.Texture();
      (tex as unknown as { image: { width: number; height: number } }).image = { width: 20, height: 20 };
      return tex;
    }

    /** Godot sets the ViewportTexture up only when every holder is local to scene (`core/io/resource.cpp:497-503`). */
    it("draws Godot's placeholder for a ViewportTexture a StyleBoxTexture holds that is not local to scene", async () => {
      const viewport = {
        id: 'Viewport',
        type: 'ViewportTexture',
        data: { viewport_path: 'NodePath("SubViewport")' },
      };
      const styleBox = { id: 'Box', type: 'StyleBoxTexture', data: {} };
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
          <StyleBoxQuad
            styleBox={textureBox({
              texture: referenceIn('SubResource("Viewport")', [], [viewport], isLocalToScene(styleBox)),
            })}
            rect={{ x: 0, y: 0, w: 100, h: 50 }}
            renderOrder={0}
          />
        </ResourceLoaderProvider>
      );
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
      expect((mesh.material as THREE.MeshBasicMaterial).map!.image).toBe(texture2DPlaceholder().image);
    });

    it("draws a textured nine-patch mesh once the box's texture resolves", async () => {
      const fake = createFakeResourceLoader();
      fake.textures.seed(TEX, fakeTexture());
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={fake.loader}>
          <StyleBoxQuad styleBox={textureBox()} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
        </ResourceLoaderProvider>
      );
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      expect(mat.map).toBeTruthy();
      expect(mesh.geometry.attributes.uv).toBeTruthy();
    });

    it("samples with the owner's inherited texture_filter (canvas_item_add_nine_patch)", async () => {
      const fake = createFakeResourceLoader();
      fake.textures.seed(TEX, fakeTexture());
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={fake.loader}>
          <InheritedFrom
            state={inheritedState({
              sampler: { filter: CanvasItemTextureFilter.NEAREST, repeat: undefined },
            })}
          >
            <StyleBoxQuad styleBox={textureBox()} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
          </InheritedFrom>
        </ResourceLoaderProvider>
      );
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
      const map = (mesh.material as THREE.MeshBasicMaterial).map!;
      expect([map.magFilter, map.minFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
    });

    it('grows the drawn rect by expand_margin (StyleBoxTexture::draw)', async () => {
      const fake = createFakeResourceLoader();
      fake.textures.seed(TEX, fakeTexture());
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={fake.loader}>
          <StyleBoxQuad
            styleBox={textureBox({ expandMargin: { left: 5, top: 0, right: 0, bottom: 0 } })}
            rect={{ x: 0, y: 0, w: 100, h: 50 }}
            renderOrder={0}
          />
        </ResourceLoaderProvider>
      );
      const geom = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
      geom.computeBoundingBox();
      expect(geom.boundingBox!.min.x).toBeCloseTo(-5);
    });

    it('renders nothing while the texture has not resolved yet', async () => {
      const fake = createFakeResourceLoader();
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={fake.loader}>
          <StyleBoxQuad styleBox={textureBox()} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
        </ResourceLoaderProvider>
      );
      expect((renderer.scene.findByType('Mesh').instance as THREE.Mesh).visible).toBe(false);
    });

    it('stays under a mesh of its own render order that mounts before the texture resolves', async () => {
      const fake = createFakeResourceLoader();
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={fake.loader}>
          <StyleBoxQuad styleBox={textureBox()} rect={{ x: 0, y: 0, w: 100, h: 50 }} renderOrder={0} />
          <mesh name="text" />
        </ResourceLoaderProvider>
      );
      await ReactThreeTestRenderer.act(async () => fake.textures._resolve(TEX, fakeTexture()));
      const meshes = renderer.scene.findAllByType('Mesh').map((node) => node.instance as THREE.Mesh);
      const [drawnFirst, drawnLast] = meshes.sort((a, b) => a.id - b.id);
      expect((drawnFirst!.material as THREE.MeshBasicMaterial).map).toBeTruthy();
      expect(drawnFirst!.visible).toBe(true);
      expect(drawnLast!.name).toBe('text');
    });
  });
});

describe('mayDrawStyleBox', () => {
  it('is false for an empty box, which draws nothing', () => {
    expect(mayDrawStyleBox(styleBoxEmptyBox(ZERO_SIDES))).toBe(false);
  });

  it('is true for a filled flat box', () => {
    expect(mayDrawStyleBox(flatStyleBox({ r: 1, g: 0, b: 0, a: 1 }))).toBe(true);
  });
});
