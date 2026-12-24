import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SkinDraw } from '../../shaders/pipeline/drawable';
import { skinnedCubeAt } from '../../shaders/spatial/skinnedCube.testkit';
import { raycastSkinnedPrimitive } from './skinnedRaycast';

function fromAbove(x: number, y: number) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, 10), new THREE.Vector3(0, 0, -1));
  ray.params.Line.threshold = ray.params.Points.threshold = 0.02;
  return ray;
}

function pointsAt(z: number): THREE.Points & SkinDraw {
  const { geometry, skeleton } = skinnedCubeAt(z);
  return Object.assign(new THREE.Points(geometry), {
    godotSkeleton: skeleton,
    raycast: raycastSkinnedPrimitive,
  });
}

describe('raycastSkinnedPrimitive', () => {
  it('keeps the nearer line hit when a posed segment joins the results', () => {
    const { geometry, skeleton } = skinnedCubeAt(-4);
    const near = new THREE.LineSegments(geometry);
    const far = Object.assign(new THREE.LineSegments(geometry), {
      godotSkeleton: skeleton,
      raycast: raycastSkinnedPrimitive,
    });
    const hits = fromAbove(0, 0).intersectObjects([near, far]);
    expect(hits).toHaveLength(2);
    expect(hits[0]!.object).toBe(near);
    expect(hits[0]!.point.z).toBeCloseTo(0);
    expect(hits[1]!.object).toBe(far);
    expect(hits[1]!.point.z).toBeCloseTo(-4);
  });

  it('picks a point in its rest pose after a save unbinds the skeleton', () => {
    const points = pointsAt(-4);
    const ray = fromAbove(-0.5, -0.5);
    expect(ray.intersectObject(points)[0]!.distance).toBeCloseTo(14.5);
    points.godotSkeleton = null;
    expect(ray.intersectObject(points)[0]!.distance).toBeCloseTo(10.5);
  });

  it('falls back to the source positions when a skin has no weights', () => {
    const points = pointsAt(-4);
    points.geometry.deleteAttribute('skinWeight');
    const [hit] = fromAbove(0.5, 0.5).intersectObject(points);
    expect(hit?.object).toBe(points);
    expect(hit?.point.z).toBeCloseTo(0.5);
  });

  it('uses the replacement indices even if a save keeps the vertex count', () => {
    const points = pointsAt(-4);
    points.geometry.setIndex([0]);
    const ray = fromAbove(-0.5, -0.5);
    expect(ray.intersectObject(points)[0]?.index).toBe(0);
    points.geometry = points.geometry.clone().setIndex([1]);
    expect(ray.intersectObject(points)).toHaveLength(0);
    expect(fromAbove(0.5, 0.5).intersectObject(points)[0]?.index).toBe(1);
  });
});
