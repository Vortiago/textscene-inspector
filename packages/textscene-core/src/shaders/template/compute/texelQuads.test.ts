import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TexelQuads } from './texelQuads.js';

const view = { width: 7, height: 5 };
const box = new THREE.Box2(new THREE.Vector2(1, 0), new THREE.Vector2(4, 2));
const tile = { x: 5, y: 4, width: 2, height: 1 };

function coveredBy(geometry: THREE.BufferGeometry): string[] {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  geometry.computeBoundingSphere();
  const ray = new THREE.Raycaster();
  const rows: string[] = [];
  for (let y = 0; y < view.height; y++) {
    let row = '';
    for (let x = 0; x < view.width; x++) {
      ray.ray.origin.set((2 * x + 1) / view.width - 1, (2 * y + 1) / view.height - 1, 1);
      row += ray.intersectObject(mesh).length ? '#' : '.';
    }
    rows.push(row);
  }
  mesh.material.dispose();
  return rows;
}

it('covers each texel of each rectangle from the bottom of an odd-sized viewport', () => {
  const quads = new TexelQuads();
  expect(coveredBy(quads.cover(view, [box, tile]))).toEqual([
    '.###...',
    '.###...',
    '.......',
    '.......',
    '.....##',
  ]);
  quads.dispose();
});

describe('reuse of the vertex buffer', () => {
  it('stops drawing regions a later dispatch no longer needs', () => {
    const quads = new TexelQuads();
    quads.cover(view, [box, tile]);
    expect(coveredBy(quads.cover(view, [box]))).toEqual([
      '.###...',
      '.###...',
      '.......',
      '.......',
      '.......',
    ]);
    expect(coveredBy(quads.cover(view, []))).toEqual(Array(5).fill('.......'));
    quads.dispose();
  });

  it('uploads new positions only when the corners move in clip space', () => {
    const quads = new TexelQuads();
    const position = quads.cover(view, [box]).getAttribute('position') as THREE.BufferAttribute;
    const initial = position.version;
    expect(quads.cover(view, [box.clone()]).getAttribute('position')).toBe(position);
    expect(position.version).toBe(initial);
    quads.cover({ ...view, width: 15 }, [box]);
    expect(position.version).toBeGreaterThan(initial);
    quads.dispose();
  });

  it('follows a rectangle reused and moved by the next view', () => {
    const quads = new TexelQuads();
    const moved = box.clone();
    quads.cover(view, [moved]);
    moved.translate(new THREE.Vector2(2, 3));
    expect(coveredBy(quads.cover(view, [moved]))).toEqual([
      '.......',
      '.......',
      '.......',
      '...###.',
      '...###.',
    ]);
    quads.dispose();
  });

  it('releases the previous GPU buffer when more tiles need space', () => {
    const quads = new TexelQuads();
    const original = quads.cover(view, [tile]).getAttribute('position');
    let released: typeof original | undefined;
    quads.addEventListener('dispose', () => {
      released = quads.getAttribute('position');
    });
    quads.cover(view, [box, tile]);
    expect(released).toBe(original);
    quads.dispose();
  });
});
