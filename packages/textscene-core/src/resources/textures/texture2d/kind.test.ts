/**
 * The `TEXTURE_2D` kind decodes each form of a Texture2D chain to one value, with every resource of
 * the chain inline in the scene or each in a `.tres` of its own: Godot loads an `ExtResource` as it
 * loads a sub-resource.
 */
import { describe, expect, it } from 'vitest';
import type { Read } from '../../reading';
import { describeKindFromEveryOrigin } from '../../reading/everyOrigin.testkit';
import { loadedValue, sceneTables } from '../../reading/reading.testkit';
import { nodeReference, referenceHeldBy } from '../../reading/scopedReference';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import { TEXTURE_2D } from './kind';
import type { Texture2D } from './types';

/**
 * One resource of a chain. `{{id}}` in the body names another resource of the chain. A resource
 * with a `path` is an image file the loader imports, never written out.
 */
interface ChainResource {
  readonly className: string;
  readonly id: string;
  readonly body?: string;
  readonly path?: string;
}

const NAMED = /\{\{(\w+)\}\}/g;

/** The `.tres` path of a resource the chain writes to a file of its own, or its image path. */
function pathOf(resource: ChainResource): string {
  return resource.path ?? `res://${resource.id}.tres`;
}

function extResourceLine(resource: ChainResource): string {
  return `[ext_resource type="${resource.className}" path="${pathOf(resource)}" id="${resource.id}"]`;
}

/** The `[ext_resource]` line of each resource `body` names. */
function extLinesFor(body: string, chain: readonly ChainResource[]): string[] {
  const ids = new Set([...body.matchAll(NAMED)].map(([, id]) => id));
  return chain.filter((r) => ids.has(r.id)).map(extResourceLine);
}

function bodyWith(
  resource: ChainResource,
  chain: readonly ChainResource[],
  isExternal: (r: ChainResource) => boolean
) {
  return (resource.body ?? '').replace(NAMED, (_, id: string) => {
    const named = chain.find((r) => r.id === id)!;
    return isExternal(named) ? `ExtResource("${id}")` : `SubResource("${id}")`;
  });
}

const isImported = (resource: ChainResource) => resource.path !== undefined;

/** The value the chain's last resource decodes to, every resource a sub-resource of the scene. */
function inline(chain: readonly ChainResource[]): Texture2D {
  const written = chain.filter((r) => !isImported(r));
  const extLines = chain.filter(isImported).map(extResourceLine);
  const sections = written.map(
    (r) => `[sub_resource type="${r.className}" id="${r.id}"]\n${bodyWith(r, chain, isImported)}`
  );
  const outer = chain.at(-1)!;
  const ref = isImported(outer) ? `ExtResource("${outer.id}")` : `SubResource("${outer.id}")`;
  return loadedValue(TEXTURE_2D, ref, `${[...extLines, ...sections].join('\n\n')}\n`, {});
}

/** The value the chain's last resource decodes to, every resource in a `.tres` of its own. */
function eachInItsOwnFile(chain: readonly ChainResource[]): Texture2D {
  const files: Record<string, string> = {};
  for (const resource of chain.filter((r) => !isImported(r))) {
    const extLines = extLinesFor(resource.body ?? '', chain);
    files[pathOf(resource)] = `[gd_resource type="${resource.className}" format=3]\n\n${extLines.join(
      '\n'
    )}\n\n[resource]\n${bodyWith(resource, chain, () => true)}\n`;
  }
  const outer = chain.at(-1)!;
  return loadedValue(TEXTURE_2D, `ExtResource("${outer.id}")`, extResourceLine(outer), files);
}

/**
 * The texture as plain data. A reference keeps only whether it is set: its id is scoped to the
 * tables that hold it, which differ by origin, and the value it names is in the summary.
 */
function summary(texture: Texture2D): unknown {
  switch (texture.form) {
    case 'animated':
      return {
        form: texture.form,
        startFrame: texture.playback.startFrame,
        frames: texture.frames.map(readSummary),
      };
    case 'canvas': {
      const { texture: canvasTexture, normalTexture, specularTexture } = texture.canvasTexture;
      const maps = { hasNormal: normalTexture !== null, hasSpecular: specularTexture !== null };
      return { form: 'canvas', canvasTexture, ...maps, diffuse: readSummary(texture.diffuse) };
    }
    case 'atlas': {
      const { atlas: sheetReference, ...atlas } = texture.atlas;
      return { form: 'atlas', atlas, hasSheet: sheetReference !== null, sheet: readSummary(texture.sheet) };
    }
    case 'noise': {
      const { noise, colorRamp, ...decoded } = texture.texture;
      const references = { hasNoise: noise !== null, hasColorRamp: colorRamp !== null };
      return { form: 'noise', texture: decoded, ...references, sources: texture.sources };
    }
    default:
      return texture;
  }
}

function readSummary(read: Read<Texture2D>): unknown {
  return read.status === 'loaded' ? summary(read.value) : read.status;
}

const RED_TO_BLUE = 'colors = PackedColorArray(1, 0, 0, 1, 0, 0, 1, 1)';
const IMAGE_BODY = `data = {
"data": PackedByteArray(255, 0, 0, 255, 0, 255, 0, 255),
"format": "RGBA8",
"height": 1,
"mipmaps": false,
"width": 2
}`;

const ICON: ChainResource = { className: 'Texture2D', id: 'icon', path: 'res://icon.png' };
const GRADIENT: ChainResource = { className: 'Gradient', id: 'ramp', body: RED_TO_BLUE };
const GRADIENT_TEXTURE: ChainResource = {
  className: 'GradientTexture2D',
  id: 'gradientTexture',
  body: 'gradient = {{ramp}}\nwidth = 4\nheight = 2',
};
const REGION = 'region = Rect2(2, 0, 2, 2)';

const RISING_CURVE: ChainResource = {
  className: 'Curve',
  id: 'rising',
  body: '_data = [Vector2(0, 0), 0.0, 1.0, 0, 0, Vector2(1, 1), 1.0, 0.0, 0, 0]\npoint_count = 2',
};

const CHAINS: readonly { name: string; chain: readonly ChainResource[] }[] = [
  {
    name: 'an ImageTexture over an Image',
    chain: [
      { className: 'Image', id: 'image', body: IMAGE_BODY },
      { className: 'ImageTexture', id: 'imageTexture', body: 'image = {{image}}' },
    ],
  },
  {
    name: 'an AnimatedTexture over an imported image and a procedural frame',
    chain: [
      ICON,
      GRADIENT,
      GRADIENT_TEXTURE,
      {
        className: 'AnimatedTexture',
        id: 'movie',
        body: 'frames = 2\nframe_0/texture = {{icon}}\nframe_1/texture = {{gradientTexture}}',
      },
    ],
  },
  { name: 'a GradientTexture2D over a Gradient', chain: [GRADIENT, GRADIENT_TEXTURE] },
  {
    name: 'a NoiseTexture2D over a FastNoiseLite and a colour ramp',
    chain: [
      { className: 'FastNoiseLite', id: 'noise', body: 'seed = 7\nfrequency = 0.05' },
      GRADIENT,
      {
        className: 'NoiseTexture2D',
        id: 'noiseTexture',
        body: 'noise = {{noise}}\ncolor_ramp = {{ramp}}\nwidth = 8\nheight = 8',
      },
    ],
  },
  {
    name: 'a CanvasTexture over an image file, with a normal map',
    chain: [
      ICON,
      {
        className: 'CanvasTexture',
        id: 'canvas',
        body: 'diffuse_texture = {{icon}}\nnormal_texture = {{icon}}\nspecular_shininess = 0.5',
      },
    ],
  },
  {
    name: 'an AtlasTexture over a GradientTexture2D',
    chain: [
      GRADIENT,
      GRADIENT_TEXTURE,
      { className: 'AtlasTexture', id: 'atlas', body: `atlas = {{gradientTexture}}\n${REGION}` },
    ],
  },
  {
    name: 'an AtlasTexture over a CanvasTexture over an image file',
    chain: [
      ICON,
      { className: 'CanvasTexture', id: 'canvas', body: 'diffuse_texture = {{icon}}' },
      { className: 'AtlasTexture', id: 'atlas', body: `atlas = {{canvas}}\n${REGION}` },
    ],
  },
  {
    name: 'a CurveTexture over a Curve',
    chain: [
      RISING_CURVE,
      { className: 'CurveTexture', id: 'curveTexture', body: 'curve = {{rising}}\nwidth = 64' },
    ],
  },
  {
    name: 'a CurveXYZTexture over three curves',
    chain: [
      RISING_CURVE,
      { className: 'CurveXYZTexture', id: 'xyz', body: 'curve_x = {{rising}}\ncurve_z = {{rising}}' },
    ],
  },
  {
    name: 'a GradientTexture1D over a Gradient',
    chain: [
      GRADIENT,
      { className: 'GradientTexture1D', id: 'ramp1D', body: 'gradient = {{ramp}}\nwidth = 16' },
    ],
  },
];

describe.each(CHAINS)('TEXTURE_2D of $name', ({ chain }) => {
  it('decodes the same value with each resource in its own .tres as with each inline', () => {
    expect(summary(eachInItsOwnFile(chain))).toEqual(summary(inline(chain)));
  });
});

describe('TEXTURE_2D of each form', () => {
  it('reads the width, the mode and the curve of a CurveTexture', () => {
    const chain = [
      RISING_CURVE,
      { className: 'CurveTexture', id: 'c', body: 'curve = {{rising}}\ntexture_mode = 1' },
    ];

    expect(summary(inline(chain))).toMatchObject({
      form: 'curve',
      texture: { width: 256, mode: 1 },
      curve: { points: [{ position: { x: 0, y: 0 } }, { position: { x: 1, y: 1 } }] },
    });
  });

  it('reads a CurveXYZTexture with no curve in an axis the file leaves out', () => {
    const chain = [RISING_CURVE, { className: 'CurveXYZTexture', id: 'xyz', body: 'curve_y = {{rising}}' }];

    expect(summary(inline(chain))).toMatchObject({ form: 'curveXYZ', width: 256, curves: [null, {}, null] });
  });

  it('reads the width and use_hdr of a GradientTexture1D', () => {
    const chain = [
      GRADIENT,
      { className: 'GradientTexture1D', id: 'g', body: 'gradient = {{ramp}}\nuse_hdr = true' },
    ];

    expect(summary(inline(chain))).toMatchObject({
      form: 'gradient1D',
      texture: { width: 256, useHdr: true },
    });
  });

  it('names the path of an image file', () => {
    expect(inline([ICON])).toEqual({ form: 'file', path: 'res://icon.png' });
  });

  it('reads the region and the sheet of an AtlasTexture', () => {
    const chain = [ICON, { className: 'AtlasTexture', id: 'atlas', body: `atlas = {{icon}}\n${REGION}` }];

    expect(summary(inline(chain))).toMatchObject({
      form: 'atlas',
      atlas: { region: { x: 2, y: 0, width: 2, height: 2 } },
      sheet: { form: 'file', path: 'res://icon.png' },
    });
  });

  it('reads no diffuse map of a CanvasTexture that names none', () => {
    const chain = [{ className: 'CanvasTexture', id: 'canvas' }];

    expect(summary(inline(chain))).toMatchObject({ form: 'canvas', hasNormal: false, diffuse: 'none' });
  });

  it('gives a GradientTexture2D with no gradient no gradient to draw', () => {
    const chain = [{ className: 'GradientTexture2D', id: 'gradientTexture', body: 'width = 32' }];

    expect(inline(chain)).toMatchObject({ form: 'gradient', gradient: null, texture: { width: 32 } });
  });

  // placeholder_textures.h:39, placeholder_textures.cpp:40-46
  it.each([
    ['size = Vector2(64, 16)', { width: 64, height: 16 }],
    ['size = Vector2(33.7, 21.4)', { width: 33, height: 21 }],
    ['', { width: 1, height: 1 }],
  ])('reads the size a PlaceholderTexture2D declares (%s)', (size, texture) => {
    const chain = [{ className: 'PlaceholderTexture2D', id: 't', body: size }];
    expect(inline(chain)).toEqual({ form: 'placeholder', texture });
    expect(eachInItsOwnFile(chain)).toEqual(inline(chain));
  });

  it.each(['', 'noise = null'])('reads a NoiseTexture2D without a source (%s)', (assignment) => {
    const chain = [{ className: 'NoiseTexture2D', id: 't', body: `width = 32\n${assignment}` }];
    expect(inline(chain)).toMatchObject({ form: 'emptyNoise', texture: { width: 32 } });
    expect(eachInItsOwnFile(chain)).toEqual(inline(chain));
  });
});

describe('TEXTURE_2D of a texture that draws nothing', () => {
  /** The read of `ref` in a scene written as `scene`, held locally. */
  const readOf = (scene: string, ref: string) =>
    staticSnapshot({}).read(nodeReference(ref, sceneTables(scene)), TEXTURE_2D);

  it.each([
    ['an ImageTexture with no image', '[sub_resource type="ImageTexture" id="t"]\n'],
    [
      'a NoiseTexture2D whose noise names a missing resource',
      '[sub_resource type="NoiseTexture2D" id="t"]\nnoise = SubResource("missing")\n',
    ],
    [
      'a NoiseTexture2D whose noise names another texture',
      '[sub_resource type="NoiseTexture2D" id="a"]\n[sub_resource type="NoiseTexture2D" id="t"]\nnoise = SubResource("a")\n',
    ],
    [
      'a GradientTexture2D whose gradient names a missing resource',
      '[sub_resource type="GradientTexture2D" id="t"]\ngradient = SubResource("missing")\n',
    ],
  ])('cannot decode %s', (_name, scene) => {
    expect(readOf(scene, 'SubResource("t")')).toMatchObject({ status: 'unavailable', reason: 'undecodable' });
  });

  it('cannot decode an imported file that is no image', () => {
    const scene = '[ext_resource type="PackedScene" path="res://mesh.glb" id="1_mesh"]\n';

    expect(readOf(scene, 'ExtResource("1_mesh")')).toMatchObject({
      status: 'unavailable',
      reason: 'undecodable',
    });
  });

  it('refuses a resource that is no Texture2D', () => {
    expect(readOf('[sub_resource type="Gradient" id="t"]\n', 'SubResource("t")')).toMatchObject({
      status: 'unavailable',
      reason: 'wrong-type',
    });
  });
});

describe('TEXTURE_2D of a ViewportTexture', () => {
  const SCENE = sceneTables(
    '[sub_resource type="ViewportTexture" id="v"]\nviewport_path = NodePath("SubViewport")\nresource_local_to_scene = true\n'
  );
  const viewportAt = (isHeldLocally: boolean) =>
    staticSnapshot({}).read(referenceHeldBy('SubResource("v")', SCENE, isHeldLocally), TEXTURE_2D).value;

  it('sets up a local ViewportTexture every holder of which is local to scene', () => {
    expect(viewportAt(true)).toEqual({ form: 'viewport', viewportPath: 'SubViewport', isSetUp: true });
  });

  it('sets up no ViewportTexture held by a resource that is not local to scene', () => {
    expect(viewportAt(false)).toMatchObject({ isSetUp: false });
  });
});

describe('AnimatedTexture frame origins', () => {
  for (const read of [inline, eachInItsOwnFile]) {
    it('reads the current frame through ' + read.name, () => {
      const movie = read([
        { className: 'GradientTexture2D', id: 'frame', body: 'width = 48' },
        {
          className: 'AnimatedTexture',
          id: 'movie',
          body: 'frames = 2\ncurrent_frame = 1\nframes = 1\nframe_1/texture = {{frame}}',
        },
      ]);
      expect(movie).toMatchObject({
        form: 'animated',
        playback: { frameCount: 1, startFrame: 1 },
        frames: [
          { status: 'none' },
          { status: 'loaded', value: { form: 'gradient', texture: { width: 48 } } },
        ],
      });
    });
  }
});

describeKindFromEveryOrigin<Texture2D>([
  {
    kind: TEXTURE_2D,
    className: 'AnimatedTexture',
    body: 'frames = 2\ncurrent_frame = 1\npause = true',
    summarise: (texture) =>
      texture.form === 'animated' && [
        texture.playback.startFrame,
        texture.playback.pause,
        texture.frames.length,
      ],
    expected: [1, true, 2],
  },
]);
