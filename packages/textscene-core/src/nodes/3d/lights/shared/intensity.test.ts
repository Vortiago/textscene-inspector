import { expect, it, vi } from 'vitest';
import '../../../../r3f/sceneLiveTree.js';
import { openScene } from '../../../../scene/openScene.js';
import { lightIntensity } from './lightStrength.js';
import type { Node3DProperties } from '../../../base/node3d/types.js';
import type { BaseLightProperties } from './types.js';

const lux = 'light_intensity_lux';
const lumens = 'light_intensity_lumens';

it.each([
  ['DirectionalLight3D', 1],
  ['OmniLight3D', 4 * Math.PI],
  ['SpotLight3D', Math.PI],
  ['AreaLight3D', 2 * Math.PI],
] as const)('shares one intensity slot across both names and set_param on %s', async (type, divisor) => {
  const source = (writes: string) => `[gd_scene format=3]
[node name="Light" type="${type}"]
${writes}
`;
  const scene = openScene({
    source: source(''),
    provider: { loadResource: async () => null },
  });
  const check = async (value: number) => {
    const light = scene.getNode('.');
    expect(await light.get(lux)).toBe(value);
    expect(await light.get(lumens)).toBe(value);
    expect(await light.call('get_param', 20)).toBe(value);
    const properties = scene.written()!.flattenedNodes[0]!.data.properties as Node3DProperties &
      BaseLightProperties;
    expect(lightIntensity(properties, type, true)).toBe(value / divisor);
  };
  const initial = type === 'DirectionalLight3D' ? 100000 : 1000;
  await check(initial);
  scene.setSource(source(`${lumens} = 0`));
  await check(0);
  scene.setSource(source(`${lux} = 75`));
  await check(75);
  scene.setSource(source(`${lux} = 200\n${lumens} = 130`));
  await check(130);
  scene.setSource(source(`${lumens} = 130\n${lux} = 42`));
  await check(42);
  scene.setSource(source(`${lux} = 42\n${lumens} = 130\n${lux} = 15`));
  await check(15);
  scene.setSource(source(''));
  await check(initial);
  const light = scene.getNode('.');
  await light.set(lumens, 99);
  await check(99);
  await light.call('set_param', 20, 0);
  await check(0);
  await light.set(lumens, 60);
  await check(60);
  scene.dispose();
});

it('applies an inherited override after both spellings on the base light', async () => {
  const scene = openScene({
    source: `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://lamp.tscn" id="lamp"]
[node name="Main" type="Node3D"]
[node name="Lamp" parent="." instance=ExtResource("lamp")]
light_intensity_lux = 0
`,
    provider: {
      loadResource: async (path) =>
        path === 'res://lamp.tscn'
          ? `[gd_scene format=3]
[node name="Lamp" type="OmniLight3D"]
light_intensity_lux = 42
light_intensity_lumens = 70
`
          : null,
    },
  });
  await vi.waitFor(() => expect(scene.fileProperties('Lamp')).toContain(lumens));
  const lamp = scene.getNode('Lamp');
  expect(await lamp.get(lumens)).toBe(0);
  await lamp.set(lumens, 23);
  expect(await lamp.get(lux)).toBe(23);
  scene.dispose();
});
