/**
 * `<ControlRasterPasses>`: the native (WebGL) render-to-texture publisher for a
 * Control-only sub-viewport, publishing a texture consumers sample directly.
 */
import { describe, expect, it, vi } from 'vitest';
import { LTR_LAYOUT_ENV } from '../../../testing/ltrLayoutEnv';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';

// `gui/common/snap_controls_to_pixels` is the root window's setting. The
// Controls this pass rasterises live in a SubViewport, which never gets it.
const projectSettingsMock = vi.hoisted(() => ({
  settings: null as Record<string, string> | null,
  viewportSize: { width: 1152, height: 648 },
  themeScale: 1,
}));

vi.mock('../../../r3f/contexts/ProjectSettingsContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../r3f/contexts/ProjectSettingsContext')>();
  return { ...actual, useProjectSettings: () => projectSettingsMock };
});

import { TscnParser } from '../../../parser/TscnParser';
import type { TscnScene } from '../../../parser/types';
import {
  ViewportTextureProvider,
  useViewportTexture,
  type ViewportTextureEntry,
} from '../../../r3f/contexts/ViewportTextureContext';
import {
  ViewportPassProvider,
  ViewportPassOrchestrator,
} from '../../../r3f/contexts/ViewportPassRegistryContext';
import { collectControlRasterViewports } from './controlRasterViewports';
import { ControlRasterPasses } from './ControlRasterPass';
import { MAX_TEXTURE_EXTENT } from '../../../r3f/webglLimits.js';
import { CaptureRenderer } from '../../../r3f/testing/CaptureRenderer';
import { advanceFrameWithStubbedGl, withStubbedGl } from '../../../r3f/testing/stubbedGl';
import { mutableTransform2D } from '../../../godot/math/transform2d';
import { screenTransformInto } from '../../../r3f/canvasShader/sceneScreen';
import { holdsSrgbBytes } from '../../../r3f/srgbByteTextures';
import { sourcesOver } from '../../../r3f/liveSceneTree.testkit';
import { HierarchyProvider } from '../../../r3f/contexts/HierarchyContext';
import { createSceneGraphFromTscnScene } from '../../../core/SceneGraph.testkit';

const GUI_SCENE = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="SubViewport" type="SubViewport" parent="."]
render_target_update_mode = 4
size = Vector2i(320, 240)

[node name="Panel" type="Panel" parent="SubViewport"]
anchors_preset = 0
offset_right = 320.0
offset_bottom = 240.0
`;

function parse(source: string): TscnScene {
  return new TscnParser().parse(source);
}

function walk(scene: TscnScene) {
  return collectControlRasterViewports(
    scene.nodes,
    sourcesOver(),
    { internalResources: scene.internalResources, externalResources: scene.externalResources },
    LTR_LAYOUT_ENV
  );
}

/** Reports every entry the registry resolves at `path`, in order. */
function Watch({ path, seen }: { path: string; seen: (ViewportTextureEntry | null)[] }) {
  seen.push(useViewportTexture(path));
  return null;
}

async function mount(
  scene: TscnScene,
  seen: (ViewportTextureEntry | null)[] = [],
  path = 'Root/SubViewport'
) {
  const captured: { current: THREE.WebGLRenderer | null } = { current: null };
  const renderer = await ReactThreeTestRenderer.create(
    <ViewportTextureProvider>
      <ViewportPassProvider>
        <ControlRasterPasses viewports={walk(scene)} />
        <Watch path={path} seen={seen} />
        <CaptureRenderer captured={captured} />
        <ViewportPassOrchestrator />
      </ViewportPassProvider>
    </ViewportTextureProvider>
  );
  return { renderer, seen, gl: captured.current! };
}

describe('<ControlRasterPasses>', () => {
  it('publishes a target at the sub-viewport path, sized to its `size`', async () => {
    const seen: (ViewportTextureEntry | null)[] = [];
    await mount(parse(GUI_SCENE), seen);
    const entry = seen.at(-1);
    expect(entry).not.toBeNull();
    expect(entry!.size).toEqual({ x: 320, y: 240 });
    expect(entry!.plain.texture.isTexture).toBe(true);
  });

  it('caps a size Godot opens but WebGL cannot allocate', async () => {
    const seen: (ViewportTextureEntry | null)[] = [];
    await mount(parse(GUI_SCENE.replace('Vector2i(320, 240)', 'Vector2i(2000000000, 1)')), seen);
    expect(seen.at(-1)!.size).toEqual({ x: MAX_TEXTURE_EXTENT, y: 2 });
  });

  /**
   * Controls are canvas items, which Godot writes as sRGB numbers into an `R8G8B8A8_UNORM` target
   * (`renderer_canvas_render_rd.cpp:671,729`), so a consumer filters the bytes raw.
   */
  it('publishes a plain view that holds sRGB bytes', async () => {
    const seen: (ViewportTextureEntry | null)[] = [];
    await mount(parse(GUI_SCENE), seen);
    const texture = seen.at(-1)!.plain.texture;
    expect(texture.internalFormat).toBe('RGBA8');
    expect(holdsSrgbBytes(texture)).toBe(true);
  });

  it('fills the decoding view after its pass while a consumer retains it', async () => {
    const { renderer, seen, gl } = await mount(parse(GUI_SCENE));
    const { plain, decoding } = seen.at(-1)!;
    decoding.retain();
    const bound: (THREE.Texture | undefined)[] = [];
    await advanceFrameWithStubbedGl(renderer, gl, (target) => {
      if (target) bound.push(target.texture);
    });
    const labelOf = new Map<THREE.Texture | undefined, string>([
      [plain.texture, 'plain'],
      [decoding.texture, 'decoding'],
    ]);
    const bindings = bound.map((texture) => labelOf.get(texture) ?? 'frame');
    // The pass clears the plain target, draws into the frame, copies into the plain target.
    expect(bindings).toEqual(['plain', 'frame', 'plain', 'decoding']);
  });

  /**
   * `scene/main/viewport.h` sets `snap_controls_to_pixels` true on every Viewport,
   * and `main/main.cpp` hands the project setting to the root alone. Measured on
   * `scenes/fixtures/subviewport-snap-off/unit-subviewport-snap-off.tscn`: a four-deep
   * chain of 0.5 offsets draws its leaf at (102, 62) in the root, (104, 64) inside.
   */
  it('snaps the rasterised Controls even when the project opts out', async () => {
    projectSettingsMock.settings = { 'gui/common/snap_controls_to_pixels': 'false' };
    try {
      const capturedGl: { current: THREE.WebGLRenderer | null } = { current: null };
      const scene = parse(`[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="SubViewport" type="SubViewport" parent="."]
render_target_update_mode = 4
size = Vector2i(320, 240)

[node name="Bar" type="ColorRect" parent="SubViewport"]
anchors_preset = 0
offset_left = 100.5
offset_top = 60.5
offset_right = 140.5
offset_bottom = 100.5
`);
      const renderer = await ReactThreeTestRenderer.create(
        <ViewportTextureProvider>
          <ViewportPassProvider>
            <ControlRasterPasses viewports={walk(scene)} />
            <CaptureRenderer captured={capturedGl} />
            <ViewportPassOrchestrator />
          </ViewportPassProvider>
        </ViewportTextureProvider>
      );

      // The walker mounts into a detached portal scene, outside the test
      // renderer's tree. The pass hands it to `gl.render`, where a test reaches it.
      const gl = capturedGl.current!;
      // Held on an object rather than in a `let`: a local assigned only from
      // inside a callback stays narrowed to its initialiser, so `portalScene`
      // would read as `null` at every use below.
      const captured: { portalScene: THREE.Object3D | null } = { portalScene: null };
      await withStubbedGl(
        gl,
        {
          onRender: (_, rendered) => {
            captured.portalScene ??= rendered;
          },
        },
        () => renderer.advanceFrames(1, 16)
      );

      let group: THREE.Object3D | undefined;
      captured.portalScene?.traverse((o) => {
        if (o.name === 'ColorRect:Bar') group = o;
      });

      expect(group?.position.x).toBeCloseTo(101);
      expect(group?.position.y).toBeCloseTo(-61);
    } finally {
      projectSettingsMock.settings = null;
    }
  });

  // Godot's canvas puts the canvas top on framebuffer row 0 (`RendererCanvasRenderRD::canvas_render_items`
  // screen transform), which decides the row a Control edge on a pixel centre covers.
  it('draws through a camera that maps the canvas top to NDC y = -1, as the 2D pass does', async () => {
    const { renderer, gl } = await mount(parse(GUI_SCENE));
    const drawn: { camera: THREE.Camera | null } = { camera: null };
    await withStubbedGl(
      gl,
      {
        onRender: (_, __, camera) => {
          drawn.camera ??= camera;
        },
      },
      () => renderer.advanceFrames(1, 16)
    );

    drawn.camera!.updateMatrixWorld(true);
    const canvasTop = new THREE.Vector3(160, 0, 0).project(drawn.camera!);
    const canvasBottom = new THREE.Vector3(160, -240, 0).project(drawn.camera!);

    expect([canvasTop.y, canvasBottom.y]).toEqual([-1, 1]);
  });

  it('tells its items how their canvas maps to the pixels of its target', async () => {
    const stretched =
      'size = Vector2i(320, 240)\nsize_2d_override = Vector2i(160, 120)\nsize_2d_override_stretch = true';
    const { renderer, gl } = await mount(parse(GUI_SCENE.replace('size = Vector2i(320, 240)', stretched)));
    const drawn: THREE.Object3D[] = [];
    await withStubbedGl(gl, { onRender: (_, scene) => void drawn.push(scene) }, () =>
      renderer.advanceFrames(1, 16)
    );

    expect(screenTransformInto(mutableTransform2D(), drawn[0]!, null)).toMatchObject({
      a: expect.closeTo(2),
      d: expect.closeTo(2),
    });
  });

  // Godot lays Controls out by `size` (`viewport.cpp:1202-1210`); a capped target only shrinks the draw.
  it('frames the authored size when the target is capped', async () => {
    const { renderer, gl } = await mount(
      parse(GUI_SCENE.replace('Vector2i(320, 240)', 'Vector2i(20000, 240)'))
    );
    const drawn: { camera: THREE.Camera | null } = { camera: null };
    await withStubbedGl(
      gl,
      {
        onRender: (_, __, camera) => {
          drawn.camera ??= camera;
        },
      },
      () => renderer.advanceFrames(1, 16)
    );

    drawn.camera!.updateMatrixWorld(true);
    expect(new THREE.Vector3(20000, 0, 0).project(drawn.camera!).x).toBeCloseTo(1);
  });

  // The frame's render clears the frame and the copy overwrites every texel of the target.
  it('clears no target by hand, since the frame clears and the copy overwrites', async () => {
    const { renderer, gl } = await mount(parse(GUI_SCENE));
    const clear = vi.spyOn(gl, 'clear');
    await advanceFrameWithStubbedGl(renderer, gl);
    expect(clear).not.toHaveBeenCalled();
  });

  it('unregisters on unmount, so a removed sub-viewport stops resolving', async () => {
    const seen: (ViewportTextureEntry | null)[] = [];
    const { renderer } = await mount(parse(GUI_SCENE), seen);
    expect(seen.at(-1)).not.toBeNull();
    await renderer.update(
      <ViewportTextureProvider>
        <ViewportPassProvider>
          <Watch path="Root/SubViewport" seen={seen} />
          <ViewportPassOrchestrator />
        </ViewportPassProvider>
      </ViewportTextureProvider>
    );
    expect(seen.at(-1)).toBeNull();
  });

  /** A WHEN_PARENT_VISIBLE viewport follows the pass of the viewport around it, so that pass registers. */
  describe('a Control-only viewport inside another', () => {
    const nested = (outerMode: number) => `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Outer" type="SubViewport" parent="."]
render_target_update_mode = ${outerMode}
size = Vector2i(64, 64)

[node name="Panel" type="Panel" parent="Outer"]
anchors_preset = 0
offset_right = 64.0
offset_bottom = 64.0

[node name="Inner" type="SubViewport" parent="Outer"]
render_target_update_mode = 3
size = Vector2i(32, 32)

[node name="InnerPanel" type="Panel" parent="Outer/Inner"]
anchors_preset = 0
offset_right = 32.0
offset_bottom = 32.0
`;

    /** Whether a frame draws into the inner viewport's target. */
    async function innerDraws(outerMode: number): Promise<boolean> {
      const seen: (ViewportTextureEntry | null)[] = [];
      const { renderer, gl } = await mount(parse(nested(outerMode)), seen, 'Root/Outer/Inner');
      const inner = seen.at(-1)!.plain.texture;
      let drew = false;
      await advanceFrameWithStubbedGl(renderer, gl, (target) => {
        if (target?.texture === inner) drew = true;
      });
      return drew;
    }

    it('renders with an ALWAYS outer viewport', async () => {
      expect(await innerDraws(4)).toBe(true);
    });

    it('never renders under a DISABLED outer viewport', async () => {
      expect(await innerDraws(0)).toBe(false);
    });
  });
});

/**
 * A y-sorted Control in a Control-only viewport sorts its children by origin y, as Godot does in
 * the viewport's own canvas. `unit-control-y-sort-viewport` measures it: High (y 50) draws under
 * Low (y 100), though Low is listed first.
 */
describe('<ControlRasterPasses> y-sort', () => {
  const SORTED_SCENE = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="SubViewport" type="SubViewport" parent="."]
render_target_update_mode = 4
size = Vector2i(320, 240)

[node name="Sorted" type="Control" parent="SubViewport"]
y_sort_enabled = true

[node name="Low" type="ColorRect" parent="SubViewport/Sorted"]
offset_top = 100.0
offset_right = 40.0
offset_bottom = 140.0

[node name="High" type="ColorRect" parent="SubViewport/Sorted"]
offset_top = 50.0
offset_right = 40.0
offset_bottom = 90.0
`;

  it('draws the Control with the lower origin over the one listed after it', async () => {
    const scene = parse(SORTED_SCENE);
    const capturedGl: { current: THREE.WebGLRenderer | null } = { current: null };
    const renderer = await ReactThreeTestRenderer.create(
      <HierarchyProvider value={{ sceneGraph: createSceneGraphFromTscnScene(scene), panelId: 'p' }}>
        <ViewportTextureProvider>
          <ViewportPassProvider>
            <ControlRasterPasses viewports={walk(scene)} />
            <CaptureRenderer captured={capturedGl} />
            <ViewportPassOrchestrator />
          </ViewportPassProvider>
        </ViewportTextureProvider>
      </HierarchyProvider>
    );
    const captured: { portalScene: THREE.Object3D | null } = { portalScene: null };
    await withStubbedGl(
      capturedGl.current!,
      {
        onRender: (_, rendered) => {
          captured.portalScene ??= rendered;
        },
      },
      () => renderer.advanceFrames(1, 16)
    );
    const orderOf = (name: string) => {
      let order: number | undefined;
      captured.portalScene?.traverse((o) => {
        if (o.name === name) order = o.renderOrder;
      });
      return order;
    };
    expect(orderOf('ColorRect:Low')).toBeGreaterThan(orderOf('ColorRect:High')!);
  });
});
