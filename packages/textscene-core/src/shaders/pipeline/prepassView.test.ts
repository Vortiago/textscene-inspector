import { describe, expect, it } from 'vitest';
import { prepassView, PREPASS_SCOPE } from './prepassView.js';

function inside(draw: () => void) {
  PREPASS_SCOPE.leaveDraw();
  try {
    draw();
  } finally {
    PREPASS_SCOPE.returnToDraw();
  }
}

describe('the current prepass', () => {
  it('isolates the sample offset of each render even if a nested pass fails', () => {
    inside(() => {
      prepassView().sampleOffset.set(0.25, 0.75);
      expect(() =>
        inside(() => {
          expect(prepassView().sampleOffset.lengthSq()).toBe(0);
          prepassView().sampleOffset.set(-0.5, -0.5);
          throw new Error('draw failed');
        })
      ).toThrow('draw failed');
      expect(prepassView().sampleOffset.toArray()).toEqual([0.25, 0.75]);
      inside(() => expect(prepassView().sampleOffset.lengthSq()).toBe(0));
    });
  });

  it('keeps a request for screen-space effects local to its render', () => {
    inside(() => {
      prepassView().hasEffects = true;
      inside(() => expect(prepassView().needsNormals).toBe(false));
      expect(prepassView().needsNormals).toBe(true);
    });
    inside(() => expect(prepassView().needsNormals).toBe(false));
  });

  it('isolates unwritten normal storage from a nested viewport and the following frame', () => {
    inside(() => {
      prepassView().hasNormalStorage = true;
      inside(() => expect(prepassView().hasNormalStorage).toBe(false));
      expect(prepassView().hasNormalStorage).toBe(true);
    });
    inside(() => expect(prepassView().hasNormalStorage).toBe(false));
  });

  it('lets a shader request normals without any effects', () => {
    inside(() => {
      prepassView().reader = { unset: undefined, timeNormals: (_renderer, draw) => draw() };
      expect(prepassView().needsNormals).toBe(true);
    });
    inside(() => expect(prepassView().reader).toBeNull());
  });

  it('lets a standalone host draw after a failed render with a depth pass', () => {
    expect(() =>
      inside(() => {
        prepassView().hasDepthPass = true;
        throw new Error('draw failed');
      })
    ).toThrow('draw failed');
    inside(() => expect(prepassView().hasDepthPass).toBe(false));
  });
});
