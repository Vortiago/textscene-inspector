import { describe, expect, it } from 'vitest';
import { variant, type SceneValue } from '@textscene/renderer';
import { fakeEditorCameras } from '../testing/editorCameras.testkit';
import { fixedPose2D, poseForStorage, readPose, writePose } from './cameraPose';

function bound3D(values: Record<string, SceneValue>) {
  const cameras = fakeEditorCameras();
  const writes: string[] = [];
  cameras.bind('Camera3D', {
    get: (property) => values[property] ?? null,
    set(property, value) {
      writes.push(property);
      values[property] = value;
      return true;
    },
    call: () => null,
  });
  return { camera: cameras.of('3D')!, writes };
}

describe('readPose', () => {
  it('reads a Variant member as its text and a number as itself', async () => {
    const transform = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 4)';
    const { camera } = bound3D({ projection: 0, distance: 4, transform: variant(transform) });

    expect(poseForStorage(await readPose(camera))).toEqual({ projection: 0, distance: 4, transform });
  });

  it('captures the move before the next write and waits until storage to read the text', async () => {
    let reads = 0;
    const initial = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 4)';
    const { camera } = bound3D({
      transform: {
        type: 'Transform3D',
        get text() {
          reads++;
          return initial;
        },
      },
    });
    const captured = await readPose(camera);
    await camera.set('transform', variant('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 8, 9)'));
    expect(reads).toBe(0);
    expect(poseForStorage(captured)).toEqual({ transform: initial });
    expect(reads).toBe(1);
  });

  it('leaves out a member the camera does not give', async () => {
    const { camera } = bound3D({ projection: 1 });

    expect(poseForStorage(await readPose(camera))).toEqual({ projection: 1 });
  });
});

describe('writePose', () => {
  it('writes the projection and the distance before the transform they move', async () => {
    const { camera, writes } = bound3D({});

    await writePose(camera, {
      transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 4)',
      distance: 4,
      projection: 1,
    });

    expect(writes).toEqual(['projection', 'distance', 'transform']);
  });

  it('writes the clip planes a framing narrowed', async () => {
    const { camera, writes } = bound3D({});

    await writePose(camera, { near: 0.001, far: 2 });

    expect(writes).toEqual(['near', 'far']);
  });
});

describe('fixedPose2D', () => {
  it('puts the frame origin at the top-left of the view area at zoom 1', () => {
    const viewArea = { getBoundingClientRect: () => ({ width: 800, height: 600 }) } as HTMLElement;

    expect(fixedPose2D(viewArea)).toEqual({ zoom: 'Vector2(1, 1)', position: 'Vector2(400, 300)' });
  });

  it('throws with no view area to size it', () => {
    expect(() => fixedPose2D(null)).toThrow('expected the view area to pin the 2D opening, got none');
  });
});
