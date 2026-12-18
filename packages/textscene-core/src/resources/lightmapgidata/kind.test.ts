import { expect, it } from 'vitest';
import { sceneTables } from '../reading/reading.testkit';
import { nodeReference } from '../reading/scopedReference';
import { staticSnapshot } from '../reading/staticSnapshot.testkit';
import { describeKindFromEveryOrigin } from '../reading/everyOrigin.testkit';
import { LIGHTMAP_GI_DATA } from './kind';

describeKindFromEveryOrigin([
  {
    kind: LIGHTMAP_GI_DATA,
    className: 'LightmapGIData',
    tables:
      '[ext_resource type="CompressedTexture2DArray" path="res://bake.exr" id="1_tex"]\n' +
      '[ext_resource type="CompressedTexture2DArray" path="res://bake_shadow.png" id="2_mask"]',
    body:
      'lightmap_textures = Array[TextureLayered]([ExtResource("1_tex")])\n' +
      'shadowmask_textures = Array[TextureLayered]([ExtResource("2_mask")])\n' +
      'user_data = [NodePath("../Mesh"), Rect2(0, 0, 1, 1), 0, -1]',
    expected: expect.objectContaining({
      lightmapTextures: ['res://bake.exr'],
      shadowmaskTextures: ['res://bake_shadow.png'],
      users: [
        { path: '../Mesh', uvScale: { x: 0, y: 0, width: 1, height: 1 }, sliceIndex: 0, subInstance: -1 },
      ],
    }),
  },
]);

it('answers wrong-type for a resource of another class', () => {
  const scene = sceneTables('[sub_resource type="Resource" id="other"]');

  expect(
    staticSnapshot({}).read(nodeReference('SubResource("other")', scene), LIGHTMAP_GI_DATA)
  ).toMatchObject({
    status: 'unavailable',
    reason: 'wrong-type',
  });
});
