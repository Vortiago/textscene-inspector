/**
 * `CanvasMeshBody` through a test drawer: what each texture state draws, whether the item asks the
 * light pass for a read, the placement of a surface, the material colour with and without an array
 * colour, and the defines of each kind of vertex colours in an sRGB and a linear canvas.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { canvasColorSpaceOf, CanvasColorSpaceProvider } from '../canvasColorSpace';
import { CANVAS_LINEAR_DEFINES, CANVAS_SRGB_DEFINES } from '../canvasSrgbMultiply';
import { godotColorToLinear } from '../godotColor';
import {
  placeholderMeshes,
  READY_REFERENCE,
  renderWithTexture,
  TEXTURE_REFERENCE,
  type FileLoadState,
} from './textureLoadStates.testkit';
import { TestDrawer, type DrawerProps } from './testDrawer.testkit';
import { LINE_SIDE_ATTRIBUTE } from '../../shaders/canvas/rectangularLines';
import { RECTANGULAR_LINES } from './rectangularLineDraw';

const SRGB_CANVAS = canvasColorSpaceOf(false);
const LINEAR_CANVAS = canvasColorSpaceOf(true);

async function render(props: DrawerProps, file?: FileLoadState) {
  return renderWithTexture(<TestDrawer {...props} />, file);
}

function material(renderer: Awaited<ReturnType<typeof render>>['renderer']): THREE.MeshBasicMaterial {
  return (renderer.scene.findByType('Mesh').instance as THREE.Mesh).material as THREE.MeshBasicMaterial;
}

describe('CanvasMeshBody texture states', () => {
  it.each([
    ['white', 1],
    ['nothing', 0],
  ] as const)('with no texture and withoutTexture %s draws %i surfaces', async (withoutTexture, count) => {
    const { renderer } = await render({ withoutTexture });

    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(count);
  });

  it.each(['white', 'nothing'] as const)(
    'with a ready texture and withoutTexture %s draws the mapped surface',
    async (withoutTexture) => {
      const { renderer } = await render({ texture: READY_REFERENCE, withoutTexture });

      expect(material(renderer).map).not.toBeNull();
    }
  );

  it.each(['white', 'nothing'] as const)(
    'with an arriving texture and withoutTexture %s draws nothing',
    async (withoutTexture) => {
      const { renderer } = await render({ texture: TEXTURE_REFERENCE, withoutTexture }, 'arriving');

      expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
    }
  );

  it('with a failed texture and withoutTexture white draws the surface with no map', async () => {
    const { renderer } = await render({ texture: TEXTURE_REFERENCE, withoutTexture: 'white' }, 'failed');

    expect(placeholderMeshes(renderer)).toHaveLength(0);
    expect(material(renderer).map).toBeNull();
  });

  it('with a failed texture and withoutTexture nothing draws nothing', async () => {
    const { renderer } = await render({ texture: TEXTURE_REFERENCE, withoutTexture: 'nothing' }, 'failed');

    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });
});

describe('CanvasMeshBody untextured surfaces', () => {
  const maps = (renderer: Awaited<ReturnType<typeof render>>['renderer']) =>
    renderer.scene
      .findAllByType('Mesh')
      .map(({ instance }) => ((instance as THREE.Mesh).material as THREE.MeshBasicMaterial).map !== null);

  it("draws an untextured surface with no map beside the item's mapped one", async () => {
    const { renderer } = await render({ texture: READY_REFERENCE, drawsUntextured: true });

    expect(maps(renderer)).toEqual([true, false]);
  });

  it('draws the untextured surface alone with no texture, where withoutTexture nothing draws no other', async () => {
    const { renderer } = await render({ withoutTexture: 'nothing', drawsUntextured: true });

    expect(maps(renderer)).toEqual([false]);
  });

  it('draws nothing while the texture arrives, the untextured surface included', async () => {
    const props = { texture: TEXTURE_REFERENCE, withoutTexture: 'nothing', drawsUntextured: true } as const;
    const { renderer } = await render(props, 'arriving');

    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });
});

describe('CanvasMeshBody lines', () => {
  it('draws 1 px lines as the rectangles Vulkan rasterises, two triangles a segment', async () => {
    const { renderer } = await render({ drawsLines: true });
    const drawn = renderer.scene.findByType('Mesh').instance as THREE.Mesh;

    expect(drawn.geometry.getIndex()!.count).toBe(3 * 6);
    expect(drawn.geometry.getAttribute(LINE_SIDE_ATTRIBUTE)).toBeDefined();
  });

  it('moves the corners across their line in the vertex shader', async () => {
    const { renderer } = await render({ drawsLines: true });
    const drawn = renderer.scene.findByType('Mesh').instance as THREE.Mesh;

    expect((drawn.material as THREE.Material).customProgramCacheKey()).toContain(RECTANGULAR_LINES.cacheKey);
  });
});

describe('CanvasMeshBody texture swap', () => {
  it('mounts a new material with the map when a texture is set on an item drawn without one', async () => {
    const { renderer, update } = await renderWithTexture(<TestDrawer />);
    const mapless = material(renderer);

    await update(<TestDrawer texture={READY_REFERENCE} />);

    expect(material(renderer)).not.toBe(mapless);
    expect(material(renderer).map).not.toBeNull();
  });
});

describe('CanvasMeshBody placement', () => {
  it('composes the matrix from the position again once a surface stops carrying a matrix', async () => {
    const { renderer, update } = await renderWithTexture(<TestDrawer matrix={new THREE.Matrix4()} />);
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    expect(mesh.matrixAutoUpdate).toBe(false);

    await update(<TestDrawer />);

    expect(mesh.matrixAutoUpdate).toBe(true);
  });
});

describe('CanvasMeshBody light reads', () => {
  it('asks for a light read while a surface draws', async () => {
    const { registerItem } = await render({ texture: READY_REFERENCE });

    expect(registerItem).toHaveBeenCalled();
  });

  it.each([
    ['no texture that draws nothing', { withoutTexture: 'nothing' }, undefined],
    [
      'a failed texture that draws nothing',
      { texture: TEXTURE_REFERENCE, withoutTexture: 'nothing' },
      'failed',
    ],
    ['an arriving texture', { texture: TEXTURE_REFERENCE }, 'arriving'],
  ] as const)('asks for none with %s', async (_case, props, file) => {
    const { registerItem } = await render(props, file);

    expect(registerItem).not.toHaveBeenCalled();
  });
});

describe('CanvasMeshBody colour', () => {
  it('draws the linear own-pixel tint without an array colour', async () => {
    const { renderer } = await render({ modulate: 'Color(0.5, 0.25, 1, 0.5)' });

    expect(material(renderer).color.getHex()).toBe(godotColorToLinear({ r: 0.5, g: 0.25, b: 1 }).getHex());
    expect(material(renderer).opacity).toBe(0.5);
  });

  it('multiplies the array colour into the tint in sRGB before the conversion', async () => {
    const arrayColor = { r: 0.5, g: 1, b: 1, a: 0.5 };
    const { renderer } = await render({ modulate: 'Color(0.5, 0.25, 1, 0.5)', arrayColor });

    expect(material(renderer).color.getHex()).toBe(godotColorToLinear({ r: 0.25, g: 0.25, b: 1 }).getHex());
    expect(material(renderer).opacity).toBe(0.25);
  });
});

describe('CanvasMeshBody defines', () => {
  async function definesIn(space: typeof SRGB_CANVAS, props: DrawerProps) {
    const { renderer } = await renderWithTexture(
      <CanvasColorSpaceProvider value={space}>
        <TestDrawer {...props} />
      </CanvasColorSpaceProvider>
    );
    return material(renderer).defines;
  }

  it.each([
    ['sRGB', 'stored', SRGB_CANVAS, CANVAS_SRGB_DEFINES],
    ['sRGB', 'instance', SRGB_CANVAS, CANVAS_SRGB_DEFINES],
    ['linear', 'stored', LINEAR_CANVAS, CANVAS_LINEAR_DEFINES],
    ['linear', 'instance', LINEAR_CANVAS, undefined],
  ] as const)(
    'in a %s canvas, %s vertex colours set their defines',
    async (_name, vertexColors, space, defines) => {
      expect(await definesIn(space, { vertexColors })).toEqual(defines);
    }
  );

  it.each([
    ['sRGB', SRGB_CANVAS, CANVAS_SRGB_DEFINES],
    ['linear', LINEAR_CANVAS, undefined],
  ] as const)(
    'in a %s canvas, a surface with no vertex colours takes the defines of its map',
    async (_name, space, defines) => {
      expect(await definesIn(space, { texture: READY_REFERENCE })).toEqual(defines);
    }
  );
});
