import * as THREE from 'three';
import { setStandIn } from '../pipeline/drawPlace.js';
import { describe, expect, it } from 'vitest';
import { skeletonWords } from './skeletonWords';

function skinnedMesh(boneAt: THREE.Vector3, bindMatrix = new THREE.Matrix4()): THREE.SkinnedMesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const root = new THREE.Bone();
  const moved = new THREE.Bone();
  moved.position.copy(boneAt);
  root.add(moved);
  const mesh = new THREE.SkinnedMesh(geometry);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.add(root);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([root, moved], [new THREE.Matrix4(), new THREE.Matrix4()]), bindMatrix);
  mesh.skeleton.update();
  return mesh;
}

const floatsOf = (words: Uint32Array) => new Float32Array(words.buffer, words.byteOffset, words.length);

describe('skeletonWords', () => {
  it('reads native lines and points in mesh space, including the children that draw their points', () => {
    const mesh = skinnedMesh(new THREE.Vector3(3, 1, 2));
    mesh.geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1], 3));
    for (const part of [new THREE.Points(mesh.geometry), new THREE.LineSegments(mesh.geometry)]) {
      Object.assign(part, { godotSkeleton: mesh.skeleton });
      const emulated = new THREE.Mesh();
      setStandIn(emulated, part, null);
      expect(skeletonWords(part)).toEqual(skeletonWords(mesh));
      expect(skeletonWords(emulated)).toEqual(skeletonWords(mesh));
    }
  });

  it('writes each bone as the top three rows of its transform, after the flag', () => {
    const floats = floatsOf(skeletonWords(skinnedMesh(new THREE.Vector3(1, 2, 3))));
    expect([...floats.slice(16, 28)]).toEqual([1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3]);
  });

  it('moves each bone into the bind space of the mesh', () => {
    const quarterTurn = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
    const floats = floatsOf(skeletonWords(skinnedMesh(new THREE.Vector3(1, 0, 0), quarterTurn)));
    const expected = [1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 1, 0];
    floats.slice(16, 28).forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 6));
  });

  it('flags a geometry with no normal as having none', () => {
    expect(floatsOf(skeletonWords(skinnedMesh(new THREE.Vector3())))[0]).toBe(0);
  });

  it('flags a geometry with a normal as having one', () => {
    const mesh = skinnedMesh(new THREE.Vector3());
    mesh.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(3), 3));
    expect(floatsOf(skeletonWords(mesh))[0]).toBe(1);
  });

  it('builds the buffer anew when the bone count changes', () => {
    const mesh = skinnedMesh(new THREE.Vector3());
    const first = skeletonWords(mesh);
    mesh.skeleton = new THREE.Skeleton([new THREE.Bone()]);
    mesh.skeleton.update();
    expect(skeletonWords(mesh)).not.toBe(first);
    expect(skeletonWords(mesh).length).toBe(16);
  });

  it('reads the bones of the skinned host for a point draw its child makes', () => {
    const mesh = skinnedMesh(new THREE.Vector3(1, 2, 3), new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    const points = new THREE.Mesh(mesh.geometry);
    setStandIn(points, mesh, null);
    expect([...floatsOf(skeletonWords(points))]).toEqual([...floatsOf(skeletonWords(mesh))]);
  });
});
