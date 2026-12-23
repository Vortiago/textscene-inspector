import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { drawSkeleton, isDrawable } from './drawable';

describe('drawSkeleton', () => {
  it('reads a skinned mesh in its own bind space', () => {
    const mesh = new THREE.SkinnedMesh();
    mesh.bind(new THREE.Skeleton([new THREE.Bone()]));
    expect(drawSkeleton(mesh)).toBe(mesh.skeleton);
  });

  it('reads the skeleton directly from points and lines until a save clears it', () => {
    const skeleton = new THREE.Skeleton([new THREE.Bone()]);
    for (const draw of [new THREE.Points(), new THREE.LineSegments()]) {
      Object.assign(draw, { godotSkeleton: skeleton });
      expect(drawSkeleton(draw)).toBe(skeleton);
      Object.assign(draw, { godotSkeleton: null });
      expect(drawSkeleton(draw)).toBeNull();
    }
  });

  it('leaves an unbound mesh and rigid children of a skin alone', () => {
    const mesh = new THREE.SkinnedMesh();
    expect(drawSkeleton(mesh)).toBeNull();
    mesh.bind(new THREE.Skeleton([new THREE.Bone()]));
    const child = new THREE.Mesh();
    mesh.add(child);
    expect(drawSkeleton(child)).toBeNull();
  });
});

describe('isDrawable', () => {
  it('holds for a mesh, a line, line segments and points', () => {
    const objects = [new THREE.Mesh(), new THREE.Line(), new THREE.LineSegments(), new THREE.Points()];

    expect(objects.map(isDrawable)).toEqual([true, true, true, true]);
  });

  it('fails for an object that draws nothing, as a group or a light', () => {
    expect([new THREE.Group(), new THREE.PointLight()].map(isDrawable)).toEqual([false, false]);
  });
});
