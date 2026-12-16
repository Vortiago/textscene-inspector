/**
 * Tests the quad a PointLight2D feeds the light accumulation pre-pass: its camera
 * layer, its blend and its shader's light term. The light draws nothing on the
 * visible canvas.
 */

import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';

import { parsePointLight2D } from './parser';
import { PointLight2D } from './Component';
import { CanvasWorkspaceProvider } from '../../../r3f/contexts/CanvasWorkspaceContext';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import * as atlasBuild from '../../../resources/textures/atlastexture/build';
import { createTextureFromBuffer } from '../../../resources/formats/image/textureProcessing';
import { DEFAULT_TEXTURE_IMPORT } from '../../../godot/import/textureImport';
import { CanvasLighting2DProvider } from '../../../r3f/lighting2d/CanvasLighting2D';
import {
  apartLightRecord,
  placeOf,
  RecordApartLights,
  type ApartLightRecord,
} from '../../../r3f/lighting2d/testing/apartLightProbe';
import { LIGHT_PASS_LAYER } from '../../../r3f/lighting2d/lightPassLayers';
import { canvasColorSpaceOf } from '../../../r3f/canvasColorSpace';
import { useState, type ReactNode } from 'react';
import { AnimatedTextureFrameSources } from '../../../resources/textures/animatedtexture/FrameSources';
import { AnimatedTextureContext } from '../../../resources/textures/animatedtexture/context';
import { AnimatedTexturePlayers } from '../../../resources/textures/animatedtexture/players';
import { createEditRects, EditRectsProvider } from '../../../r3f/editRect/editRects';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { RunningGameScope } from '../../../r3f/contexts/EditorHintContext';
import { gradientIcon, iconUploads } from '../../../r3f/controls/native/testing/ownIcon';

// happy-dom never settles a real image load, so the decode hands back a bare
// texture. Everything after it is the real `createTextureFromBuffer`.
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class FakeTextureLoader {
    load(_url: string, onLoad: (texture: InstanceType<typeof actual.Texture>) => void): void {
      onLoad(new actual.Texture());
    }
  }
  return { ...actual, TextureLoader: FakeTextureLoader };
});

const nodeHeading = { type: 'node' as const, attributes: { type: 'PointLight2D', name: 'Light' } };

const TEX = 'res://light.png';

function node(raw: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name: 'Light',
    type: 'PointLight2D',
    children: [],
    properties: parsePointLight2D(nodeHeading, { texture: 'ExtResource("1")', ...raw }),
  };
}

async function render(
  rootNode: TscnNode,
  tex = new THREE.Texture(),
  apartLights?: ApartLightRecord,
  internalResources: TscnInternalResource[] = [],
  around: (light: ReactNode) => ReactNode = (light) => light
) {
  const fake = createFakeResourceLoader();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: 64, height: 64 };
  fake.textures.seed(TEX, tex);

  // The lighting provider is mounted because the light's camera layer is the
  // layer of its cull-mask class, which only the provider can assign: an
  // unclassified light deliberately draws nowhere.
  return ReactThreeTestRenderer.create(
    <CanvasWorkspaceProvider workspace="2d">
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={internalResources}
          externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
        >
          <CanvasLighting2DProvider
            space={canvasColorSpaceOf(false)}
            canvasModulate={{ r: 1, g: 1, b: 1, a: 1 }}
          >
            <RecordApartLights record={apartLights ?? apartLightRecord()}>
              {around(<PointLight2D node={rootNode} />)}
            </RecordApartLights>
          </CanvasLighting2DProvider>
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    </CanvasWorkspaceProvider>
  );
}

type Rendered = Awaited<ReturnType<typeof render>>;

/** The cookie quad, skipping the accumulator's own seed quad. */
function lightMesh(r: Rendered): THREE.Mesh | undefined {
  return r.scene
    .findAllByType('Mesh')
    .map((o) => o.instance as THREE.Mesh)
    .find((m) => !(m.material as THREE.ShaderMaterial).uniforms?.uSeed);
}

function lightMaterial(r: Rendered): THREE.ShaderMaterial {
  const mesh = lightMesh(r);
  expect(mesh, 'an enabled PointLight2D with a texture should render its cookie quad').toBeDefined();
  return mesh!.material as THREE.ShaderMaterial;
}

describe('PointLight2D Component', () => {
  it('emits the cookie quad on the light pass layer alone, so the visible pass never draws it', async () => {
    // A camera whose mask is the default layer 0 cannot see it. Only the accumulation pre-pass,
    // which points the camera at this layer alone, can.
    expect(lightMesh(await render(node()))!.layers.mask).toBe(1 << LIGHT_PASS_LAYER);
  });

  it('accumulates ADD as src×srcAlpha + dst, matching light_blend_compute', async () => {
    const mat = lightMaterial(await render(node()));
    expect(mat.blending).toBe(THREE.CustomBlending);
    expect(mat.blendSrc).toBe(THREE.SrcAlphaFactor);
    expect(mat.blendDst).toBe(THREE.OneFactor);
    expect(mat.blendEquation).toBe(THREE.AddEquation);
  });

  it('accumulates SUB by reverse-subtracting the same term', async () => {
    const mat = lightMaterial(await render(node({ blend_mode: '1' })));
    expect(mat.blendEquation).toBe(THREE.ReverseSubtractEquation);
    expect(mat.blendSrc).toBe(THREE.SrcAlphaFactor);
    expect(mat.blendDst).toBe(THREE.OneFactor);
    // Alpha still sums: light_only_alpha is a plain sum whatever the rgb mode.
    expect(mat.blendEquationAlpha).toBe(THREE.AddEquation);
    expect(mat.blendSrcAlpha).toBe(THREE.OneFactor);
    expect(mat.blendDstAlpha).toBe(THREE.OneFactor);
  });

  it('accumulates MIX by interpolating toward the light, not by adding it', async () => {
    const mat = lightMaterial(await render(node({ blend_mode: '2' })));
    // mix(dst, src, srcAlpha) is src×srcAlpha + dst×(1−srcAlpha). ADD's OneFactor
    // here would render MIX identically to ADD.
    expect(mat.blendSrc).toBe(THREE.SrcAlphaFactor);
    expect(mat.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    expect(mat.blendEquation).toBe(THREE.AddEquation);
  });

  it('sorts with the transparent list, so MIX lights replay in canvas order', async () => {
    // The opaque list sorts nearest-first, which reverses canvas order, and MIX
    // is the one mode whose result depends on that order.
    expect(lightMaterial(await render(node({ blend_mode: '2' }))).transparent).toBe(true);
  });

  it('places itself for a normal-mapped item: its origin, not its offset, and its height', async () => {
    const apartLights = apartLightRecord();
    const placed = node({ position: 'Vector2(576, 324)', offset: 'Vector2(30, 0)', height: '50.0' });
    await render(placed, undefined, apartLights);
    expect(placeOf(apartLights, 0).toArray()).toEqual([576, -324, 50]);
    expect(apartLights.declarations.get(0)).toMatchObject({ mixes: false });
  });

  it('declares itself a MIX light', async () => {
    const apartLights = apartLightRecord();
    await render(node({ blend_mode: '2' }), undefined, apartLights);
    expect(apartLights.declarations.get(0)).toMatchObject({ mixes: true });
  });

  it('draws no quad when enabled=false', async () => {
    const r = await render(node({ enabled: 'false' }));
    expect(r.scene.findAllByType('Mesh').length).toBe(0);
  });

  it('draws no quad when editor_only where the game runs', async () => {
    const inGame = (light: ReactNode) => <RunningGameScope>{light}</RunningGameScope>;
    const r = await render(node({ editor_only: 'true' }), undefined, undefined, [], inGame);
    expect(lightMesh(r)).toBeUndefined();
  });

  it('draws its quad when editor_only in the editor', async () => {
    expect(lightMesh(await render(node({ editor_only: 'true' })))).toBeDefined();
  });

  it('makes no cookie view when enabled=false, since nothing draws it', async () => {
    const clone = vi.spyOn(THREE.Texture.prototype, 'clone');
    await render(node({ enabled: 'false' }));
    expect(clone).not.toHaveBeenCalled();
    clone.mockRestore();
  });

  it('still draws its children when enabled=false, since `enabled` switches the light alone', async () => {
    const light = node({ enabled: 'false' });
    const fake = createFakeResourceLoader();
    const r = await ReactThreeTestRenderer.create(
      <CanvasWorkspaceProvider workspace="2d">
        <ResourceLoaderProvider loader={fake.loader}>
          <SceneResourcesProvider internalResources={[]} externalResources={[]}>
            <PointLight2D node={light}>
              <group name="Blob" />
            </PointLight2D>
          </SceneResourcesProvider>
        </ResourceLoaderProvider>
      </CanvasWorkspaceProvider>
    );
    expect(r.scene.findAll((o) => o.props.name === 'Blob')).not.toHaveLength(0);
  });

  it('applies texture_scale to quad dimensions', async () => {
    const r = await render(node({ texture_scale: '2.0' }));
    const geom = lightMesh(r)!.geometry as THREE.PlaneGeometry;
    expect(geom.parameters.width).toBeCloseTo(128, 5); // 64 * 2
    expect(geom.parameters.height).toBeCloseTo(128, 5); // 64 * 2
  });

  it("offsets the quad by `offset`, with Godot's Y pointing down", async () => {
    const r = await render(node({ offset: 'Vector2(10, 4)' }));
    expect(lightMesh(r)!.position.x).toBeCloseTo(10, 5);
    expect(lightMesh(r)!.position.y).toBeCloseTo(-4, 5);
  });

  it('hands the shader its colour in sRGB, NOT converted to linear', async () => {
    // Godot scales the light in the canvas' own sRGB space (`hdr_2d` off), and
    // the quad's shader does the whole light term there. Converting here would
    // dim `energy` to energy^(1/2.2) once the frame is re-encoded.
    const mat = lightMaterial(await render(node({ color: 'Color(0.5, 0.5, 0.5, 1)' })));
    const color = mat.uniforms.uColor!.value as THREE.Vector3;
    expect(color.x).toBeCloseTo(0.5, 5);
    expect(color.x).not.toBeCloseTo(0.214, 3); // godotColorToLinear(0.5)
  });

  it('carries energy, under the colour alpha, as its own multiplier rather than folding it into the colour', async () => {
    const mat = lightMaterial(await render(node({ color: 'Color(0.5, 0.5, 0.5, 1)', energy: '2.0' })));
    expect(mat.uniforms.uAlphaEnergy!.value).toBeCloseTo(2, 5);
    expect((mat.uniforms.uColor!.value as THREE.Vector3).x).toBeCloseTo(0.5, 5);
  });

  it('feeds the resolved texture to the cookie sampler', async () => {
    const mat = lightMaterial(await render(node()));
    expect(mat.uniforms.uCookie!.value).toBeInstanceOf(THREE.Texture);
  });

  it('samples a loader-produced cookie clamped', async () => {
    // The light states clamp (ADR-0044), so a clamp-tagged loader cookie is shared
    // and reaches the sampler clamped. Godot's light texture clamps too, and a
    // Repeat producer would tile a cookie's edge texels past its quad.
    const entry = await createTextureFromBuffer(new ArrayBuffer(8), 'image/png', {
      source: 'RGBA8',
      options: DEFAULT_TEXTURE_IMPORT,
      roughnessNormal: null,
    });
    const cookie = lightMaterial(await render(node(), entry)).uniforms.uCookie!.value as THREE.Texture;
    expect(cookie.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(cookie.wrapT).toBe(THREE.ClampToEdgeWrapping);
  });

  it('binds a Repeat-wrapped producer cookie clamped (Godot clamps the light texture)', async () => {
    // Godot resolves a canvas item's DEFAULT repeat to the viewport's DISABLED
    // default (viewport.h:419-420, viewport.cpp:4009, renderer_canvas_render_rd.cpp:2344),
    // and the light-texture tap uses that item sampler (canvas.glsl:774-782). A
    // Repeat producer must not tile the cookie past its quad, so the light states clamp.
    const producer = new THREE.Texture();
    producer.colorSpace = THREE.SRGBColorSpace;
    producer.wrapS = THREE.RepeatWrapping;
    producer.wrapT = THREE.RepeatWrapping;
    const cookie = lightMaterial(await render(node(), producer)).uniforms.uCookie!.value as THREE.Texture;
    expect(cookie.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(cookie.wrapT).toBe(THREE.ClampToEdgeWrapping);
  });

  it('samples an sRGB-tagged producer cookie raw, as Godot samples a non-HDR canvas', async () => {
    // The canvas reads the plain format and shades the stored numbers
    // (`texture_storage.cpp:754`). The retag lands on the clone; the shared entry keeps its tag.
    const tagged = new THREE.Texture();
    tagged.colorSpace = THREE.SRGBColorSpace;
    const cookie = lightMaterial(await render(node(), tagged)).uniforms.uCookie!.value as THREE.Texture;
    expect(cookie.colorSpace).toBe(THREE.NoColorSpace);
    expect(tagged.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it('never disposes the shared cache entry when the light unmounts', async () => {
    // The cookie borrows the entry when it already clamps, so the cleanup may free
    // only a bind-time clone. An unconditional dispose of the cookie would free the
    // cache entry every other consumer is still sampling.
    const entry = await createTextureFromBuffer(new ArrayBuffer(8), 'image/png', {
      source: 'RGBA8',
      options: DEFAULT_TEXTURE_IMPORT,
      roughnessNormal: null,
    });
    let disposed = false;
    entry.addEventListener('dispose', () => {
      disposed = true;
    });
    const r = await render(node(), entry);
    await r.unmount();
    expect(disposed).toBe(false);
  });

  describe('without a usable texture', () => {
    const isPlaceholder = (m: { instance: unknown }) =>
      ((m.instance as THREE.Mesh).material as THREE.MeshBasicMaterial).color?.getHexString() === 'ff00ff';

    function unsetNode(raw: Record<string, string> = {}): TscnNode {
      return { ...node(), properties: parsePointLight2D(nodeHeading, raw) };
    }

    it('draws nothing when the texture is unset (Godot lights nothing: measured with pnpm ref:godot)', async () => {
      const r = await render(unsetNode());
      expect(r.scene.findAllByType('Mesh').filter(isPlaceholder)).toHaveLength(0);
    });

    it('draws nothing when the texture is null', async () => {
      const r = await render(unsetNode({ texture: 'null' }));
      expect(r.scene.findAllByType('Mesh').filter(isPlaceholder)).toHaveLength(0);
    });

    describe('a GradientTexture2D with no gradient', () => {
      const emptyGradientTexture: TscnInternalResource = {
        id: 'T',
        type: 'GradientTexture2D',
        data: { width: '400', height: '400', fill: '1' },
      };
      const render1428 = (raw: Record<string, string> = {}) =>
        render(node({ texture: 'SubResource("T")', ...raw }), undefined, undefined, [emptyGradientTexture]);

      it("lights with Godot's 2D placeholder, not the missing-resource plane (`gradient_texture.cpp:229-233`)", async () => {
        const r = await render1428();
        expect(r.scene.findAllByType('Mesh').filter(isPlaceholder)).toHaveLength(0);
        expect(lightMaterial(r).uniforms.uCookie!.value.image).toBe(texture2DPlaceholder().image);
      });

      it('draws the placeholder at its own 4 by 4 size, not the texture width and height', async () => {
        // `renderer_viewport.cpp:455-460`: the light rect is `texture_size_with_proxy(texture)`, the
        // placeholder RID's size, times `texture_scale`.
        const geometry = lightMesh(await render1428({ texture_scale: '2.5' }))!
          .geometry as THREE.PlaneGeometry;
        expect([geometry.parameters.width, geometry.parameters.height]).toEqual([10, 10]);
      });
    });

    it('draws nothing when the texture file fails to load, as Godot leaves the property null', async () => {
      const r = await render(node({ texture: 'ExtResource("missing")' }));
      expect(r.scene.findAllByType('Mesh')).toHaveLength(0);
    });
  });
});

it.each(['noise', 'file'])('uses the whole %s sheet for the light and the cell for editing', async (kind) => {
  const rects = createEditRects();
  const image = new THREE.Texture();
  const sheet = kind === 'file' ? image : texture2DPlaceholder();
  const resources: TscnInternalResource[] = [
    { id: 'noise', type: 'NoiseTexture2D', data: { width: '128', height: '48' } },
    {
      id: 'cell',
      type: 'AtlasTexture',
      data: {
        atlas: kind === 'file' ? 'ExtResource("1")' : 'SubResource("noise")',
        region: 'Rect2(0,0,128,48)',
        margin: 'Rect2(0,0,2,4)',
      },
    },
  ];
  const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture');
  try {
    const root = await render(
      node({ texture: 'SubResource("cell")', texture_scale: '2' }),
      image,
      undefined,
      resources,
      (light) => (
        <EditRectsProvider rects={rects}>
          <NodePathProvider path="Lamp">{light}</NodePathProvider>
        </EditRectsProvider>
      )
    );
    expect(crop).not.toHaveBeenCalled();
    expect(lightMaterial(root).uniforms.uCookie!.value.source).toBe(sheet.source);
    const side = kind === 'file' ? 128 : 8;
    expect((lightMesh(root)!.geometry as THREE.PlaneGeometry).parameters).toMatchObject({
      width: side,
      height: side,
    });
    expect(rects.get('Lamp')).toEqual({ x: -130, y: -52, w: 260, h: 104 });
    await root.unmount();
  } finally {
    crop.mockRestore();
  }
});

it.each(['empty', 'sheet', 'cell', 'project', 'same'])(
  'retains only the same light RID while its sheet uploads (%s)',
  async (change) => {
    const uploads = iconUploads();
    const rects = createEditRects();
    const project = createFakeResourceLoader();
    const next = change === 'project' ? createFakeResourceLoader() : project;
    let assign!: () => void;
    function Light() {
      const [large, setLarge] = useState(false);
      assign = () => setLarge(true);
      const sheet = gradientIcon(!large && change === 'sheet' ? 'old' : 'sheet', large);
      const cell = !large && change === 'cell' ? 'oldCell' : 'cell';
      const empty = !large && change === 'empty';
      const resources: TscnInternalResource[] = [
        ...sheet.resources.internalResources,
        { id: 'noise', type: 'NoiseTexture2D', data: {} },
        { id: cell, type: 'AtlasTexture', data: { atlas: sheet.ref, region: 'Rect2(2,3,8,8)' } },
      ];
      return (
        <ResourceLoaderProvider loader={(large ? next : project).loader}>
          <SceneResourcesProvider internalResources={resources}>
            <PointLight2D
              node={node({ texture: empty ? 'SubResource("noise")' : `SubResource("${cell}")` })}
            />
          </SceneResourcesProvider>
        </ResourceLoaderProvider>
      );
    }
    const root = await render(node(), undefined, undefined, [], () =>
      uploads.wrap(
        <EditRectsProvider rects={rects}>
          <NodePathProvider path="Lamp">
            <Light />
          </NodePathProvider>
        </EditRectsProvider>
      )
    );
    const cookie = () => lightMaterial(root).uniforms.uCookie!.value as THREE.DataTexture;
    const first = cookie();
    expect(first.image.width).toBe(change === 'empty' ? 4 : 16);
    const disposed = vi.fn();
    first.addEventListener('dispose', disposed);
    await ReactThreeTestRenderer.act(async () => assign());
    expect(uploads.queue.tick(0)).toBe(1);
    expect(uploads.gpu.rowsCopied()).toBe(512);
    expect(rects.get('Lamp')).toEqual({ x: -4, y: -4, w: 8, h: 8 });
    if (change === 'same') {
      expect(cookie().uuid).toBe(first.uuid);
      expect(disposed).not.toHaveBeenCalled();
    } else {
      expect(lightMesh(root)).toBeUndefined();
      expect(disposed).toHaveBeenCalledOnce();
    }
    await uploads.drain();
    expect(disposed).toHaveBeenCalledOnce();
    expect(uploads.gpu.rowsCopied()).toBe(1024);
    expect(cookie().image.width).toBe(1024);
    expect((lightMesh(root)!.geometry as THREE.PlaneGeometry).parameters.width).toBe(1024);
    expect(rects.get('Lamp')).toEqual({ x: -4, y: -4, w: 8, h: 8 });
    await root.unmount();
    expect(uploads.gpu.allocated()).toBe(0);
  }
);

it('retains a reloading PNG until its light switches to a different file reference', async () => {
  const uploads = iconUploads();
  const fake = createFakeResourceLoader();
  const image = (side: number) => new THREE.DataTexture(new Uint8Array(side * side * 4), side, side);
  const small = image(16);
  const large = image(1024);
  fake.textures.seed(TEX, small);
  let reassign!: () => void;
  function Light() {
    const [id, setId] = useState('1');
    reassign = () => setId('2');
    return <PointLight2D node={node({ texture: `ExtResource("${id}")` })} />;
  }
  const root = await render(node(), undefined, undefined, [], () =>
    uploads.wrap(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider externalResources={[{ id: '2', path: TEX, type: 'Texture2D' }]}>
          <Light />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    )
  );
  const cookie = () => lightMaterial(root).uniforms.uCookie!.value as THREE.Texture;
  expect(cookie().uuid).toBe(small.uuid);
  await ReactThreeTestRenderer.act(async () => {
    fake.textures.clearCache(TEX);
    fake.textures._resolve(TEX, large);
  });
  expect(uploads.queue.tick(0)).toBe(1);
  expect(uploads.gpu.rowsCopied()).toBe(512);
  expect(cookie().uuid).toBe(small.uuid);
  await ReactThreeTestRenderer.act(async () => reassign());
  expect(lightMesh(root)).toBeUndefined();
  await uploads.drain();
  expect(cookie().uuid).toBe(large.uuid);
  expect(uploads.gpu.rowsCopied()).toBe(1024);
  await root.unmount();
});

it.each(['canvas', 'cell'])(
  'refuses a CanvasTexture RID without joining its diffuse texture to the decal atlas (%s)',
  async (id) => {
    const players = new AnimatedTexturePlayers();
    const hold = vi.spyOn(players, 'holdAtlas');
    const resources: TscnInternalResource[] = [
      { id: 'movie', type: 'AnimatedTexture', data: { 'frame_0/texture': 'ExtResource("1")' } },
      { id: 'canvas', type: 'CanvasTexture', data: { diffuse_texture: 'SubResource("movie")' } },
      { id: 'cell', type: 'AtlasTexture', data: { atlas: 'SubResource("canvas")' } },
    ];
    const r = await render(
      node({ texture: `SubResource("${id}")` }),
      new THREE.Texture(),
      undefined,
      resources,
      (light) => <AnimatedTextureContext.Provider value={players}>{light}</AnimatedTextureContext.Provider>
    );
    expect(lightMesh(r)).toBeUndefined();
    expect(hold).not.toHaveBeenCalled();
    expect(players.mounted.get()).toEqual([]);
    await r.unmount();
  }
);

it('restores a reused cookie quad to its static geometry after releasing an animated cookie', async () => {
  const players = new AnimatedTexturePlayers();
  let swap!: (moving: boolean) => void;
  function Light() {
    const [moving, setMoving] = useState(true);
    swap = setMoving;
    return (
      <PointLight2D node={node({ texture: moving ? 'SubResource("movie")' : 'SubResource("still")' })} />
    );
  }
  const internals: TscnInternalResource[] = [
    { id: 'gradient', type: 'Gradient', data: {} },
    {
      id: 'still',
      type: 'GradientTexture2D',
      data: { width: '8', height: '8', gradient: 'SubResource("gradient")' },
    },
    { id: 'movie', type: 'AnimatedTexture', data: { 'frame_0/texture': 'ExtResource("1")' } },
  ];
  const root = await render(node(), new THREE.Texture(), undefined, internals, () => (
    <AnimatedTextureContext.Provider value={players}>
      <Light />
      <AnimatedTextureFrameSources players={players} />
    </AnimatedTextureContext.Provider>
  ));
  const mesh = lightMesh(root)!;
  expect(mesh.scale.toArray()).toEqual([64, 64, 1]);
  await ReactThreeTestRenderer.act(async () => swap(false));
  expect(lightMesh(root)).toBe(mesh);
  expect(mesh.scale.toArray()).toEqual([1, 1, 1]);
  expect((mesh.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 8, height: 8 });
  await root.unmount();
});

it.each([
  ['movie', 24, 16, 48, 24],
  ['outer', 24, 10, 48, 10],
  ['canvas', 24, 16, 48, 24],
  ['cell', 6, 8, 6, 8],
  ['empty', 2, 2, 2, 2],
  ['partial', 2, 12, 2, 12],
] as const)(
  'publishes the reported frame size of %s to the editor independently of the light RID',
  async (slot, width, height, nextWidth, nextHeight) => {
    const players = new AnimatedTexturePlayers();
    const rects = createEditRects();
    const internal: TscnInternalResource[] = [
      {
        id: 'a',
        type: 'AtlasTexture',
        data: { atlas: 'ExtResource("1")', region: 'Rect2(0,0,8,6)', margin: 'Rect2(0,0,4,2)' },
      },
      {
        id: 'b',
        type: 'AtlasTexture',
        data: { atlas: 'ExtResource("1")', region: 'Rect2(0,0,20,10)', margin: 'Rect2(0,0,4,2)' },
      },
      {
        id: 'movie',
        type: 'AnimatedTexture',
        data: {
          frames: '2',
          one_shot: 'true',
          'frame_0/texture': 'SubResource("a")',
          'frame_0/duration': '0.1',
          'frame_1/texture': 'SubResource("b")',
        },
      },
      { id: 'empty', type: 'CanvasTexture', data: { normal_texture: 'ExtResource("1")' } },
      {
        id: 'partial',
        type: 'AtlasTexture',
        data: { atlas: 'SubResource("empty")', region: 'Rect2(0,0,0,4)', margin: 'Rect2(0,0,2,2)' },
      },
      { id: 'canvas', type: 'CanvasTexture', data: { diffuse_texture: 'SubResource("movie")' } },
      {
        id: 'cell',
        type: 'AtlasTexture',
        data: { atlas: 'SubResource("canvas")', region: 'Rect2(0,0,3,4)', margin: 'Rect2(0,0,0.75,0.25)' },
      },
      {
        id: 'outer',
        type: 'AtlasTexture',
        data: { atlas: 'SubResource("movie")', region: 'Rect2(0,0,0,3)', margin: 'Rect2(0,0,2,2)' },
      },
    ];
    const root = await render(
      node({ texture: `SubResource("${slot}")`, texture_scale: '2', offset: 'Vector2(3,7)' }),
      undefined,
      undefined,
      internal,
      (light) => (
        <EditRectsProvider rects={rects}>
          <NodePathProvider path="Root/Lamp">
            <AnimatedTextureContext.Provider value={players}>
              <AnimatedTextureFrameSources players={players} />
              {light}
            </AnimatedTextureContext.Provider>
          </NodePathProvider>
        </EditRectsProvider>
      )
    );
    expect(rects.get('Root/Lamp')).toEqual({ x: 3 - width / 2, y: 7 - height / 2, w: width, h: height });
    const gl = { properties: { get: () => ({}) }, initTexture() {} } as unknown as THREE.WebGLRenderer;
    players.draw(gl, 0, true);
    players.draw(gl, 1, true);
    expect(rects.get('Root/Lamp')).toEqual({
      x: 3 - nextWidth / 2,
      y: 7 - nextHeight / 2,
      w: nextWidth,
      h: nextHeight,
    });
    await root.unmount();
    expect(rects.get('Root/Lamp')).toBeUndefined();
  }
);

it('keeps the drawn light when a rejected assignment changes the editor bounds', async () => {
  const rects = createEditRects();
  let assign!: (accepted: boolean) => void;
  function Light() {
    const [accepted, setAccepted] = useState(true);
    assign = setAccepted;
    return <PointLight2D node={node({ texture: accepted ? 'ExtResource("1")' : 'SubResource("canvas")' })} />;
  }
  const internal: TscnInternalResource[] = [
    { id: 'gradient', type: 'Gradient', data: {} },
    {
      id: 'image',
      type: 'GradientTexture2D',
      data: { width: '12', height: '8', gradient: 'SubResource("gradient")' },
    },
    { id: 'canvas', type: 'CanvasTexture', data: { diffuse_texture: 'SubResource("image")' } },
  ];
  const root = await render(node(), undefined, undefined, internal, () => (
    <EditRectsProvider rects={rects}>
      <NodePathProvider path="Lamp">
        <Light />
      </NodePathProvider>
    </EditRectsProvider>
  ));
  const mesh = lightMesh(root);
  expect(mesh).toBeDefined();
  expect(rects.get('Lamp')).toEqual({ x: -32, y: -32, w: 64, h: 64 });
  await ReactThreeTestRenderer.act(async () => assign(false));
  expect(lightMesh(root)).toBe(mesh);
  expect(rects.get('Lamp')).toEqual({ x: -6, y: -4, w: 12, h: 8 });
  await ReactThreeTestRenderer.act(async () => assign(true));
  expect(lightMesh(root)).toBe(mesh);
  expect(rects.get('Lamp')).toEqual({ x: -32, y: -32, w: 64, h: 64 });
  await root.unmount();
});
