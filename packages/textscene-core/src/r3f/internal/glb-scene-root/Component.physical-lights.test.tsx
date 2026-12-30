import { expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../parser/TscnParser';
import { importLightEnergies } from '../../../resources/formats/glb/importedLights';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { NodeDispatcher } from '../../NodeDispatcher';
import { withProject } from '../../testing/ProjectFixture';
import { SceneStack } from '../../testing/SceneStack';
import { settleLoads } from '../../testing/settleLoads';
import { publishSceneSuns, sceneSuns } from '../../surfaceLight/surfaceLight';
import { skyLightEnergy, skyLightSize } from '../../sky/skyLight';
import '../../nodes/index';

it('replaces and removes physical light overrides inside an instanced GLB without changing the import', async () => {
  const Project = withProject('[rendering]\nlights_and_shadows/use_physical_light_units=true\n');
  const fake = createFakeResourceLoader();
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.name = 'Sun';
  const point = new THREE.PointLight();
  point.name = 'Lamp';
  const root = new THREE.Group().add(sun, point);
  importLightEnergies(root);
  seedGlbInstance(fake, 'res://rig.glb', root);
  const view = (writes: string) => {
    const scene = new TscnParser().parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://rig.glb" id="rig"]
[node name="Main" type="Node3D"]
[node name="Rig" parent="." instance=ExtResource("rig")]
${writes}
`);
    return (
      <Project>
        <SceneStack scene={scene} loader={fake.loader}>
          <NodeDispatcher nodes={scene.nodes} />
        </SceneStack>
      </Project>
    );
  };
  const renderer = await ReactThreeTestRenderer.create(
    view(`[node name="Sun" parent="Rig" index="0"]
light_intensity_lux = 42
light_intensity_lumens = 70
light_intensity_lux = 0
[node name="Lamp" parent="Rig" index="1"]
light_energy = 3
light_intensity_lux = 80`)
  );
  await settleLoads();
  const scene = renderer.scene.instance as THREE.Scene;
  const light = scene.getObjectByName('Sun') as THREE.DirectionalLight;
  expect(light.intensity).toBe(0);
  expect(skyLightEnergy(light)).toBe(0);
  expect((scene.getObjectByName('Lamp') as THREE.PointLight).intensity).toBe(240 / (4 * Math.PI));
  await renderer.update(
    view(`[node name="Sun" parent="Rig" index="0"]
light_color = Color(1,1,0,1)
light_temperature = 3000
light_energy = 0.5
light_intensity_lumens = 600`)
  );
  await settleLoads();
  expect(light.intensity).toBe(300);
  expect(skyLightEnergy(light)).toBe(300);
  expect(light.color.g).toBeCloseTo(new THREE.Color().setRGB(0, 0.7202296257, 0, THREE.SRGBColorSpace).g, 6);
  expect(light.color.b).toBe(0);
  const surfaces = () => {
    publishSceneSuns(scene, [{ light, isVisible: true, isVisibleInTree: true }]);
    return sceneSuns(scene);
  };
  await renderer.update(
    view(`[node name="Sun" parent="Rig" index="0"]
sky_mode = 1
light_angular_distance = 60`)
  );
  await settleLoads();
  expect(light.intensity).toBe(200000);
  expect(skyLightEnergy(light)).toBeNull();
  expect(surfaces()[0]?.size).toBeCloseTo(0.5);
  await renderer.update(
    view(`[node name="Sun" parent="Rig" index="0"]
sky_mode = 2
light_angular_distance = 30`)
  );
  await settleLoads();
  expect(light.intensity).toBe(0);
  expect(surfaces()).toHaveLength(0);
  expect(skyLightEnergy(light)).toBe(200000);
  expect(skyLightSize(light)).toBeCloseTo(Math.PI / 6);
  await renderer.update(view(''));
  await settleLoads();
  expect(light.intensity).toBe(200000);
  expect(skyLightEnergy(light)).toBe(200000);
  expect(skyLightSize(light)).toBe(0);
  expect(surfaces()[0]?.size).toBe(0);
  expect(light.color.b).toBeGreaterThan(0.9);
  expect(sun.intensity).toBe(2 * Math.PI);
  await renderer.unmount();
  expect(light.intensity).toBe(2 * Math.PI);
  expect(skyLightEnergy(light)).toBe(2);
});

it.each([true, false])(
  'layers an inherited GLB edit over both aliases with physical units %s',
  async (physical) => {
    const Project = withProject(`[rendering]\nlights_and_shadows/use_physical_light_units=${physical}\n`);
    const fake = createFakeResourceLoader();
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.name = 'Sun';
    const root = new THREE.Group().add(sun);
    importLightEnergies(root);
    seedGlbInstance(fake, 'res://rig.glb', root);
    const parser = new TscnParser();
    fake.scenes.seed(
      'res://base.tscn',
      parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://rig.glb" id="rig"]
[node name="Base" type="Node3D"]
[node name="Rig" parent="." instance=ExtResource("rig")]
[node name="Sun" parent="Rig" index="0"]
light_intensity_lux = 1200
light_intensity_lumens = 700
`)
    );
    const scene = parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="base"]
[node name="Main" type="Node3D"]
[node name="Base" parent="." instance=ExtResource("base")]
[node name="Sun" parent="Base/Rig" index="0"]
light_intensity_lux = 0
`);
    const renderer = await ReactThreeTestRenderer.create(
      <Project>
        <SceneStack scene={scene} loader={fake.loader}>
          <NodeDispatcher nodes={scene.nodes} />
        </SceneStack>
      </Project>
    );
    await settleLoads();
    const light = (renderer.scene.instance as THREE.Scene).getObjectByName('Sun') as THREE.DirectionalLight;
    expect(light.intensity).toBe(physical ? 0 : 2 * Math.PI);
    expect(skyLightEnergy(light)).toBe(physical ? 0 : 2);
    await renderer.unmount();
  }
);
