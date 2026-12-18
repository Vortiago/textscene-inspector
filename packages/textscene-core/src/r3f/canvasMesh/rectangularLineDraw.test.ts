import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { rectangularLines } from '../../shaders/canvas/rectangularLines';
import { LineDraw, useLineDraw, writeLineViewport } from './rectangularLineDraw';

/** One segment, (0,0)-(4,0). */
function oneSegment(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 4, 0]), 2));
  return geometry;
}

const RENDERER = { getCurrentViewport: () => {} } as unknown as THREE.WebGLRenderer;
const cornerX = (quads: THREE.BufferGeometry) => quads.getAttribute('position').getX(0);
const positionOf = (quads: THREE.BufferGeometry) => quads.getAttribute('position') as THREE.BufferAttribute;

describe('LineDraw', () => {
  it('rewrites the quads once the hook before the draw moved the lines', () => {
    const lines = oneSegment();
    const quads = rectangularLines(lines);
    const position = positionOf(lines);
    const draw = new LineDraw(lines, quads, () => {
      position.setX(0, 2);
      position.needsUpdate = true;
    }).draw;

    draw(RENDERER);

    expect(cornerX(quads)).toBe(2);
  });

  it('leaves the quads alone while the lines stay', () => {
    const lines = oneSegment();
    const quads = rectangularLines(lines);
    const before = positionOf(quads).version;

    new LineDraw(lines, quads, () => {}).draw(RENDERER);

    expect(positionOf(quads).version).toBe(before);
  });

  it('gives the quads the bounds of the lines', () => {
    const lines = oneSegment();
    lines.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const quads = rectangularLines(lines);

    new LineDraw(lines, quads, () => {});

    expect(quads.boundingSphere?.radius).toBe(Infinity);
  });
});

describe('useLineDraw', () => {
  it('writes the viewport alone for lines that no hook moves', () => {
    const lines = oneSegment();
    const { result } = renderHook(() => useLineDraw(lines, rectangularLines(lines), undefined));

    expect(result.current).toBe(writeLineViewport);
  });

  it('runs the hook before each draw of moving lines', () => {
    const lines = oneSegment();
    const beforeDraw = vi.fn();
    const quads = rectangularLines(lines);
    const { result } = renderHook(() => useLineDraw(lines, quads, beforeDraw));

    result.current(RENDERER);

    expect(beforeDraw).toHaveBeenCalledOnce();
  });
});
