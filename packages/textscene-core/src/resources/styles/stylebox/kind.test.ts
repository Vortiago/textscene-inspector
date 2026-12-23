import { assert, expect, it } from 'vitest';
import { describeKindFromEveryOrigin } from '../../reading/everyOrigin.testkit';
import { nodeReference, referenceKey } from '../../reading/scopedReference';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import { isStyleBoxTexture } from './resolved';
import { TEXTURE_2D } from '../../textures/texture2d/kind';
import { STYLE_BOX } from './kind';

describeKindFromEveryOrigin([
  {
    kind: STYLE_BOX,
    className: 'StyleBoxFlat',
    body: 'border_width_right = 8',
    expected: expect.objectContaining({ borderWidth: { left: 0, top: 0, right: 8, bottom: 0 } }),
  },
  {
    kind: STYLE_BOX,
    className: 'StyleBoxLine',
    body: 'thickness = 6',
    expected: expect.objectContaining({
      styleBoxKind: 'line',
      contentMargin: { left: 0, top: 3, right: 0, bottom: 3 },
    }),
  },
  {
    kind: STYLE_BOX,
    className: 'StyleBoxTexture',
    body: 'texture_margin_left = 4',
    expected: expect.objectContaining({
      styleBoxKind: 'texture',
      contentMargin: { left: 4, top: 0, right: 0, bottom: 0 },
    }),
  },
  {
    kind: STYLE_BOX,
    className: 'StyleBoxEmpty',
    body: 'content_margin_top = 2',
    expected: expect.objectContaining({
      styleBoxKind: 'empty',
      drawCenter: false,
      contentMargin: { left: 0, top: 2, right: 0, bottom: 0 },
    }),
  },
]);

it('shares a file StyleBox across Controls while two projects use the same path', () => {
  const path = 'res://panel.tres';
  const panelIn = (width: number) => {
    const snapshot = staticSnapshot({
      [path]: `[gd_resource type="StyleBoxFlat" format=3]\n[resource]\nborder_width_left = ${width}`,
    });
    return () =>
      snapshot.read(nodeReference(path, { internalResources: [], externalResources: [] }), STYLE_BOX).value;
  };
  const inFirst = panelIn(2);
  const inSecond = panelIn(7);
  const first = inFirst();
  const second = inSecond();

  expect(first?.borderWidth.left).toBe(2);
  expect(second?.borderWidth.left).toBe(7);
  expect(inFirst()).toBe(first);
  expect(inSecond()).toBe(second);
});

it('keeps each live box when only one owner of the same built-in id assigns a texture', () => {
  const snapshot = staticSnapshot({});
  const ref = (data: Record<string, string>) =>
    nodeReference('SubResource("box")', {
      externalResources: [],
      internalResources: [{ type: 'StyleBoxTexture', id: 'box', data }],
    });
  const withTexture = ref({ texture: 'SubResource("fill")' });
  const withoutTexture = ref({});
  const textured = snapshot.read(withTexture, STYLE_BOX);
  const plain = snapshot.read(withoutTexture, STYLE_BOX);

  expect(textured.status).toBe('loaded');
  expect(plain.status).toBe('loaded');
  expect(textured.value).not.toBe(plain.value);
  expect(snapshot.read(withTexture, STYLE_BOX)).toBe(textured);
  expect(snapshot.read(withoutTexture, STYLE_BOX)).toBe(plain);
});

it.each(['res://art/fill.png', '../../art/fill.png'])(
  'resolves texture path %s from the StyleBox file',
  (image) => {
    const path = 'res://ui/styles/panel.tres';
    const snapshot = staticSnapshot({
      [path]: [
        '[gd_resource type="StyleBoxTexture" format=3]',
        `[ext_resource type="Texture2D" path="${image}" id="image"]`,
        '[resource]',
        'texture = ExtResource("image")',
      ].join('\n\n'),
    });
    const scope = {
      internalResources: [],
      externalResources: [{ id: 'image', type: 'Texture2D', path: 'res://scene.png' }],
    };
    const box = snapshot.read(nodeReference(path, scope), STYLE_BOX).value;
    assert(box && isStyleBoxTexture(box) && box.texture.texture);
    expect(referenceKey(box.texture.texture)).toBe('res://art/fill.png');
    expect(snapshot.read(box.texture.texture, TEXTURE_2D).value).toEqual({
      form: 'file',
      path: 'res://art/fill.png',
    });
  }
);
