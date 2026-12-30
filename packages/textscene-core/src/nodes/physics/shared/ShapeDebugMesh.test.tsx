import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { isEditorHelper } from '../../../r3f/editorHelpers';
import { drawPlaceOf } from '../../../shaders/pipeline/drawPlace';
import { repeatInstanceOf } from '../../../shaders/pipeline/repeats/repeatSources';
import { ShapeDebugMesh } from './ShapeDebugMesh';

const LINES = new Float32Array([0, 0, 0, 0, 0, 3]);
const TRIANGLE = [0, 0, 0, 0, 1, 0, 1, 0, 0];
const FACES = new Float32Array(TRIANGLE);
const RED = { r: 1, g: 0, b: 0, a: 1 };

/** The drawn objects at `x`, the lines before the fill, each absent where it draws nothing. */
async function drawn(lines: Float32Array, faces: Float32Array | null, { x = 0, color = RED } = {}) {
  const { scene } = await ReactThreeTestRenderer.create(
    <group position={[x, 0, 0]}>
      <ShapeDebugMesh lines={lines} faces={faces} color={color} />
    </group>
  );
  scene.instance.updateMatrixWorld();
  const only = (type: string) => scene.findAllByType(type)[0]?.instance as unknown;
  return {
    lines: only('LineSegments') as THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>,
    fill: only('Mesh') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>,
  };
}

function parentsOf(object: THREE.Object3D): THREE.Object3D[] {
  return object.parent ? [object.parent, ...parentsOf(object.parent)] : [];
}

describe('<ShapeDebugMesh>', () => {
  // scene_tree.cpp:1019-1038
  it('draws both parts blended, with no depth write, no fog and the depth test', async () => {
    const { lines, fill } = await drawn(LINES, FACES);
    for (const { material } of [lines, fill]) {
      expect(material).toMatchObject({ transparent: true, depthWrite: false, depthTest: true, fog: false });
    }
  });

  it('draws at the priority of the debug material, under no group with an order of its own', async () => {
    const { lines, fill } = await drawn(LINES, FACES);
    expect([lines.renderOrder, fill.renderOrder]).toEqual([-127, -127]);
    expect(parentsOf(fill).filter(({ renderOrder }) => renderOrder !== 0)).toEqual([]);
  });

  it.each([
    [0, 0, 0],
    [1, 255, 15],
    [2, 255, 31],
  ])('stores an alpha of %f as %i on the lines and %i on the fill', async (a, line, face) => {
    const { lines, fill } = await drawn(LINES, FACES, { color: { ...RED, a } });
    expect([lines, fill].map(({ material }) => material.opacity * 255)).toEqual([line, face]);
  });

  it('shows the front of a clockwise triangle and culls its back', async () => {
    const { fill } = await drawn(LINES, FACES);
    expect(fill.material.side).toBe(THREE.BackSide);
    expect(Array.from(fill.geometry.getAttribute('position').array)).toEqual(TRIANGLE);
  });

  it('places the fill as the surface after the lines of one instance', async () => {
    const { lines, fill } = await drawn(LINES, FACES);
    expect([lines, fill].map(drawPlaceOf)).toEqual([
      { pass: 0, surfaceIndices: [0] },
      { pass: 0, surfaceIndices: [1] },
    ]);
    expect(repeatInstanceOf(lines)).toBeDefined();
    expect(repeatInstanceOf(lines)).toBe(repeatInstanceOf(fill));
  });

  it('sorts by the world box of the lines and the fill together', async () => {
    const { lines } = await drawn(LINES, FACES, { x: 5 });
    const box = new THREE.Box3();
    repeatInstanceOf(lines)!.worldBox(box);
    expect(box).toEqual(new THREE.Box3(new THREE.Vector3(5, 0, 0), new THREE.Vector3(6, 1, 3)));
  });

  it('sorts by the box of the parts drawn now, on the hook it first drew with', async () => {
    const mesh = (faces: Float32Array | null) => <ShapeDebugMesh lines={LINES} faces={faces} color={RED} />;
    const { scene, update } = await ReactThreeTestRenderer.create(mesh(FACES));
    const lines = scene.findByType('LineSegments').instance as unknown as THREE.LineSegments;
    const hook = lines.onBeforeRender;
    await update(mesh(null));
    const box = new THREE.Box3();
    repeatInstanceOf(lines)!.worldBox(box);
    expect(lines.onBeforeRender).toBe(hook);
    expect(box).toEqual(new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 3)));
  });

  it('is an editor helper whose fill no pick hits', async () => {
    const { lines, fill } = await drawn(LINES, FACES);
    expect(isEditorHelper(lines.parent!)).toBe(true);
    const hitsFrom = (z: number) =>
      new THREE.Raycaster(
        new THREE.Vector3(0.2, 0.2, z),
        new THREE.Vector3(0, 0, -Math.sign(z))
      ).intersectObject(fill);
    expect([hitsFrom(-5), hitsFrom(5)]).toEqual([[], []]);
  });

  it('draws the finite triangles beside one with a NaN vertex', async () => {
    const spoilt = [NaN, 0, 0, 0, 1, 0, 1, 0, 0];
    const { fill } = await drawn(LINES, new Float32Array([...spoilt, ...TRIANGLE]));
    expect(Array.from(fill.geometry.getAttribute('position').array)).toEqual(TRIANGLE);
  });

  it('draws the lines alone with no faces', async () => {
    const { lines, fill } = await drawn(LINES, null);
    expect(lines).toBeDefined();
    expect(fill).toBeUndefined();
  });

  // shape_3d.cpp:109
  it('draws no face for a shape with no line', async () => {
    const { lines, fill } = await drawn(new Float32Array(0), FACES);
    expect([lines, fill]).toEqual([undefined, undefined]);
  });
});
