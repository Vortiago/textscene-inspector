import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Data3DTexture, type DataTexture } from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { FogVolumeShape } from '../../../godot/rendering/environment/fogVolume';
import { variant } from '../../../godot/variant/value/variant';
import { setLogAdapter, type LogAdapter } from '@textscene/utils/logger';
import { parseShaderFile, parseTresFile } from '../../../parser/parsedResource';
import type { TscnExternalResource, TscnInternalResource, TscnNode } from '../../../parser/types';
import { FogVolumeObject } from '../../../r3f/fog/fogVolumeObject';
import * as globalScope from '../../../r3f/shaderGlobals/ShaderGlobalsScope';
import { ShaderGlobalsState } from '../../../shaders/uniforms/shaderGlobalsState';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { FogVolume } from './Component';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { parseFogVolume } from './parser';

// The test renderer has no WebGL context to build TSL nodes on, and the fog draw needs none until it runs.
vi.mock('../../../r3f/canvasRenderer/canvasNodesHandler', () => ({ useNodesHandler: () => 'ready' }));

const FOG_MATERIAL: TscnInternalResource = {
  id: 'FogMaterial_1',
  type: 'FogMaterial',
  data: { density: '-2' },
};
const FOG_SHADER: TscnInternalResource = {
  id: 'Shader_fog',
  type: 'Shader',
  data: { code: '"shader_type fog;\nuniform float thickness = 0.5;\nvoid fog() { DENSITY = thickness; }"' },
};
const SPATIAL_SHADER: TscnInternalResource = {
  id: 'Shader_spatial',
  type: 'Shader',
  data: { code: '"shader_type spatial;\nvoid fragment() {}"' },
};
const EMPTY_SHADER: TscnInternalResource = { id: 'Shader_empty', type: 'Shader', data: {} };
const FOG_VISUAL_SHADER: TscnInternalResource = {
  id: 'VisualShader_fog',
  type: 'VisualShader',
  data: { mode: '4' },
};
const SPATIAL_VISUAL_SHADER: TscnInternalResource = {
  id: 'VisualShader_spatial',
  type: 'VisualShader',
  data: {},
};
/** A ShaderMaterial with `shader` as its shader reference, or none. */
function shaderMaterial(id: string, shader?: string): TscnInternalResource {
  return { id, type: 'ShaderMaterial', data: shader ? { shader } : {} };
}
const SHADER_MATERIAL = shaderMaterial('ShaderMaterial_1');
const FOG_SHADER_MATERIAL = shaderMaterial('ShaderMaterial_fog', 'SubResource("Shader_fog")');
const RESOURCES = [
  FOG_MATERIAL,
  SHADER_MATERIAL,
  FOG_SHADER,
  SPATIAL_SHADER,
  FOG_SHADER_MATERIAL,
  shaderMaterial('ShaderMaterial_spatial', 'SubResource("Shader_spatial")'),
  shaderMaterial('ShaderMaterial_file', 'ExtResource("2_shader")'),
  shaderMaterial('ShaderMaterial_tres', 'ExtResource("3_shader")'),
  shaderMaterial('ShaderMaterial_spatial_file', 'ExtResource("4_shader")'),
  shaderMaterial('ShaderMaterial_unloaded', 'ExtResource("5_shader")'),
  shaderMaterial('ShaderMaterial_unreadable', 'ExtResource("6_shader")'),
  shaderMaterial('ShaderMaterial_null', 'null'),
  shaderMaterial('ShaderMaterial_missing', 'SubResource("Missing")'),
  EMPTY_SHADER,
  shaderMaterial('ShaderMaterial_empty', 'SubResource("Shader_empty")'),
  FOG_VISUAL_SHADER,
  shaderMaterial('ShaderMaterial_visual_fog', 'SubResource("VisualShader_fog")'),
  SPATIAL_VISUAL_SHADER,
  shaderMaterial('ShaderMaterial_visual_spatial', 'SubResource("VisualShader_spatial")'),
];
const SPATIAL_SHADER_PATH = 'res://fog/spatial.tres';
const FOG_SHADER_FILE_PATH = 'res://fog/wisps.gdshader';
const SPATIAL_SHADER_FILE_PATH = 'res://fog/spatial.gdshader';
const UNREADABLE_SHADER_PATH = 'res://fog/unreadable.gdshader';
const ATLAS_PATH = 'res://fog/atlas.tres';
const EXTERNAL_RESOURCES: TscnExternalResource[] = [
  { id: 'atlas', type: 'Texture2D', path: ATLAS_PATH },
  { id: '2_shader', type: 'Shader', path: FOG_SHADER_FILE_PATH },
  { id: '3_shader', type: 'Shader', path: SPATIAL_SHADER_PATH },
  { id: '4_shader', type: 'Shader', path: SPATIAL_SHADER_FILE_PATH },
  { id: '5_shader', type: 'Shader', path: 'res://fog/unloaded.gdshader' },
  { id: '6_shader', type: 'Shader', path: UNREADABLE_SHADER_PATH },
];

function fogVolumeNode(props: Record<string, string>): TscnNode {
  return {
    rawProperties: {},
    name: 'Fog',
    type: 'FogVolume',
    children: [],
    properties: parseFogVolume({ type: 'node', attributes: { type: 'FogVolume', name: 'Fog' } }, props),
  };
}

/** The fog volume a FogVolume node with `props` puts into its scene. */
async function mountedVolume(
  props: Record<string, string>,
  resources: TscnInternalResource[] = RESOURCES,
  fake = createFakeResourceLoader()
): Promise<FogVolumeObject> {
  fake.resources.seed(SPATIAL_SHADER_PATH, {
    resourceType: 'Shader',
    properties: SPATIAL_SHADER.data,
    extResources: [],
    subResources: [],
  });
  fake.resources.seed(
    FOG_SHADER_FILE_PATH,
    parseShaderFile('shader_type fog;\nuniform float wisps;\nvoid fog() { DENSITY = wisps; }\n')
  );
  fake.resources.seed(SPATIAL_SHADER_FILE_PATH, parseShaderFile('shader_type spatial;\n'));
  fake.resources.seed(UNREADABLE_SHADER_PATH, null);
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={resources} externalResources={EXTERNAL_RESOURCES}>
        <NodePathProvider path="Fog">
          <FogVolume node={fogVolumeNode(props)} />
        </NodePathProvider>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  const volumes: FogVolumeObject[] = [];
  renderer.scene.instance.traverse((object) => {
    if (object instanceof FogVolumeObject) volumes.push(object);
  });
  expect(volumes).toHaveLength(1);
  return volumes[0]!;
}

/** The uniforms of the fog shader `volume` runs. */
function parametersOf(volume: FogVolumeObject): string[] {
  return [...(volume.fog?.parameters.keys() ?? [])];
}

/** Whether `volume` runs Godot's default fog shader, which declares no uniform. */
function runsDefaultFog(volume: FogVolumeObject): boolean {
  return volume.fog !== null && volume.fog.parameters.size === 0;
}

describe('<FogVolume>', () => {
  // The translator chunk outlasts a settle tick on a cold module cache.
  beforeAll(() => import('../../../r3f/fogShader/fogShader'));

  it('puts its shape and size into the scene', async () => {
    const volume = await mountedVolume({ shape: '0', size: 'Vector3(4, 3, 4)' });
    expect(volume.shape).toBe(FogVolumeShape.ELLIPSOID);
    expect(volume.size.toArray()).toEqual([4, 3, 4]);
  });

  it("runs its FogMaterial's shader", async () => {
    const volume = await mountedVolume({ material: 'SubResource("FogMaterial_1")' });
    expect(parametersOf(volume)).toEqual(expect.arrayContaining(['density', 'density_texture']));
  });

  it("runs Godot's default fog shader for a volume without a material", async () => {
    expect(runsDefaultFog(await mountedVolume({}))).toBe(true);
  });

  it("runs a fog ShaderMaterial's shader", async () => {
    const volume = await mountedVolume({ material: 'SubResource("ShaderMaterial_fog")' });
    expect(parametersOf(volume)).toEqual(['thickness']);
  });

  it('restores the default sampler when a saved atlas switches to a CanvasTexture', async () => {
    const atlas = (sheet: string) =>
      parseTresFile(`[gd_resource type="AtlasTexture" format=3]
[sub_resource type="NoiseTexture2D" id="Noise"]
width = 4
height = 4
[sub_resource type="CanvasTexture" id="Canvas"]
diffuse_texture = SubResource("Noise")
[resource]
atlas = SubResource("${sheet}")
region = Rect2(0, 0, 4, 4)`);
    const fake = createFakeResourceLoader();
    fake.resources.seed(ATLAS_PATH, atlas('Noise'));
    const code =
      'shader_type fog; uniform sampler2D image_tex; void fog(){ DENSITY = 1.0; EMISSION = texture(image_tex, vec2(0.125)).rgb; }';
    const volume = await mountedVolume(
      { material: 'SubResource("ShaderMaterial_fog")' },
      [
        {
          ...FOG_SHADER_MATERIAL,
          data: { ...FOG_SHADER_MATERIAL.data, 'shader_parameter/image_tex': 'ExtResource("atlas")' },
        },
        { ...FOG_SHADER, data: { code: JSON.stringify(code) } },
      ],
      fake
    );
    expect(parametersOf(volume)).toEqual(['image_tex']);
    const fog = volume.fog!;
    const sample = () => {
      const texture = fog.parameters.get('image_tex')!.textureNodes![0]!.value as DataTexture;
      return [...texture.image.data!.slice(0, 4)];
    };
    const checker = [255, 0, 255, 255];
    expect(sample()).toEqual(checker);
    for (const sheet of ['Canvas', 'Noise', 'Canvas']) {
      const previous = volume.fogValues;
      await ReactThreeTestRenderer.act(async () => fake.resources._resolve(ATLAS_PATH, atlas(sheet)));
      expect(volume.fog).toBe(fog);
      expect(volume.fogValues).not.toBe(previous);
      expect(sample()).toEqual(sheet === 'Noise' ? checker : [255, 255, 255, 255]);
    }
  });

  it('redraws a retained fog pass only when its global sampler changes', async () => {
    const state = new ShaderGlobalsState({
      bufferSize: 4096,
      globals: [{ name: 'volume', type: 'sampler3D', value: variant('STRING', '') }],
      linearisesInstanceColours: true,
    });
    const scope = vi.spyOn(globalScope, 'useShaderGlobals').mockReturnValue(state);
    onTestFinished(() => scope.mockRestore());
    const code =
      'shader_type fog; global uniform sampler3D volume; void fog(){ DENSITY = texture(volume, vec3(0.5)).r; }';
    const volume = await mountedVolume({ material: 'SubResource("ShaderMaterial_fog")' }, [
      FOG_SHADER_MATERIAL,
      { ...FOG_SHADER, data: { code: JSON.stringify(code) } },
    ]);
    const fog = volume.fog!;
    const initial = volume.fogValues;
    const project = new Data3DTexture();
    const override = new Data3DTexture();
    const image = () => fog.parameters.get('volume')!.textureNodes![0]!.value.image;
    await ReactThreeTestRenderer.act(async () => state.setTextures(new Map([['volume', project]])));
    expect(image()).toBe(project.image);
    expect(volume.fogValues).not.toBe(initial);
    const loaded = volume.fogValues;
    const version = fog.draw.mesh.material.version;
    await ReactThreeTestRenderer.act(async () => state.setOverrides(new Map([['volume', override]])));
    expect(image()).toBe(override.image);
    expect(volume.fog).toBe(fog);
    expect(fog.draw.mesh.material.version).toBe(version);
    expect(volume.fogValues).not.toBe(loaded);
    const overridden = volume.fogValues;
    const next = new Data3DTexture();
    await ReactThreeTestRenderer.act(async () =>
      state.setTextures(
        new Map([
          ['volume', next],
          ['other', new Data3DTexture()],
        ])
      )
    );
    expect(volume.fogValues).toBe(overridden);
    await ReactThreeTestRenderer.act(async () => state.setOverrides(undefined));
    expect(volume.fog).toBe(fog);
    expect(image()).toBe(next.image);
    expect(volume.fogValues).not.toBe(overridden);
  });

  it('runs a ShaderMaterial whose .gdshader is a fog shader', async () => {
    const volume = await mountedVolume({ material: 'SubResource("ShaderMaterial_file")' });
    expect(parametersOf(volume)).toEqual(['wisps']);
  });

  it.each([
    ['whose .tres shader is spatial', 'ShaderMaterial_tres'],
    ['whose .gdshader is spatial', 'ShaderMaterial_spatial_file'],
    ['whose shader does not load (error case)', 'ShaderMaterial_unreadable'],
    ['whose shader is null (edge case)', 'ShaderMaterial_null'],
    ['whose shader is missing (error case)', 'ShaderMaterial_missing'],
    ['without a shader (edge case)', 'ShaderMaterial_1'],
    ['that is spatial (error case)', 'ShaderMaterial_spatial'],
    ['whose shader has no code (edge case)', 'ShaderMaterial_empty'],
    ['whose VisualShader is spatial (edge case)', 'ShaderMaterial_visual_spatial'],
  ])("runs Godot's default fog shader for a ShaderMaterial %s", async (_, id) => {
    expect(runsDefaultFog(await mountedVolume({ material: `SubResource("${id}")` }))).toBe(true);
  });

  it("runs Godot's default fog shader when its material is missing (error case)", async () => {
    expect(runsDefaultFog(await mountedVolume({ material: 'SubResource("Missing")' }))).toBe(true);
  });

  it('runs no fog shader for a ShaderMaterial whose fog VisualShader the previewer does not run', async () => {
    const volume = await mountedVolume({ material: 'SubResource("ShaderMaterial_visual_fog")' });
    expect(volume.fog).toBeNull();
  });
});

describe('<FogVolume> with a shader it does not run', () => {
  afterEach(() => setLogAdapter(null));

  /** The `[FogVolume]` messages the logger receives at info level while `run` runs. */
  async function fogVolumeInfoMessages(run: () => Promise<unknown>): Promise<string[]> {
    const info = vi.fn();
    const adapter: LogAdapter = { trace: vi.fn(), debug: vi.fn(), info, warn: vi.fn(), error: vi.fn() };
    setLogAdapter(adapter);
    await run();
    return info.mock.calls
      .map(([message]) => String(message))
      .filter((message) => message.startsWith('[FogVolume]'));
  }

  it('logs once that it adds no fog for a fog VisualShader', async () => {
    // A fresh id: the module keeps one decoded material per id, which an earlier test logged.
    const resources = [
      shaderMaterial('ShaderMaterial_visual_logged', 'SubResource("VisualShader_fog")'),
      FOG_VISUAL_SHADER,
    ];
    const props = { material: 'SubResource("ShaderMaterial_visual_logged")' };
    const messages = await fogVolumeInfoMessages(async () => {
      await mountedVolume(props, resources);
      await mountedVolume(props, resources);
    });
    expect(messages).toHaveLength(1);
  });

  it('logs nothing for a spatial shader, which Godot also fills with its default fog (edge case)', async () => {
    const props = { material: 'SubResource("ShaderMaterial_spatial")' };
    expect(await fogVolumeInfoMessages(() => mountedVolume(props))).toEqual([]);
  });
});
