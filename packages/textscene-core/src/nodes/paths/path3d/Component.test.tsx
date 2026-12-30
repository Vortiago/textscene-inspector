import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnNode, TscnInternalResource } from '../../../parser/types';
import { Path3D } from './Component';
import { parsePath3D } from './parser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { GizmoScene, lineMaterials, linePositions } from '../../../r3f/testing/GizmoScene';
import { godotColorToLinear } from '../../../r3f/godotColor';
import { bakeCurve3D } from '../../../resources/curves/curve3d/bake';
import { CURVE_3D } from '../../../resources/curves/curve3d/decode';
import { decodedResource } from '../../../resources/reading/decodedResource.testkit';
import { pathGizmoSegments } from './pathGizmoSegments';
import {
  describeGizmoToggle,
  describeSelectionBox,
  describeInstantiatedGizmo,
  type GizmoNodeCase,
} from '../../../r3f/testing/gizmoContract';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { useParentPath3DCurve } from '../../../r3f/contexts/Path3DCurveContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { resourceFileText } from '../../../testing/subResource';

// Straight 3-point path: (0,0,0) → (10,0,0) → (10,10,0), zero tangents.
const CURVE: TscnInternalResource = {
  id: 'Curve3D_1',
  type: 'Curve3D',
  data: {
    _data:
      '{\n"points": PackedVector3Array(0,0,0,0,0,0,0,0,0, 0,0,0,0,0,0,10,0,0, 0,0,0,0,0,0,10,10,0),\n"tilts": PackedFloat32Array(0, 0, 0)\n}',
  },
};

function pathNode(name = 'MyPath', props: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'Path3D',
    children: [],
    properties: parsePath3D({ type: 'node', attributes: { type: 'Path3D', name } }, props),
  };
}

async function gizmoLook(selectedPath: string | null, props: Record<string, string>) {
  const [material] = lineMaterials(await renderPath(selectedPath, props));
  return { color: material!.color.toArray(), opacity: material!.opacity };
}

async function renderPath(
  selectedPath: string | null,
  props: Record<string, string>,
  internalResources: TscnInternalResource[] = [CURVE],
  showGizmos = true,
  instantiated = false
) {
  return ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={internalResources} externalResources={[]}>
      <GizmoScene
        nodePath="MyPath"
        selectedPath={selectedPath}
        showGizmos={showGizmos}
        instantiated={instantiated}
      >
        <Path3D node={pathNode('MyPath', props)}>
          <NodePathProvider path="MyPath/CurveReader">
            <CurveReader />
          </NodePathProvider>
        </Path3D>
      </GizmoScene>
    </SceneResourcesProvider>
  );
}

/** Publishes the curve its Path3D parent provides, as a PathFollow3D child reads it. */
function CurveReader() {
  const curve = useParentPath3DCurve();
  return <group name="CurveReader" userData={{ hasCurve: curve !== null }} />;
}

function hasCurve(renderer: Awaited<ReturnType<typeof renderPath>>): boolean {
  const reader = renderer.scene.findByProps({ name: 'CurveReader' }).instance;
  return reader.userData['hasCurve'] === true;
}

const GIZMO_CASE: GizmoNodeCase = {
  nodePath: 'MyPath',
  drawnFor: 'every-node',
  mount: ({ selectedPath, showGizmos, instantiated }) =>
    renderPath(selectedPath, { curve: 'SubResource("Curve3D_1")' }, [CURVE], showGizmos, instantiated),
};
describeGizmoToggle('<Path3D>', GIZMO_CASE);
describeInstantiatedGizmo('<Path3D>', GIZMO_CASE);
describeSelectionBox('<Path3D>', GIZMO_CASE, null);

describe('<Path3D>', () => {
  // path_3d_editor_plugin.cpp:308-327, node_3d_editor_gizmos.cpp:299,919
  it.each([
    ['the project path colour', undefined, [0.1, 1, 0.7], 0.4, 0.12],
    ['the project path colour for an opaque black', 'Color(0, 0, 0, 1)', [0.1, 1, 0.7], 0.4, 0.12],
    ['a custom colour', 'Color(1, 0.5, 0, 0.5)', [1, 0.5, 0], 0.4, 0.1],
    ['a black that is not opaque', 'Color(0, 0, 0, 0.5)', [0, 0, 0], 0.4, 0.1],
  ] as const)('draws %s', async (_label, debug_custom_color, [r, g, b], selected, unselected) => {
    const props = { curve: 'SubResource("Curve3D_1")', ...(debug_custom_color && { debug_custom_color }) };
    const looks = await Promise.all(['MyPath', 'Other', null].map((path) => gizmoLook(path, props)));
    const color = godotColorToLinear({ r, g, b }).toArray();
    expect(looks).toEqual([
      { color, opacity: expect.closeTo(selected, 6) },
      { color, opacity: expect.closeTo(unselected, 6) },
      { color, opacity: expect.closeTo(unselected, 6) },
    ]);
  });

  it.each(['Color(1, 0.5, 0, 0)', 'Color(0, 0, 0, 0)', 'Color(1, 0.5, 0, -1)'])(
    'draws no line in %s, which has no alpha',
    async (debug_custom_color) => {
      const renderer = await renderPath('MyPath', { curve: 'SubResource("Curve3D_1")', debug_custom_color });
      expect(lineMaterials(renderer)).toHaveLength(0);
    }
  );

  it('keeps a custom colour inside an instance the edited scene does not own', async () => {
    const props = { curve: 'SubResource("Curve3D_1")', debug_custom_color: 'Color(1, 0.5, 0, 1)' };
    const [material] = lineMaterials(await renderPath('MyPath', props, [CURVE], true, true));
    expect([material!.color.toArray(), material!.opacity]).toEqual([
      godotColorToLinear({ r: 1, g: 0.5, b: 0 }).toArray(),
      0.8,
    ]);
  });

  it('draws no custom colour with the Gizmos toggle off', async () => {
    const props = { curve: 'SubResource("Curve3D_1")', debug_custom_color: 'Color(1, 0.5, 0, 1)' };
    expect(lineMaterials(await renderPath('MyPath', props, [CURVE], false))).toHaveLength(0);
  });

  it('draws the segments of the baked curve', async () => {
    const renderer = await renderPath('MyPath', { curve: 'SubResource("Curve3D_1")' });
    const curve = decodedResource(CURVE_3D, CURVE.data)!;
    expect(linePositions(renderer)).toEqual(pathGizmoSegments(bakeCurve3D(curve)));
  });

  it('draws no curve with the Gizmos toggle off, yet still provides it to a PathFollow3D child', async () => {
    const renderer = await renderPath('MyPath', { curve: 'SubResource("Curve3D_1")' }, [CURVE], false);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
    expect(hasCurve(renderer)).toBe(true);
  });

  it('draws nothing when the curve is missing, even if selected (edge)', async () => {
    const renderer = await renderPath('MyPath', {});
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
  });

  it('draws nothing when the curve SubResource is not found (edge)', async () => {
    const renderer = await renderPath('MyPath', { curve: 'SubResource("Missing")' }, []);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
  });

  // `point_count` resizes the list after `_data` loads (curve.cpp:1448-1464), so a
  // count of 1 leaves a single point and no span to draw.
  it('draws nothing when point_count truncates the curve to one point (edge)', async () => {
    const truncated: TscnInternalResource = { ...CURVE, data: { ...CURVE.data, point_count: '1' } };
    const renderer = await renderPath('MyPath', { curve: 'SubResource("Curve3D_1")' }, [truncated]);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
  });
});

/** `CURVE` as a `.tres` of its own, the curve a path names with `ExtResource("1")`. */
const CURVE_FILE = resourceFileText(CURVE);

async function renderPathFromFile() {
  const loader = loaderServing({ 'res://curve.tres': CURVE_FILE });
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={loader}>
      <SceneResourcesProvider externalResources={[{ id: '1', type: 'Curve3D', path: 'res://curve.tres' }]}>
        <GizmoScene nodePath="MyPath" selectedPath="MyPath" showGizmos>
          <Path3D node={pathNode('MyPath', { curve: 'ExtResource("1")' })}>
            <NodePathProvider path="MyPath/CurveReader">
              <CurveReader />
            </NodePathProvider>
          </Path3D>
        </GizmoScene>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return renderer;
}

describe('<Path3D> with its curve in a file', () => {
  it('provides the curve once the file loads', async () => {
    const renderer = await renderPathFromFile();
    expect(hasCurve(renderer)).toBe(true);
  });

  it('draws the curve once the file loads', async () => {
    const renderer = await renderPathFromFile();
    expect(lineMaterials(renderer)).toHaveLength(1);
  });
});
