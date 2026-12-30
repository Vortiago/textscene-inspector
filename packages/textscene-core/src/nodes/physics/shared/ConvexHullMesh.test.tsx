import { describe, expect, it } from 'vitest';
import { FLOATS_PER_SEGMENT } from '../../../godot/math/vector';
import { debugColours, lineOpacities, linePositions } from '../../../r3f/testing/GizmoScene';
import { renderSettled } from '../../../r3f/testing/renderSettled';
import { ConvexHullMesh } from './ConvexHullMesh';

const TETRAHEDRON = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
const HALF_RED = { r: 1, g: 0, b: 0, a: 0.5 };

describe('<ConvexHullMesh>', () => {
  it('draws the six edges of a tetrahedron and its fill, in its colour', async () => {
    const renderer = await renderSettled(<ConvexHullMesh points={TETRAHEDRON} color={HALF_RED} isFilled />);
    expect(linePositions(renderer)).toHaveLength(6 * FLOATS_PER_SEGMENT);
    expect(debugColours(renderer)).toEqual({ lines: ['ff0000'], fills: ['ff0000'] });
    expect(lineOpacities(renderer)).toEqual([127 / 255]);
  });

  it('draws the edges alone with no fill', async () => {
    const renderer = await renderSettled(
      <ConvexHullMesh points={TETRAHEDRON} color={HALF_RED} isFilled={false} />
    );
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(1);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('draws nothing for a single point', async () => {
    const renderer = await renderSettled(
      <ConvexHullMesh points={Float32Array.of(1, 2, 3)} color={HALF_RED} isFilled />
    );
    expect(renderer.scene.findAll(({ type }) => type === 'Mesh' || type === 'LineSegments')).toEqual([]);
  });
});
