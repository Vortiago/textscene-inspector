/**
 * The acceptance tests of the Godot reference harness: each renders through real Godot and checks
 * the picture. `pnpm test:godot-ref` runs them, and fails on a host without `godot` or `xvfb-run`.
 * No project of the unit run includes this file. The first test holds ADR-0025: a scene with no
 * lighting of its own comes back lit by the injected preview sun and environment.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { copyFile, readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PNG } from 'pngjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { printedField, runGodotScriptToExit } from '../godot-probes/godotRun.mjs';
import { CANVAS_2D_CAPTURE } from '../visual/preview/appContract.mjs';
import { compareImages } from '../visual/imageDelta.mjs';
import { pixelsWhere } from '../vscode/pixels.mjs';
import { framedCamera } from './framedCamera.mjs';
import { GPU_TIME_WARMUP_FRAMES } from './gpuTime.mjs';
import {
  bootstrapScript,
  CONVERGENCE_FRAMES,
  EDITOR_FOV,
  PARTICLES_SETTLE,
  RENDER_BUDGET_MS,
  probePixels,
  renderArgv,
  renderReference,
} from './run.mjs';

/** A test may render twice. A smaller budget ends a slow render as a vitest timeout that names no pass. */
const ENGINE_TEST_TIMEOUT_MS = 2 * RENDER_BUDGET_MS;

describe('renderReference (real Godot)', { timeout: ENGINE_TEST_TIMEOUT_MS }, () => {
  // On a tmpfs /tmp each render's output stays in RAM after every suite run.
  const scratch = [];
  /**
   * Per channel, not a mean: a mean under 1 passes with thousands of channels off by 200. The two
   * PNGs must be the same size.
   */
  const worstChannelDelta = async (pathA, pathB) => {
    const result = compareImages(await readFile(pathA), await readFile(pathB));
    expect(result.sizeMismatch).toBeUndefined();
    return result.maxChannelDelta;
  };
  const expectContent = async (path, isContent) =>
    expect(pixelsWhere(await readFile(path), isContent)).toBeGreaterThan(0);
  /** The rasteriser's 1/255 blend-rounding floor. */
  const ROUNDING_FLOOR = 1;

  const scratchDir = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'godot-ref-'));
    scratch.push(dir);
    return dir;
  };
  afterAll(async () => {
    await Promise.all(scratch.map((dir) => rm(dir, { recursive: true, force: true })));
  });

  const FRAMED_SIZE = { width: 160, height: 120 };

  /** `bounds` places the expected camera where the picture's own bounds, once settled, do not. */
  async function renderFramedPair(scene, { bounds, ...options } = {}) {
    const dir = await scratchDir();
    const framed = join(dir, 'framed.png');
    const boundsOut = join(dir, 'framed.bounds.json');
    await renderReference({ scene, out: framed, boundsOut, ...FRAMED_SIZE, frame: true, ...options });

    const settledBounds = JSON.parse(await readFile(boundsOut, 'utf8'));
    const derived = join(dir, 'derived.png');
    await renderReference({
      scene,
      out: derived,
      ...FRAMED_SIZE,
      ...framedCamera(bounds ?? settledBounds, FRAMED_SIZE),
      ...options,
    });

    return { framed, delta: await worstChannelDelta(framed, derived), settledBounds };
  }

  const writeScene = async (text) => {
    const scene = join(await scratchDir(), 'main.tscn');
    await writeFile(scene, text);
    return scene;
  };

  const writeFixtureVariant = async (fixture, update) => {
    const source = await readFile(join(REPO_ROOT, 'scenes/fixtures', fixture), 'utf8');
    const updated = update(source);
    expect(updated).not.toBe(source);
    return writeScene(updated);
  };

  const writeCycleWithoutGround = () =>
    writeFixtureVariant('unit-remote-transform-3d-cycle.tscn', (source) =>
      source.replace(
        `[node name="Ground" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, -0.3, 0)
mesh = SubResource("PlaneMesh_ground")

`,
        ''
      )
    );

  const SIBLING_RELAYS = `[gd_scene format=3]

[sub_resource type="BoxMesh" id="BoxMesh_box"]
size = Vector3(1, 1, 1)

[node name="Root" type="Node3D"]

[node name="Target" type="MeshInstance3D" parent="."]
mesh = SubResource("BoxMesh_box")

[node name="RelayA" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0)
remote_path = NodePath("../Target")

[node name="RelayB" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0)
remote_path = NodePath("../Target")
`;

  const MOVED_BOX = `[gd_scene format=3]

[sub_resource type="BoxMesh" id="BoxMesh_box"]
size = Vector3(1, 1, 1)

[sub_resource type="StandardMaterial3D" id="StandardMaterial3D_origin"]
shading_mode = 0
albedo_color = Color(1, 0, 0, 1)

[sub_resource type="StandardMaterial3D" id="StandardMaterial3D_moved"]
shading_mode = 0
albedo_color = Color(0, 1, 0, 1)

[node name="Root" type="Node3D"]

[node name="OriginBox" type="MeshInstance3D" parent="."]
mesh = SubResource("BoxMesh_box")
surface_material_override/0 = SubResource("StandardMaterial3D_origin")

[node name="MovedBox" type="MeshInstance3D" parent="."]
mesh = SubResource("BoxMesh_box")
surface_material_override/0 = SubResource("StandardMaterial3D_moved")

[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 12, 0, 0)
remote_path = NodePath("../MovedBox")
`;
  const MOVED_BOX_AND_CAMERA = `${MOVED_BOX}
[node name="Camera" type="Camera3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 9)
`;
  const isBlue = (r, g, b) => b > 150 && b > r + 40 && b > g + 20;
  const isOrange = (r, g, b) => r > 150 && g > 50 && g < 200 && b < 120;
  const isGreen = (r, g, b) => r < 80 && g > 200 && b < 80;

  const scene = join(import.meta.dirname, 'scenes', 'preview-lighting.tscn');
  const SKY = [200, 8];
  const GROUND = [200, 292];

  async function render(previews) {
    const out = join(await scratchDir(), 'shot.png');
    const { renderer } = await renderReference({
      scene,
      out,
      width: 400,
      height: 300,
      previews,
      camera: [0, 1.5, 4],
      lookAt: [0, 0.8, 0],
    });
    expect(existsSync(out)).toBe(true);
    expect(renderer.viewport.size).toEqual([400, 300]);
    expect(renderer.viewport.visible).toMatchObject({ objects: 2, drawCalls: 2 });
    expect(renderer.viewport.visible.primitives).toBeGreaterThan(0);
    if (previews) expect(renderer.viewport.shadow.drawCalls).toBeGreaterThan(0);
    else expect(renderer.viewport.shadow.drawCalls).toBe(0);
    const [sky, ground] = probePixels(await readFile(out), [SKY, GROUND]);
    return { sky: sky.rgb, ground: ground.rgb };
  }

  it('injects the preview environment, so a scene with no lighting renders a sky', async () => {
    const { sky } = await render(true);
    // Godot's preview sky above the horizon is blue-grey: blue dominates, and it is far brighter
    // than the flat default clear colour a runtime render leaves there.
    expect(sky[2]).toBeGreaterThan(sky[0]);
    expect(Math.max(...sky)).toBeGreaterThan(120);
  });

  it('draws the final size after a 3D window has rendered at two previous sizes', async () => {
    const out = join(await scratchDir(), 'resized.png');
    await renderReference({
      scene,
      out,
      mode: '3d',
      width: 400,
      height: 300,
      priorSizes: [
        { width: 550, height: 390 },
        { width: 240, height: 320 },
      ],
      camera: [0, 1.5, 4],
      lookAt: [0, 0.8, 0],
    });
    const frame = await readFile(out);
    const { width, height } = PNG.sync.read(frame);
    expect([width, height]).toEqual([400, 300]);
    const [sky, ground] = probePixels(frame, [SKY, GROUND]);
    expect(sky.rgb[2]).toBeGreaterThan(sky.rgb[0]);
    expect(ground.rgb).not.toEqual(sky.rgb);
  });

  /**
   * A paused 3D emitter spends a request only in `_update_internal`, which the enter-tree
   * notification calls once, so the request has to reach the node before it enters the tree
   * (`cpu_particles_3d.cpp:586`, `:1354`). Asked afterwards, the reference draws no particles.
   */
  it('draws a 3D emitter at the seconds `particles` names', async () => {
    const dir = await scratchDir();
    const emitterScene = join(import.meta.dirname, 'scenes', 'cpuparticles3d-unpreprocessed.tscn');
    const renderAt = async (particles) => {
      const out = join(dir, `emitter-${particles}.png`);
      await renderReference({ scene: emitterScene, out, width: 200, height: 150, particles });
      return readFile(out);
    };
    const unadvanced = await renderAt(0);
    const advanced = await renderAt(1.25);
    expect(advanced.equals(unadvanced)).toBe(false);
  });

  /**
   * `--emit-bounds` lets both renderers derive one camera, so it measures what the previewer
   * frames on: `frameSceneBounds.ts` unions meshes, and gizmos only when a scene has none. A
   * Light3D is a VisualInstance3D too, and a union of every visual moves the look-at towards it.
   */
  it('bounds the GEOMETRY, not every VisualInstance3D', async () => {
    const dir = await scratchDir();
    const out = join(dir, 'shot.png');
    const boundsOut = join(dir, 'shot.bounds.json');
    await renderReference({
      scene: join(REPO_ROOT, 'scenes/fixtures/unit-light-transport-direct.tscn'),
      out,
      boundsOut,
      width: 160,
      height: 120,
      previews: true,
    });
    const b = JSON.parse(await readFile(boundsOut, 'utf8'));
    // Geometry first, as in frameSceneBounds.ts. This fixture's sun sits 5 units above an 8x8
    // plane, so a union of every visual puts the centre at y=3 instead of y=0.
    expect(b.position[1]).toBeCloseTo(0, 3);
    expect(b.size[1]).toBeLessThan(0.5);
    expect(b.size[0]).toBeCloseTo(8, 3);
    expect(b.size[2]).toBeCloseTo(8, 3);
  });

  /**
   * The reference shows the authored pose: `_converge()` steps six process frames, through which a
   * live RigidBody3D falls, and the previewer never runs physics. The crate's 1x1 box is centred
   * at y=1, so its AABB floor sits at y=0.5, and a crate that fell reports a lower floor.
   */
  it('freezes physics so a RigidBody keeps its authored pose through settle', async () => {
    const dir = await scratchDir();
    const out = join(dir, 'shot.png');
    const boundsOut = join(dir, 'shot.bounds.json');
    await renderReference({
      scene: join(REPO_ROOT, 'scenes/fixtures/unit-rigidbody3d.tscn'),
      out,
      boundsOut,
      width: 160,
      height: 120,
      previews: true,
    });
    const b = JSON.parse(await readFile(boundsOut, 'utf8'));
    expect(b.position[1], `bounds ${JSON.stringify(b)}`).toBeCloseTo(0.5, 1);
    expect(b.size[1], `bounds ${JSON.stringify(b)}`).toBeCloseTo(1, 1);
  });

  /**
   * SoftBody3D has no freeze property, and its `get_aabb` reports the rest AABB while the cloth
   * falls, so the harness disables the node and this test measures the render. At rest the 2×2
   * plane fills the framed centre. Unfrozen, it falls out within a few settle frames and leaves the
   * dark preview-environment ground there.
   */
  it('freezes SoftBody3D so an unpinned cloth keeps its rest mesh through settle', async () => {
    const out = join(await scratchDir(), 'shot.png');
    await renderReference({
      scene: join(REPO_ROOT, 'scenes/fixtures/unit-softbody3d.tscn'),
      out,
      mode: '3d',
      frame: true,
    });
    const buffer = await readFile(out);
    const png = PNG.sync.read(buffer);
    const [centre] = probePixels(buffer, [[Math.floor(png.width / 2), Math.floor(png.height / 2)]], {
      patch: 15,
    });
    expect(Math.min(...centre.rgb)).toBeGreaterThan(150);
  });

  it.each([
    ['at its authored place', [], 9.5],
    [
      'where a host write puts it after a settle and the end of another cloth',
      [
        { settle: true },
        { path: 'Between', method: 'queue_free', args: [] },
        { path: 'Cloth', property: 'position', text: 'Vector3(20, 0, 0)' },
      ],
      19.5,
    ],
  ])('draws a SoftBody3D and the mesh below it %s', async (_, hostCalls, left) => {
    const scene = await writeScene(`[gd_scene format=3]

[sub_resource type="BoxMesh" id="Box"]

[sub_resource type="StandardMaterial3D" id="Orange"]
shading_mode = 0
albedo_color = Color(1, 0.4, 0, 1)

[sub_resource type="StandardMaterial3D" id="Green"]
shading_mode = 0
albedo_color = Color(0, 1, 0, 1)

[node name="Root" type="Node3D"]

[node name="Between" type="SoftBody3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 11, 0, 0)
mesh = SubResource("Box")

[node name="Cloth" type="SoftBody3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 10, 0, 0)
mesh = SubResource("Box")
surface_material_override/0 = SubResource("Orange")

[node name="Child" type="MeshInstance3D" parent="Cloth"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0)
mesh = SubResource("Box")
surface_material_override/0 = SubResource("Green")
`);
    const { framed, delta } = await renderFramedPair(scene, {
      hostCalls,
      bounds: { position: [left, -0.5, -0.5], size: [3, 1, 1] },
    });
    await expectContent(framed, isOrange);
    await expectContent(framed, isGreen);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it.each([
    ['its authored place after a settle', 2, { hostCalls: [{ settle: true }] }],
    ['its authored place in a running game', 2, { previews: false }],
    [
      'its authored place in a running game after a settle',
      2,
      { previews: false, hostCalls: [{ settle: true }] },
    ],
    [
      'the origin, where a running game puts a new mesh after a settle',
      0,
      {
        previews: false,
        hostCalls: [
          { settle: true },
          { path: 'SoftBody3D', property: 'mesh', text: 'Object(PlaneMesh,"size":Vector2(8, 8))' },
        ],
      },
    ],
  ])('reports the bounds of a SoftBody3D at %s', async (_, height, options) => {
    const dir = await scratchDir();
    const boundsOut = join(dir, 'shot.bounds.json');
    await renderReference({
      scene: join(REPO_ROOT, 'scenes/fixtures/unit-softbody3d.tscn'),
      out: join(dir, 'shot.png'),
      boundsOut,
      width: 160,
      height: 120,
      ...options,
    });
    const bounds = JSON.parse(await readFile(boundsOut, 'utf8'));
    expect(bounds.position[1]).toBeCloseTo(height, 3);
  });

  /** A box face of a KEEP_ACTIVE SoftBody3D keeps one flat shade: the reason is in `_freeze_game_logic`. */
  it('keeps a KEEP_ACTIVE SoftBody3D on its authored flat normals, as the editor draws it', async () => {
    const out = join(await scratchDir(), 'shot.png');
    await renderReference({
      scene: join(REPO_ROOT, 'scenes/fixtures/unit-soft-body-3d.tscn'),
      out,
      mode: '3d',
    });
    const [upperLeft, lowerRight] = probePixels(
      await readFile(out),
      [
        [395, 200],
        [450, 300],
      ],
      { patch: 5 }
    );
    // Within 2/255: a flat face still drifts by a step across its width. Smoothing moved it by 22.
    for (const channel of [0, 1, 2]) {
      expect(Math.abs(lowerRight.rgb[channel] - upperLeft.rgb[channel])).toBeLessThanOrEqual(2);
    }
  });

  /**
   * `--frame` places its camera from the bounds `--emit-bounds` reports. A CSG shape sets
   * `node_aabb` only in a deferred `update_shape()` (`modules/csg/csg_shape.cpp:221-226`, `:507`),
   * so a camera placed right after `add_child()` sees an empty box for every CSG node and frames
   * the union of their origins.
   */
  it('places --frame’s camera from the same bounds --emit-bounds reports, for CSG', async () => {
    const { delta } = await renderFramedPair(join(REPO_ROOT, 'scenes/fixtures/unit-csg-transparency.tscn'));
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it.each([
    ['a Camera3D in the scene', MOVED_BOX_AND_CAMERA, {}],
    ['--scene-camera and no Camera3D in the scene', MOVED_BOX, { sceneCamera: true }],
    ['--no-previews', MOVED_BOX, { previews: false }],
  ])('frames a RemoteTransform3D target where the relay puts it, with %s', async (_, text, options) => {
    const { framed, delta } = await renderFramedPair(await writeScene(text), options);
    await expectContent(framed, isGreen);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('frames the target of two sibling relays where the first one leaves it', async () => {
    const { delta, settledBounds } = await renderFramedPair(await writeScene(SIBLING_RELAYS));
    expect(settledBounds.position[0]).toBeCloseTo(0.5, 5);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('frames the target of two sibling relays where the relay of the first host write leaves it', async () => {
    const { delta, settledBounds } = await renderFramedPair(await writeScene(SIBLING_RELAYS), {
      hostCalls: [
        { settle: true },
        { path: 'RelayB', property: 'position', text: 'Vector3(5, 0, 0)' },
        { path: 'RelayA', property: 'position', text: 'Vector3(3, 0, 0)' },
      ],
    });
    expect(settledBounds.position[0]).toBeCloseTo(4.5, 5);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('frames a relay chain after transform notifications', async () => {
    const scene = await writeFixtureVariant('unit-remote-transform-3d-chain-order.tscn', (source) =>
      source.replace(
        'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, -1)',
        'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 12, 0, -1)'
      )
    );
    const { framed, delta } = await renderFramedPair(scene);
    await expectContent(framed, isBlue);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it.each([
    // Only the last relay stands off the origin, so the first frame draws the box where it was.
    ['four', [1, 2, 4, 3], (hop) => (hop === 4 ? 12 : 0)],
    ['twelve', [5, 10, 2, 7, 12, 4, 9, 1, 6, 11, 3, 8], (hop) => hop],
    // One hop moves in each flush, so the box stands still for nine frames before it moves.
    [
      'thirty',
      [
        9, 19, 23, 6, 17, 22, 16, 1, 7, 2, 3, 20, 10, 8, 21, 12, 14, 24, 28, 30, 11, 25, 27, 13, 18, 4, 15,
        29, 5, 26,
      ],
      (hop) => (hop === 30 ? 12 : 0),
    ],
  ])('frames the target of %s chained relays, listed out of order', async (_, hops, placeOf) => {
    const relays = hops.map(
      (hop) => `[node name="Hop${hop}" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${placeOf(hop)}, 0, 0)
remote_path = NodePath("../Hop${hop - 1}")`
    );
    const scene = sceneOf({
      resources: '[sub_resource type="BoxMesh" id="Box"]',
      nodes: `[node name="Still" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")

[node name="Hop0" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")

${relays.join('\n\n')}`,
    });
    const { delta, settledBounds } = await renderFramedPair(await writeScene(scene));
    expect(settledBounds.size[0]).toBeCloseTo(13, 5);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('frames the node that a ModifierBoneTarget3D carries to a written bone', async () => {
    const scene = sceneOf({
      resources: '[sub_resource type="BoxMesh" id="Box"]',
      nodes: `[node name="Still" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")

[node name="Skeleton" type="Skeleton3D" parent="."]
bones/0/name = "Tip"
bones/0/parent = -1
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
bones/0/enabled = true

[node name="Target" type="ModifierBoneTarget3D" parent="Skeleton"]
bone_name = "Tip"
bone = 0

[node name="Carried" type="MeshInstance3D" parent="Skeleton/Target"]
mesh = SubResource("Box")`,
    });
    const { delta, settledBounds } = await renderFramedPair(await writeScene(scene), {
      hostCalls: [{ path: 'Skeleton', property: 'bones/0/position', text: 'Vector3(12, 0, 0)' }],
    });
    expect(settledBounds.size[0]).toBeCloseTo(13, 5);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('frames a GLB instance target after transform notifications', async () => {
    const scene = join(REPO_ROOT, 'scenes/fixtures/unit-glb-relay-target.tscn');
    const { framed, delta } = await renderFramedPair(scene);
    await expectContent(framed, (r, g, b) => r > 220 && g > 220 && b > 220);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it.each([
    ['an overriding BoneAttachment3D', true, 'Skeleton3D/Driver', 'position', 'Vector3(4, -0.1, 0)'],
    ['a write to the Skeleton3D', false, 'Skeleton3D', 'bones/0/position', 'Vector3(4, 0.5, 0)'],
  ])('frames the node on a bone that %s moves', async (_, overridePose, path, property, text) => {
    const scene = await writeFixtureVariant(
      'unit-bone-attachment-3d-override-pose.tscn',
      (source) => `${source.replace('override_pose = true', `override_pose = ${overridePose}`)}
[node name="Follower" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 2

[node name="Box" type="MeshInstance3D" parent="Skeleton3D/Follower"]
transform = Transform3D(10, 0, 0, 0, 10, 0, 0, 0, 10, 0, -3, 0)
mesh = SubResource("BoxMesh_green")
`
    );
    const { framed, delta } = await renderFramedPair(scene, {
      hostCalls: [{ path, property, text }],
    });
    await expectContent(framed, isGreen);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('keeps the camera on a local relay', async () => {
    const scene = join(REPO_ROOT, 'scenes/fixtures/unit-remote-transform-3d-local.tscn');
    const { framed, delta } = await renderFramedPair(scene);
    await expectContent(framed, isBlue);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it.each([
    ['before its text shapes', []],
    ['after its text shapes', [{ settle: true }]],
  ])('frames a Label3D as a point %s', async (_, hostCalls) => {
    const scene = join(REPO_ROOT, 'scenes/fixtures/unit-torus-mesh.tscn');
    const { framed, delta, settledBounds } = await renderFramedPair(scene, {
      hostCalls,
      bounds: { position: [-1.5, -2, -1.5], size: [3, 4, 3] },
    });
    expect(settledBounds).toEqual({ position: [-1.5, -2, -1.5], size: [3, 4, 3] });
    await expectContent(framed, isOrange);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('frames a Label3D as a point beside a relay', async () => {
    const scene = await writeFixtureVariant(
      'unit-torus-mesh.tscn',
      (source) =>
        `${source}
[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 0, 0)
remote_path = NodePath("../Torus")
`
    );
    const { framed, delta } = await renderFramedPair(scene, {
      bounds: { position: [0, -2, -1.5], size: [5.5, 4, 3] },
    });
    await expectContent(framed, isOrange);
    expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
  });

  it('terminates a framed relay cycle', async () => {
    const dir = await scratchDir();
    const scene = await writeCycleWithoutGround();
    const framedOut = join(dir, 'framed.png');
    const framedBoundsOut = join(dir, 'framed.bounds.json');
    const plainOut = join(dir, 'plain.png');
    const plainBoundsOut = join(dir, 'plain.bounds.json');
    const framed = await renderReference({
      scene,
      out: framedOut,
      boundsOut: framedBoundsOut,
      width: 160,
      height: 120,
      frame: true,
    });
    await renderReference({ scene, out: plainOut, boundsOut: plainBoundsOut, width: 160, height: 120 });
    // The cycle reaches the render backstop at the harness capture frame.
    expect(framed.warnings).toEqual([
      'godot-ref: the picture did not settle, so it is captured as it stands',
    ]);
    const framedBounds = JSON.parse(await readFile(framedBoundsOut, 'utf8'));
    const plainBounds = JSON.parse(await readFile(plainBoundsOut, 'utf8'));
    expect(framedBounds).toEqual(plainBounds);
  });

  // Neither box has a span here, and a camera at a distance of 0 would sit inside the point.
  it.each([
    // The particles are saturated yellow; the sky and ground are near grey.
    [
      'a CPUParticles3D',
      'unit-cpuparticles3d-row.tscn',
      (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) > 100,
    ],
    // The text is white; the brightest sky is about 205.
    [
      'a Label3D',
      'label3d-glyph-mipmaps/unit-label3d-glyph-mipmaps.tscn',
      (r, g, b) => Math.min(r, g, b) > 245,
    ],
  ])(
    'frames %s, whose bounds are a point at the origin, at the editor camera distance',
    async (_, fixture, isContent) => {
      const { framed, delta } = await renderFramedPair(join(REPO_ROOT, 'scenes/fixtures', fixture), {
        bounds: { position: [0, 0, 0], size: [0, 0, 0] },
      });
      // Two empty skies would also be equal, so the frame must hold the content itself.
      await expectContent(framed, isContent);
      expect(delta).toBeLessThanOrEqual(ROUNDING_FLOOR);
    }
  );

  /**
   * The 2D path end to end: a Node2D scene comes back as the project-viewport rectangle that the
   * previewer's 2D stage draws, with no 3D camera. The 3D path would return it at the wrong size,
   * over a sky.
   */
  it('renders a 2D scene as the project viewport, cleared to the clear colour', async () => {
    const out = join(await scratchDir(), 'canvas.png');
    const { mode, renderer } = await renderReference({
      scene: join(REPO_ROOT, 'scenes/fixtures/unit-line2d.tscn'),
      out,
    });
    expect(mode).toBe('2d');
    expect(renderer.viewport.canvas.drawCalls).toBeGreaterThan(0);
    expect(renderer.viewport.visible.objects).toBe(0);
    expect(renderer.viewport.shadow.drawCalls).toBe(0);
    const buffer = await readFile(out);
    const png = PNG.sync.read(buffer);
    expect([png.width, png.height]).toEqual([CANVAS_2D_CAPTURE.width, CANVAS_2D_CAPTURE.height]);

    // Bottom-right corner: empty canvas, so the clear colour. Vulkan lands sRGB 0.3 on byte 76,
    // where 0.3 x 255 is 76.5 and opengl3 gives 77.
    const [corner] = probePixels(buffer, [[png.width - 8, png.height - 8]], { patch: 5 });
    expect(corner.rgb).toEqual([76, 76, 76]);
    // The fixture's white line runs through the upper left, far brighter than the background.
    const [line] = probePixels(buffer, [[150, 150]], { patch: 21 });
    expect(Math.min(...line.rgb)).toBeGreaterThan(150);
  });

  it('lets a host edit run after the inherited instance slot has been allocated', async () => {
    const out = join(await scratchDir(), 'tiles.png');
    const change = (path) => ({ path, property: 'use_parent_material', text: 'false' });
    const reset = (path) => ({ path, property: 'instance_shader_parameters/phase', text: 'null' });
    await renderReference({
      scene: join(import.meta.dirname, 'scenes', 'settled-instance.tscn'),
      out,
      mode: '2d',
      hostCalls: [
        change('Immediate'),
        { settle: true },
        change('Settled'),
        { settle: true },
        reset('Immediate/Tile'),
        reset('Settled/Tile'),
      ],
    });
    // A child retains its slot when its parent's material changes (renderer_canvas_cull.cpp:2526-2546).
    const [early, late] = probePixels(await readFile(out), [
      [50, 50],
      [150, 50],
    ]);
    expect(early.rgb).toEqual([0, 0, 255]);
    expect(late.rgb).toEqual([0, 255, 0]);
  });

  /**
   * The scene draws a four-deep chain of half-pixel Control offsets directly and inside its own
   * SubViewport, with `gui/common/snap_controls_to_pixels` off. Only the root window's own scene
   * is unsnapped, and the nested chain is the control. The offsets add to 2 px on whole pixels,
   * so no fill rule enters, and `patch: 1` keeps a median from straddling the 2 px measured.
   */
  const snapScene = join(REPO_ROOT, 'scenes/fixtures/subviewport-snap-off/unit-subviewport-snap-off.tscn');
  const UNSNAPPED_ONLY = [102, 62];
  const SNAPPED_ONLY = [142, 102];
  const NESTED_ARM = [504, 364];
  const GREEN = [0, 255, 0];
  const BACKDROP = [0, 0, 102];

  it('sees the root window’s opt-out, which the SubViewport capture cannot', async () => {
    const out = join(await scratchDir(), 'root-window.png');
    const { mode } = await renderReference({ scene: snapScene, out, mode: '2d-root' });
    expect(mode).toBe('2d');
    const buffer = await readFile(out);
    const png = PNG.sync.read(buffer);
    expect([png.width, png.height]).toEqual([CANVAS_2D_CAPTURE.width, CANVAS_2D_CAPTURE.height]);

    const [unsnapped, snapped, nested] = probePixels(buffer, [UNSNAPPED_ONLY, SNAPPED_ONLY, NESTED_ARM], {
      patch: 1,
    });
    expect(unsnapped.rgb).toEqual(GREEN);
    expect(snapped.rgb).toEqual(BACKDROP);
    // The nested arm is inside a SubViewport in BOTH modes, so it must not move.
    expect(nested.rgb).toEqual(GREEN);
  });

  it('refuses the SubViewport capture for that project instead of answering with the default', async () => {
    const out = join(await scratchDir(), 'nested.png');
    await expect(renderReference({ scene: snapScene, out, mode: '2d' })).rejects.toThrow(
      /gui\/common\/snap_controls_to_pixels/
    );
    await expect(renderReference({ scene: snapScene, out, mode: '2d' })).rejects.toThrow(/--mode 2d-root/);
  });

  /**
   * The harness clears to the sRGB gray 0.3, whose byte is 76. An HDR root stores it linear (18),
   * and the screen blit converts it back (`renderer_compositor_rd.cpp:98`).
   */
  describe('the capture of a root viewport with rendering/viewport/hdr_2d', () => {
    // The whole path, so `engineTestInputs.mjs` finds the scene in its own folder.
    const hdrScene = join(REPO_ROOT, 'scenes/fixtures/hdr-2d/unit-hdr-2d.tscn');
    const hdrFixture = dirname(hdrScene);
    const CLEAR_PIXEL = [20, 20];
    const GRAY_AT_MODULATE_1_5_PIXEL = [500, 300];

    /** The fixture's scene in a project of its own with `hdr_2d` set to `isHdr`. */
    async function renderWithHdr(isHdr) {
      const dir = await scratchDir();
      const project = (await readFile(join(hdrFixture, 'project.godot'), 'utf8')).replace(
        'viewport/hdr_2d=true',
        `viewport/hdr_2d=${isHdr}`
      );
      await writeFile(join(dir, 'project.godot'), project);
      await copyFile(hdrScene, join(dir, 'unit-hdr-2d.tscn'));
      const out = join(dir, 'shot.png');
      await renderReference({ scene: join(dir, 'unit-hdr-2d.tscn'), out, mode: '2d-root' });
      return probePixels(await readFile(out), [CLEAR_PIXEL, GRAY_AT_MODULATE_1_5_PIXEL]);
    }

    it('is converted from linear to sRGB, as the screen shows it', async () => {
      const [clear, gray] = await renderWithHdr(true);
      // Godot's Image::linear_to_srgb table reads 75 for the stored 18 (`image.cpp:4194`), which
      // rounds before it converts. The float conversion reads 76, so the floor excludes the table.
      expect(clear.rgb[0]).toBeGreaterThanOrEqual(76);
      expect(clear.rgb[0]).toBeLessThanOrEqual(77);
      expect(gray.rgb[0]).toBeGreaterThanOrEqual(192);
      expect(gray.rgb[0]).toBeLessThanOrEqual(194);
    });

    it('is left as it is when the root is not HDR', async () => {
      const [clear, gray] = await renderWithHdr(false);
      expect(clear.rgb[0]).toBeGreaterThanOrEqual(76);
      expect(clear.rgb[0]).toBeLessThanOrEqual(77);
      // 0.5 times 1.5 multiplied as sRGB numbers, 191.
      expect(gray.rgb[0]).toBeGreaterThanOrEqual(190);
      expect(gray.rgb[0]).toBeLessThanOrEqual(192);
    });
  });

  /** A calibration scene from `scenes/`, rendered at 160x120, as PNG bytes. */
  async function renderCalibrationScene(file, options) {
    const out = join(await scratchDir(), 'calibration.png');
    await renderReference({
      scene: join(import.meta.dirname, 'scenes', file),
      out,
      width: 160,
      height: 120,
      ...options,
    });
    return readFile(out);
  }

  const channelsOf = async (file, options) => PNG.sync.read(await renderCalibrationScene(file, options)).data;

  /**
   * Volumetric fog with temporal reprojection mixes 0.9 of a history that starts black
   * (`volumetric_fog_process.glsl:683`, `fog.cpp:482`), so six frames leave it dark by 0.9^6.
   * A converged capture shows the fog a running game shows, which reprojection off draws at once.
   */
  it('captures volumetric fog once its temporal history has converged', async () => {
    const options = { previews: false, camera: [0, 2.5, 6], lookAt: [0, 1.5, 0] };
    const blended = await channelsOf('volumetric-fog-history-on.tscn', options);
    const direct = await channelsOf('volumetric-fog-history-off.tscn', options);

    const largestGap = blended.reduce((gap, value, i) => Math.max(gap, Math.abs(value - direct[i])), 0);
    expect(largestGap).toBeLessThanOrEqual(1);
  });

  /**
   * While a material's pipeline compiles, Godot draws the ubershader (`render_forward_clustered.cpp:509-514`),
   * which culls by `gl_FrontFacing`, true for a point (`scene_forward_clustered.glsl:3010-3016`). A
   * cull-front point is missing from a capture that does not wait for the pipeline to land.
   */
  it('captures a cull-front point once its pipeline has landed', async () => {
    const options = { previews: true, camera: [0, 0, 3], lookAt: [0, 0, 0] };
    const front = await channelsOf('point-cull-front.tscn', options);
    const back = await channelsOf('point-cull-back.tscn', options);

    const centre = (120 / 2) * 160 * 4 + (160 / 2) * 4;
    expect(front[centre + 1]).toBeGreaterThan(200);
    expect(front.every((value, i) => Math.abs(value - back[i]) <= 1)).toBe(true);
  });

  /**
   * An UPDATE_ONCE ReflectionProbe captures over several frames, and the scene renders one such
   * probe at a time (`renderer_scene_cull.cpp:3739-3751`), so six frames leave a probe empty. A
   * capture that waits them out shows what UPDATE_ALWAYS shows at once. The two filter the
   * roughness layers differently (`renderer_rd/storage_rd/light_storage.cpp:1655,1661`), so a few
   * texels differ.
   */
  it('captures every ReflectionProbe that updates once before it saves the frame', async () => {
    const options = { camera: [0, 2.5, 6], lookAt: [0, 0.5, 0] };
    const once = await channelsOf('reflection-probe-capture-once.tscn', options);
    const always = await channelsOf('reflection-probe-capture-always.tscn', options);

    const colourChannels = (once.length / 4) * 3;
    const farOff = once.filter((value, i) => i % 4 !== 3 && Math.abs(value - always[i]) > 4).length;
    expect(farOff / colourChannels).toBeLessThan(0.01);
  });

  /**
   * The editor keeps the edited scene under its 2D viewport (`editor_node.cpp:8648-8652`), so the
   * 3D editor viewport draws no CanvasItem, in a CanvasLayer or not. A running game draws both.
   */
  it('draws no 2D over a 3D scene under the previews', async () => {
    const covers = async (previews) => {
      const png = await renderCalibrationScene('2d-over-3d.tscn', { previews });
      return probePixels(png, [
        [40, 60],
        [120, 60],
      ]).map((pixel) => pixel.rgb);
    };
    const MAGENTA = [255, 0, 255];

    for (const rgb of await covers(true)) expect(rgb).not.toEqual(MAGENTA);
    expect(await covers(false)).toEqual([MAGENTA, MAGENTA]);
  });

  it('lights the scene only because of the previews — --no-previews is runtime semantics', async () => {
    const [lit, unlit] = [await render(true), await render(false)];
    // The same geometry and camera. With the previews the ground is lit. Without them it is the
    // unlit silhouette that `godot --path` (the running game) shows.
    expect(Math.max(...lit.ground)).toBeGreaterThan(3 * Math.max(...unlit.ground));
    expect(Math.max(...unlit.ground)).toBeLessThan(80);
  });

  /** The sub-resources of a text scene come first, then its root node and the children. */
  const sceneOf = ({ header = '', resources = '', root = 'Node3D', nodes = '' }) =>
    `[gd_scene format=3]\n${header}\n${resources}\n[node name="Root" type="${root}"]\n${nodes}\n`;

  /** Renders `main.tscn` of a project that holds `files`, and reads pixels of the image. */
  async function renderProject(files, { mode = 'in-game', ...options } = {}) {
    const dir = await scratchDir();
    for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
    const out = join(dir, 'shot.png');
    const { mode: reported, renderer } = await renderReference({
      scene: join(dir, 'main.tscn'),
      out,
      mode,
      ...options,
    });
    const buffer = await readFile(out);
    const png = PNG.sync.read(buffer);
    const sample = (points) => probePixels(buffer, points);
    const at = (point) => sample([point])[0].rgb;
    return { png, at, sample, reported, renderer };
  }

  it('limits the software worker count only when the captured scene reaches a sub-emitter', async () => {
    const root = 'Node2D';
    const burst = sceneOf({
      root,
      nodes: `[node name="Trail" type="GPUParticles2D" parent="."]
sub_emitter = NodePath("../Burst")

[node name="Burst" type="GPUParticles2D" parent="."]`,
    });
    const instance = sceneOf({
      root,
      header: '[ext_resource type="PackedScene" path="res://burst.tscn" id="1"]',
      nodes: '[node name="Effects" parent="." instance=ExtResource("1")]',
    });
    const capture = (main) =>
      renderProject({ 'project.godot': '', 'main.tscn': main, 'burst.tscn': burst }, { mode: 'auto' });
    const previous = process.env.LP_NUM_THREADS;
    try {
      process.env.LP_NUM_THREADS = '2';
      expect((await capture(sceneOf({ root }))).renderer.lpNumThreads).toBe('2');
      expect((await capture(instance)).renderer.lpNumThreads).toBe('1');
    } finally {
      if (previous === undefined) delete process.env.LP_NUM_THREADS;
      else process.env.LP_NUM_THREADS = previous;
    }
  });

  it('gives the first slot of every sub-emitter its only emission across several workgroups', async () => {
    const centres = Array.from({ length: 32 }, (_, i) => [16 + (i % 8) * 16, 16 + Math.floor(i / 8) * 16]);
    // The custom payload distinguishes a claimed emission from a particle the child emits on its own.
    const scene = sceneOf({
      root: 'Node2D',
      resources: `[sub_resource type="Shader" id="Send"]
code = "shader_type particles;
void process() {
  emit_subparticle(TRANSFORM, VELOCITY, COLOR, vec4(1.0), FLAG_EMIT_CUSTOM);
}"

[sub_resource type="ShaderMaterial" id="Source"]
shader = SubResource("Send")

[sub_resource type="Shader" id="Receive"]
code = "shader_type particles;
void process() {
  TRANSFORM[0].x = 8.0;
  TRANSFORM[1].y = 8.0;
  TRANSFORM[3].xy = vec2(0.0);
  COLOR = INDEX == 0u && CUSTOM.x == 1.0 ? vec4(0.0, 1.0, 0.0, 1.0) : vec4(1.0, 0.0, 0.0, 1.0);
}"

[sub_resource type="ShaderMaterial" id="Destination"]
shader = SubResource("Receive")
`,
      nodes: centres
        .map(
          ([x, y], i) => `[node name="Parent${i}" type="GPUParticles2D" parent="."]
amount = 1
preprocess = 0.1
sub_emitter = NodePath("../Child${i}")
process_material = SubResource("Source")

[node name="Child${i}" type="GPUParticles2D" parent="."]
position = Vector2(${x}, ${y})
local_coords = true
amount = 256
preprocess = 0.1
process_material = SubResource("Destination")
`
        )
        .join('\n'),
    });
    const { sample } = await renderProject({ 'project.godot': '', 'main.tscn': scene }, { mode: 'auto' });
    for (const { x, y, rgb } of sample(centres)) expect(rgb, `sub-emitter at ${x},${y}`).toEqual(GREEN);
  });

  it('keeps a real display without opening an audio device for a capture', async () => {
    const probe = `extends Node

func _ready() -> void:
    print("AUDIO ", AudioServer.get_driver_name())
    print("DISPLAY ", DisplayServer.get_name())
    get_tree().quit()
`;
    const { status, stdout, stderr } = await runGodotScriptToExit(probe, {}, { arguments: renderArgv(null) });
    const log = `${stdout}\n${stderr}`;
    expect(status, log).toBe(0);
    expect(log).not.toContain('ERROR:');
    expect(printedField(stdout, 'AUDIO ')).toBe('Dummy');
    expect(printedField(stdout, 'DISPLAY ')).not.toBe('headless');
  });

  async function runCaptureScript(scene, probe, mode, options = {}) {
    const gpuTimeFrames = mode === 'in-game' ? 0 : 16;
    const capture = bootstrapScript({
      scenePath: 'res://clock.tscn',
      previews: true,
      mode,
      out: 'res://opening.png',
      modeOut: 'res://mode.txt',
      fov: EDITOR_FOV,
      canvas2DSize: { width: 64, height: 64 },
      ...options,
      gpuTimeFrames,
      gpuTimeOut: 'res://gpu.json',
    });
    const { status, stdout, stderr } = await runGodotScriptToExit(
      probe,
      { 'capture.gd': capture, 'clock.tscn': scene },
      { arguments: renderArgv(null, { ...options, gpuTimeFrames }) }
    );
    // xvfb-run can redirect Godot's errors to standard output.
    const log = `${stdout}\n${stderr}`;
    expect(status, log).toBe(0);
    expect(log).not.toContain('ERROR:');
    return stdout;
  }

  describe('when --frame places its camera', () => {
    it.each([
      ['--scene-camera', { sceneCamera: true }, '(0.0, 0.0, 9.0)'],
      ['--camera', { camera: [0, 0, 7], lookAt: [0, 0, 0] }, '(0.0, 0.0, 7.0)'],
    ])('leaves the camera of %s in its place beside a relay', async (_, options, place) => {
      const probe = `extends Node

func _ready() -> void:
    add_child(preload("res://capture.gd").new())
    await RenderingServer.frame_post_draw
    print("AT ", get_viewport().get_camera_3d().global_position)
`;
      const output = await runCaptureScript(MOVED_BOX_AND_CAMERA, probe, '3d', { frame: true, ...options });
      expect(printedField(output, 'AT ')).toBe(place);
    });

    it('keeps the camera beside a relay that moves nothing, with a Sprite3D in view', async () => {
      const scene = sceneOf({
        resources: '[sub_resource type="GradientTexture2D" id="Texture"]\nwidth = 512',
        nodes: `[node name="Sprite" type="Sprite3D" parent="."]
texture = SubResource("Texture")

[node name="Relay" type="RemoteTransform3D" parent="."]`,
      });
      const probe = `extends Node

func _ready() -> void:
    add_child(preload("res://capture.gd").new())
    var camera := get_viewport().get_camera_3d()
    var placed := camera.global_transform
    await RenderingServer.frame_post_draw
    print("KEPT ", camera.global_transform == placed)
`;
      const output = await runCaptureScript(scene, probe, '3d', { frame: true });
      expect(printedField(output, 'KEPT ')).toBe('true');
    });

    it('holds the fit of the first frame on a relay cycle, which never settles', async () => {
      const probe = `extends Node

func _ready() -> void:
    add_child(preload("res://capture.gd").new())
    await RenderingServer.frame_post_draw
    var camera := get_viewport().get_camera_3d()
    var fitted := camera.global_transform
    for _frame in ${CONVERGENCE_FRAMES}:
        await RenderingServer.frame_post_draw
    print("KEPT ", camera.global_transform == fitted)
`;
      const cycle = await writeCycleWithoutGround();
      const output = await runCaptureScript(await readFile(cycle, 'utf8'), probe, '3d', { frame: true });
      expect(printedField(output, 'KEPT ')).toBe('true');
    });

    it('draws the first frame with the camera on the node a relay moves', async () => {
      const probe = `extends Node

func _ready() -> void:
    add_child(preload("res://capture.gd").new())
    await RenderingServer.frame_post_draw
    get_viewport().get_texture().get_image().save_png("res://first.png")
    print("FIRST ", Marshalls.raw_to_base64(FileAccess.get_file_as_bytes("res://first.png")))
`;
      const output = await runCaptureScript(MOVED_BOX, probe, '3d', { frame: true });
      const first = join(await scratchDir(), 'first.png');
      await writeFile(first, Buffer.from(printedField(output, 'FIRST '), 'base64'));
      await expectContent(first, isGreen);
    });
  });

  describe('shader TIME', () => {
    const clockScene = (unitsPerSecond, { resources = '', nodes = '' } = {}) =>
      sceneOf({
        root: 'ColorRect',
        resources: `[sub_resource type="Shader" id="Clock"]
code = "shader_type canvas_item;
void fragment() {
  COLOR = vec4(TIME * ${unitsPerSecond}.0 / 255.0, TIME == 0.0 ? 1.0 : 0.0, 0.0, 1.0);
}"

[sub_resource type="ShaderMaterial" id="ReadTime"]
shader = SubResource("Clock")
${resources}
`,
        nodes: `material = SubResource("ReadTime")
offset_right = 100.0
offset_bottom = 100.0
${nodes}
`,
      });

    it.each([
      { mode: 'auto', previews: true },
      { mode: 'auto', previews: false },
      { mode: '2d-root', previews: true },
      { mode: 'in-game', previews: true },
    ])(
      'reads shader TIME as exactly zero in $mode mode with previews $previews',
      async ({ mode, previews }) => {
        const { at, reported } = await renderProject(
          {
            'project.godot': `[rendering]
limits/time/time_rollover_secs=120
limits/time/time_rollover_secs.debug.release=60
`,
            'main.tscn': clockScene(10000),
          },
          { mode, previews }
        );
        expect(reported).toBe(mode === 'in-game' ? 'in-game' : '2d');
        expect(at([50, 50])).toEqual(GREEN);
      }
    );

    it.each([
      { mode: '2d', shaderTime: 0.014, units: 1000, expected: [14, 0, 0] },
      { mode: '2d-root', shaderTime: 3.2, units: 50, expected: [160, 0, 0] },
      { mode: 'in-game', shaderTime: 2, units: 100, expected: [200, 0, 0] },
      { mode: '2d', shaderTime: 0, units: 10000, expected: GREEN },
      { mode: '2d', shaderTime: 121.25, units: 100, expected: [125, 0, 0] },
      { mode: '2d', shaderTime: 1e16, units: 1, expected: [40, 0, 0] },
      { mode: '2d', shaderTime: 10000000000000042, units: 1, expected: [82, 0, 0] },
      { mode: '2d', shaderTime: 10000000000000044, units: 1, expected: [84, 0, 0] },
    ])(
      'holds TIME at $shaderTime s across a settle in $mode',
      async ({ mode, shaderTime, units, expected }) => {
        const { at } = await renderProject(
          {
            'project.godot': '[rendering]\nlimits/time/time_rollover_secs=120\n',
            'main.tscn': clockScene(units),
          },
          { mode, shaderTime, hostCalls: [{ settle: true }] }
        );
        expect(at([50, 50])).toEqual(expected);
      }
    );

    it.each(['2d', '2d-root', 'in-game'])(
      'steps TIME before a one-shot SubViewport draws in %s',
      async (mode) => {
        const main = sceneOf({
          root: 'Node2D',
          header: '[ext_resource type="PackedScene" path="res://clock.tscn" id="1"]',
          resources: `[sub_resource type="ViewportTexture" id="View"]
viewport_path = NodePath("Once")`,
          nodes: `[node name="Once" type="SubViewport" parent="."]
size = Vector2i(100, 100)
render_target_update_mode = 1

[node name="Clock" parent="Once" instance=ExtResource("1")]

[node name="Read" type="Sprite2D" parent="."]
position = Vector2(50, 50)
texture = SubResource("View")`,
        });
        const { at } = await renderProject(
          { 'main.tscn': main, 'clock.tscn': clockScene(100) },
          { mode, shaderTime: 2 }
        );
        expect(at([50, 50])).toEqual([200, 0, 0]);
      }
    );

    it.each([
      ['pose of a relay cycle', 'unit-remote-transform-3d-cycle.tscn'],
      ['jitter of volumetric fog', 'unit-volumetric-fog-reprojection-amount.tscn'],
    ])('keeps the %s when pinning shader time', async (_effect, file) => {
      const scene = join(REPO_ROOT, 'scenes/fixtures', file);
      const dir = await scratchDir();
      const ordinary = join(dir, 'ordinary.png');
      const timed = join(dir, 'timed.png');
      const view = { scene, width: 160, height: 120 };
      await renderReference({ ...view, out: ordinary });
      await renderReference({ ...view, out: timed, shaderTime: 2 });
      expect(await worstChannelDelta(ordinary, timed)).toBe(0);
    });

    it('keeps a preprocessed emitter still when pinning shader time', async () => {
      const scene = join(REPO_ROOT, 'scenes/fixtures/unit-cpuparticles2d.tscn');
      const dir = await scratchDir();
      const opening = join(dir, 'opening.png');
      const timed = join(dir, 'timed.png');
      await renderReference({ scene, out: opening, shaderTime: 0 });
      await renderReference({ scene, out: timed, shaderTime: 2 });
      expect(await worstChannelDelta(opening, timed)).toBe(0);
    });

    it('holds TIME from a one-shot 3D draw through a settle and resize', async () => {
      const scene = sceneOf({
        resources: `[sub_resource type="Shader" id="Clock"]
code = "shader_type spatial;
render_mode unshaded, cull_disabled;
void vertex() { POSITION = vec4(VERTEX.xy, 1.0, 1.0); }
void fragment() { ALBEDO = TIME == 3.2 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0); }"

[sub_resource type="ShaderMaterial" id="ReadTime"]
shader = SubResource("Clock")

[sub_resource type="ViewportTexture" id="FirstDraw"]
viewport_path = NodePath("Once")

[sub_resource type="Shader" id="Compare"]
code = "shader_type spatial;
render_mode unshaded, cull_disabled;
uniform sampler2D first_draw;
void vertex() { POSITION = vec4(VERTEX.xy, 1.0, 1.0); }
void fragment() { ALBEDO = TIME == 3.2 ? texture(first_draw, vec2(0.5)).rgb : vec3(1.0, 0.0, 0.0); }"

[sub_resource type="ShaderMaterial" id="CheckTime"]
resource_local_to_scene = true
shader = SubResource("Compare")
shader_parameter/first_draw = SubResource("FirstDraw")

[sub_resource type="QuadMesh" id="Face"]
size = Vector2(2, 2)`,
        nodes: `[node name="Once" type="SubViewport" parent="."]
size = Vector2i(32, 32)
own_world_3d = true
render_target_update_mode = 1

[node name="Camera" type="Camera3D" parent="Once"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 2)

[node name="Clock" type="MeshInstance3D" parent="Once"]
material_override = SubResource("ReadTime")
mesh = SubResource("Face")

[node name="Check" type="MeshInstance3D" parent="."]
material_override = SubResource("CheckTime")
mesh = SubResource("Face")`,
      });
      const { at } = await renderProject(
        { 'main.tscn': scene },
        {
          mode: '3d',
          shaderTime: 3.2,
          hostCalls: [{ settle: true }],
          priorSizes: [{ width: 120, height: 80 }],
          width: 100,
          height: 100,
        }
      );
      expect(at([50, 50])).toEqual(GREEN);
    });

    it('steps a particle by DELTA while holding shader TIME at zero with --particles settle', async () => {
      const scene = sceneOf({
        root: 'GPUParticles2D',
        resources: `[sub_resource type="Shader" id="Motion"]
code = "shader_type particles;
void start() {
  CUSTOM.x = 0.0;
}
void process() {
  CUSTOM.x += DELTA;
  TRANSFORM[0].x = 8.0;
  TRANSFORM[1].y = 8.0;
  TRANSFORM[3].xy = vec2(TIME == 0.0 ? 32.0 : 64.0, 32.0);
  COLOR = CUSTOM.x > 0.25 ? vec4(0.0, 1.0, 0.0, 1.0) : vec4(1.0, 0.0, 0.0, 1.0);
}"

[sub_resource type="ShaderMaterial" id="Move"]
shader = SubResource("Motion")
`,
        nodes: `amount = 1
one_shot = true
lifetime = 1.0
process_material = SubResource("Move")
`,
      });
      const { at } = await renderProject(
        { 'project.godot': '', 'main.tscn': scene },
        { mode: 'auto', particles: PARTICLES_SETTLE }
      );
      expect(at([32, 32])).toEqual(GREEN);
    });

    describe('process modes during capture', () => {
      const scene = sceneOf({
        resources: `[sub_resource type="BoxMesh" id="Mesh"]

[sub_resource type="SkeletonModificationStack2D" id="DisabledStack"]
enabled = true

[sub_resource type="SkeletonModificationStack2D" id="Stack"]
enabled = true`,
        nodes: `[node name="Group" type="Node3D" parent="."]
process_mode = 4

[node name="Body" type="SoftBody3D" parent="Group"]
mesh = SubResource("Mesh")

[node name="Pausable" type="GPUParticles3D" parent="Group/Body"]
emitting = false

[node name="Child" type="Node" parent="Group/Body/Pausable"]

[node name="Disabled" type="GPUParticles3D" parent="."]
process_mode = 4
emitting = false

[node name="Inherited" type="CPUParticles3D" parent="Disabled"]
emitting = false

[node name="Override" type="CPUParticles3D" parent="Disabled"]
process_mode = 1
emitting = false

[node name="Stack" type="Skeleton2D" parent="Disabled"]
modification_stack = SubResource("DisabledStack")

[node name="Off" type="GPUParticles2D" parent="Disabled/Stack"]
emitting = false

[node name="WhenPaused" type="CPUParticles2D" parent="."]
process_mode = 2
emitting = false

[node name="Bones" type="Skeleton2D" parent="."]
modification_stack = SubResource("Stack")

[node name="Child" type="Node" parent="Bones"]

[node name="On" type="GPUParticles2D" parent="Bones"]
emitting = false

[node name="Enabler" type="VisibleOnScreenEnabler2D" parent="Bones"]
position = Vector2(5000, 5000)

[node name="Offscreen" type="Node3D" parent="."]

[node name="Cloth" type="SoftBody3D" parent="Disabled"]
mesh = SubResource("Mesh")

[node name="Enabler" type="VisibleOnScreenEnabler3D" parent="Offscreen"]
position = Vector3(5000, 5000, 5000)

[node name="NoStack" type="Skeleton2D" parent="."]`,
      });
      const probe = `extends Node

func _ready() -> void:
    var capture := preload("res://capture.gd").new()
    add_child(capture)
    while not FileAccess.file_exists("res://opening.png"):
        await RenderingServer.frame_post_draw
    var scene := capture.get_node("Root")
    var running := {}
    for path in [
        "Group/Body/Pausable", "Group/Body/Pausable/Child",
        "Disabled", "Disabled/Inherited", "Disabled/Override",
        "Bones", "Bones/Child", "Bones/On", "Disabled/Stack/Off", "NoStack",
    ]:
        running[path] = scene.get_node(path).can_process()
    running["paused_only"] = scene.get_node("WhenPaused").process_mode == Node.PROCESS_MODE_WHEN_PAUSED
    running["frozen"] = scene.get_node("Group/Body").process_mode == Node.PROCESS_MODE_DISABLED
    running["inherited_frozen"] = scene.get_node("Disabled/Cloth").process_mode == Node.PROCESS_MODE_DISABLED
    running["offscreen_disabled"] = scene.get_node("Offscreen").process_mode == Node.PROCESS_MODE_DISABLED
    print("RUNNING ", JSON.stringify(running))
`;
      it('limits the preview process overrides to the soft body, the skeleton stack and active emitters', async () => {
        const output = await runCaptureScript(scene, probe, '3d', {
          hostCalls: [{ settle: true }, { path: 'Group', property: 'process_mode', text: '0' }],
        });
        expect(JSON.parse(printedField(output, 'RUNNING '))).toEqual({
          'Group/Body/Pausable': true,
          'Group/Body/Pausable/Child': false,
          Disabled: false,
          'Disabled/Inherited': false,
          'Disabled/Override': true,
          Bones: true,
          'Bones/Child': false,
          'Bones/On': true,
          'Disabled/Stack/Off': false,
          NoStack: false,
          paused_only: true,
          frozen: true,
          inherited_frozen: true,
          offscreen_disabled: false,
        });
      });

      it('leaves both screen enablers active with --no-previews', async () => {
        const output = await runCaptureScript(scene, probe, '3d', { previews: false });
        expect(JSON.parse(printedField(output, 'RUNNING '))).toMatchObject({
          'Bones/On': false,
          offscreen_disabled: true,
        });
      });

      it('keeps the enabler targets when the In-game scene enters the window', async () => {
        const game = `extends Node

func _ready() -> void:
    add_child(preload("res://capture.gd").new())
    var window := get_tree().root
    while not window.has_node("Root"):
        await get_tree().process_frame
    var scene := window.get_node("Root")
    print("TARGETS ", JSON.stringify([
        str(scene.get_node("Bones/Enabler").enable_node_path),
        str(scene.get_node("Offscreen/Enabler").enable_node_path),
        scene.get_node("Offscreen").process_mode == Node.PROCESS_MODE_DISABLED,
    ]))
`;
        const output = await runCaptureScript(scene, game, 'in-game');
        expect(JSON.parse(printedField(output, 'TARGETS '))).toEqual(['..', '..', true]);
      });
    });

    it.each([
      { particles: PARTICLES_SETTLE, preprocess: 0 },
      { particles: 0.5, preprocess: 0 },
      { particles: 0, preprocess: 0.5 },
    ])(
      'advances TIME and particle DELTA only after the GPU opening with particles=$particles',
      async ({ particles, preprocess }) => {
        const scene = clockScene(1000, {
          resources: `[sub_resource type="Shader" id="ParticleClock"]
code = "shader_type particles;
void start() {
  CUSTOM.x = 0.0;
}
void process() {
  CUSTOM.x += DELTA;
  TRANSFORM[0].x = 8.0;
  TRANSFORM[1].y = 8.0;
  TRANSFORM[3].xy = vec2(16.0, 16.0);
  COLOR = vec4(0.0, 0.0, 2.0 * CUSTOM.x - 0.5, 1.0);
}"

[sub_resource type="ShaderMaterial" id="ReadParticleClock"]
shader = SubResource("ParticleClock")

[sub_resource type="GDScript" id="NonEmitter"]
script/source = "@tool
extends Node
var requested := 0.0
func request_particles_process(seconds: float):
    requested += seconds
"`,
          nodes: `[node name="Emitter" type="GPUParticles2D" parent="."]
amount = 1
one_shot = true
lifetime = 1.0
preprocess = ${preprocess}
fixed_fps = 0
process_material = SubResource("ReadParticleClock")

[node name="Child" type="Node" parent="Emitter"]
script = SubResource("NonEmitter")

[node name="CPU" type="CPUParticles2D" parent="Emitter"]
emitting = false`,
        });
        const probe = `extends Node

func clocks(image: Image) -> Array:
    return [image.get_pixel(32, 32).r8, image.get_pixel(16, 16).b8]

func _ready() -> void:
    Engine.time_scale = 0.5
    add_child(preload("res://capture.gd").new())
    while not FileAccess.file_exists("res://opening.png"):
        await RenderingServer.frame_post_draw
    var opening := clocks(Image.load_from_file("res://opening.png"))
    for _i in ${GPU_TIME_WARMUP_FRAMES + 1}:
        await RenderingServer.frame_post_draw
    var first := clocks(get_viewport().get_texture().get_image())
    for _i in 8:
        await RenderingServer.frame_post_draw
    var last := clocks(get_viewport().get_texture().get_image())
    var emitter := get_tree().root.get_node("Root/Emitter")
    print("CLOCK ", JSON.stringify([opening, first, last, Engine.time_scale]))
    var cpu := emitter.get_node("CPU").can_process()
    var child := emitter.get_node("Child")
    print("PROCESS ", JSON.stringify([get_tree().paused, cpu, child.can_process(), child.get("requested")]))
`;
        const output = await runCaptureScript(scene, probe, '2d-root', { particles });
        const [opening, first, last, scale] = JSON.parse(printedField(output, 'CLOCK '));
        const [time, particle] = opening;
        expect(time).toBe(0);
        expect(first[0]).toBeGreaterThan(time);
        expect(last[0]).toBeGreaterThan(first[0]);
        expect(particle).toBeGreaterThan(0);
        expect(first[1]).toBeGreaterThan(particle);
        expect(last[1]).toBeGreaterThan(first[1]);
        expect(scale).toBe(0.5);
        expect(JSON.parse(printedField(output, 'PROCESS '))).toEqual([true, true, false, 0]);
      }
    );
  });

  /** Each case writes a project of its own, so the project settings are the ones under test. */
  describe('--mode in-game', () => {
    const RED = [255, 0, 0];
    const GREEN = [0, 255, 0];
    const BLUE = [0, 0, 255];
    const CLEAR = [76, 76, 76];
    const PROJECT_WINDOW = [CANVAS_2D_CAPTURE.width, CANVAS_2D_CAPTURE.height];
    const CENTRE = PROJECT_WINDOW.map((side) => side / 2);

    /** A 2-unit box that no light or environment moves the colour of. */
    const unshadedBox = (name, x, [r, g, b]) => ({
      resources: `[sub_resource type="StandardMaterial3D" id="${name}Material"]
shading_mode = 0
albedo_color = Color(${r / 255}, ${g / 255}, ${b / 255}, 1)

[sub_resource type="BoxMesh" id="${name}Mesh"]
material = SubResource("${name}Material")
size = Vector3(2, 2, 2)
`,
      nodes: `[node name="${name}" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, 0, 0)
mesh = SubResource("${name}Mesh")
`,
    });

    /** A camera 6 units in front of the box at the same x, looking down -Z. */
    const cameraAt = (name, x, isCurrent) => `[node name="${name}" type="Camera3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, 0, 6)
current = ${isCurrent}
`;

    const boxScene = (boxes, nodes = '') =>
      sceneOf({
        resources: boxes.map((box) => box.resources).join('\n'),
        nodes: boxes.map((box) => box.nodes).join('\n') + nodes,
      });

    const ambientRedEnvironment = `[gd_resource type="Environment" format=3]

[resource]
background_mode = 1
background_color = Color(0, 0, 0, 1)
ambient_light_source = 2
ambient_light_color = Color(1, 0, 0, 1)
`;

    it('keeps the default environment of the project, which --no-previews drops', async () => {
      const files = {
        'project.godot': `[rendering]
environment/defaults/default_environment="res://environment.tres"
`,
        'environment.tres': ambientRedEnvironment,
        'main.tscn': sceneOf({
          resources: '[sub_resource type="BoxMesh" id="1"]\nsize = Vector3(2, 2, 2)\n',
          nodes: `${cameraAt('Camera', 0, true)}
[node name="Box" type="MeshInstance3D" parent="."]
mesh = SubResource("1")
`,
        }),
      };
      const game = await renderProject(files);
      const runtime = await renderProject(files, { mode: '3d', previews: false });

      // The project's red ambient lights a white box red. Without it the engine's grey ambient gives no hue.
      expect(game.reported).toBe('in-game');
      expect(game.at(CENTRE)[0]).toBeGreaterThan(100);
      expect(game.at(CENTRE)[1]).toBeLessThan(10);
      const [r, g, b] = runtime.at(CENTRE);
      expect(r === g && g === b).toBe(true);
    });

    describe('looks through the camera the scene makes current', () => {
      const boxes = [unshadedBox('Left', 0, RED), unshadedBox('Right', 10, GREEN)];
      const rendered = async (firstIsCurrent, secondIsCurrent) =>
        (
          await renderProject({
            'main.tscn': boxScene(
              boxes,
              `${cameraAt('First', 0, firstIsCurrent)}\n${cameraAt('Second', 10, secondIsCurrent)}`
            ),
          })
        ).at(CENTRE);

      it('picks the first Camera3D when none is current', async () => {
        expect(await rendered(false, false)).toEqual(RED);
      });

      it('picks the last current Camera3D when two are', async () => {
        expect(await rendered(true, true)).toEqual(GREEN);
      });
    });

    it('draws only the clear colour of the project when the scene has no Camera3D', async () => {
      const { png } = await renderProject({ 'main.tscn': boxScene([unshadedBox('Box', 0, RED)]) });
      const stray = [];
      for (let i = 0; i < png.data.length; i += 4) {
        if (png.data[i] !== CLEAR[0] || png.data[i + 1] !== CLEAR[1] || png.data[i + 2] !== CLEAR[2]) {
          stray.push(i / 4);
        }
      }
      expect(stray).toEqual([]);
    });

    it('draws the 3D world and the canvas in one image', async () => {
      const canvas = `
[node name="Hud" type="CanvasLayer" parent="."]

[node name="Panel" type="ColorRect" parent="Hud"]
offset_right = 100.0
offset_bottom = 100.0
color = Color(0, 0, 1, 1)
`;
      const { at } = await renderProject({
        'main.tscn': boxScene([unshadedBox('Box', 0, RED)], `${cameraAt('Camera', 0, true)}${canvas}`),
      });
      expect(at(CENTRE)).toEqual(RED);
      expect(at([50, 50])).toEqual(BLUE);
      expect(at([PROJECT_WINDOW[0] - 8, PROJECT_WINDOW[1] - 8])).toEqual(CLEAR);
    });

    describe('runs no script', () => {
      const files = {
        'project.godot': '[autoload]\nBlue="*res://autoload.gd"\n',
        // An autoload adds a blue square, and a scene script turns a red panel green.
        'autoload.gd': `extends Node

func _ready() -> void:
	var square := ColorRect.new()
	square.color = Color(0, 0, 1)
	square.position = Vector2(200, 200)
	square.size = Vector2(100, 100)
	get_tree().root.add_child.call_deferred(square)
`,
        'scene.gd': `extends Control

func _ready() -> void:
	$Panel.color = Color(0, 1, 0)
`,
        'main.tscn': sceneOf({
          header: '[ext_resource type="Script" path="res://scene.gd" id="1"]',
          root: 'Control',
          nodes: `script = ExtResource("1")

[node name="Panel" type="ColorRect" parent="."]
offset_right = 100.0
offset_bottom = 100.0
color = Color(1, 0, 0, 1)
`,
        }),
      };
      const PANEL = [50, 50];
      const SQUARE = [250, 250];

      it('draws the authored colour and instances no autoload', async () => {
        const { at } = await renderProject(files);
        expect(at(PANEL)).toEqual(RED);
        expect(at(SQUARE)).toEqual(CLEAR);
      });

      it('differs from a run that keeps the scripts, which proves the scene would change them', async () => {
        const { at } = await renderProject(files, { mode: '2d-root', previews: false });
        expect(at(PANEL)).toEqual(GREEN);
        expect(at(SQUARE)).toEqual(BLUE);
      });
    });

    it('advances a 3D emitter by the seconds `particles` names, before the paused tree can spend them', async () => {
      const emitter = `[gd_scene format=3]

[sub_resource type="SphereMesh" id="Dot"]
radius = 0.1
height = 0.2

[node name="Root" type="Node3D"]

[node name="Camera" type="Camera3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 6)

[node name="Emitter" type="CPUParticles3D" parent="."]
amount = 40
lifetime = 1.25
mesh = SubResource("Dot")
direction = Vector3(0, 0, 1)
gravity = Vector3(0, 0, 0)
initial_velocity_min = 1.0
initial_velocity_max = 1.0
`;
      const unadvanced = await renderProject({ 'main.tscn': emitter }, { particles: 0 });
      const advanced = await renderProject({ 'main.tscn': emitter }, { particles: 1.25 });
      expect(Buffer.from(advanced.png.data).equals(Buffer.from(unadvanced.png.data))).toBe(false);
    });

    describe('renders the root window at the size the project sets', () => {
      const display = (lines) => `[display]\n${lines.join('\n')}\n`;
      const main = boxScene([unshadedBox('Box', 0, RED)], cameraAt('Camera', 0, true));

      it('is 1152 x 648 for a scene with no project.godot', async () => {
        const { png } = await renderProject({ 'main.tscn': main });
        expect([png.width, png.height]).toEqual(PROJECT_WINDOW);
      });

      it('is the window override, with the stretch mode of the project in effect', async () => {
        const { png } = await renderProject({
          'project.godot': display([
            'window/size/viewport_width=400',
            'window/size/viewport_height=300',
            'window/size/window_width_override=800',
            'window/size/window_height_override=600',
            'window/stretch/mode="canvas_items"',
          ]),
          'main.tscn': main,
        });
        expect([png.width, png.height]).toEqual([800, 600]);
      });

      it('takes an override on one axis alone, as each axis is read on its own (main.cpp:2635-2644)', async () => {
        const { png } = await renderProject({
          'project.godot': display([
            'window/size/viewport_width=400',
            'window/size/viewport_height=300',
            'window/size/window_width_override=800',
            'window/stretch/mode="canvas_items"',
          ]),
          'main.tscn': main,
        });
        expect([png.width, png.height]).toEqual([800, 300]);
      });

      it('reads the feature overrides and the override.cfg that a game loads', async () => {
        const { png } = await renderProject({
          'project.godot': `_custom_features="demo"\n${display(['window/size/viewport_width.demo=400'])}`,
          'override.cfg': display(['window/size/viewport_height=300']),
          'main.tscn': main,
        });
        expect([png.width, png.height]).toEqual([400, 300]);
      });

      it('is the asked size outside the game, over the overrides of the project', async () => {
        const { png } = await renderProject(
          {
            'project.godot': display(['window/size/viewport_width.pc=640']),
            'override.cfg': display(['window/size/viewport_height=200']),
            'main.tscn': main,
          },
          { mode: '3d', width: 400, height: 300 }
        );
        expect([png.width, png.height]).toEqual([400, 300]);
      });

      it('fills the window outside the kept aspect with black bars', async () => {
        const { png, at } = await renderProject({
          'project.godot': display([
            'window/size/viewport_width=400',
            'window/size/viewport_height=300',
            'window/size/window_width_override=800',
            'window/size/window_height_override=800',
            'window/stretch/mode="canvas_items"',
          ]),
          'main.tscn': main,
        });
        expect([png.width, png.height]).toEqual([800, 800]);
        expect([at([400, 50]), at([400, 400]), at([400, 750])]).toEqual([[0, 0, 0], RED, [0, 0, 0]]);
      });

      it('is the window under the viewport stretch mode, which scales the viewport at the blit', async () => {
        const { png } = await renderProject({
          'project.godot': display([
            'window/size/viewport_width=400',
            'window/size/viewport_height=300',
            'window/size/window_width_override=800',
            'window/size/window_height_override=600',
            'window/stretch/mode="viewport"',
          ]),
          'main.tscn': main,
        });
        expect([png.width, png.height]).toEqual([800, 600]);
      });
    });
  });
});
