import { useMemo } from 'react';
import type * as THREE from 'three';
import type { GLProps } from '@react-three/fiber';
import type { ViewShow } from '@textscene/utils/viewShow';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createSceneGraphFromTscnScene } from '../../core/SceneGraph.testkit';
import { TscnParser } from '../../parser/TscnParser';
import { wallQuadSurface } from '../../resources/testing/arrayMeshSurfaces';
import { openScene } from '../../scene/openScene';
import type { ResourceLoader } from '../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { RendererProbe, withRenderTargets } from '../../testing/recordingWebGL';
import { CANVAS_RENDERER_PROPS } from '../canvasRenderer/canvasRendererProps';
import { HierarchyProvider } from '../contexts/HierarchyContext';
import { SelectionProvider } from '../contexts/SelectionContext';
import { ViewportPassProvider } from '../contexts/ViewportPassRegistryContext';
import { ViewportTextureProvider } from '../contexts/ViewportTextureContext';
import { TscnSceneContents } from '../SceneContents';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { patchesContext } from '../testing/patchesContext';
import { settleLoads } from '../testing/settleLoads';
import { cameraLookingAt } from '../testing/threePasses';
import { GlRecorder } from './glDraws.testkit';
import '../nodes/index';

/** A quad with one LOD of its first triangle alone, which a camera ten metres off picks. */
const quadWithLod = (material: string): string =>
  wallQuadSurface({ material: `SubResource("${material}")` }).replace(
    '"index_data"',
    '"lods": [0.001, PackedByteArray("AgAAAAMA")],\n"index_data"'
  );

const at = (x: number, y: number, mirror = 1): string =>
  `transform = Transform3D(${mirror}, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, ${y}, 0)`;

/** Each kind of surface a frame draws, under a sun, an omni and a spot light that cast. */
export const EVERY_SURFACE = `[gd_scene format=3]

[sub_resource type="StandardMaterial3D" id="Plain"]

[sub_resource type="StandardMaterial3D" id="Red"]
albedo_color = Color(1, 0, 0, 1)

[sub_resource type="StandardMaterial3D" id="Glass"]
transparency = 1
albedo_color = Color(0.3, 0.6, 0.9, 0.5)

[sub_resource type="Shader" id="LinesCode"]
code = "shader_type spatial;
render_mode unshaded, wireframe;
"

[sub_resource type="ShaderMaterial" id="Lines"]
shader = SubResource("LinesCode")

[sub_resource type="ArrayMesh" id="TwoSurfaces"]
_surfaces = [${quadWithLod('Plain')}, ${quadWithLod('Red')}]

[sub_resource type="BoxMesh" id="Box"]

[node name="Root" type="Node3D"]

[node name="Sun" type="DirectionalLight3D" parent="."]
shadow_enabled = true

[node name="Omni" type="OmniLight3D" parent="."]
${at(0, 2)}
shadow_enabled = true

[node name="Spot" type="SpotLight3D" parent="."]
${at(1, 2)}
shadow_enabled = true

[node name="Near" type="MeshInstance3D" parent="."]
${at(-2, 0)}
mesh = SubResource("TwoSurfaces")

[node name="Far" type="MeshInstance3D" parent="."]
${at(2, 0)}
mesh = SubResource("TwoSurfaces")

[node name="BoxA" type="MeshInstance3D" parent="."]
${at(-1, 1)}
mesh = SubResource("Box")

[node name="BoxB" type="MeshInstance3D" parent="."]
${at(1, 1)}
mesh = SubResource("Box")

[node name="Mirrored" type="MeshInstance3D" parent="."]
${at(0, 1, -1)}
mesh = SubResource("Box")

[node name="GlassA" type="MeshInstance3D" parent="."]
${at(-1, -1)}
mesh = SubResource("Box")
surface_material_override/0 = SubResource("Glass")

[node name="GlassB" type="MeshInstance3D" parent="."]
${at(1, -1)}
mesh = SubResource("Box")
surface_material_override/0 = SubResource("Glass")

[node name="Edges" type="MeshInstance3D" parent="."]
${at(2, 1)}
mesh = SubResource("Box")
surface_material_override/0 = SubResource("Lines")

[node name="ShadowOnly" type="MeshInstance3D" parent="."]
${at(0, -1)}
mesh = SubResource("Box")
cast_shadow = 3
`;

/** `count` boxes of one mesh and a mesh of `count` surfaces with an LOD each, lit by an omni light. */
export function manySurfaces(count: number): string {
  const each = (part: (index: number) => string) => Array.from({ length: count }, (_, index) => part(index));
  const box = (index: number) => `[node name="MeshBox${index}" type="MeshInstance3D" parent="."]
${at(index / count, 1)}
mesh = SubResource("Box")
`;
  return `[gd_scene format=3]

[sub_resource type="StandardMaterial3D" id="Plain"]

[sub_resource type="ArrayMesh" id="Surfaces"]
_surfaces = [${each(() => quadWithLod('Plain')).join(', ')}]

[sub_resource type="BoxMesh" id="Box"]

[node name="Root" type="Node3D"]

[node name="Omni" type="OmniLight3D" parent="."]
${at(0, 2)}

[node name="MeshSurfaces" type="MeshInstance3D" parent="."]
mesh = SubResource("Surfaces")

${each(box).join('\n')}`;
}

/** The nodes of `EVERY_SURFACE` that draw a mesh. */
export const SURFACE_NODES: ReadonlySet<string> = new Set(
  EVERY_SURFACE.match(/(?<=name=")\w+(?=" type="MeshInstance3D")/g)
);

/** A mount loads the translator and each node's code: 2 s alone, and several times that in a full run. */
export const WHOLE_FRAME_TIMEOUT = 30_000;

export interface WholeFrame {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly recorder: GlRecorder;
  /** Replaces the open scene, as the previewer does for another file. */
  readonly open: (source: string) => Promise<void>;
  readonly unmount: () => Promise<void>;
}

/** The translator, the sky and each LOD arrive in commits of their own, each a load after the one before. */
const LOAD_ROUNDS = 6;

/** What every WebGL 2 context grants of the limits which the stand-in context leaves out. */
const GRANTED_LIMITS = { MAX_UNIFORM_BUFFER_BINDINGS: 24, UNIFORM_BUFFER_OFFSET_ALIGNMENT: 256 } as const;

function grantLimits(context: WebGL2RenderingContext): void {
  const getParameter = context.getParameter.bind(context);
  const limits = new Map<number, number>(
    Object.entries(GRANTED_LIMITS).map(([name, limit]) => [
      context[name as keyof typeof GRANTED_LIMITS],
      limit,
    ])
  );
  context.getParameter = (name: number) => limits.get(name) ?? getParameter(name);
}

/** Gives `context` the extension that draws a wireframe in Chrome. */
function grantPolygonMode(context: WebGL2RenderingContext): void {
  const getExtension = context.getExtension.bind(context) as (name: string) => unknown;
  const recorded = Object.assign(context, { polygonModeWEBGL: () => {} });
  const extension = {
    LINE_WEBGL: 0x1b01,
    FILL_WEBGL: 0x1b02,
    polygonModeWEBGL: (...mode: Parameters<typeof recorded.polygonModeWEBGL>) =>
      recorded.polygonModeWEBGL(...mode),
  };
  context.getExtension = ((name: string) =>
    name === 'WEBGL_polygon_mode' ? extension : getExtension(name)) as typeof context.getExtension;
}

/** A root's renderer, and the recorder that follows its context from before three's first call. */
function recordedRenderer(): { gl: GLProps; recorder: () => GlRecorder } {
  let recorder: GlRecorder | undefined;
  const patch = patchesContext((context) => {
    grantLimits(context);
    grantPolygonMode(context);
    recorder = new GlRecorder(context);
  });
  const gl: GLProps = (props) => {
    patch(props.canvas as HTMLCanvasElement);
    return (withRenderTargets as (props: unknown) => THREE.WebGLRenderer)(props);
  };
  return { gl, recorder: () => recorder! };
}

interface WholeFrameOptions {
  /** Gives the files `source` names. */
  loader?: ResourceLoader;
  show?: Partial<ViewShow>;
}

/** `source` as the 3D canvas mounts it on three's renderer. */
export async function mountWholeFrame(
  source: string,
  { loader, show = {} }: WholeFrameOptions = {}
): Promise<WholeFrame> {
  const { gl, recorder } = recordedRenderer();
  let renderer: THREE.WebGLRenderer | undefined;
  const canvas = (opened: string) => (
    <ViewShowProvider show={show}>
      <Canvas source={opened} onRenderer={(found) => (renderer = found)} />
    </ViewShowProvider>
  );
  const mounted = (opened: string) =>
    loader ? (
      <ResourceLoaderProvider loader={loader}>{canvas(opened)}</ResourceLoaderProvider>
    ) : (
      canvas(opened)
    );
  const root = await ReactThreeTestRenderer.create(mounted(source), { ...CANVAS_RENDERER_PROPS, gl });
  const settle = async () => {
    for (let round = 0; round < LOAD_ROUNDS; round++) {
      await settleLoads();
      await root.advanceFrames(1, 16);
    }
  };
  recorder().nameDrawsOf(renderer!);
  await settle();
  return {
    renderer: renderer!,
    scene: root.scene.instance as unknown as THREE.Scene,
    recorder: recorder(),
    open: async (opened) => {
      await root.update(mounted(opened));
      await settle();
    },
    unmount: () => root.unmount(),
  };
}

interface CanvasProps {
  source: string;
  onRenderer: (renderer: THREE.WebGLRenderer) => void;
}

function Canvas({ source, onRenderer }: CanvasProps) {
  const hierarchy = useMemo(
    () => ({
      sceneGraph: createSceneGraphFromTscnScene(new TscnParser().parse(source)),
      panelId: 'p',
      scene: openScene({ source, provider: { loadResource: async () => null } }),
    }),
    [source]
  );
  return (
    <HierarchyProvider value={hierarchy}>
      <SelectionProvider>
        <ViewportTextureProvider>
          <ViewportPassProvider>
            <TscnSceneContents key={source} />
            <RendererProbe onRenderer={onRenderer} />
          </ViewportPassProvider>
        </ViewportTextureProvider>
      </SelectionProvider>
    </HierarchyProvider>
  );
}

/** A camera ten metres off, which sees every node of `EVERY_SURFACE` and picks each LOD. */
export const cameraOnScene = (): THREE.PerspectiveCamera => cameraLookingAt({ x: 0, y: 0, z: 10 });
