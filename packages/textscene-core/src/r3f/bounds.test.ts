/**
 * A skinned mesh's selection box tracks the rendered model. `setFromObject`
 * prefers the posed `SkinnedMesh.boundingBox`, which a cloned GLTF mesh holds in
 * a corrupted frame, so its box collapses to the origin.
 */
import * as THREE from 'three';
import { describe, it, expect } from 'vitest';
import {
  boxlessUserData,
  computeWorldBoundingBox,
  drawnWorldBox,
  drawsInstances,
  scaleBox,
  setGeometryBoxBound,
  godotAabbUserData,
} from './bounds.js';
import { editorHelperUserData, nodeIconUserData } from './editorHelpers.js';
import { drawRepeatsThroughSources, RepeatedDraw } from '../shaders/pipeline/repeats/repeatedDraw.js';
import { GLTF_MODE_TRIANGLES } from '../godot/import/gltf.js';
import { placeSkinnedMesh } from '../resources/formats/glb/testing/placeSkinnedMesh.js';
import { cloneWithMaterials, createGLBMesh } from '../resources/formats/glb/glbProcessing.js';
import { applyRootScale } from '../resources/formats/glb/rootScale.js';
import { NO_SIDECAR } from '../resources/formats/glb/testing/noSidecar.js';
import { skinnedRigGlb } from '../resources/formats/glb/testing/skinnedRigGlb.js';
import { setDrawPlace } from '../shaders/pipeline/drawPlace.js';

function unitBoxGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(2, 2, 2); // local AABB: (-1,-1,-1)..(1,1,1)
  geo.computeBoundingBox();
  return geo;
}

describe('computeWorldBoundingBox', () => {
  it('bounds a plain mesh at its world position', () => {
    const mesh = new THREE.Mesh(unitBoxGeometry(), new THREE.MeshBasicMaterial());
    const parent = new THREE.Group();
    parent.position.set(10, -3, 4);
    parent.add(mesh);

    const center = computeWorldBoundingBox(parent).getCenter(new THREE.Vector3());
    expect(center.x).toBeCloseTo(10, 5);
    expect(center.y).toBeCloseTo(-3, 5);
    expect(center.z).toBeCloseTo(4, 5);
  });

  const instancedMesh = () => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(0, -4, 0), new THREE.Vector3(8, 0, 0));
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  };

  it('bounds a mesh marked by setGeometryBoxBound over an instanced geometry by its geometry box', () => {
    const mesh = instancedMesh();
    setGeometryBoxBound(mesh, true);

    expect(computeWorldBoundingBox(mesh)).toEqual(mesh.geometry.boundingBox);
  });

  it('gives an unmarked plain mesh over an instanced geometry no box, as one instance is not the draw', () => {
    expect(computeWorldBoundingBox(instancedMesh()).isEmpty()).toBe(true);
  });

  it('uses the geometry (bind) box for a SkinnedMesh, ignoring a corrupt cached SkinnedMesh.boundingBox', () => {
    const skinned = new THREE.SkinnedMesh(unitBoxGeometry(), new THREE.MeshBasicMaterial());
    // Mimic the GLTF-clone bug: a posed/cached box in a far-away frame.
    skinned.boundingBox = new THREE.Box3(new THREE.Vector3(100, 100, 100), new THREE.Vector3(102, 102, 102));

    const parent = new THREE.Group();
    parent.position.set(-9.5, -3.84, 3.93); // the platformer Player's instance origin
    parent.add(skinned);
    parent.updateWorldMatrix(true, true);

    // It tracks the rendered position through geometry.boundingBox.
    const ours = computeWorldBoundingBox(parent).getCenter(new THREE.Vector3());
    expect(ours.x).toBeCloseTo(-9.5, 5);
    expect(ours.y).toBeCloseTo(-3.84, 5);
    expect(ours.z).toBeCloseTo(3.93, 5);

    // The three.js behaviour this works around: setFromObject uses the corrupt
    // SkinnedMesh.boundingBox and lands far from the model.
    const broken = new THREE.Box3().setFromObject(parent).getCenter(new THREE.Vector3());
    expect(broken.distanceTo(ours)).toBeGreaterThan(50);
  });

  it('unions multiple meshes across the subtree', () => {
    const parent = new THREE.Group();
    const a = new THREE.Mesh(unitBoxGeometry(), new THREE.MeshBasicMaterial());
    a.position.set(-5, 0, 0);
    const b = new THREE.Mesh(unitBoxGeometry(), new THREE.MeshBasicMaterial());
    b.position.set(5, 0, 0);
    parent.add(a, b);

    const box = computeWorldBoundingBox(parent);
    expect(box.min.x).toBeCloseTo(-6, 5); // -5 - 1
    expect(box.max.x).toBeCloseTo(6, 5); //  5 + 1
  });

  it('unions every instance of an InstancedMesh (a Godot GridMap frames the whole grid, not one base tile)', () => {
    // InstancedMesh.boundingBox starts null. The box must come from the instance
    // matrices, or the grid collapses to one tile at 0.
    const mesh = new THREE.InstancedMesh(unitBoxGeometry(), new THREE.MeshBasicMaterial(), 2);
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-5, 0, 0));
    mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;

    const box = computeWorldBoundingBox(mesh);
    expect(box.min.x).toBeCloseTo(-6, 5); // -5 - 1
    expect(box.max.x).toBeCloseTo(6, 5); //  5 + 1
  });

  it('leaves out the subtree of a descendant the caller skips', () => {
    const parent = new THREE.Group();
    parent.add(new THREE.Mesh(unitBoxGeometry(), new THREE.MeshBasicMaterial()));
    const skipped = new THREE.Group();
    skipped.position.set(50, 0, 0);
    skipped.add(new THREE.Mesh(unitBoxGeometry(), new THREE.MeshBasicMaterial()));
    parent.add(skipped);

    const box = computeWorldBoundingBox(parent, new THREE.Box3(), (child) => child === skipped);

    expect(box.max.x).toBeCloseTo(1, 5);
  });

  it('returns an empty box when no descendant has geometry', () => {
    const parent = new THREE.Group();
    parent.add(new THREE.Object3D(), new THREE.Group());
    expect(computeWorldBoundingBox(parent).isEmpty()).toBe(true);
  });

  it('bounds a skinned mesh below a Skeleton3D at its Godot node transform, not three’s world matrix', () => {
    const frame = new THREE.Group();
    frame.position.set(10, 0, 0);
    const hip = new THREE.Bone();
    const skinned = new THREE.SkinnedMesh(unitBoxGeometry(), new THREE.MeshBasicMaterial());
    frame.add(hip, skinned);
    skinned.bind(new THREE.Skeleton([hip]), new THREE.Matrix4());
    placeSkinnedMesh(skinned);
    skinned.position.set(0, 4, 0);
    const scene = new THREE.Scene();
    scene.add(frame);
    frame.scale.setScalar(2);

    const center = computeWorldBoundingBox(scene).getCenter(new THREE.Vector3());

    // The frame at (10, 0, 0) scaled by 2, times the mesh at (0, 4, 0): (10, 8, 0).
    expect(center.toArray()).toEqual([10, 8, 0]);
  });

  it('bounds a skinned mesh below a Skeleton3D the same with a pass that draws it again', () => {
    const frame = new THREE.Group();
    frame.position.set(10, 0, 0);
    const hip = new THREE.Bone();
    const skinned = new THREE.SkinnedMesh(unitBoxGeometry(), new THREE.MeshBasicMaterial());
    frame.add(hip, skinned);
    skinned.bind(new THREE.Skeleton([hip]), new THREE.Matrix4());
    placeSkinnedMesh(skinned);
    const pass = new THREE.SkinnedMesh(skinned.geometry, new THREE.MeshBasicMaterial());
    setDrawPlace(pass, { pass: 1 });
    skinned.add(pass);

    expect(computeWorldBoundingBox(frame).min.x).toBe(9);
  });
});

/** A node icon quad, the mesh whose size follows the camera. */
function iconMesh(): THREE.Mesh {
  const icon = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshBasicMaterial());
  icon.userData = nodeIconUserData();
  return icon;
}

describe('computeWorldBoundingBox: a node icon', () => {
  it('adds nothing to the box of its node, whose size follows the camera', () => {
    const node = new THREE.Group();
    node.add(new THREE.Mesh(unitBoxGeometry(), new THREE.MeshBasicMaterial()));
    const icon = iconMesh();
    icon.position.set(50, 0, 0);
    node.add(icon);

    expect(computeWorldBoundingBox(node).max.x).toBe(1);
  });

  it('bounds nothing when the icon is all the node holds', () => {
    const node = new THREE.Group();
    node.add(iconMesh());

    expect(computeWorldBoundingBox(node).isEmpty()).toBe(true);
  });
});

describe('computeWorldBoundingBox of a boxless draw', () => {
  // `CPUParticles3D::get_aabb` is `AABB()` (`cpu_particles_3d.cpp:43-45`).
  it('leaves out a draw whose node gives the editor no box', () => {
    const drawn = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    drawn.userData = boxlessUserData();
    expect(computeWorldBoundingBox(new THREE.Group().add(drawn)).isEmpty()).toBe(true);
  });
});

describe('computeWorldBoundingBox: editor chrome', () => {
  // The selection box of Godot unions `get_aabb` alone (`node_3d_editor_plugin.cpp:5029-5065`).
  it('leaves out a gizmo subtree, whatever it draws', () => {
    const node = new THREE.Group();
    const gizmo = new THREE.Group();
    gizmo.userData = editorHelperUserData();
    gizmo.add(new THREE.Mesh(unitBoxGeometry(), new THREE.MeshBasicMaterial()));
    node.add(gizmo);

    expect(computeWorldBoundingBox(node).isEmpty()).toBe(true);
  });
});

describe('computeWorldBoundingBox: an explicit Godot AABB', () => {
  it('bounds the box of a node under its transform', () => {
    const node = new THREE.Group();
    node.position.set(10, 0, 0);
    node.scale.set(2, 1, 1);
    const aabb = new THREE.Object3D();
    aabb.userData = godotAabbUserData({ position: { x: -1, y: -2, z: -3 }, size: { x: 2, y: 4, z: 6 } });
    node.add(aabb);

    const box = computeWorldBoundingBox(node);

    expect(box.min.toArray()).toEqual([8, -2, -3]);
    expect(box.max.toArray()).toEqual([12, 2, 3]);
  });

  it('bounds nothing for an AABB with no surface', () => {
    const aabb = new THREE.Object3D();
    aabb.userData = godotAabbUserData({ position: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } });

    expect(computeWorldBoundingBox(new THREE.Group().add(aabb)).isEmpty()).toBe(true);
  });
});

describe('drawsInstances', () => {
  const instancedGeometry = () => new THREE.InstancedBufferGeometry();
  it.each<[string, () => THREE.Object3D, boolean]>([
    ['a mesh', () => new THREE.Mesh(new THREE.BoxGeometry()), false],
    ['an instanced mesh', () => new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 2), true],
    ['a batched mesh', () => new THREE.BatchedMesh(1, 8), true],
    ['a mesh over instanced geometry', () => new THREE.Mesh(instancedGeometry()), true],
    ['points over instanced geometry', () => new THREE.Points(instancedGeometry()), true],
    ['an object with no geometry', () => new THREE.Group(), false],
  ])('%s', (_, object, expected) => {
    expect(drawsInstances(object())).toBe(expected);
  });

  it('does not hold for a member of a repeated draw while three draws its source instanced', () => {
    const member = new THREE.Mesh(unitBoxGeometry());
    const run = new RepeatedDraw(member.geometry);
    run.start(member, 0);
    let isInstanced = true;
    const renderer = {
      renderBufferDirect: () => void (isInstanced = drawsInstances(member)),
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(renderer);

    renderer.renderBufferDirect(null!, null!, run.geometry, null!, member, null!);

    expect(isInstanced).toBe(false);
  });
});

describe('drawnWorldBox of a draw at the origin', () => {
  it('bounds every instance of an instanced mesh, not the one instance of its geometry', () => {
    const mesh = new THREE.InstancedMesh(unitBoxGeometry(), undefined, 2);
    mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(14, 0, 0));

    expect(drawnWorldBox(mesh, new THREE.Box3())?.max.x).toBe(15);
  });

  it('gives nothing for a mesh over instanced geometry, as one instance is not the draw', () => {
    expect(drawnWorldBox(new THREE.Mesh(new THREE.InstancedBufferGeometry()), new THREE.Box3())).toBeNull();
  });

  it('bounds a mesh marked by setGeometryBoxBound by its geometry box', () => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(0, -4, 0), new THREE.Vector3(8, 0, 0));
    const mesh = new THREE.Mesh(geometry);
    setGeometryBoxBound(mesh, true);

    expect(drawnWorldBox(mesh, new THREE.Box3())).toEqual(geometry.boundingBox);
  });
});

describe('computeWorldBoundingBox of a rig whose import bakes a root scale', () => {
  it.each([
    ['one skinned surface', {}],
    ['two skinned surfaces', { primitives: 2 }],
    ['one surface without weights', { primitives: 0, unskinnedModes: [GLTF_MODE_TRIANGLES] }],
    ['surfaces of both kinds', { unskinnedModes: [GLTF_MODE_TRIANGLES] }],
  ])('bounds a mesh of %s at the size it draws', async (_, surfaces) => {
    const rig = await createGLBMesh(skinnedRigGlb([0, 0, 0], { isBare: true, ...surfaces }), NO_SIDECAR);
    applyRootScale(rig, { scale: 0.5, bake: true });
    const model = cloneWithMaterials(rig);
    model.position.x = 10;
    model.updateMatrixWorld(true);
    const { min, max } = computeWorldBoundingBox(model)!;
    expect([min.toArray(), max.toArray()]).toEqual([
      [10, 0, 0],
      [10.5, 0.5, 0],
    ]);
  });
});

describe('scaleBox', () => {
  const box = () => new THREE.Box3(new THREE.Vector3(-1, 0, 2), new THREE.Vector3(1, 4, 6));
  const scaled = (factor: number) => {
    const target = box();
    scaleBox(target, factor);
    return target;
  };

  it('scales both corners about the origin', () => {
    const { min, max } = scaled(0.5);
    expect([min.toArray(), max.toArray()]).toEqual([
      [-0.5, 0, 1],
      [0.5, 2, 3],
    ]);
  });

  it('keeps the box for a factor of 1', () => {
    expect(scaled(1).equals(box())).toBe(true);
  });

  it('keeps an empty box empty (edge case)', () => {
    const empty = new THREE.Box3();
    scaleBox(empty, 2);
    expect(empty.isEmpty()).toBe(true);
  });
});

describe('drawnWorldBox', () => {
  it('places a skinned mesh below a skeleton frame by its Godot node, not by the three world matrix', () => {
    const frame = new THREE.Group();
    frame.position.set(5, 0, 0);
    const hip = new THREE.Bone();
    const mesh = new THREE.SkinnedMesh(unitBoxGeometry(), new THREE.MeshBasicMaterial());
    frame.add(hip, mesh);
    mesh.bind(new THREE.Skeleton([hip]), new THREE.Matrix4());
    const scene = new THREE.Scene();
    scene.add(frame);
    scene.updateMatrixWorld(true);
    placeSkinnedMesh(mesh);
    scene.updateMatrixWorld(true);

    expect(drawnWorldBox(mesh, new THREE.Box3())?.min.x).toBeCloseTo(4);
  });

  it('gives nothing for an object with no geometry', () => {
    expect(drawnWorldBox(new THREE.Object3D(), new THREE.Box3())).toBeNull();
  });
});
