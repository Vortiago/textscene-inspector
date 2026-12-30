import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { FLOATS_PER_SEGMENT } from '../../../godot/math/vector';
import { lineOpacities, linePositions } from '../../../r3f/testing/GizmoScene';
import { settlePendingLoads } from '../../../r3f/testing/settleLoads';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { createPendingProbe } from '../../../resources/testing/pendingProbe';
import { ConvexHullMesh } from './ConvexHullMesh';

const TETRAHEDRON = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
const HALF_RED = { r: 1, g: 0, b: 0, a: 0.5 };

/** `mesh` once the lazy hull builder has loaded. */
async function drawn(mesh: React.ReactElement) {
  const probe = createPendingProbe();
  const tree = (
    <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
      <probe.Probe />
      {mesh}
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree);
  await settlePendingLoads(probe);
  await renderer.update(tree);
  return renderer;
}

describe('<ConvexHullMesh>', () => {
  it('draws the six edges of a tetrahedron and its fill, in its colour', async () => {
    const renderer = await drawn(<ConvexHullMesh points={TETRAHEDRON} color={HALF_RED} isFilled />);
    expect(linePositions(renderer)).toHaveLength(6 * FLOATS_PER_SEGMENT);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(1);
    expect(lineOpacities(renderer)).toEqual([127 / 255]);
  });

  it('draws the edges alone with no fill', async () => {
    const renderer = await drawn(<ConvexHullMesh points={TETRAHEDRON} color={HALF_RED} isFilled={false} />);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(1);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('draws nothing for a single point', async () => {
    const renderer = await drawn(
      <ConvexHullMesh points={Float32Array.of(1, 2, 3)} color={HALF_RED} isFilled />
    );
    expect(renderer.scene.findAll(({ type }) => type === 'Mesh' || type === 'LineSegments')).toEqual([]);
  });
});
