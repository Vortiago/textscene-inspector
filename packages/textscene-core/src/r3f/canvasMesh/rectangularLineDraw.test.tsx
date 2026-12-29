import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { rectangularLines, towardAttribute } from '../../shaders/canvas/rectangularLines';
import { SNAPS_VERTICES_MACRO, vertexSnapInjection } from '../vertexSnap';
import { composeInjections } from '../materialProgramInputs';
import { LineQuadsFollow, RECTANGULAR_LINES, writeLineViewport } from './rectangularLineDraw';

/** One segment, (0,0)-(4,0). */
function oneSegment(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 4, 0]), 2));
  return geometry;
}

const positionOf = (geometry: THREE.BufferGeometry) =>
  geometry.getAttribute('position') as THREE.BufferAttribute;

describe('writeLineViewport', () => {
  it('reads the viewport of the target the line draws into', () => {
    const renderer = { getCurrentViewport: vi.fn() } as unknown as THREE.WebGLRenderer;
    writeLineViewport(renderer);
    expect(renderer.getCurrentViewport).toHaveBeenCalledOnce();
  });
});

describe('RECTANGULAR_LINES in a viewport that snaps vertices', () => {
  const SNAP = vertexSnapInjection(true)!;

  it.each([
    ['before', [SNAP, RECTANGULAR_LINES]],
    ['after', [RECTANGULAR_LINES, SNAP]],
  ])('widens a line from its snapped ends, with the snap edited in %s it', (_, injections) => {
    const shader = {
      vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader,
      uniforms: {},
    };
    const both = composeInjections(injections)!;
    both.onBeforeCompile.call(new THREE.MeshBasicMaterial(), shader);
    const at = (text: string) => shader.vertexShader.indexOf(text);
    expect(at('gl_Position.xy = snappedToGrid( transformed )')).toBeGreaterThan(0);
    expect(at('gl_Position.xy += godotOffset')).toBeGreaterThan(at('gl_Position.xy = snappedToGrid'));
    const farEnd = at(
      `#ifdef ${SNAPS_VERTICES_MACRO}\ngodotToward.xy = snappedToGrid(${towardAttribute('position')});`
    );
    expect(at(`#define ${SNAPS_VERTICES_MACRO}\n`)).toBeGreaterThan(0);
    expect(farEnd).toBeGreaterThan(at(`#define ${SNAPS_VERTICES_MACRO}\n`));
    expect(farEnd).toBeLessThan(at('vec2 godotAlong ='));
    expect(at('gl_Position.xy = snappedToGrid( transformed )')).toBeLessThan(at('vec2 godotAlong ='));
  });
});

describe('RECTANGULAR_LINES under a clip', () => {
  it('moves the point that the clip planes read with the corner', () => {
    const shader = {
      vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader,
      uniforms: {},
    };
    RECTANGULAR_LINES.onBeforeCompile.call(new THREE.MeshBasicMaterial(), shader);
    const moved = shader.vertexShader.indexOf(
      'mvPosition.xy += godotOffset / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);'
    );
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(shader.vertexShader.indexOf('#include <clipping_planes_vertex>'));
  });
});

describe('LineQuadsFollow', () => {
  async function following(lines: THREE.BufferGeometry, quads: THREE.BufferGeometry) {
    return ReactThreeTestRenderer.create(<LineQuadsFollow lines={lines} quads={quads} />);
  }

  it('rewrites the quads in the frame after the lines moved', async () => {
    const lines = oneSegment();
    const quads = rectangularLines(lines);
    const renderer = await following(lines, quads);

    positionOf(lines).setX(0, 2);
    positionOf(lines).needsUpdate = true;
    await renderer.advanceFrames(1, 0.016);

    expect(positionOf(quads).getX(0)).toBe(2);
  });

  it('leaves the quads alone while the lines stay', async () => {
    const lines = oneSegment();
    const quads = rectangularLines(lines);
    const before = positionOf(quads).version;
    const renderer = await following(lines, quads);

    await renderer.advanceFrames(1, 0.016);

    expect(positionOf(quads).version).toBe(before);
  });

  it('gives the quads the bounds of the lines', async () => {
    const lines = oneSegment();
    lines.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const quads = rectangularLines(lines);

    await following(lines, quads);

    expect(quads.boundingSphere?.radius).toBe(Infinity);
  });
});
