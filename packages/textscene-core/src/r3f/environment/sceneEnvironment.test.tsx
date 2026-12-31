/** Each Environment part writes its scene only while its Environment is on it. */
import { describe, expect, it } from 'vitest';
import { useState } from 'react';
import * as THREE from 'three';
import { decodeSky } from '../../resources/sky/decode';
import { skyMaterialText } from '../../resources/sky/skyMaterialText';
import type { AuthoredSky } from '../../resources/sky/types';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import {
  drawWith,
  isOwnSky,
  ownEnvironmentChanges,
  registerEnvironmentPart,
  ShownEnvironment,
  useOwnEnvironment,
} from './sceneEnvironment';

/** A part that names the scene after `name` while it is on, and puts the old name back. */
function namePart(scene: THREE.Scene, name: string) {
  return () => {
    const previous = scene.name;
    scene.name = name;
    return () => {
      scene.name = previous;
    };
  };
}

/** A scene that shows `world`, and the call that stops showing it. */
async function showing(world: object) {
  const renderer = await ReactThreeTestRenderer.create(
    <ShownEnvironment environment={world}>{null}</ShownEnvironment>
  );
  return { scene: renderer.scene.instance as THREE.Scene, unmount: () => renderer.unmount() };
}

describe('isOwnSky', () => {
  const skyOf = (material: string) => decodeSky({}, skyMaterialText(material, {}, {})!)!;

  function World({ sky }: { sky: AuthoredSky | null }) {
    const [environment] = useState(() => ({}));
    useOwnEnvironment(environment, sky);
    return null;
  }

  async function worldOf(sky: AuthoredSky | null) {
    const renderer = await ReactThreeTestRenderer.create(<World sky={sky} />);
    return { scene: renderer.scene.instance as THREE.Scene, unmount: () => renderer.unmount() };
  }

  it("holds for the sky of the world's own Environment alone", async () => {
    const sky = skyOf('ProceduralSkyMaterial');
    const { scene } = await worldOf(sky);
    expect([isOwnSky(scene, sky), isOwnSky(scene, skyOf('ProceduralSkyMaterial'))]).toEqual([true, false]);
  });

  it('holds for none in a world that names no sky', async () => {
    const { scene } = await worldOf(null);
    expect(isOwnSky(scene, skyOf('ProceduralSkyMaterial'))).toBe(false);
  });

  it('holds for none once the world leaves (edge case)', async () => {
    const sky = skyOf('ProceduralSkyMaterial');
    const { scene, unmount } = await worldOf(sky);
    await unmount();
    expect(isOwnSky(scene, sky)).toBe(false);
  });
});

describe('useOwnEnvironment', () => {
  function World({ environment, sky }: { environment: object; sky: AuthoredSky | null }) {
    useOwnEnvironment(environment, sky);
    return null;
  }

  async function changesFrom(before: object, after: object) {
    const sky = decodeSky({}, skyMaterialText('ProceduralSkyMaterial', {}, {})!)!;
    const renderer = await ReactThreeTestRenderer.create(<World environment={before} sky={null} />);
    const scene = renderer.scene.instance as THREE.Scene;
    const changes = ownEnvironmentChanges(scene);
    await renderer.update(<World environment={after} sky={sky} />);
    expect(isOwnSky(scene, sky)).toBe(true);
    return ownEnvironmentChanges(scene) - changes;
  }

  it('asks no probe to capture again for a sky that only a step reads', async () => {
    const environment = {};
    expect(await changesFrom(environment, environment)).toBe(0);
  });

  it('asks the probes to capture again for another Environment', async () => {
    expect(await changesFrom({}, {})).toBeGreaterThan(0);
  });
});

describe('sceneEnvironment', () => {
  it('puts the part of the shown Environment on the scene', async () => {
    const world = {};
    const { scene } = await showing(world);
    registerEnvironmentPart(scene, world, namePart(scene, 'world'));
    expect(scene.name).toBe('world');
  });

  it('leaves the part of an Environment no one shows off the scene', async () => {
    const { scene } = await showing({});
    registerEnvironmentPart(scene, {}, namePart(scene, 'camera'));
    expect(scene.name).toBe('');
  });

  it('draws with another Environment and puts the shown one back after the draw', async () => {
    const world = {};
    const camera = {};
    const { scene } = await showing(world);
    registerEnvironmentPart(scene, world, namePart(scene, 'world'));
    registerEnvironmentPart(scene, camera, namePart(scene, 'camera'));
    const drawn = drawWith(scene, camera, null, () => scene.name);
    expect([drawn, scene.name]).toEqual(['camera', 'world']);
  });

  it('draws with no Environment at all for null', async () => {
    const world = {};
    const { scene } = await showing(world);
    registerEnvironmentPart(scene, world, namePart(scene, 'world'));
    expect(drawWith(scene, null, null, () => scene.name)).toBe('');
  });

  it('takes a part off when it unregisters', async () => {
    const world = {};
    const { scene } = await showing(world);
    const stop = registerEnvironmentPart(scene, world, namePart(scene, 'world'));
    stop();
    expect(scene.name).toBe('');
  });

  it('takes the parts off when the scene stops showing their Environment', async () => {
    const world = {};
    const { scene, unmount } = await showing(world);
    registerEnvironmentPart(scene, world, namePart(scene, 'world'));
    await unmount();
    expect(scene.name).toBe('');
  });
});
