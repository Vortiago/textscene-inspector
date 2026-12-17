import { describe, expect, it } from 'vitest';
import { sceneTables } from '../../reading/reading.testkit';
import { nodeReference, referenceHeldBy } from '../../reading/scopedReference';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import type { Texture2DSize } from '../../texture2DSize';
import { texture2DSlotSize } from './slotSize';

/** One slot: the resources in file order, the last of them the one the slot names. */
interface SlotCase {
  readonly name: string;
  readonly sections: readonly string[];
  /** `[ext_resource]` lines the sections name, the same in every file. */
  readonly extLines?: readonly string[];
  /** What a loader processor built for each imported file. */
  readonly loaded?: Readonly<Record<string, object>>;
  readonly expected: Texture2DSize | null;
}

const VIEWPORT_SIZE = { x: 64, y: 32 };
const IMAGE = '{\n"data": PackedByteArray(),\n"format": "RGBAHalf",\n"height": 6,\n"width": 10\n}';
const GRADIENT_160_96 = '[sub_resource type="GradientTexture2D" id="gradient"]\nwidth = 160\nheight = 96';
const ICON_LINE = '[ext_resource type="Texture2D" path="res://icon.png" id="icon"]';
const ICON_LOADED = { 'res://icon.png': { image: { width: 40, height: 20 } } };

const top = (type: string, body = '') => `[sub_resource type="${type}" id="top"]\n${body}`;

const CASES: readonly SlotCase[] = [
  {
    name: 'a NoiseTexture2D, its declared size',
    sections: [top('NoiseTexture2D', 'width = 48\nheight = 24')],
    expected: { x: 48, y: 24 },
  },
  {
    name: 'a GradientTexture2D, its declared size',
    sections: [top('GradientTexture2D', 'width = 160\nheight = 96')],
    expected: { x: 160, y: 96 },
  },
  {
    name: 'a GradientTexture2D with no size, the 64 by 64 it is built with',
    sections: [top('GradientTexture2D')],
    expected: { x: 64, y: 64 },
  },
  {
    name: "an ImageTexture, its image's size",
    sections: [
      `[sub_resource type="Image" id="image"]\ndata = ${IMAGE}`,
      top('ImageTexture', 'image = SubResource("image")'),
    ],
    expected: { x: 10, y: 6 },
  },
  {
    name: 'an ImageTexture with no image, 0 by 0',
    sections: [top('ImageTexture')],
    expected: { x: 0, y: 0 },
  },
  {
    name: 'a chain of CanvasTextures, the size of the texture inside',
    sections: [
      GRADIENT_160_96,
      '[sub_resource type="CanvasTexture" id="inner"]\ndiffuse_texture = SubResource("gradient")',
      top('CanvasTexture', 'diffuse_texture = SubResource("inner")'),
    ],
    expected: { x: 160, y: 96 },
  },
  {
    name: "an AtlasTexture, its region's size and never the sheet's",
    sections: [
      GRADIENT_160_96,
      top('AtlasTexture', 'atlas = SubResource("gradient")\nregion = Rect2(32, 32, 64, 64)'),
    ],
    expected: { x: 64, y: 64 },
  },
  {
    name: 'an AtlasTexture with a margin, the region plus the margin',
    sections: [
      GRADIENT_160_96,
      top(
        'AtlasTexture',
        'atlas = SubResource("gradient")\nregion = Rect2(96, 0, 32, 32)\nmargin = Rect2(8, 6, 16, 20)'
      ),
    ],
    expected: { x: 48, y: 52 },
  },
  {
    name: "an AtlasTexture with no region, the sheet's size",
    sections: [GRADIENT_160_96, top('AtlasTexture', 'atlas = SubResource("gradient")')],
    expected: { x: 160, y: 96 },
  },
  {
    name: "an AnimatedTexture, its start frame's size",
    sections: [
      '[sub_resource type="GradientTexture2D" id="still"]\nwidth = 19\nheight = 23',
      top('AnimatedTexture', 'frames = 2\ncurrent_frame = 1\nframe_1/texture = SubResource("still")'),
    ],
    expected: { x: 19, y: 23 },
  },
  {
    name: "a CanvasTexture over an imported image, the image's size",
    sections: [top('CanvasTexture', 'diffuse_texture = ExtResource("icon")')],
    extLines: [ICON_LINE],
    loaded: ICON_LOADED,
    expected: { x: 40, y: 20 },
  },
  {
    name: 'a CanvasTexture over an image that has not loaded, no size yet',
    sections: [top('CanvasTexture', 'diffuse_texture = ExtResource("icon")')],
    extLines: [ICON_LINE],
    expected: null,
  },
  {
    name: 'a ViewportTexture, the size of the viewport it names once set up',
    sections: [top('ViewportTexture', 'viewport_path = NodePath("SubViewport")')],
    expected: VIEWPORT_SIZE,
  },
  {
    name: 'a ViewportTexture not local to scene, 0 by 0',
    sections: [
      top('ViewportTexture', 'resource_local_to_scene = false\nviewport_path = NodePath("SubViewport")'),
    ],
    expected: { x: 0, y: 0 },
  },
  {
    name: 'a ViewportTexture through a CanvasTexture, the 0 by 0 read before set up',
    sections: [
      '[sub_resource type="ViewportTexture" id="vt"]\nviewport_path = NodePath("SubViewport")',
      top('CanvasTexture', 'resource_local_to_scene = true\ndiffuse_texture = SubResource("vt")'),
    ],
    expected: { x: 0, y: 0 },
  },
  {
    name: "a ViewportTexture through an AtlasTexture region, the region's size",
    sections: [
      '[sub_resource type="ViewportTexture" id="vt"]\nviewport_path = NodePath("SubViewport")',
      top('AtlasTexture', 'atlas = SubResource("vt")\nregion = Rect2(0, 0, 16, 8)'),
    ],
    expected: { x: 16, y: 8 },
  },
];

/** The viewport size a set-up ViewportTexture slot reports, for a viewport path the scene names. */
const viewportSize = (_consumerPath: string, viewportPath: string) =>
  viewportPath === 'SubViewport' ? VIEWPORT_SIZE : null;
const CONSUMER = 'Root/Shown';

function sizeIn(
  slot: SlotCase,
  ref: string,
  scene: string,
  files: Record<string, string> = {}
): Texture2DSize | null {
  const snapshot = staticSnapshot(files, slot.loaded);
  return texture2DSlotSize(snapshot, nodeReference(ref, sceneTables(scene)), CONSUMER, viewportSize);
}

describe.each(CASES)('the size of the slot that holds $name', (slot) => {
  const ext = (slot.extLines ?? []).join('\n');

  it('from a sub-resource of the scene', () => {
    const scene = [ext, ...slot.sections].join('\n\n');

    expect(sizeIn(slot, 'SubResource("top")', scene)).toEqual(slot.expected);
  });

  it('from a .tres of its own', () => {
    const own = slot.sections.at(-1)!.replace(/^\[sub_resource [^\]]*\]/, '[resource]');
    const type = /type="(\w+)"/.exec(slot.sections.at(-1)!)![1];
    const file = [`[gd_resource type="${type}" format=3]`, ext, ...slot.sections.slice(0, -1), own].join(
      '\n\n'
    );
    const scene = `[ext_resource type="${type}" path="res://top.tres" id="1_top"]`;

    expect(sizeIn(slot, 'ExtResource("1_top")', scene, { 'res://top.tres': `${file}\n` })).toEqual(
      slot.expected
    );
  });

  it('from a sub-resource of another .tres', () => {
    const holder = ['[gd_resource type="Resource" format=3]', ext, ...slot.sections, '[resource]'].join(
      '\n\n'
    );

    expect(sizeIn(slot, 'res://holder.tres::top', '', { 'res://holder.tres': `${holder}\n` })).toEqual(
      slot.expected
    );
  });
});

describe('the size of a texture slot', () => {
  const resources = sceneTables(
    '[sub_resource type="ViewportTexture" id="vt"]\nviewport_path = NodePath("SubViewport")'
  );

  it('is 0 by 0 for a ViewportTexture whose holder leaves it unset up', () => {
    const held = referenceHeldBy('SubResource("vt")', resources, false);

    expect(texture2DSlotSize(staticSnapshot({}), held, CONSUMER, viewportSize)).toEqual({ x: 0, y: 0 });
  });

  it('is unknown while the viewport a set-up ViewportTexture names has not published', () => {
    const reference = nodeReference('SubResource("vt")', resources);

    expect(texture2DSlotSize(staticSnapshot({}), reference, CONSUMER, () => null)).toBeNull();
  });

  it('is 0 by 0 for a set-up ViewportTexture that names no viewport', () => {
    const reference = nodeReference(
      'SubResource("vt")',
      sceneTables('[sub_resource type="ViewportTexture" id="vt"]\nviewport_path = NodePath("")')
    );

    expect(texture2DSlotSize(staticSnapshot({}), reference, CONSUMER, viewportSize)).toEqual({ x: 0, y: 0 });
  });

  it("is an imported image's size, named by a bare path", () => {
    const reference = nodeReference('res://icon.png', sceneTables(''));

    expect(texture2DSlotSize(staticSnapshot({}, ICON_LOADED), reference, CONSUMER, viewportSize)).toEqual({
      x: 40,
      y: 20,
    });
  });

  it('is unknown for a resource that is no texture', () => {
    const tables = sceneTables('[sub_resource type="StyleBoxFlat" id="box"]');

    expect(
      texture2DSlotSize(
        staticSnapshot({}),
        nodeReference('SubResource("box")', tables),
        CONSUMER,
        viewportSize
      )
    ).toBeNull();
  });

  it('is unknown for a missing file, an unknown id and no reference', () => {
    const snapshot = staticSnapshot({});
    const tables = sceneTables('[ext_resource type="Texture2D" path="res://gone.tres" id="gone"]');

    for (const ref of ['ExtResource("gone")', 'SubResource("nope")', undefined])
      expect(texture2DSlotSize(snapshot, nodeReference(ref, tables), CONSUMER, viewportSize)).toBeNull();
  });
});
