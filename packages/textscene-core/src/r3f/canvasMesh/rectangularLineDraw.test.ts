import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { rectangularLines } from '../../shaders/canvas/rectangularLines';
import { useLineDraw } from './rectangularLineDraw';

/** One segment, (0,0)-(4,0). */
function oneSegment(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 4, 0]), 2));
  return geometry;
}

const renderer = () => ({ getCurrentViewport: vi.fn() }) as unknown as THREE.WebGLRenderer;
const positionOf = (geometry: THREE.BufferGeometry) =>
  geometry.getAttribute('position') as THREE.BufferAttribute;

function lineDraw(lines: THREE.BufferGeometry, quads: THREE.BufferGeometry, beforeDraw?: () => void) {
  return renderHook(() => useLineDraw(lines, quads, beforeDraw)).result.current;
}

describe('useLineDraw of lines that no hook moves', () => {
  it('writes the viewport of the target', () => {
    const lines = oneSegment();
    const target = renderer();

    lineDraw(lines, rectangularLines(lines))(target);

    expect(target.getCurrentViewport).toHaveBeenCalledOnce();
  });
});

describe('useLineDraw of moving lines', () => {
  it('rewrites the quads once the hook before the draw moved the lines', () => {
    const lines = oneSegment();
    const quads = rectangularLines(lines);
    const position = positionOf(lines);

    lineDraw(lines, quads, () => {
      position.setX(0, 2);
      position.needsUpdate = true;
    })(renderer());

    expect(positionOf(quads).getX(0)).toBe(2);
  });

  it('leaves the quads alone while the lines stay', () => {
    const lines = oneSegment();
    const quads = rectangularLines(lines);
    const before = positionOf(quads).version;

    lineDraw(lines, quads, () => {})(renderer());

    expect(positionOf(quads).version).toBe(before);
  });

  it('gives the quads the bounds of the lines', () => {
    const lines = oneSegment();
    lines.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const quads = rectangularLines(lines);

    lineDraw(lines, quads, () => {});

    expect(quads.boundingSphere?.radius).toBe(Infinity);
  });
});
