import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawsGodotRows, renderInGodotRows, uprightCamera, uprightProjection } from './godotRows.js';

function perspective(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 1.5, 0.1, 100);
  camera.updateProjectionMatrix();
  return camera;
}

/** A renderer that records the clip y scale and the inverse's of the camera it draws through. */
function recordingRenderer() {
  const drawn: { clipRowScale: number; inverseRowScale: number }[] = [];
  const renderer = {
    render: (_scene: THREE.Object3D, camera: THREE.Camera) => {
      drawn.push({
        clipRowScale: camera.projectionMatrix.elements[5]!,
        inverseRowScale: camera.projectionMatrixInverse.elements[5]!,
      });
    },
  };
  return { drawn, gl: renderer as unknown as THREE.WebGLRenderer };
}

describe('renderInGodotRows', () => {
  it("draws through the camera's clip y turned", () => {
    const camera = perspective();
    const { drawn, gl } = recordingRenderer();

    renderInGodotRows(gl, new THREE.Scene(), camera);

    expect(drawn[0]!.clipRowScale).toBeLessThan(0);
  });

  it('turns the inverse with the projection, so their product stays the identity', () => {
    const camera = perspective();
    const { drawn, gl } = recordingRenderer();

    renderInGodotRows(gl, new THREE.Scene(), camera);

    expect(drawn[0]!.clipRowScale * drawn[0]!.inverseRowScale).toBeCloseTo(1, 6);
  });

  it('gives the camera back upright, even when the render throws', () => {
    const camera = perspective();
    const upright = camera.projectionMatrix.clone();
    const gl = {
      render: () => {
        throw new Error('lost context');
      },
    } as unknown as THREE.WebGLRenderer;

    expect(() => renderInGodotRows(gl, new THREE.Scene(), camera)).toThrow('lost context');
    expect(camera.projectionMatrix.equals(upright)).toBe(true);
  });
});

describe('drawsGodotRows', () => {
  it('is false for an upright camera', () => {
    expect(drawsGodotRows(perspective())).toBe(false);
  });

  it('is true inside a render in Godot rows', () => {
    const camera = perspective();
    let isTurned = false;
    const gl = { render: () => (isTurned = drawsGodotRows(camera)) } as unknown as THREE.WebGLRenderer;

    renderInGodotRows(gl, new THREE.Scene(), camera);

    expect(isTurned).toBe(true);
  });
});

describe('uprightProjection', () => {
  it('copies the projection of an upright camera as it is', () => {
    const camera = perspective();

    expect(uprightProjection(camera, new THREE.Matrix4()).equals(camera.projectionMatrix)).toBe(true);
  });

  it('gives the projection the camera has outside a render in Godot rows', () => {
    const camera = perspective();
    const upright = camera.projectionMatrix.clone();
    let seen: THREE.Matrix4 | undefined;
    const gl = {
      render: () => (seen = uprightProjection(camera, new THREE.Matrix4())),
    } as unknown as THREE.WebGLRenderer;

    renderInGodotRows(gl, new THREE.Scene(), camera);

    expect(seen!.equals(upright)).toBe(true);
  });
});

describe('uprightCamera', () => {
  it('answers an upright camera itself', () => {
    const camera = perspective();

    expect(uprightCamera(camera)).toBe(camera);
  });

  it('answers a stand-in with the upright projection and its inverse inside a render in Godot rows', () => {
    const camera = perspective();
    const upright = camera.projectionMatrix.clone();
    let seen: THREE.PerspectiveCamera | undefined;
    const gl = { render: () => (seen = uprightCamera(camera)) } as unknown as THREE.WebGLRenderer;

    renderInGodotRows(gl, new THREE.Scene(), camera);

    expect(seen!.projectionMatrix.equals(upright)).toBe(true);
    expect(seen!.projectionMatrixInverse.equals(upright.clone().invert())).toBe(true);
  });
});
