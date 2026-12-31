/** When the fog readies its volume within a render of its scene. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree, type RootState } from '@react-three/fiber';
import { DEFAULT_CLEAR_COLOR } from '../../godot/rendering/rendering';
import { createEnvironmentSettings } from '../../resources/environment/build';
import { decodeEnvironment } from '../../resources/environment/decode';
import { fireSceneRender } from '../testing/fireSceneRender';
import type { EnumValue } from '../../godot/classdb/enumNames';
import { DebugDraw } from '../../godot/scene/viewport';
import { drawInDebugMode } from '../debugDraw/debugDraw.testkit';
import { FogLayer } from './FogLayer';
import { DrawnEnvironment, drawWith, ShownEnvironment } from '../environment/sceneEnvironment';
import { FogVolumeObject } from './fogVolumeObject';
import { VolumetricFogPass } from './volumetricFogPass';
import { takeFramesToConverge } from '../viewStatus/awaitedWork';

const volumetric = createEnvironmentSettings(
  decodeEnvironment({ volumetric_fog_enabled: 'true' }),
  DEFAULT_CLEAR_COLOR
).volumetricFog;

/** The Environment the fog belongs to, which the scene shows. */
const ENVIRONMENT = {};

afterEach(() => vi.restoreAllMocks());

/** The fog on a canvas, its volume pass watched, and the canvas's renderer, scene and camera. */
async function mountedFog({ framesToConverge = 0 } = {}) {
  const prepare = vi.spyOn(VolumetricFogPass.prototype, 'prepare').mockReturnValue(framesToConverge);
  let state: RootState | null = null;
  function Capture() {
    state = useThree();
    return null;
  }
  await ReactThreeTestRenderer.create(
    <>
      <Capture />
      <ShownEnvironment environment={ENVIRONMENT}>
        <FogLayer depth={null} volumetric={volumetric} />
      </ShownEnvironment>
    </>
  );
  const { gl, scene, camera } = state!;
  return { prepare, gl, scene, camera };
}

describe('FogLayer', () => {
  it("readies the volume after its scene's shadow pass, so the fog reads this render's shadows", async () => {
    const { prepare, gl, scene, camera } = await mountedFog();

    gl.shadowMap.render([], scene, camera);

    expect(prepare).toHaveBeenCalledOnce();
    expect(prepare.mock.calls[0]![1]).toBe(scene);
  });

  it('readies nothing before the shadow pass has drawn the maps', async () => {
    const { prepare, scene, camera } = await mountedFog();

    fireSceneRender(scene, camera);

    expect(prepare).not.toHaveBeenCalled();
  });

  it("hands the volume pass the scene's FogVolumes", async () => {
    const { prepare, gl, scene, camera } = await mountedFog();
    const volume = new FogVolumeObject();
    scene.add(volume);

    gl.shadowMap.render([], scene, camera);

    expect(prepare.mock.calls[0]![3].volumes).toEqual([volume]);
  });

  it('hands the volume pass no light in the Unshaded debug mode (renderer_scene_render_rd.cpp:1451)', async () => {
    const { prepare, gl, scene, camera } = await mountedFog();
    const light = new THREE.PointLight();
    scene.add(light);
    const lightsOf = (mode: EnumValue<typeof DebugDraw>) => {
      drawInDebugMode(mode, () => gl.shadowMap.render([], scene, camera));
      return prepare.mock.lastCall![3].lights;
    };

    expect([lightsOf(DebugDraw.DISABLED), lightsOf(DebugDraw.UNSHADED)]).toEqual([[light], []]);
  });

  it('notes the frames that still redraw its volume, as each draws another picture', async () => {
    const { gl, scene, camera } = await mountedFog({ framesToConverge: 16 });

    gl.shadowMap.render([], scene, camera);

    expect(takeFramesToConverge(gl)).toBe(16);
  });

  it('notes no frame once its volume is final', async () => {
    const { gl, scene, camera } = await mountedFog();

    gl.shadowMap.render([], scene, camera);

    expect(takeFramesToConverge(gl)).toBe(0);
  });

  it("readies nothing for another scene's shadow pass (edge case)", async () => {
    const { prepare, gl, camera } = await mountedFog();

    gl.shadowMap.render([], new THREE.Scene(), camera);

    expect(prepare).not.toHaveBeenCalled();
  });
});

/** The Environment a pass draws with, which the scene does not show. */
const DRAWN = {};

/** A shown fogged Environment and, while `drawn`, a second fogged one a pass draws with. */
function TwoFogs({ drawn }: { drawn: boolean }) {
  return (
    <>
      <ShownEnvironment environment={ENVIRONMENT}>
        <FogLayer depth={null} volumetric={volumetric} />
      </ShownEnvironment>
      {drawn && (
        <DrawnEnvironment environment={DRAWN}>
          <FogLayer depth={null} volumetric={volumetric} />
        </DrawnEnvironment>
      )}
    </>
  );
}

describe('FogLayer beside a drawn Environment', () => {
  it('shows one fog object for every Environment of the scene, so a pass resolves no program again', async () => {
    const renderer = await ReactThreeTestRenderer.create(<TwoFogs drawn />);
    const scene = renderer.scene.instance as THREE.Scene;
    const shown = scene.fog;

    expect(drawWith(scene, DRAWN, null, () => scene.fog)).toBe(shown);
  });

  it("keeps the shown fog's view volumes when a drawn fogged Environment unmounts", async () => {
    const forget = vi.spyOn(VolumetricFogPass.prototype, 'forget');
    const renderer = await ReactThreeTestRenderer.create(<TwoFogs drawn />);
    await renderer.update(<TwoFogs drawn={false} />);

    expect(forget).not.toHaveBeenCalled();
  });
});
