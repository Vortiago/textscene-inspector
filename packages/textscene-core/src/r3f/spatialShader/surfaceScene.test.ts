import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHADOW_QUALITIES, ShadowQualityLevel } from '../../godot/rendering/lights/softShadowKernel.js';
import { GODOT_ROUGHNESS_LIMITER } from '../../godot/rendering/roughnessLimiter.js';
import { projectLightProjectorFilter } from '../../parser/projectSettingsParser.js';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter.js';
import { scenePassesOf } from '../../shaders/pipeline/scenePass.js';
import { normalRoughnessDrawOf } from '../../shaders/pipeline/normalRoughnessDraws.js';
import { shadowCasterOf } from '../../shaders/pipeline/shadowCasters.js';
import { sceneLights } from '../../shaders/shadows/directional/lightLists.js';
import { GODOT_SHADER_QUALITY } from '../../shaders/spatial/packedSpecialisation.js';
import {
  beforeEachDraw,
  spatialDrawOf,
  type SpatialScene,
  writeSpatialBindings,
} from '../../shaders/spatial/spatialBindings.js';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { publishSceneSuns } from '../surfaceLight/surfaceLight.js';
import { sceneForPass, type SceneSource } from './surfaceScene.js';

async function setup() {
  const { renderer } = await testRenderer();
  const view = new PassView();
  const state: SceneSource = {
    gl: renderer,
    spatial: view.directSurface(),
    roughnessLimiter: GODOT_ROUGHNESS_LIMITER,
    quality: GODOT_SHADER_QUALITY,
    projectorFilter: godotTextureFilterState(projectLightProjectorFilter(null)),
  };
  const { frame } = view;
  frame.camera = view.scene.camera;
  frame.scene = view.world;
  frame.material = state.spatial.material;
  frame.object = new THREE.Mesh(new THREE.BoxGeometry(), frame.material);
  return { view, frame, state, draw: spatialDrawOf(frame) };
}

describe('sceneForPass', () => {
  it.each(['depth', 'shadow'])('leaves colour lights out of a %s draw outside a render', async (kind) => {
    const { frame, state, draw } = await setup();
    const { material } = state.spatial;
    draw.scene.add(new THREE.DirectionalLight());
    publishSceneSuns(draw.scene, sceneLights(draw.scene));
    frame.material =
      kind === 'shadow'
        ? shadowCasterOf(material, { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: true })!
        : normalRoughnessDrawOf(material)!.material;
    const depth = sceneForPass(frame, state, spatialDrawOf(frame));
    expect(depth.drawsColour).toBe(false);
    expect(depth.directionalLights).toHaveLength(0);
    frame.material = material;
    expect(sceneForPass(frame, state, spatialDrawOf(frame)).directionalLights).toHaveLength(1);
  });

  it('shares equivalent settings and replaces the scene when the roughness amount changes', async () => {
    const { view, frame, state, draw } = await setup();
    view.render(() => {
      const first = sceneForPass(frame, state, draw);
      const same = { ...state, roughnessLimiter: { ...state.roughnessLimiter } };
      expect(sceneForPass(frame, same, draw)).toBe(first);
      const roughnessLimiter = { ...state.roughnessLimiter, amount: 0.75 };
      expect(sceneForPass(frame, { ...state, roughnessLimiter }, draw).roughnessLimiter).toEqual(
        roughnessLimiter
      );
      expect(first.roughnessLimiter).toEqual(GODOT_ROUGHNESS_LIMITER);
    });
  });

  it.each(['directionalShadows', 'positionalShadows'] as const)(
    'packs the current kernel when surfaces switch %s settings and switch back',
    async (key) => {
      const { view, frame, state } = await setup();
      // Each independent buffer keeps its own unused kernel lanes.
      const defaults = view.directSurface();
      const alternate = view.directSurface();
      let reference = defaults;
      let quality = state.quality;
      const scenes = new Set<SpatialScene>();
      beforeEachDraw(state.spatial, (draw) => {
        const scene = sceneForPass(frame, { ...state, quality }, draw);
        scenes.add(scene);
        writeSpatialBindings(state.spatial, scene);
        writeSpatialBindings(reference, { ...scene, quality });
      });
      function drawWords(input: typeof defaults, settings: typeof quality) {
        reference = input;
        quality = settings;
        const words = view.draw(state.spatial).words;
        expect(words).toEqual(reference.blocks.get('scene_data_block')!.words().words);
        return words.slice();
      }
      const hard = { ...state.quality, [key]: SHADOW_QUALITIES[ShadowQualityLevel.HARD]! };
      view.render(() => {
        const original = drawWords(defaults, state.quality);
        const changed = drawWords(alternate, hard);
        expect(changed).not.toEqual(original);
        const packs = view.packedBlocks;
        expect(packs).toBeGreaterThan(0);
        expect(drawWords(defaults, state.quality)).toEqual(original);
        expect(drawWords(alternate, hard)).toEqual(changed);
        expect(view.packedBlocks).toBe(packs);
        expect(scenes.size).toBe(2);
      });
      // A new frame can overwrite a longer kernel. Its unused lanes retain their earlier taps.
      view.render(() => drawWords(defaults, hard));
      view.render(() => drawWords(defaults, state.quality));
    }
  );

  it('keeps the settings of each material only until the next pass', async () => {
    const { view, frame, state } = await setup();
    const states = [
      state,
      {
        ...state,
        spatial: view.directSurface(),
        roughnessLimiter: { ...state.roughnessLimiter, amount: 0.65 },
      },
      {
        ...state,
        spatial: view.directSurface(),
        roughnessLimiter: { ...state.roughnessLimiter, limit: 0.4 },
      },
    ];
    const seen = new Set<SpatialScene>();
    for (const source of states) {
      beforeEachDraw(source.spatial, (draw) => {
        const scene = sceneForPass(frame, source, draw);
        expect(scene.roughnessLimiter).toEqual(source.roughnessLimiter);
        seen.add(scene);
        writeSpatialBindings(source.spatial, scene);
      });
    }
    view.render(() => {
      const first = states.map(({ spatial }) => view.draw(spatial).words.slice());
      const count = view.packedBlocks;
      expect(count).toBeGreaterThan(0);
      const draw = (i: number) => view.draw(states[i]!.spatial).words;
      for (const i of [0, 2, 1, 2, 0, 1]) expect(draw(i)).toEqual(first[i]);
      expect(seen.size).toBe(states.length);
      expect(view.packedBlocks).toBe(count);
      scenePassesOf(frame).current()!.next();
      for (const i of [1, 0, 2]) expect(draw(i)).toEqual(first[i]);
      expect(seen.size).toBe(states.length * 2);
      expect(view.packedBlocks).toBe(count * 2);
    });
  });

  it('reads the new target size and keeps separate passes for two viewports of one target', async () => {
    const { view, frame, state, draw } = await setup();
    const { gl } = state;
    view.handler.setRenderer(gl);
    const a = new THREE.WebGLRenderTarget(64, 32);
    const b = new THREE.WebGLRenderTarget(64, 32);
    const read = () => sceneForPass(frame, state, draw);
    try {
      view.render(() => {
        gl.setRenderTarget(a);
        const first = read();
        expect(first).toMatchObject({ width: 64, height: 32 });
        expect(read()).toBe(first);
        gl.setRenderTarget(b);
        const second = read();
        expect(second).not.toBe(first);
        gl.setViewport(0, 0, 32, 32);
        const left = read();
        gl.setViewport(32, 0, 32, 32);
        const right = read();
        expect(left).not.toBe(second);
        expect(right).not.toBe(left);
        expect(read()).toBe(right);
        b.setSize(64, 64);
        gl.setRenderTarget(b);
        gl.setViewport(32, 0, 32, 32);
        expect(read()).toMatchObject({ width: 64, height: 64 });
        b.setSize(128, 64);
        gl.setRenderTarget(b);
        gl.setViewport(32, 0, 32, 32);
        expect(read()).toMatchObject({ width: 128, height: 64 });
      });
    } finally {
      gl.setRenderTarget(null);
      a.dispose();
      b.dispose();
    }
  });

  it('splits passes for faces and mip levels of the same cube with a fixed viewport', async () => {
    const { view, frame, state, draw } = await setup();
    const { gl } = state;
    view.handler.setRenderer(gl);
    const cube = new THREE.WebGLCubeRenderTarget(64);
    function read(face: number, level: number) {
      gl.setRenderTarget(cube, face, level);
      gl.setViewport(0, 0, 32, 32);
      return sceneForPass(frame, state, draw);
    }
    try {
      view.render(() => {
        const first = read(0, 0);
        const second = read(1, 0);
        expect(second).not.toBe(first);
        const mip = read(1, 1);
        expect(mip).not.toBe(second);
        expect(read(1, 1)).toBe(mip);
      });
    } finally {
      gl.setRenderTarget(null);
      cube.dispose();
    }
  });

  it('reads changed sun visibility in a new pass through the same camera', async () => {
    const { view, frame, state, draw } = await setup();
    const sun = new THREE.DirectionalLight();
    draw.scene.add(sun);
    view.render(() => {
      publishSceneSuns(draw.scene, sceneLights(draw.scene));
      expect(sceneForPass(frame, state, draw).directionalLights).toHaveLength(1);
      sun.visible = false;
      publishSceneSuns(draw.scene, sceneLights(draw.scene));
      scenePassesOf(frame).current()!.next();
      expect(sceneForPass(frame, state, draw).directionalLights).toHaveLength(0);
    });
  });

  it('keeps the outer ambient colour when a nested render fails after reading its own', async () => {
    const { view, frame, state, draw } = await setup();
    view.render(() => {
      state.gl.setClearColor(0xff0000);
      const outer = sceneForPass(frame, state, draw);
      const nested = () => {
        state.gl.setClearColor(0x0000ff);
        expect(sceneForPass(frame, state, draw).ambientLight.getHex()).toBe(0x0000ff);
        throw new Error('draw failed');
      };
      expect(() => view.render(nested)).toThrow('draw failed');
      expect(outer.ambientLight.getHex()).toBe(0xff0000);
    });
  });
});
