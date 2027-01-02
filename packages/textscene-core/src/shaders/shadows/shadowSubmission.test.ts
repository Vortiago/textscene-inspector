import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { cameraOnScene, mountWholeFrame, WHOLE_FRAME_TIMEOUT } from '../../r3f/wholeFrame/wholeFrame.testkit';
import { applyShadowCasting, shadowCastingEffects } from '../../r3f/shadowCasting';
import { installPreviewerShadowPass } from '../../r3f/previewerShadowPass';
import { wrapSceneRender } from '../pipeline/drawScope';
import { sceneLights } from './directional/lightLists';
import type { AtlasOmniShadow } from './positional/atlasOmniShadow';
import { positionalShadowUserData } from './positional/declaration';
import { fitScenePositionalShadows } from './positional/fitScenePositionalShadows';
import { positionalShadowAtlas } from './positional/shadowAtlasTarget';
import { ViewportShadowAtlas } from './positional/viewportShadowAtlas';
import { drawOffscreen } from '../pipeline/drawOffscreen';
import { installNodesHandler } from '../nodesHandler';
import { directionalShadowAtlasDepth } from './directional/shadowAtlas';
import { SplitSunLight } from './directional/splitSun';
import { SceneCasters } from './sceneCasters';
import { boxes as packageBoxes } from './shadowList.testkit';
import { SHADOW_TRANSFORMS } from './shadowRecords';
import { ShadowSubmission } from './shadowSubmission';

const ROOT = `[gd_scene format=3]
[node name="Root" type="Node3D"]`;

function boxes(count = 2) {
  const casters = packageBoxes(count);
  for (const caster of casters) applyShadowCasting(caster, shadowCastingEffects(undefined));
  return casters;
}

function sun() {
  const light = new SplitSunLight();
  onTestFinished(() => light.dispose());
  light.shadow.setSplits(1, { x: 0, y: 0, width: 1024, height: 1024 });
  const camera = light.shadow.getCamera();
  light.shadow.placeSplitFrusta([new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix)]);
  return light;
}

async function stage() {
  const { renderer, unmount, recorder } = await mountWholeFrame(ROOT);
  onTestFinished(unmount);
  installNodesHandler(renderer, 'linear');
  installPreviewerShadowPass(renderer);
  const light = sun();
  const scene = new THREE.Scene();
  const submission = new ShadowSubmission();
  onTestFinished(() => submission.clear());
  function draw(...casters: THREE.Mesh[]) {
    scene.clear().add(...casters);
    scene.updateMatrixWorld();
    return submission.prepare(renderer, [light], scene, cameraOnScene(), new SceneCasters().collect(scene));
  }
  function render(root = scene, source = light) {
    renderer.shadowMap.enabled = renderer.shadowMap.autoUpdate = true;
    root.add(source);
    return recorder
      .drawsOf(() => renderer.render(root, cameraOnScene()))
      .filter((call) => SHADOW_TRANSFORMS in call.blocks);
  }
  return { draw, scene, submission, renderer, render };
}

describe('ShadowSubmission', () => {
  it(
    'keeps a native subtree on its own hooks without losing sibling runs or changing parents',
    async () => {
      const { draw, scene, submission, render } = await stage();
      const native = new THREE.Mesh();
      native.castShadow = true;
      const child = boxes(1)[0]!;
      native.add(child);
      const members = boxes();
      const pass = draw(native, ...members);
      expect(pass).not.toBe(scene);
      expect(pass.children.includes(native)).toBe(true);
      expect(pass.children.includes(child)).toBe(false);
      expect(submission.casters.includes(child)).toBe(true);
      expect(child.parent).toBe(native);
      expect(native.parent).toBe(scene);
      for (const member of members) {
        expect(member.parent).toBe(scene);
        expect(pass.children.includes(member)).toBe(false);
      }
      submission.clear();
      expect(submission.casters.includes(child)).toBe(false);
      expect(pass.children.includes(native)).toBe(false);
      const runs = render();
      expect(runs).toHaveLength(1);
      expect(runs[0]!.call.at(-1)).toBe(members.length);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'uploads a shared source once and omits a source outside every view',
    async () => {
      const { draw, submission, render } = await stage();
      const inside = [...boxes(), ...boxes()];
      for (const mesh of inside) mesh.geometry = inside[0]!.geometry;
      const outside = boxes();
      for (const mesh of outside) mesh.position.x = 100;
      const pass = draw(...inside, ...outside);
      const geometries: number[] = [];
      pass.traverseVisible((object) => {
        if (object instanceof THREE.Mesh && !object.material.visible) geometries.push(object.geometry.id);
      });
      expect(geometries).toEqual([inside[0]!.geometry.id]);
      submission.clear();
      expect(render()).toHaveLength(2);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'restores three after a pass and uses the original scene for separate sources',
    async () => {
      const { draw, scene, submission, renderer } = await stage();
      const original = renderer.state.setMaterial;
      const members = boxes();
      expect(draw(...members)).not.toBe(scene);
      submission.clear();
      expect(renderer.state.setMaterial).toBe(original);
      members[1]!.geometry = new THREE.BoxGeometry();
      expect(draw(...members)).toBe(scene);
      expect(renderer.state.setMaterial).toBe(original);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it.each([
    ['cube alone', 'cube', 'cube'],
    ['native light alone', 'native', 'native'],
    ['cube beside a native light', 'mixed', 'cube'],
    ['native light beside a cube', 'mixed', 'native'],
    ['first caster in a mixed pass', 'mixed', 'first'],
  ] as const)(
    'keeps raw and filtered depth across filter changes and a retry after a failure in the %s',
    async (_case, lights, interrupted) => {
      const hasCube = lights !== 'native';
      const hasNative = lights !== 'cube';
      const { renderer, scene } = await stage();
      const atlas = new ViewportShadowAtlas({ size: 1024, quadrantShadows: [16, 16, 4, 4] });
      const lamp = new THREE.PointLight(0xffffff, 1, 7);
      lamp.castShadow = true;
      lamp.userData = positionalShadowUserData({ normalBias: 1, qualityRadius: 2, isDualParaboloid: false });
      const native = new THREE.DirectionalLight();
      native.castShadow = true;
      const view = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
      view.position.z = 10;
      view.updateMatrixWorld();
      scene.add(...boxes());
      if (hasCube) scene.add(lamp);
      if (hasNative) scene.add(native);
      scene.updateMatrixWorld();
      onTestFinished(() => {
        native.dispose();
        lamp.dispose();
        atlas.dispose();
      });
      let copies = 0;
      onTestFinished(
        wrapSceneRender(renderer, (draw) => (root, camera) => {
          if (renderer.getRenderTarget() === positionalShadowAtlas() && root instanceof THREE.Mesh) {
            const cube = lamp.shadow.map;
            expect(cube).toBeInstanceOf(THREE.WebGLCubeRenderTarget);
            expect(cube!.depthTexture).toMatchObject({
              compareFunction: null,
              minFilter: THREE.NearestFilter,
              magFilter: THREE.NearestFilter,
            });
            copies++;
          }
          draw(root, camera);
        })
      );
      const map = renderer.shadowMap;
      map.enabled = true;
      map.autoUpdate = false;
      let time = 0;
      function redraw(type: THREE.ShadowMapType) {
        map.type = type;
        map.needsUpdate = true;
        time += 16;
        if (hasCube) fitScenePositionalShadows(sceneLights(scene, view), view, atlas, time, false);
        copies = 0;
        renderer.render(scene, view);
        expect(copies).toBe(hasCube ? 2 : 0);
        expect(map.needsUpdate).toBe(false);
        if (hasNative)
          expect(native.shadow.map?.depthTexture?.compareFunction).toBe(
            type === THREE.PCFShadowMap ? THREE.LessEqualCompare : null
          );
      }
      redraw(THREE.BasicShadowMap);
      redraw(THREE.PCFShadowMap);
      // Three may have replaced the texture without completing the first shadow draw.
      const broken = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      broken.position.z = -4;
      broken.castShadow = true;
      broken.frustumCulled = false;
      const error = new Error('caster interrupted');
      broken.onBeforeShadow = () => {
        const target = interrupted === 'native' ? native.shadow.map : lamp.shadow.map;
        if (interrupted === 'first' || renderer.getRenderTarget() === target) throw error;
      };
      scene.add(broken);
      if (hasCube) lamp.shadow.needsUpdate = true;
      try {
        expect(() => drawOffscreen(renderer, () => redraw(THREE.BasicShadowMap))).toThrow(error);
      } finally {
        scene.remove(broken);
        broken.geometry.dispose();
        broken.material.dispose();
      }
      redraw(THREE.PCFShadowMap);
      redraw(THREE.BasicShadowMap);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'keeps both Dual Paraboloid draws on the same positional atlas across shadow filters',
    async () => {
      const { renderer, scene } = await stage();
      const atlas = new ViewportShadowAtlas({ size: 1024, quadrantShadows: [16, 16, 4, 4] });
      const lamp = new THREE.PointLight(0xffffff, 1, 7);
      lamp.castShadow = true;
      lamp.userData = positionalShadowUserData({ normalBias: 1, qualityRadius: 2, isDualParaboloid: true });
      const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      caster.castShadow = true;
      caster.frustumCulled = false;
      scene.add(...boxes(), lamp, caster);
      onTestFinished(() => {
        caster.geometry.dispose();
        caster.material.dispose();
        lamp.dispose();
        atlas.dispose();
      });
      const view = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
      view.position.z = 10;
      view.updateMatrixWorld();
      scene.updateMatrixWorld();
      renderer.shadowMap.enabled = renderer.shadowMap.autoUpdate = true;
      let time = 0;
      for (const filter of [THREE.BasicShadowMap, THREE.PCFShadowMap] as const) {
        renderer.shadowMap.type = filter;
        time += 16;
        fitScenePositionalShadows(sceneLights(scene, view), view, atlas, time, false);
        const target = positionalShadowAtlas();
        const halves = (lamp.shadow as AtlasOmniShadow).halfLights!;
        expect(halves).toHaveLength(2);
        const drawn: THREE.Camera[] = [];
        caster.onBeforeShadow = (source, _object, _view, camera) => {
          expect(source.getRenderTarget() === target).toBe(true);
          drawn.push(camera);
        };
        let disposed = false;
        const onDispose = () => {
          disposed = true;
        };
        target.addEventListener('dispose', onDispose);
        try {
          renderer.render(scene, view);
          expect(disposed).toBe(false);
          expect(drawn).toHaveLength(2);
          for (const { shadow } of halves) {
            expect(drawn.includes(shadow.camera)).toBe(true);
            expect(shadow.map === target).toBe(true);
          }
        } finally {
          target.removeEventListener('dispose', onDispose);
        }
      }
    },
    WHOLE_FRAME_TIMEOUT
  );

  it.each([false, true])(
    'keeps untouched maps and repairs an interrupted filter change with an intervening view of another light = %s',
    async (interveningView) => {
      const { renderer, scene } = await stage();
      const first = new THREE.DirectionalLight();
      const next = new THREE.DirectionalLight();
      first.castShadow = next.castShadow = true;
      const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      caster.position.z = -4;
      caster.castShadow = true;
      caster.frustumCulled = false;
      scene.add(...boxes(), caster, first, next);
      onTestFinished(() => {
        first.dispose();
        next.dispose();
        caster.geometry.dispose();
        caster.material.dispose();
      });
      const view = cameraOnScene();
      const map = renderer.shadowMap;
      map.enabled = map.autoUpdate = true;
      map.type = THREE.PCFShadowMap;
      renderer.render(scene, view);
      const kept = next.shadow.map!;
      expect(kept.depthTexture?.compareFunction).toBe(THREE.LessEqualCompare);
      let disposed = false;
      kept.addEventListener('dispose', () => {
        disposed = true;
      });
      const error = new Error('interrupted first light');
      const before = caster.onBeforeShadow;
      caster.onBeforeShadow = () => {
        if (renderer.getRenderTarget() === first.shadow.map) throw error;
      };
      map.type = THREE.BasicShadowMap;
      expect(() => drawOffscreen(renderer, () => renderer.render(scene, view))).toThrow(error);
      caster.onBeforeShadow = before;
      expect(first.shadow.map?.depthTexture?.compareFunction).toBeNull();

      map.type = THREE.PCFShadowMap;
      next.shadow.autoUpdate = next.shadow.needsUpdate = false;
      if (interveningView) {
        const other = new THREE.Scene().add(...boxes(), next);
        drawOffscreen(renderer, () => renderer.render(other, cameraOnScene()));
        scene.add(next);
      }
      renderer.render(scene, view);
      expect(first.shadow.map?.depthTexture?.compareFunction).toBe(THREE.LessEqualCompare);
      expect(disposed).toBe(false);
      expect(next.shadow.map === kept).toBe(true);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'invalidates non-casting receivers when the shadow map type changes',
    async () => {
      const { scene, renderer, render } = await stage();
      const receiver = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
      receiver.receiveShadow = true;
      scene.add(...boxes(), receiver);
      renderer.shadowMap.type = THREE.PCFShadowMap;
      expect(render()).toHaveLength(1);
      const version = receiver.material.version;
      renderer.shadowMap.type = THREE.BasicShadowMap;
      expect(render()).toHaveLength(1);
      expect(receiver.material.version).toBeGreaterThan(version);
      const updated = receiver.material.version;
      expect(render()).toHaveLength(1);
      expect(receiver.material.version).toBe(updated);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'keeps each run and restores the material hook when a native caster renders a second lit scene',
    async () => {
      const { renderer, scene, render } = await stage();
      const native = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      native.castShadow = true;
      native.material.shadowSide = THREE.DoubleSide;
      native.material.wireframe = true;
      native.material.alphaTest = 0.45;
      native.position.z = -4;
      scene.add(...boxes(), native);
      const inner = new THREE.Scene().add(...boxes(3));
      const other = sun();
      const original = renderer.state.setMaterial;
      const sizes: unknown[] = [];
      const output = new THREE.WebGLRenderTarget(64, 64);
      onTestFinished(() => output.dispose());
      const innerCaster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      innerCaster.castShadow = true;
      innerCaster.material.shadowSide = THREE.BackSide;
      innerCaster.position.z = -4;
      inner.add(innerCaster);
      const targets: (THREE.RenderTarget | null)[] = [];
      const receivers: THREE.DepthTexture[] = [];
      innerCaster.onBeforeShadow = () => {
        targets.push(renderer.getRenderTarget());
      };
      innerCaster.onBeforeRender = () => {
        receivers.push(directionalShadowAtlasDepth());
      };
      native.onBeforeShadow = (_r, _o, _c, _s, _g, depth) => {
        const target = renderer.getRenderTarget();
        const nested = drawOffscreen(renderer, () => {
          renderer.setRenderTarget(output);
          return render(inner, other);
        });
        expect(depth).toMatchObject({ side: THREE.DoubleSide, wireframe: true, alphaTest: 0.45 });
        for (const draw of nested) sizes.push(draw.call.at(-1));
        expect(target).toBeTruthy();
        expect(targets).toHaveLength(1);
        expect(targets[0]).not.toBe(target);
        expect(receivers).toHaveLength(1);
        expect(receivers[0]).toBe(targets[0]!.depthTexture);
        expect(renderer.getRenderTarget()).toBe(target);
        expect(directionalShadowAtlasDepth()).toBe(target!.depthTexture);
      };
      const draws = render();
      expect(sizes).toEqual([3]);
      expect(draws.map((draw) => draw.call.at(-1))).toEqual([2]);
      expect(renderer.state.setMaterial).toBe(original);
      expect(native.customDepthMaterial).toBeUndefined();
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'restores a native depth target when returning from variance to basic filtering',
    async () => {
      const { scene, renderer, render } = await stage();
      const native = new THREE.DirectionalLight();
      onTestFinished(() => native.dispose());
      native.castShadow = true;
      scene.add(...boxes(), native);
      for (const filter of [THREE.BasicShadowMap, THREE.VSMShadowMap, THREE.BasicShadowMap]) {
        renderer.shadowMap.type = filter;
        render();
        expect(native.shadow.map?.depthTexture?.type).toBe(
          filter === THREE.VSMShadowMap ? THREE.FloatType : THREE.UnsignedIntType
        );
      }
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'leaves VSM receivers to the native renderer',
    async () => {
      const { renderer, draw, scene } = await stage();
      renderer.shadowMap.type = THREE.VSMShadowMap;
      expect(draw(...boxes())).toBe(scene);
    },
    WHOLE_FRAME_TIMEOUT
  );
});

const PAIR = `[gd_scene format=3]
[sub_resource type="BoxMesh" id="Box"]
[node name="Root" type="Node3D"]
[node name="Sun" type="DirectionalLight3D" parent="."]
shadow_enabled = true
directional_shadow_mode = 0
[node name="First" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")
[node name="Second" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0.25, 0, 0)
mesh = SubResource("Box")`;

it(
  'adds and removes a real instanced shadow draw as the open scene changes',
  async () => {
    const frame = await mountWholeFrame(PAIR);
    onTestFinished(frame.unmount);
    const camera = cameraOnScene();
    const draws = () =>
      frame.recorder
        .drawsOf(() => frame.renderer.render(frame.scene, camera))
        .filter((draw) => SHADOW_TRANSFORMS in draw.blocks);
    const before = draws();
    expect(before).toHaveLength(1);
    expect(before[0]!.call.at(-1)).toBe(2);
    await frame.open(PAIR + '\ncast_shadow = 0');
    expect(draws()).toHaveLength(0);
    await frame.open(PAIR.replace('0.25, 0, 0)', '0.375, 0, 0)'));
    const after = draws();
    expect(after).toHaveLength(1);
    expect(after[0]!.blocks[SHADOW_TRANSFORMS]).not.toBe(before[0]!.blocks[SHADOW_TRANSFORMS]);
  },
  WHOLE_FRAME_TIMEOUT
);
