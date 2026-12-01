import { describe, expect, it, vi } from 'vitest';
import { nodeTestRenderer } from '../../../testing/nodeTestRenderer';
import { transpileSky } from '../transpileSky.js';
import { DEFAULT_SKY } from '../defaultSky.testkit';
import { bakeSkyRadiance, octmapRadianceOf, radianceLayersOf } from './bakeSkyRadiance';
import { createSkyLayers } from './octmapArrays';
import { ShaderSkyOctmap } from './shaderSkyOctmap';

const TIME_SKY = 'shader_type sky;\n\nvoid sky() {\n\tCOLOR = vec3(fract(TIME));\n}\n';

const octmapPass = (source: string) => transpileSky(source, { pass: 'octmap' });

describe('bakeSkyRadiance', () => {
  it("bakes Godot's eight roughness layers of a quality sky at its radiance size", async () => {
    const { renderer } = await nodeTestRenderer();

    const { radiance } = bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), {
      radianceSize: 64,
      processMode: 'quality',
    });

    expect(radiance.layers.image.depth).toBe(8);
    expect(radiance.pixelSize).toBe(1 / 64);
  });

  it('hands the energy it baked at to every layer, which each read of the layer takes', async () => {
    const { renderer } = await nodeTestRenderer();

    const { radiance } = bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), {
      radianceSize: 32,
      energy: 2.5,
    });

    expect(Array.from(radiance.layerEnergies)).toEqual(Array(8).fill(2.5));
  });

  // 32 px of radiance doubles to 64 and pads to 80 with 8 px on each side (`sky.cpp:1553-1559`).
  it("pads each side of the octmap by Godot's uv_border_size", async () => {
    const { renderer } = await nodeTestRenderer();

    const { radiance } = bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), { radianceSize: 32 });

    expect(radiance.borderSize).toBeCloseTo(8 / 80);
  });

  // A real-time sky bakes at 256 whatever its radiance size, with the fast filter (`sky.cpp:590-592`).
  it("bakes a real-time sky's seven layers at 256", async () => {
    const { renderer } = await nodeTestRenderer();

    const { radiance } = bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), {
      radianceSize: 64,
      processMode: 'real-time',
    });

    expect(radiance.layers.image.depth).toBe(7);
    expect(radiance.pixelSize).toBe(1 / 256);
  });

  // Automatic runs a sky that reads TIME at 256 in real time (`sky.cpp:1001-1012`).
  it('resolves Automatic from what the sky reads', async () => {
    const { renderer } = await nodeTestRenderer();

    const { radiance } = bakeSkyRadiance(renderer, octmapPass(TIME_SKY), { radianceSize: 256 });

    expect(radiance.layers.image.depth).toBe(7);
  });

  it('bakes a quality sky above 256 at 256, as the previewer does', async () => {
    const { renderer } = await nodeTestRenderer();

    const { radiance } = bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), {
      radianceSize: 2048,
      processMode: 'quality',
    });

    expect(radiance.pixelSize).toBe(1 / 256);
  });

  it("refuses a radiance size outside Godot's sizes (error case)", async () => {
    const { renderer } = await nodeTestRenderer();

    expect(() => bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), { radianceSize: 100 })).toThrow(
      'expected a radiance size of 32, 64, 128, 256, 512, 1024 or 2048, got 100'
    );
  });

  it('refuses a sky transpiled for the background pass (error case)', async () => {
    const { renderer } = await nodeTestRenderer();
    const sky = transpileSky(DEFAULT_SKY);
    const freed = vi.spyOn(sky.unsetPassTexture, 'dispose');

    expect(() => bakeSkyRadiance(renderer, sky)).toThrow(
      'expected a sky transpiled for the octmap pass, got the background pass'
    );
    expect(freed).toHaveBeenCalled();
  });

  it('frees the sky it owns when it refuses the radiance size (error case)', async () => {
    const { renderer } = await nodeTestRenderer();
    const sky = octmapPass(DEFAULT_SKY);
    const freed = vi.spyOn(sky.unsetPassTexture, 'dispose');

    expect(() => bakeSkyRadiance(renderer, sky, { radianceSize: 0 })).toThrow('got 0');
    expect(freed).toHaveBeenCalled();
  });

  // Godot draws the octmap with POSITION at the camera (`sky.cpp:1330`).
  it('bakes with POSITION at the position it is given', async () => {
    const { renderer } = await nodeTestRenderer();
    const drawn = vi.spyOn(ShaderSkyOctmap.prototype, 'draw');

    bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), { radianceSize: 32, position: { x: 1, y: 2, z: 3 } });

    expect(drawn.mock.calls.map(([, , , position]) => ({ ...position }))).toEqual([{ x: 1, y: 2, z: 3 }]);
    drawn.mockRestore();
  });

  // The first bake leaves the renderer's own pass targets, which every bake after it shares.
  it('frees the textures of its bake on dispose', async () => {
    const { renderer } = await nodeTestRenderer();
    const bakeAndFree = () =>
      bakeSkyRadiance(renderer, octmapPass(DEFAULT_SKY), { radianceSize: 32 }).dispose();
    bakeAndFree();
    const texturesAfterFirst = renderer.info.memory.textures;

    bakeAndFree();

    expect(renderer.info.memory.textures).toBe(texturesAfterFirst);
  });

  it('frees the sky it owns when the bake fails (error case)', async () => {
    const { renderer } = await nodeTestRenderer();
    const sky = octmapPass(DEFAULT_SKY);
    const freed = vi.spyOn(sky.unsetPassTexture, 'dispose');
    vi.spyOn(renderer, 'render').mockImplementation(() => {
      throw new Error('context lost');
    });

    expect(() => bakeSkyRadiance(renderer, sky, { radianceSize: 32 })).toThrow('context lost');
    expect(freed).toHaveBeenCalled();
  });
});

describe('radianceLayersOf', () => {
  const LAYERS = createSkyLayers({ radianceFilter: 'importance-sample', radianceSize: 32 });

  it('reads the layers with their energies and the octmap sizes', () => {
    const radiance = radianceLayersOf(LAYERS, [1, 2]);

    expect([radiance.layers, radiance.layerEnergies, radiance.pixelSize]).toEqual([
      LAYERS.target.texture,
      [1, 2],
      1 / 32,
    ]);
  });

  it('hands the padding of each side over as UV (edge case)', () => {
    expect(radianceLayersOf(LAYERS, []).borderSize).toBeCloseTo(8 / 80);
  });
});

describe('octmapRadianceOf', () => {
  it('bakes the layers of the bake it is given, whatever the sky reads', async () => {
    const { renderer } = await nodeTestRenderer();

    const { radiance } = octmapRadianceOf(renderer, octmapPass(TIME_SKY), {
      radianceFilter: 'importance-sample',
      radianceSize: 32,
    });

    expect(radiance.layers.target.depth).toBe(8);
  });
});
