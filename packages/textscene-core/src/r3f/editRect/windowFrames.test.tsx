import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import {
  createWindowFrames,
  usePublishWindowFrame,
  useWindowFrames,
  WindowFramesProvider,
  type ViewportFrame,
  type WindowFrames,
} from './windowFrames';

const FRAME: ViewportFrame = {
  transform: { a: 1, b: 0, c: 0, d: 1, tx: 5, ty: 5 },
  visibleSize: { x: 10, y: 10 },
};
const MOVED: ViewportFrame = { ...FRAME, transform: { ...FRAME.transform, tx: 7 } };

function Window({ frame }: { frame: ViewportFrame }) {
  usePublishWindowFrame('Main/W', frame);
  return null;
}

function Windows({ frames, shown }: { frames: WindowFrames; shown: ViewportFrame | null }) {
  return (
    <WindowFramesProvider frames={frames}>{shown ? <Window frame={shown} /> : null}</WindowFramesProvider>
  );
}

describe('useWindowFrames', () => {
  it('answers null outside a 2D view', () => {
    let read: WindowFrames | null | undefined;
    function Reader() {
      read = useWindowFrames();
      return null;
    }
    render(<Reader />);
    expect(read).toBeNull();
  });
});

describe('usePublishWindowFrame', () => {
  it('publishes the frame at the window’s path until the window unmounts', () => {
    const frames = createWindowFrames();
    const { rerender } = render(<Windows frames={frames} shown={FRAME} />);
    expect(frames.get('Main/W')).toBe(FRAME);

    rerender(<Windows frames={frames} shown={null} />);

    expect(frames.get('Main/W')).toBeUndefined();
  });

  it('counts a moved frame as a new revision', () => {
    const frames = createWindowFrames();
    const { rerender } = render(<Windows frames={frames} shown={FRAME} />);
    const before = frames.revision;

    rerender(<Windows frames={frames} shown={MOVED} />);

    expect(frames.get('Main/W')).toBe(MOVED);
    expect(frames.revision).toBeGreaterThan(before);
  });
});
