import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  drawsGodotRows,
  installGodotRowFaces,
  renderInGodotRows,
  uprightCamera,
  uprightProjection,
} from './godotRows.js';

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

  it('keeps the camera turned around a render in Godot rows inside it, through the same camera', () => {
    const camera = perspective();
    const turned: boolean[] = [];
    const gl = {
      render: () => {
        if (turned.push(drawsGodotRows(camera)) === 1) renderInGodotRows(gl, new THREE.Scene(), camera);
        turned.push(drawsGodotRows(camera));
      },
    } as unknown as THREE.WebGLRenderer;

    renderInGodotRows(gl, new THREE.Scene(), camera);

    expect(turned).toEqual([true, true, true, true]);
    expect(drawsGodotRows(camera)).toBe(false);
  });

  it.each(['a stand-in', 'a copy'])(
    'draws as it is through %s of a camera that is turned already',
    (kind) => {
      const camera = perspective();
      const scales: number[][] = [];
      const scalesOf = (...cameras: THREE.Camera[]) =>
        cameras.flatMap(({ projectionMatrix, projectionMatrixInverse }) => [
          Math.sign(projectionMatrix.elements[5]!),
          Math.sign(projectionMatrixInverse.elements[5]!),
        ]);
      const gl = {
        render: (_scene: THREE.Object3D, drawn: THREE.Camera) => {
          scales.push(scalesOf(drawn, camera));
          if (scales.length > 1) return;
          const other =
            kind === 'a copy' ? camera.clone() : (Object.create(camera) as THREE.PerspectiveCamera);
          other.projectionMatrix = camera.projectionMatrix.clone();
          renderInGodotRows(gl, new THREE.Scene(), other);
        },
      } as unknown as THREE.WebGLRenderer;

      renderInGodotRows(gl, new THREE.Scene(), camera);

      expect(scales).toEqual([Array(4).fill(-1), Array(4).fill(-1)]);
      expect(scalesOf(camera)).toEqual([1, 1]);
    }
  );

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

  it('retains the upright lens across pose edits and replaces it for a changed projection', () => {
    const camera = perspective();
    const other = perspective();
    function read(view: THREE.PerspectiveCamera) {
      let seen: THREE.PerspectiveCamera | undefined;
      const gl = { render: () => (seen = uprightCamera(view)) } as unknown as THREE.WebGLRenderer;
      renderInGodotRows(gl, new THREE.Scene(), view);
      return seen!;
    }
    const first = read(camera);
    const original = first.projectionMatrix.clone();
    expect(read(other)).not.toBe(first);
    camera.position.set(1, -2, 3);
    camera.updateMatrixWorld();
    const moved = read(camera);
    expect(moved === first).toBe(true);
    expect(moved.matrixWorld).toBe(camera.matrixWorld);
    camera.setViewOffset(999, 723, 25, 43, 317, 257);
    const edited = read(camera);
    expect(edited).not.toBe(first);
    expect(edited.projectionMatrix).toEqual(camera.projectionMatrix);
    expect(edited.projectionMatrixInverse).toEqual(camera.projectionMatrix.clone().invert());
    expect(first.projectionMatrix).toEqual(original);
    expect(read(camera) === edited).toBe(true);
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

/** A renderer whose one draw hands the material state the front face three works out for an upright mesh. */
function faceRecordingRenderer(material: THREE.Material = new THREE.MeshBasicMaterial(), onDraw = () => {}) {
  const frontFaces: boolean[] = [];
  const recordingState = () => ({
    setMaterial: (_material: THREE.Material, frontFaceCW: boolean) => frontFaces.push(frontFaceCW),
  });
  const domElement = new EventTarget();
  const renderer = {
    state: recordingState(),
    domElement,
    renderBufferDirect: (
      _camera: THREE.Camera,
      _scene: unknown,
      _geometry: unknown,
      drawn: THREE.Material
    ) => {
      onDraw();
      renderer.state.setMaterial(drawn, false, 0);
    },
    render: (scene: THREE.Scene, camera: THREE.Camera) =>
      renderer.renderBufferDirect(camera, scene, new THREE.BufferGeometry(), material, new THREE.Mesh(), {
        start: 0,
        count: Infinity,
      }),
  } as unknown as THREE.WebGLRenderer;
  /** As three's restore does: a new state object, then the event. */
  const restoreContext = () => {
    (renderer as { state: unknown }).state = recordingState();
    domElement.dispatchEvent(new Event('webglcontextrestored'));
  };
  return { renderer, frontFaces, restoreContext };
}

describe('installGodotRowFaces', () => {
  it('turns the front face on a headless renderer, which has no canvas', () => {
    const { renderer, frontFaces } = faceRecordingRenderer();
    (renderer as { domElement: unknown }).domElement = undefined;
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([true]);
  });

  it('turns the front face of a draw in a render in Godot rows', () => {
    const { renderer, frontFaces } = faceRecordingRenderer();
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([true]);
  });

  it('turns the front face of a draw around a render inside it, in Godot rows or not', () => {
    const inside = [
      () => renderer.render(new THREE.Scene(), perspective()),
      () => renderInGodotRows(renderer, new THREE.Scene(), perspective()),
    ];
    const { renderer, frontFaces } = faceRecordingRenderer(undefined, () => inside.pop()?.());
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([false, true, true]);
  });

  it('turns the front face of a draw through a stand-in of the turned camera, as a jittered sample draws', () => {
    const camera = perspective();
    const inside = [
      () => {
        const standIn = Object.create(camera) as THREE.PerspectiveCamera;
        standIn.projectionMatrix = camera.projectionMatrix.clone();
        renderer.render(new THREE.Scene(), standIn);
      },
    ];
    const { renderer, frontFaces } = faceRecordingRenderer(undefined, () => inside.pop()?.());
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), camera);

    expect(frontFaces).toEqual([true, true]);
  });

  it('turns the front face of a draw through a camera that copied the turned lens, as a mirror does', () => {
    const camera = perspective();
    const inside = [
      () => {
        const mirrored = new THREE.PerspectiveCamera();
        mirrored.projectionMatrix.copy(camera.projectionMatrix);
        // three's `Reflector` moves the near plane onto the mirror, which leaves the clip y as it is.
        mirrored.projectionMatrix.elements[10] = 0.5;
        renderer.render(new THREE.Scene(), mirrored);
      },
    ];
    const { renderer, frontFaces } = faceRecordingRenderer(undefined, () => inside.pop()?.());
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), camera);

    expect(frontFaces).toEqual([true, true]);
  });

  it("keeps the front face of a 2D frame's camera inside a render in Godot rows", () => {
    const canvasCamera = new THREE.OrthographicCamera(-1, 1, 1, -1);
    canvasCamera.projectionMatrix.elements[5] = -canvasCamera.projectionMatrix.elements[5]!;
    const inside = [() => renderer.render(new THREE.Scene(), canvasCamera)];
    const { renderer, frontFaces } = faceRecordingRenderer(undefined, () => inside.pop()?.());
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([false, true]);
  });

  it('keeps the front face of a draw through an upright camera', () => {
    const { renderer, frontFaces } = faceRecordingRenderer();
    installGodotRowFaces(renderer);

    renderer.render(new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([false]);
  });

  it("keeps the front face of a 2D frame's camera, whose clip y runs down outside a render in Godot rows", () => {
    const { renderer, frontFaces } = faceRecordingRenderer();
    installGodotRowFaces(renderer);
    const camera = perspective();
    camera.projectionMatrix.elements[5] = -camera.projectionMatrix.elements[5]!;

    renderer.render(new THREE.Scene(), camera);

    expect(frontFaces).toEqual([false]);
  });

  it("keeps the front face of three's background plane, which writes clip positions directly", () => {
    const { renderer, frontFaces } = faceRecordingRenderer(
      new THREE.ShaderMaterial({ name: 'BackgroundMaterial' })
    );
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([false]);
  });

  it('turns the front face on the state three makes when it restores a lost context', () => {
    const { renderer, frontFaces, restoreContext } = faceRecordingRenderer();
    installGodotRowFaces(renderer);

    restoreContext();
    renderInGodotRows(renderer, new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([true]);
  });

  it('installs once, so a second install turns no face back', () => {
    const { renderer, frontFaces } = faceRecordingRenderer();
    installGodotRowFaces(renderer);
    installGodotRowFaces(renderer);

    renderInGodotRows(renderer, new THREE.Scene(), perspective());

    expect(frontFaces).toEqual([true]);
  });
});
