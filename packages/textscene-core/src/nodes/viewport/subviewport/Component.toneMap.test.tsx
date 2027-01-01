/**
 * A 3D SubViewport's pass runs Godot's tonemap pass inside its own target, with the Environment of
 * the world `find_world_3d()` resolves (`viewport.cpp:4670-4681`): the parent's for a shared world,
 * its own for `own_world_3d`. The glow chain runs whenever that Environment enables glow
 * (`renderer_scene_render_rd.cpp:575`, `:686`).
 */
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { waitFor } from '@testing-library/react';
import { DebugDraw } from '../../../godot/scene/viewport';
import { TscnParser } from '../../../parser/TscnParser';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { CanvasWorldScope, WorldEnvironmentScope } from '../../../r3f/environment/WorldEnvironmentScope';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { fourSampleWorldContext, rendererOver } from '../../../r3f/testing/fakeWebGL2Context';
import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import { ViewportPassStack } from './viewportPasses.testkit';
import { withStubbedGl } from '../../../r3f/testing/stubbedGl';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';

import '../../../r3f/nodes/index';

const GLOW = '[sub_resource type="Environment" id="Env_glow"]\nglow_enabled = true\n';

/** A WorldEnvironment node under `parent` that applies the glowing Environment. */
function glowingEnvironment(name: string, parent: string): string {
  return `\n[node name="${name}" type="WorldEnvironment" parent="${parent}"]\nenvironment = SubResource("Env_glow")\n`;
}

/**
 * A scene whose root world, and optionally the viewport's own world, holds a glowing Environment.
 * A `witness` adds a shared-world viewport, whose glow proves the root Environment has resolved.
 */
function scene({
  ownWorld,
  rootGlows,
  viewportGlows,
  witness = false,
}: {
  ownWorld: boolean;
  rootGlows: boolean;
  viewportGlows: boolean;
  witness?: boolean;
}) {
  return `[gd_scene format=3]

${GLOW}
[node name="Root" type="Node3D"]
${rootGlows ? glowingEnvironment('RootEnvironment', '.') : ''}
[node name="Viewport" type="SubViewport" parent="."]
render_target_update_mode = 4
own_world_3d = ${ownWorld}

[node name="Camera3D" type="Camera3D" parent="Viewport"]
${viewportGlows ? glowingEnvironment('ViewportEnvironment', 'Viewport') : ''}
${witness ? '[node name="Witness" type="SubViewport" parent="."]\nrender_target_update_mode = 4\n\n[node name="Camera3D" type="Camera3D" parent="Witness"]\n' : ''}`;
}

/**
 * A 2D scene with two shared-world viewports: the first holds a glowing Environment, and the second
 * a plain one.
 */
const TWO_SHARED_WORLDS_IN_2D = `[gd_scene format=3]

${GLOW}
[sub_resource type="Environment" id="Env_plain"]

[node name="Root" type="Node2D"]

[node name="First" type="SubViewport" parent="."]
render_target_update_mode = 4

[node name="Camera3D" type="Camera3D" parent="First"]
${glowingEnvironment('FirstEnvironment', 'First')}
[node name="Viewport" type="SubViewport" parent="."]
render_target_update_mode = 4

[node name="Camera3D" type="Camera3D" parent="Viewport"]

[node name="ViewportEnvironment" type="WorldEnvironment" parent="Viewport"]
environment = SubResource("Env_plain")
`;

/** A 2D scene with a shared-world viewport whose own subtree holds a glowing Environment. */
const SHARED_WORLD_IN_2D = `[gd_scene format=3]

${GLOW}
[node name="Root" type="Node2D"]

[node name="Viewport" type="SubViewport" parent="."]
render_target_update_mode = 4

[node name="Camera3D" type="Camera3D" parent="Viewport"]
${glowingEnvironment('ViewportEnvironment', 'Viewport')}`;

/**
 * Mounts `source`, and answers the targets each next frame renders into. The preview Environment
 * is off: it glows, so it would stand in for an Environment the scene has not resolved yet.
 */
async function mount(
  source: string,
  workspace: '2d' | '3d' = '3d',
  glow = true
): Promise<() => Promise<THREE.WebGLRenderTarget[]>> {
  const parsed = new TscnParser().parse(source);
  const captured: { current: THREE.WebGLRenderer | null } = { current: null };
  const WorldScope = workspace === '2d' ? CanvasWorldScope : RootWorldScope;
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={createFakeResourceLoader().loader}
      scene={parsed}
      source={source}
      workspace={workspace}
    >
      <ViewShowProvider show={{ previewEnvironment: false }} quality={{ glow }}>
        <ViewportPassStack captured={captured}>
          <WorldScope>
            <NodeDispatcher nodes={parsed.nodes} />
          </WorldScope>
        </ViewportPassStack>
      </ViewShowProvider>
    </SceneStack>,
    { gl: rendererOver(fourSampleWorldContext()) }
  );
  return async () => {
    const targets: THREE.WebGLRenderTarget[] = [];
    await withStubbedGl(captured.current!, { onRender: (bound) => bound && targets.push(bound) }, () =>
      renderer.advanceFrames(1, 16)
    );
    return targets;
  };
}

const GLOW_TARGET = 'PostProcess::glow';

/** The root world of a 3D canvas, as `TscnCanvas` mounts it. */
function RootWorldScope({ children }: { children: ReactNode }) {
  return <WorldEnvironmentScope world="root">{children}</WorldEnvironmentScope>;
}

async function namesOf(targets: Promise<THREE.WebGLRenderTarget[]>): Promise<string[]> {
  return (await targets).map((target) => target.texture.name);
}

/** The names of the targets one viewport's pass draws, which end with its own target. */
function passOf(viewport: string, names: string[]): string[] {
  const end = names.indexOf(`${viewport}::target`);
  const before = names.slice(0, end);
  const start = before.map((name) => name.endsWith('::target')).lastIndexOf(true) + 1;
  return names.slice(start, end + 1);
}

describe('<SubViewport> tonemap pass', () => {
  /**
   * Godot resolves the 3D buffer in linear HDR (`render_forward_clustered.cpp:2402`) before the
   * tonemap pass reads it (`:2514`), so the world draws into a half-float buffer, not the target.
   */
  it('draws the world into a linear HDR buffer, which the tonemap pass writes into the target', async () => {
    const nextFrameTargets = await mount(scene({ ownWorld: true, rootGlows: false, viewportGlows: false }));

    // The tonemap pass loads on first use, so the frames before it draw no target.
    let targets: THREE.WebGLRenderTarget[] = [];
    await waitFor(async () => {
      targets = await nextFrameTargets();
      expect(targets.map((target) => target.texture.name)).toContain('Viewport::target');
    });
    const pass = targets.slice(
      0,
      targets.findIndex((target) => target.texture.name === 'Viewport::target') + 1
    );
    expect(pass[0]?.texture.type).toBe(THREE.HalfFloatType);
    expect(pass[0]).toMatchObject({
      depthBuffer: true,
      resolveDepthBuffer: false,
      resolveStencilBuffer: false,
    });
    expect(pass.at(-1)?.texture.name).toBe('Viewport::target');
  });

  it('runs the glow chain of the shared world in its pass', async () => {
    const nextFrameTargets = await mount(scene({ ownWorld: false, rootGlows: true, viewportGlows: false }));

    await waitFor(async () => expect(await namesOf(nextFrameTargets())).toContain(GLOW_TARGET));
  });

  it('resolves depth only for the viewport whose world uses depth of field', async () => {
    const nextFrameTargets = await mount(`[gd_scene format=3]
[sub_resource type="CameraAttributesPractical" id="Lens"]
dof_blur_far_enabled = true

[node name="Root" type="Node3D"]

[node name="Viewport" type="SubViewport" parent="."]
own_world_3d = true
render_target_update_mode = 4
msaa_3d = 2

[node name="Camera3D" type="Camera3D" parent="Viewport"]

[node name="WorldEnvironment" type="WorldEnvironment" parent="Viewport"]
camera_attributes = SubResource("Lens")

[node name="Sharp" type="SubViewport" parent="."]
own_world_3d = true
render_target_update_mode = 4
msaa_3d = 2

[node name="Camera3D" type="Camera3D" parent="Sharp"]
`);
    await waitFor(async () => {
      const targets = await nextFrameTargets();
      const world = (name: string) => targets.find((target) => target.texture.name === `${name}::world`);
      // The offscreen pass keeps the world's packed depth and stencil texture.
      const blurred = world('Viewport');
      expect(blurred?.depthTexture?.format).toBe(THREE.DepthStencilFormat);
      expect(blurred).toMatchObject({ samples: 4, resolveDepthBuffer: true, resolveStencilBuffer: true });
      expect(world('Sharp')).toMatchObject({
        samples: 4,
        depthTexture: null,
        resolveDepthBuffer: false,
        resolveStencilBuffer: false,
      });
      expect(world('Canvas')).toMatchObject({
        samples: 0,
        depthTexture: { type: THREE.FloatType, format: THREE.DepthFormat },
        resolveDepthBuffer: false,
        resolveStencilBuffer: false,
      });
    });
  });

  it('skips glow across the root, shared and own worlds when the view disables it', async () => {
    const source = scene({ ownWorld: true, rootGlows: true, viewportGlows: true, witness: true });
    const nextFrameTargets = await mount(source, '3d', false);
    await waitFor(async () => {
      const frame = await namesOf(nextFrameTargets());
      expect(frame).toContain('Viewport::target');
      expect(frame).toContain('Witness::target');
      expect(frame).toContain('Canvas::world');
      expect(frame).not.toContain(GLOW_TARGET);
    });
  });

  it('runs no glow chain for an own world with no Environment', async () => {
    const nextFrameTargets = await mount(
      scene({ ownWorld: true, rootGlows: true, viewportGlows: false, witness: true })
    );

    const names = await waitFor(async () => {
      const frame = await namesOf(nextFrameTargets());
      expect(passOf('Witness', frame)).toContain(GLOW_TARGET);
      return frame;
    });
    expect(passOf('Viewport', names)).toContain('Viewport::target');
    expect(passOf('Viewport', names)).not.toContain(GLOW_TARGET);
  });

  it.each([DebugDraw.UNSHADED, DebugDraw.OVERDRAW, DebugDraw.WIREFRAME])(
    'runs no glow chain under debug_draw %i (renderer_scene_render_rd.cpp:978-1025)',
    async (mode) => {
      const source = scene({ ownWorld: false, rootGlows: true, viewportGlows: false, witness: true });
      const nextFrameTargets = await mount(
        source.replace('own_world_3d', `debug_draw = ${mode}\nown_world_3d`)
      );

      const names = await waitFor(async () => {
        const frame = await namesOf(nextFrameTargets());
        expect(passOf('Witness', frame)).toContain(GLOW_TARGET);
        return frame;
      });
      expect(passOf('Viewport', names)).toContain('Viewport::target');
      expect(passOf('Viewport', names)).not.toContain(GLOW_TARGET);
    }
  );

  it('runs the glow chain of its own world in its pass', async () => {
    const nextFrameTargets = await mount(scene({ ownWorld: true, rootGlows: false, viewportGlows: true }));

    await waitFor(async () => expect(await namesOf(nextFrameTargets())).toContain(GLOW_TARGET));
  });

  /**
   * A shared world is the parent's world, so a WorldEnvironment inside the viewport applies to it
   * (`world_environment.cpp:76-85`), even where the viewport's content draws apart from the canvas.
   */
  it('runs the glow chain of an Environment inside a shared world drawn apart from a 2D canvas', async () => {
    const nextFrameTargets = await mount(SHARED_WORLD_IN_2D, '2d');

    await waitFor(async () =>
      expect(passOf('Viewport', await namesOf(nextFrameTargets()))).toContain(GLOW_TARGET)
    );
  });

  /**
   * A shared world keeps one WorldEnvironment group, keyed by its scenario, whose first node in tree
   * order wins (`world_environment.cpp:76-85`, `scene_tree.cpp:1568-1581`).
   */
  it('takes the WorldEnvironment first in tree order across a shared world', async () => {
    const nextFrameTargets = await mount(TWO_SHARED_WORLDS_IN_2D, '2d');

    await waitFor(async () =>
      expect(passOf('Viewport', await namesOf(nextFrameTargets()))).toContain(GLOW_TARGET)
    );
  });
});
