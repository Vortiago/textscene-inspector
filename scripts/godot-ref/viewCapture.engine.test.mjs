import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { REPO_ROOT } from '../repoRoot.mjs';
import { degToRad } from '../../packages/textscene-core/src/godot/math/math.ts';
import {
  EDITOR_CAMERA_DIRECTION,
  EDITOR_FOV,
  FRAME_MARGIN,
  renderReference,
  RENDER_BUDGET_MS,
} from './run.mjs';
import { readCapture } from './viewCapture.mjs';
import { floatLanes } from './viewManifest.mjs';
import { restoreReference } from './replay.mjs';

const timeout = 4 * RENDER_BUDGET_MS;
const markerScene = join(REPO_ROOT, 'scenes/fixtures/unit-directional-light-3d.tscn');

async function scratch(onTestFinished) {
  const dir = await mkdtemp(join(tmpdir(), 'view-capture-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

describe('Forward+ view capture (real Godot)', { timeout }, () => {
  it.for([
    { width: 320, height: 240, camera: null },
    { width: 427, height: 257, camera: [2.5, 1.75, 5] },
  ])(
    'matches the ordinary PNG and the last draw at $width x $height',
    async ({ width, height, camera }, { onTestFinished }) => {
      const dir = await scratch(onTestFinished);
      const captureDir = join(dir, 'capture');
      const options = {
        scene: markerScene,
        width,
        height,
        camera,
        hostCalls: [{ path: 'Marker', property: 'position', text: 'Vector3(1.25,-0.5,0)' }],
      };
      const out = join(dir, 'ordinary.png');
      await renderReference({ ...options, out });
      await renderReference({
        ...options,
        out: join(dir, 'probe.png'),
        captureDir,
        captureNodes: ['Marker', 'Ground'],
      });

      const { manifest, png, scenePath } = await readCapture(captureDir);
      expect(scenePath).toBe(markerScene);
      expect(png.equals(await readFile(out))).toBe(true);
      expect(png.equals(await readFile(join(dir, 'probe.png')))).toBe(true);
      expect(manifest.settings.hostCalls).toEqual(options.hostCalls);
      expect(manifest.nodes.map((n) => n.path)).toEqual(['Marker', 'Ground']);
      for (const kind of ['local', 'global'])
        expect(floatLanes(manifest.nodes[0][kind], 12, kind).slice(-3)).toEqual([1.25, -0.5, 0]);
      expect(manifest.viewport.size).toEqual([width, height]);
      expect(manifest.draw.targetSize).toEqual([width, height]);
      expect(manifest.draw.internalSize).toEqual([width, height]);
      expect(manifest.draw.ordinal).toBeGreaterThan(1);
      expect(manifest.draw.ordinal).toBe(manifest.draw.completed);
      expect(manifest.draw.callbacks).toBe(1);
      expect(manifest.draw.target).toBe(manifest.draw.rootTarget);
      expect(manifest.camera.adjusted).toBe(manifest.draw.camera);
      expect(manifest.camera.rawProjection).not.toBe(manifest.draw.correctedProjection);
      if (camera) expect(floatLanes(manifest.draw.camera, 12, 'camera').slice(-3)).toEqual(camera);

      // Only the pose can reproduce the picture. The setter is absent, and the recorded call must stay inert.
      manifest.settings.hostCalls = [{ path: 'Marker', method: 'hide', args: [] }];
      const saved = { manifest, png, scenePath };
      const result = await restoreReference(saved);
      expect(result.error).toBeUndefined();
      expect(result.godot.changedPixels).toBe(0);
      if (camera) return;
      const marker = manifest.nodes[0];
      const moved = Buffer.from(marker.local, 'hex');
      moved.writeFloatLE(-1.25, 9 * 4);
      marker.local = marker.global = moved.toString('hex');
      const different = await restoreReference(saved);
      expect(different.error).toContain('pixels');
      expect(different.godot.changedPixels).toBeGreaterThan(0);
      expect((await readCapture(captureDir)).manifest.settings.hostCalls).toEqual(options.hostCalls);
    }
  );

  it('captures a framed relay with its derived camera', async ({ onTestFinished }) => {
    const dir = await scratch(onTestFinished);
    const input = await scratch(onTestFinished);
    const scene = join(input, 'relay.tscn');
    const source = await readFile(join(REPO_ROOT, 'scenes/fixtures/unit-remote-transform-3d.tscn'), 'utf8');
    const updated = source.replace(
      'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0)',
      'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 12, 0, 0)'
    );
    expect(updated).not.toBe(source);
    await writeFile(scene, updated);
    const options = { scene, width: 160, height: 120, frame: true };
    const ordinary = join(dir, 'ordinary.png');
    const boundsOut = join(dir, 'ordinary.bounds.json');
    await renderReference({ ...options, out: ordinary, boundsOut });
    const bounds = JSON.parse(await readFile(boundsOut, 'utf8'));
    const span = Math.max(...bounds.size);
    const fitTangent = Math.tan(degToRad(EDITOR_FOV / 2)) * Math.min(1, 160 / 120);
    const distance = (span / 2 / fitTangent) * FRAME_MARGIN;
    const focus = bounds.position.map((p, i) => p + bounds.size[i] / 2);
    const expectedCamera = focus.map((f, i) => f + EDITOR_CAMERA_DIRECTION[i] * distance);
    const captureDir = join(dir, 'view');
    await renderReference({
      ...options,
      out: join(dir, 'probe.png'),
      captureDir,
      captureNodes: ['TargetCube'],
    });
    const { manifest, png } = await readCapture(captureDir, { scene });
    expect(png.equals(await readFile(ordinary))).toBe(true);
    const target = floatLanes(manifest.nodes[0].global, 12, 'target').slice(-3);
    expect(target[0]).toBeCloseTo(12, 5);
    const camera = floatLanes(manifest.draw.camera, 12, 'camera').slice(-3);
    camera.forEach((value, axis) => expect(value).toBeCloseTo(expectedCamera[axis], 4));
  });

  it('replays the full basis of an authored camera, including roll and camera offsets', async ({
    onTestFinished,
  }) => {
    const dir = await scratch(onTestFinished);
    const captureDir = join(dir, 'view');
    const scene = join(REPO_ROOT, 'scenes/fixtures/unit-camera3d.tscn');
    await renderReference({
      scene,
      out: join(dir, 'ordinary.png'),
      width: 401,
      height: 271,
      captureDir,
      captureNodes: ['BlueBox'],
      sceneCamera: true,
      sceneCameraPath: 'MainCamera',
      hostCalls: [
        { path: 'MainCamera', property: 'rotation', text: 'Vector3(-0.2,0,0.26)' },
        { path: 'MainCamera', property: 'v_offset', text: '0.125' },
      ],
    });
    const saved = await readCapture(captureDir);
    expect(saved.manifest.camera.path).toBe('MainCamera');
    expect(saved.manifest.camera.global).not.toBe(saved.manifest.camera.adjusted);
    const result = await restoreReference(saved);
    expect(result.error).toBeUndefined();
    expect(result.godot.changedPixels).toBe(0);
  });

  it('refuses a missing node without leaving a valid-looking capture', async ({ onTestFinished }) => {
    const dir = await scratch(onTestFinished);
    const input = await scratch(onTestFinished);
    const scene = join(input, 'a.tscn');
    await writeFile(scene, '[gd_scene format=3]\n[node name="Test" type="Node3D"]\n');
    const captureDir = join(dir, 'capture');
    await expect(
      renderReference({
        scene,
        out: join(dir, 'a.png'),
        width: 80,
        height: 60,
        captureDir,
        captureNodes: ['Missing'],
      })
    ).rejects.toThrow(/expected a Node3D at Missing/);
    await expect(readFile(join(captureDir, 'manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.for(['WorldEnvironment', 'Camera3D'])(
    'leaves an existing %s compositor alone',
    async (type, { onTestFinished }) => {
      const dir = await scratch(onTestFinished);
      const input = await scratch(onTestFinished);
      const scene = join(input, 'effect.tscn');
      await writeFile(
        scene,
        [
          '[gd_scene load_steps=2 format=3]',
          '[sub_resource type="Compositor" id="Compositor_authored"]',
          '[node name="Root" type="Node3D"]',
          `[node name="View" type="${type}" parent="."]`,
          'compositor = SubResource("Compositor_authored")',
        ].join('\n') + '\n'
      );
      await expect(
        renderReference({
          scene,
          sceneCamera: type === 'Camera3D',
          out: join(dir, 'image.png'),
          width: 80,
          height: 60,
          captureDir: join(dir, 'view'),
        })
      ).rejects.toThrow(/already has a compositor/);
    }
  );
});
