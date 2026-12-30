/**
 * What the volume pass draws for each render: the light pass's sampling and history blend, and the
 * copy into the volume every fog program reads. A recording renderer stands in for WebGL.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VOLUMETRIC_FOG_TEMPORAL_JITTERS } from '../../godot/rendering/environment/volumetricFog';
import { DEFAULT_CLEAR_COLOR } from '../../godot/rendering/rendering';
import { createEnvironmentSettings } from '../../resources/environment/build';
import { decodeEnvironment } from '../../resources/environment/decode';
import { directionalShadowAtlasDepth } from '../../shaders/shadows/directional/shadowAtlas';
import { castingSun } from '../testing/castingSun';
import { FogVolumeObject } from './fogVolumeObject';
import { FogDensityMaps } from '../../shaders/fog/fogDensityMaps';
import { loadFogShader } from '../fogShader/loadFogShader';
import type { TranspiledFog } from '../../shaders/fog/transpileFog';
import { VolumetricFogPass } from './volumetricFogPass';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { areaLightAtlasTexture } from '../areaLight/areaLightAtlas';
import { AREA_LIGHT_ATLAS_UNIFORM } from '../areaLight/areaTextureFetch';
import { skyOctmapLayout } from '../../godot/rendering/environment/skyReflection';
import { hideShownSky, SkyRadiance } from '../sky/skyRadiance';
import { SKY_LAYERS_UNIFORM, skyLayersSlot } from '../sky/skyRadiance.testkit';
import { setCameraCullMask } from '../visualLayers';

type VolumetricFogInputs = Parameters<VolumetricFogPass['prepare']>[3];

/** One light pass slice as it was drawn. */
interface LightDraw {
  sampleOffset: THREE.Vector3;
  historyAmount: number;
  stallAmount: number;
  frustumBegin: THREE.Vector2;
  frustumEnd: THREE.Vector2;
  directionalShadowAtlas: THREE.Texture | null;
  areaLightAtlas: THREE.Texture | null;
  skyLayers: THREE.Texture | null;
}

/** A renderer that records each draw instead of drawing it. */
class RecordingRenderer {
  autoClear = true;
  lightDraws: LightDraw[] = [];
  copies = 0;
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(private readonly size = new THREE.Vector2(64, 32)) {}

  getCurrentViewport(viewport: THREE.Vector4): THREE.Vector4 {
    return viewport.set(0, 0, this.size.x, this.size.y);
  }
  getRenderTarget(): THREE.WebGLRenderTarget | null {
    return this.target;
  }
  getActiveCubeFace(): number {
    return 0;
  }
  getActiveMipmapLevel(): number {
    return 0;
  }
  setRenderTarget(target: THREE.WebGLRenderTarget | null): void {
    this.target = target;
  }
  clear(): void {}
  getClearColor(colour: THREE.Color): THREE.Color {
    return colour.setRGB(0, 0, 0);
  }
  getClearAlpha(): number {
    return 1;
  }
  setClearColor(): void {}
  readonly state = { buffers: { color: { setMask() {} }, depth: { setMask() {} } } };
  render(quad: THREE.Mesh): void {
    const material = quad.material as THREE.ShaderMaterial;
    if (material.name === 'VolumetricFog.Copy') this.copies++;
    if (material.name !== 'VolumetricFog.Light') return;
    const uniforms = material.uniforms;
    this.lightDraws.push({
      sampleOffset: (uniforms['sampleOffset']!.value as THREE.Vector3).clone(),
      historyAmount: uniforms['historyAmount']!.value as number,
      stallAmount: uniforms['stallAmount']!.value as number,
      frustumBegin: (uniforms['frustumBegin']!.value as THREE.Vector2).clone(),
      frustumEnd: (uniforms['frustumEnd']!.value as THREE.Vector2).clone(),
      directionalShadowAtlas: uniforms['directionalShadowAtlas']!.value as THREE.Texture | null,
      areaLightAtlas: uniforms[AREA_LIGHT_ATLAS_UNIFORM]!.value as THREE.Texture | null,
      skyLayers: uniforms[SKY_LAYERS_UNIFORM]!.value as THREE.Texture | null,
    });
  }

  /** The light draws since the last call, and the copies, then forgets them. */
  take(): { lightDraws: LightDraw[]; copies: number } {
    const taken = { lightDraws: this.lightDraws, copies: this.copies };
    this.lightDraws = [];
    this.copies = 0;
    return taken;
  }

  /** No atlas has a texture here, so the raw depth read binds nothing. */
  getContext(): object {
    return {};
  }
  readonly properties = { get: () => ({}) };

  get asWebGL(): THREE.WebGLRenderer {
    return this as unknown as THREE.WebGLRenderer;
  }
}

/** A small grid, so each draw is two slices. */
const PROJECT = { volumeSize: 4, volumeDepth: 2, useFilter: true, useLegacyBlending: false };

function inputs(properties: Record<string, string> = {}): VolumetricFogInputs {
  const environment = decodeEnvironment({ volumetric_fog_enabled: 'true', ...properties });
  return {
    fog: createEnvironmentSettings(environment, DEFAULT_CLEAR_COLOR).volumetricFog!,
    project: PROJECT,
    lights: [],
    casters: [],
    volumes: [],
  };
}

function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(75, 2, 0.05, 4000);
  view.updateMatrixWorld();
  return view;
}

function moved(view: THREE.Camera): void {
  view.position.x += 1;
  view.updateMatrixWorld();
}

/** A fog shader whose draw the maps' spied `add` never runs. */
const fogShader = () => ({ usesTime: false }) as TranspiledFog;

/** A box FogVolume in front of the camera, running a fog shader. */
function fogVolume(): FogVolumeObject {
  const volume = new FogVolumeObject();
  volume.position.z = -5;
  volume.fog = fogShader();
  volume.updateMatrixWorld();
  return volume;
}

/** A FogVolume whose fog shader reads TIME. */
function timedFogVolume(): FogVolumeObject {
  const volume = fogVolume();
  volume.fog = { usesTime: true } as TranspiledFog;
  return volume;
}

const CENTRE = new THREE.Vector3(0.5, 0.5, 0.5);

const JITTERS = VOLUMETRIC_FOG_TEMPORAL_JITTERS.map(([x, y, z]) => new THREE.Vector3(x, y, z));

/** A new view's first render steps, and each still render after it adds one jitter. */
const RENDERS_TO_SETTLE = 1 + JITTERS.length;

/** Prepares `view` until it has converged, so the next render starts from its final volume. */
function settle(
  pass: VolumetricFogPass,
  renderer: RecordingRenderer,
  scene: THREE.Scene,
  view: THREE.Camera,
  fog: VolumetricFogInputs
) {
  for (let render = 0; render < RENDERS_TO_SETTLE; render++) {
    if (pass.prepare(renderer.asWebGL, scene, view, fog) === 0) return;
  }
}

/** What a shown sky holds that the volume reads: its layers' energies and its rotation. */
interface ShownSky {
  energies: readonly number[];
  rotation: THREE.Euler;
}

/** Shows a sky as `shown` says on `renderer`, as `<SkyLayer>` does before each render of its scene. */
function showSky(renderer: RecordingRenderer, shown: Partial<ShownSky>): void {
  const layers = { layout: skyOctmapLayout(32, 8), target: new THREE.WebGLArrayRenderTarget(1, 1, 1) };
  new SkyRadiance(renderer.asWebGL, layers, shown.rotation ?? new THREE.Euler()).show({
    contribution: 1,
    isAmbientSource: true,
    isReflected: true,
    energies: shown.energies ?? [1],
    energyMultiplier: 1,
  });
}

afterEach(hideShownSky);
// A volume's fog exists only once its module has loaded, which also brings the density maps.
beforeAll(() => loadFogShader());
// The recording renderer draws no node pass, so a volume's density draw only counts.
beforeEach(() => vi.spyOn(FogDensityMaps.prototype, 'add').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('VolumetricFogPass.prepare', () => {
  it('samples each cell centre with no history on the first render', () => {
    const renderer = new RecordingRenderer();
    new VolumetricFogPass().prepare(renderer.asWebGL, new THREE.Scene(), camera(), inputs());

    const { lightDraws } = renderer.take();
    expect(lightDraws).toHaveLength(PROJECT.volumeDepth);
    expect(lightDraws[0]).toMatchObject({ sampleOffset: CENTRE, historyAmount: 0 });
  });

  it("binds the area light atlas, which an area light's texture colours the fog through", () => {
    const renderer = new RecordingRenderer();
    new VolumetricFogPass().prepare(renderer.asWebGL, new THREE.Scene(), camera(), inputs());

    expect(renderer.take().lightDraws[0]!.areaLightAtlas).toBe(areaLightAtlasTexture());
  });

  it('draws no volume into a viewport with no area, as Godot draws no frame there', () => {
    const renderer = new RecordingRenderer(new THREE.Vector2(0, 0));

    const framesToConverge = new VolumetricFogPass().prepare(
      renderer.asWebGL,
      new THREE.Scene(),
      camera(),
      inputs()
    );

    expect(framesToConverge).toBe(0);
    expect(renderer.take()).toEqual({ lightDraws: [], copies: 0 });
  });

  it('draws no volume into a viewport so narrow that the grid has no column (edge case)', () => {
    // 1x40 against a side of 4: the ratio is 1 / 20, so the grid's width truncates to 0.
    const renderer = new RecordingRenderer(new THREE.Vector2(1, 40));

    const framesToConverge = new VolumetricFogPass().prepare(
      renderer.asWebGL,
      new THREE.Scene(),
      camera(),
      inputs()
    );

    expect(framesToConverge).toBe(0);
    expect(renderer.take()).toEqual({ lightDraws: [], copies: 0 });
  });

  it('counts down the jitters of a view that holds still, one a render, as Godot converges', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs();
    const framesToConverge = [pass.prepare(renderer.asWebGL, scene, view, fog)];
    JITTERS.forEach(() => framesToConverge.push(pass.prepare(renderer.asWebGL, scene, view, fog)));

    expect(framesToConverge).toEqual([16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  });

  it('draws the 16 jitters in order, each blended at its weight in the history Godot repeats', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs();
    pass.prepare(renderer.asWebGL, scene, view, fog);
    renderer.take();

    JITTERS.forEach(() => pass.prepare(renderer.asWebGL, scene, view, fog));

    const slices = renderer.take().lightDraws.filter((_, i) => i % PROJECT.volumeDepth === 0);
    expect(slices.map((draw) => draw.sampleOffset.x)).toEqual(JITTERS.map((jitter) => jitter.x));
    const amount = fog.fog.temporalReprojection!;
    const weights = slices.map((draw, jitter) =>
      slices.slice(jitter + 1).reduce((weight, later) => weight * later.historyAmount, 1 - draw.historyAmount)
    );
    const cycle = 1 - amount ** JITTERS.length;
    weights.forEach((weight, jitter) => {
      expect(weight).toBeCloseTo(((1 - amount) * amount ** (JITTERS.length - 1 - jitter)) / cycle, 6);
    });
  });

  it('stalls only the last jitter of a still view, as the half-float history of Godot does', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs();
    pass.prepare(renderer.asWebGL, scene, view, fog);
    renderer.take();

    JITTERS.forEach(() => pass.prepare(renderer.asWebGL, scene, view, fog));

    const slices = renderer.take().lightDraws.filter((_, i) => i % PROJECT.volumeDepth === 0);
    const amount = fog.fog.temporalReprojection!;
    expect(slices.map((draw) => draw.stallAmount)).toEqual(
      JITTERS.map((_, i) => (i === JITTERS.length - 1 ? amount : 0))
    );
  });

  it('converges on the last jitter alone at a reprojection amount of 0', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs({ volumetric_fog_temporal_reprojection_amount: '0' });
    pass.prepare(renderer.asWebGL, scene, view, fog);
    renderer.take();

    JITTERS.forEach(() => pass.prepare(renderer.asWebGL, scene, view, fog));

    const slices = renderer.take().lightDraws.filter((_, i) => i % PROJECT.volumeDepth === 0);
    expect(slices.map((draw) => draw.historyAmount)).toEqual(JITTERS.map(() => 0));
  });

  it('takes no stall at a reprojection amount of 1, where the history never steps', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs({ volumetric_fog_temporal_reprojection_amount: '1' });
    pass.prepare(renderer.asWebGL, scene, view, fog);
    renderer.take();

    JITTERS.forEach(() => pass.prepare(renderer.asWebGL, scene, view, fog));

    const slices = renderer.take().lightDraws.filter((_, i) => i % PROJECT.volumeDepth === 0);
    expect(slices.map((draw) => draw.stallAmount)).toEqual(JITTERS.map(() => 0));
  });

  it('draws nothing more for a view that has converged', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs();
    settle(pass, renderer, scene, view, fog);
    renderer.take();

    expect(pass.prepare(renderer.asWebGL, scene, view, fog)).toBe(0);
    expect(renderer.take()).toEqual({ lightDraws: [], copies: 0 });
  });

  it('draws again for a still view whose camera takes another cull mask', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs();
    settle(pass, renderer, scene, view, fog);
    renderer.take();
    setCameraCullMask(view, 1);

    pass.prepare(renderer.asWebGL, scene, view, fog);

    expect(renderer.take().lightDraws).toHaveLength(PROJECT.volumeDepth);
  });

  it('blends a moving view into its history at the reprojection amount, one jitter a frame', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs({ volumetric_fog_temporal_reprojection_amount: '0.6' });
    pass.prepare(renderer.asWebGL, scene, view, fog);
    renderer.take();

    moved(view);
    expect(pass.prepare(renderer.asWebGL, scene, view, fog)).toBe(JITTERS.length);
    const [draw] = renderer.take().lightDraws;
    const [x, y, z] = VOLUMETRIC_FOG_TEMPORAL_JITTERS[1]!;
    expect(draw).toMatchObject({ historyAmount: 0.6 });
    expect(draw!.sampleOffset.x).toBe(x);
    expect(draw!.sampleOffset.y).toBe(y);
    expect(draw!.sampleOffset.z).toBe(z);
  });

  it('samples the centres and keeps no history without temporal reprojection', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs({ volumetric_fog_temporal_reprojection_enabled: 'false' });
    expect(pass.prepare(renderer.asWebGL, scene, view, fog)).toBe(0);

    moved(view);
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws.at(-1)).toMatchObject({
      sampleOffset: CENTRE,
      historyAmount: 0,
    });
  });

  it('copies the volume of whichever scene renders next, without drawing it again', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const first = new THREE.Scene();
    const second = new THREE.Scene();
    const view = camera();
    const fog = inputs({ volumetric_fog_temporal_reprojection_enabled: 'false' });
    pass.prepare(renderer.asWebGL, first, view, fog);
    pass.prepare(renderer.asWebGL, second, view, fog);
    renderer.take();

    pass.prepare(renderer.asWebGL, first, view, fog);
    expect(renderer.take()).toEqual({ lightDraws: [], copies: PROJECT.volumeDepth });
  });

  it('keeps each camera its own history, so two still cameras on one scene both settle', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const main = camera();
    const other = camera();
    moved(other);
    const fog = inputs();
    for (let render = 0; render < RENDERS_TO_SETTLE; render++) {
      pass.prepare(renderer.asWebGL, scene, main, fog);
      pass.prepare(renderer.asWebGL, scene, other, fog);
    }
    renderer.take();

    expect(pass.prepare(renderer.asWebGL, scene, main, fog)).toBe(0);
    expect(pass.prepare(renderer.asWebGL, scene, other, fog)).toBe(0);
    expect(renderer.take().lightDraws).toEqual([]);
  });

  it("frees every camera's volume and history when the scene is forgotten", () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    pass.prepare(renderer.asWebGL, scene, camera(), inputs());
    pass.prepare(renderer.asWebGL, scene, camera(), inputs());
    const dispose = vi.spyOn(THREE.WebGL3DRenderTarget.prototype, 'dispose');

    pass.forget(scene);

    const cameras = 2;
    const targetsPerView = 2;
    expect(dispose).toHaveBeenCalledTimes(cameras * targetsPerView);
    dispose.mockRestore();
  });

  it("reads the ambient from the shown sky's radiance layers, which the surfaces read", () => {
    const renderer = new RecordingRenderer();
    new VolumetricFogPass().prepare(renderer.asWebGL, new THREE.Scene(), camera(), inputs());

    expect(renderer.take().lightDraws[0]!.skyLayers).toBe(skyLayersSlot);
  });

  it.each([
    ['turns', { rotation: new THREE.Euler(0, 0.5, 0) }],
    ['takes another energy', { energies: [2] }],
    ['takes another energy for one layer', { energies: [1, 1, 2] }],
  ])('draws again when the sky %s', (_change, bake: Partial<ShownSky>) => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs({ volumetric_fog_temporal_reprojection_enabled: 'false' });
    showSky(renderer, {});
    pass.prepare(renderer.asWebGL, scene, view, fog);
    renderer.take();

    showSky(renderer, bake);
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toHaveLength(PROJECT.volumeDepth);
  });

  it("keeps the volume when only the sky's share of the surfaces' ambient changes (edge case)", () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = inputs({ volumetric_fog_temporal_reprojection_enabled: 'false' });
    const layers = { layout: skyOctmapLayout(32, 8), target: new THREE.WebGLArrayRenderTarget(1, 1, 1) };
    const sky = new SkyRadiance(renderer.asWebGL, layers, new THREE.Euler());
    sky.show({
      contribution: 1,
      isAmbientSource: true,
      isReflected: true,
      energies: [1],
      energyMultiplier: 1,
    });
    pass.prepare(renderer.asWebGL, scene, view, fog);
    renderer.take();

    sky.show({
      contribution: 0.25,
      isAmbientSource: true,
      isReflected: true,
      energies: [1],
      energyMultiplier: 1,
    });
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toHaveLength(0);
  });

  it('spans one section at both ends for an orthographic camera (edge case)', () => {
    const renderer = new RecordingRenderer();
    const view = new THREE.OrthographicCamera(-3, 3, 2, -2, 0.5, 50);
    view.updateMatrixWorld();
    new VolumetricFogPass().prepare(renderer.asWebGL, new THREE.Scene(), view, inputs());

    const [draw] = renderer.take().lightDraws;
    expect(draw!.frustumBegin).toEqual(draw!.frustumEnd);
    expect(draw!.frustumEnd.x).toBeCloseTo(3, 6);
  });

  it('reads the directional atlas when a light shadows the fog', () => {
    const renderer = new RecordingRenderer();
    new VolumetricFogPass().prepare(renderer.asWebGL, new THREE.Scene(), camera(), {
      ...inputs(),
      lights: [castingSun()],
    });

    expect(renderer.take().lightDraws[0]!.directionalShadowAtlas).toBe(directionalShadowAtlasDepth());
  });

  it('reads no atlas when no light shadows the fog (edge case)', () => {
    const renderer = new RecordingRenderer();
    new VolumetricFogPass().prepare(renderer.asWebGL, new THREE.Scene(), camera(), {
      ...inputs(),
      lights: [new THREE.DirectionalLight()],
    });

    expect(renderer.take().lightDraws[0]!.directionalShadowAtlas).toBeNull();
  });

  it('draws a still view again when a caster of a shadowed light moves', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const box = Object.assign(new THREE.Mesh(), { castShadow: true });
    const fog = { ...inputs(), lights: [castingSun()], casters: [box] };
    settle(pass, renderer, scene, view, fog);
    renderer.take();

    box.position.y = 1;
    box.updateMatrixWorld();
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toHaveLength(PROJECT.volumeDepth);
  });

  it('draws a still view again when a FogVolume moves', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const volume = fogVolume();
    const fog = { ...inputs(), volumes: [volume] };
    settle(pass, renderer, scene, view, fog);
    renderer.take();

    volume.position.y = 1;
    volume.updateMatrixWorld();
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toHaveLength(PROJECT.volumeDepth);
  });

  it('draws a still view again when a FogVolume runs another fog shader', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const volume = fogVolume();
    const fog = { ...inputs(), volumes: [volume] };
    settle(pass, renderer, scene, view, fog);
    renderer.take();

    volume.fog = fogShader();
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toHaveLength(PROJECT.volumeDepth);
  });

  it('draws a still view again when TIME moves under a fog shader that reads it', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = { ...inputs(), volumes: [timedFogVolume()] };
    settle(pass, renderer, scene, view, fog);
    renderer.take();

    canvasShaderTime(renderer.asWebGL).time += 0.5;
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toHaveLength(PROJECT.volumeDepth);
  });

  it('holds a still view while TIME stands still under a fog shader that reads it', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = { ...inputs(), volumes: [timedFogVolume()] };
    settle(pass, renderer, scene, view, fog);
    renderer.take();

    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toEqual([]);
  });

  it('asks for no frame while TIME stands still under a fog shader that reads it', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = { ...inputs(), volumes: [timedFogVolume()] };
    settle(pass, renderer, scene, view, fog);

    expect(pass.prepare(renderer.asWebGL, scene, view, fog)).toBe(0);
  });

  it('asks for the next frame while TIME moves under a fog shader that reads it', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = { ...inputs(), volumes: [timedFogVolume()] };
    settle(pass, renderer, scene, view, fog);

    canvasShaderTime(renderer.asWebGL).time += 0.5;
    expect(pass.prepare(renderer.asWebGL, scene, view, fog)).toBe(JITTERS.length);
  });

  it("runs each FogVolume's fog shader into the maps before the light pass reads them", () => {
    const added = vi.mocked(FogDensityMaps.prototype.add);
    const renderer = new RecordingRenderer();
    const volume = fogVolume();
    new VolumetricFogPass().prepare(renderer.asWebGL, new THREE.Scene(), camera(), {
      ...inputs(),
      volumes: [volume],
    });
    expect(added.mock.calls.map(([, fog]) => fog)).toEqual([volume.fog]);
  });

  it('asks for one more frame while TIME moves and no jitter follows it (edge case)', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const fog = {
      ...inputs({ volumetric_fog_temporal_reprojection_enabled: 'false' }),
      volumes: [timedFogVolume()],
    };
    pass.prepare(renderer.asWebGL, scene, view, fog);

    canvasShaderTime(renderer.asWebGL).time += 0.5;
    expect(pass.prepare(renderer.asWebGL, scene, view, fog)).toBe(1);
  });

  it('holds a still view when a mesh moves and no light shadows the fog (edge case)', () => {
    const renderer = new RecordingRenderer();
    const pass = new VolumetricFogPass();
    const scene = new THREE.Scene();
    const view = camera();
    const box = Object.assign(new THREE.Mesh(), { castShadow: true });
    const fog = { ...inputs(), casters: [box] };
    settle(pass, renderer, scene, view, fog);
    renderer.take();

    box.position.y = 1;
    box.updateMatrixWorld();
    pass.prepare(renderer.asWebGL, scene, view, fog);
    expect(renderer.take().lightDraws).toEqual([]);
  });
});
