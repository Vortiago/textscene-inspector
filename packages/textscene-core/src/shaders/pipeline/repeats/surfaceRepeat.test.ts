import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { drawSortDepth } from '../drawDepth';
import { drawRepeatsThroughSources, RepeatedDraw } from './repeatedDraw';
import { repeatMaterialOf, setRepeatInstance, setRepeatMaterial, type RepeatInstance } from './repeatSources';
import {
  fillSurfaceRepeat,
  hasNoOwnBuffers,
  REPEAT_LIGHTMAP,
  REPEAT_PROJECTOR,
  REPEAT_SOFT_SHADOW,
  RepeatView,
  SurfaceRepeat,
  type SurfaceDraw,
} from './surfaceRepeat';

const GEOMETRY = new THREE.BoxGeometry(2, 2, 2);
const SCENE = new THREE.Scene();

function material(flags = 0): THREE.Material {
  const made = new THREE.MeshBasicMaterial();
  setRepeatMaterial(made, { capacity: 93, flagsOf: () => flags });
  return made;
}

function instanceAt(z: number, drawn: THREE.Material, instance?: RepeatInstance): THREE.Mesh {
  const mesh = new THREE.Mesh(GEOMETRY, drawn);
  mesh.onBeforeRender = () => {};
  setRepeatInstance(
    mesh.onBeforeRender,
    instance ?? {
      isDrawn: () => true,
      lodIndex: () => 0,
      worldBox: (box: THREE.Box3) => void box.makeEmpty(),
    }
  );
  mesh.position.set(0, 0, z);
  mesh.updateMatrixWorld();
  return mesh;
}

/** Fills `repeat` by the rule of the draw's own material. */
function fill(repeat: SurfaceRepeat, draw: SurfaceDraw, view: RepeatView): void {
  const { geometry } = draw.object as THREE.Mesh;
  const depth = drawSortDepth(draw.object, geometry, view);
  fillSurfaceRepeat(repeat, repeatMaterialOf(draw.material)!, draw, geometry, view, depth);
}

function filled(mesh: THREE.Mesh, view: RepeatView): SurfaceRepeat {
  const repeat = new SurfaceRepeat();
  fill(repeat, { object: mesh, material: mesh.material as THREE.Material, group: null }, view);
  return repeat;
}

function viewThrough(camera: THREE.Camera): RepeatView {
  camera.updateMatrixWorld();
  const view = new RepeatView();
  view.scene = SCENE;
  view.width = 800;
  view.lookThrough(camera);
  return view;
}

const PERSPECTIVE = viewThrough(new THREE.PerspectiveCamera(70, 1, 1, 161));

describe('fillSurfaceRepeat', () => {
  it('keeps lines and points with their own bone buffers out of a repeated draw', () => {
    const skeleton = new THREE.Skeleton([new THREE.Bone()]);
    for (const part of [
      new THREE.Points(GEOMETRY, material()),
      new THREE.LineSegments(GEOMETRY, material()),
    ]) {
      part.onBeforeRender = instanceAt(-5, material()).onBeforeRender;
      const repeat = new SurfaceRepeat();
      const draw = { object: part, material: part.material, group: null };
      fill(repeat, draw, PERSPECTIVE);
      expect(repeat.canRepeat).toBe(true);
      Object.assign(part, { godotSkeleton: skeleton });
      fill(repeat, draw, PERSPECTIVE);
      expect(repeat.canRepeat).toBe(false);
    }
  });

  it.each([
    [-9, 0],
    [-11, 1],
    [-79, 7],
    [-500, 15],
  ])('puts an instance %d units ahead in depth layer %d of 16 over the far minus near', (z, layer) => {
    expect(filled(instanceAt(z, material()), PERSPECTIVE).key.depthLayer).toBe(layer);
  });

  it("measures depth from the instance's own box where it has one, as a custom AABB sets", () => {
    const farBox = new THREE.Box3(new THREE.Vector3(-1, -1, -81), new THREE.Vector3(1, 1, -77));
    const instance: RepeatInstance = {
      isDrawn: () => true,
      lodIndex: () => 0,
      worldBox: (box) => void box.copy(farBox),
    };

    expect(filled(instanceAt(-9, material(), instance), PERSPECTIVE).key.depthLayer).toBe(7);
  });

  it('measures an orthogonal depth from the near plane to the box point nearest it', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 161);

    // The box's near face is 9 units ahead, 8 past the near plane: 8 * 16 / 160 is layer 0.
    expect(filled(instanceAt(-10, material()), viewThrough(camera)).key.depthLayer).toBe(0);
    expect(filled(instanceAt(-12, material()), viewThrough(camera)).key.depthLayer).toBe(1);
  });

  it("moves the depth layer by the instance's sorting_offset (render_forward_clustered.cpp:955-957)", () => {
    const instance: RepeatInstance = {
      isDrawn: () => true,
      lodIndex: () => 0,
      worldBox: (box) => void box.makeEmpty(),
      sorting: () => ({ offset: 70, usesAabbCenter: true }),
    };

    expect(filled(instanceAt(-79, material(), instance), PERSPECTIVE).key.depthLayer).toBe(0);
  });

  it("measures the depth layer to the node's origin when the box centre is off", () => {
    const farBox = new THREE.Box3(new THREE.Vector3(-1, -1, -81), new THREE.Vector3(1, 1, -77));
    const instance: RepeatInstance = {
      isDrawn: () => true,
      lodIndex: () => 0,
      worldBox: (box) => void box.copy(farBox),
      sorting: () => ({ offset: 0, usesAabbCenter: false }),
      nodeMatrixWorld: (target) => (target.makeTranslation(0, 0, -11), true),
    };

    expect(filled(instanceAt(-500, material(), instance), PERSPECTIVE).key.depthLayer).toBe(1);
  });

  it('reads the flags the material gives the draw', () => {
    const key = filled(instanceAt(-5, material(REPEAT_PROJECTOR | REPEAT_LIGHTMAP)), PERSPECTIVE).key;

    expect([key.usesProjector, key.usesLightmap, key.usesSoftShadow]).toEqual([true, true, false]);
  });

  it('reads the soft shadow flag', () => {
    expect(filled(instanceAt(-5, material(REPEAT_SOFT_SHADOW)), PERSPECTIVE).key.usesSoftShadow).toBe(true);
  });

  it("reads the instance's LOD and cull", () => {
    const instance: RepeatInstance = {
      isDrawn: () => false,
      lodIndex: () => 2,
      worldBox: (box: THREE.Box3) => void box.makeEmpty(),
    };
    const repeat = filled(instanceAt(-5, material(), instance), PERSPECTIVE);

    expect([repeat.isDrawn, repeat.key.lodIndex]).toEqual([false, 2]);
  });

  it('numbers the surface by its draw group', () => {
    const geometry = new THREE.BoxGeometry();
    const mesh = new THREE.Mesh(geometry, [material(), material()]);
    const repeat = new SurfaceRepeat();
    const draw = {
      object: mesh,
      material: (mesh.material as THREE.Material[])[1]!,
      group: geometry.groups[3]!,
    };

    fill(repeat, draw, PERSPECTIVE);

    expect(repeat.key.surfaceIndex).toBe(3);
  });

  it('numbers each surface of a geometry without a scan of its groups for each draw', () => {
    const geometry = new THREE.BoxGeometry();
    const mesh = new THREE.Mesh(geometry, [material(), material()]);
    const indexOf = vi.spyOn(geometry.groups, 'indexOf');

    const indexes = geometry.groups.map((group) => {
      const repeat = new SurfaceRepeat();
      fill(repeat, { object: mesh, material: material(), group }, PERSPECTIVE);
      return repeat.key.surfaceIndex;
    });

    expect([indexes, indexOf.mock.calls.length]).toEqual([[0, 1, 2, 3, 4, 5], 0]);
  });

  it('numbers a group added after the first draw, and one put in place of another', () => {
    const geometry = new THREE.BoxGeometry();
    const mesh = new THREE.Mesh(geometry, [material(), material()]);
    const indexOfGroup = (group: THREE.GeometryGroup) => {
      const repeat = new SurfaceRepeat();
      fill(repeat, { object: mesh, material: material(), group }, PERSPECTIVE);
      return repeat.key.surfaceIndex;
    };
    indexOfGroup(geometry.groups[0]!);
    geometry.addGroup(0, 3, 1);
    const replaced = { start: 0, count: 3, materialIndex: 0 };
    geometry.groups[2] = replaced;

    expect([indexOfGroup(geometry.groups[6]!), indexOfGroup(replaced)]).toEqual([6, 2]);
  });

  it("numbers a draw of the whole geometry apart from its first group's", () => {
    const geometry = new THREE.BoxGeometry();
    const mesh = new THREE.Mesh(geometry, material());
    const repeat = new SurfaceRepeat();

    fill(repeat, { object: mesh, material: mesh.material, group: null }, PERSPECTIVE);

    expect(repeat.key.surfaceIndex).not.toBe(0);
  });

  it('repeats no instance without its own draw hooks', () => {
    const mesh = new THREE.Mesh(GEOMETRY, material());

    expect(filled(mesh, PERSPECTIVE)!.canRepeat).toBe(false);
  });

  it('repeats a surface in a render nested in a run that draws through its geometry', () => {
    const mesh = instanceAt(-5, material());
    const canRepeat: boolean[] = [];
    const renderer = {
      render: () => void canRepeat.push(filled(mesh, PERSPECTIVE).canRepeat),
      renderBufferDirect: () => renderer.render(null!, null!),
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(renderer);
    const run = new RepeatedDraw(GEOMETRY);
    run.start(mesh, 0);

    renderer.renderBufferDirect(null!, SCENE, run.geometry, mesh.material as THREE.Material, mesh, null!);

    expect(canRepeat).toEqual([true]);
  });

  it('repeats no instanced geometry of its own', () => {
    const mesh = instanceAt(-5, material());
    mesh.geometry = new THREE.InstancedBufferGeometry();

    expect(filled(mesh, PERSPECTIVE).canRepeat).toBe(false);
  });

  it('repeats no surface with blend shapes', () => {
    const geometry = new THREE.BoxGeometry();
    geometry.morphAttributes.position = [geometry.attributes.position!.clone()];
    const mesh = instanceAt(-5, material());
    mesh.geometry = geometry;

    expect(filled(mesh, PERSPECTIVE)!.canRepeat).toBe(false);
  });
});

describe('RepeatView', () => {
  it("looks along the camera's world matrix as the render left it, recomputing none", () => {
    const camera = new THREE.PerspectiveCamera();
    camera.matrixWorld.makeRotationY(Math.PI / 2);
    const view = new RepeatView();

    view.lookThrough(camera);

    expect(view.forward.x).toBeCloseTo(-1);
  });

  it("reads the near and far planes from the projection, not the camera's fields", () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 2, 42);
    camera.near = 5;
    const view = new RepeatView();

    view.lookThrough(camera);

    expect(view.near).toBeCloseTo(2);
    expect(view.zMax).toBeCloseTo(40);
  });

  it.each([
    ['perspective', new THREE.PerspectiveCamera(60, 1, 2, 42)],
    ['orthographic', new THREE.OrthographicCamera(-1, 1, 1, -1, 2, 42)],
  ])('reads the same planes from a reversed %s projection', (_kind, camera) => {
    Object.assign(camera, { _reversedDepth: true });
    camera.updateProjectionMatrix();
    const view = new RepeatView();

    view.lookThrough(camera);

    expect(view.near).toBeCloseTo(2);
    expect(view.zMax).toBeCloseTo(40);
  });

  it('reads an orthogonal projection from a camera of no orthographic class', () => {
    const camera = new THREE.Camera();
    camera.projectionMatrix.makeOrthographic(-1, 1, 1, -1, 1, 11);
    const view = new RepeatView();

    view.lookThrough(camera);

    expect(view.isOrthogonal).toBe(true);
    expect(view.zMax).toBeCloseTo(10);
  });
});

describe('hasNoOwnBuffers', () => {
  it('permits ordinary geometry shared between meshes', () => {
    expect(hasNoOwnBuffers(new THREE.Mesh(GEOMETRY), GEOMETRY)).toBe(true);
  });

  it('leaves an instanced geometry on a regular mesh to its own draw', () => {
    const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry());
    expect(hasNoOwnBuffers(mesh, mesh.geometry)).toBe(false);
  });

  it('excludes blend shapes that affect only normals', () => {
    const geometry = new THREE.BoxGeometry();
    geometry.morphAttributes.normal = [geometry.getAttribute('normal').clone()];
    expect(hasNoOwnBuffers(new THREE.Mesh(geometry), geometry)).toBe(false);
  });
});
