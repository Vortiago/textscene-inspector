import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';
import type { Vector2 } from '../../godot/math/vector.js';
import type { Transform2DColumns } from '../../godot/math/transform2d.js';

/** Where a viewport's canvas sits in its embedder's: `get_popup_base_transform` and its visible size. */
export interface ViewportFrame {
  transform: Transform2DColumns;
  visibleSize: Vector2;
}

/** The frame of each embedded window its embedder draws, by live path, relative to the embedder. */
export interface WindowFrames {
  get(path: string): ViewportFrame | undefined;
  set(path: string, frame: ViewportFrame): void;
  delete(path: string): void;
  /** Counts the writes, so a reader can tell that no frame moved since its last read. */
  readonly revision: number;
}

const WindowFramesContext = createContext<WindowFrames | null>(null);
WindowFramesContext.displayName = 'WindowFramesContext';

/**
 * One map per 2D view. Written only by the window frames it draws, through `usePublishWindowFrame`.
 *
 * @canonical The embedded window frames of one 2D view
 */
export function createWindowFrames(): WindowFrames {
  const frames = new Map<string, ViewportFrame>();
  let revision = 0;
  return {
    get: (path) => frames.get(path),
    set(path, frame) {
      frames.set(path, frame);
      revision += 1;
    },
    delete(path) {
      if (frames.delete(path)) revision += 1;
    },
    get revision() {
      return revision;
    },
  };
}

export function WindowFramesProvider({ frames, children }: { frames: WindowFrames; children: ReactNode }) {
  return <WindowFramesContext.Provider value={frames}>{children}</WindowFramesContext.Provider>;
}

export function useWindowFrames(): WindowFrames | null {
  return useContext(WindowFramesContext);
}

/** Publishes the frame of the window at `path` until it unmounts or the frame changes. */
export function usePublishWindowFrame(path: string, frame: ViewportFrame): void {
  const frames = useWindowFrames();
  useLayoutEffect(() => {
    if (!frames) return undefined;
    frames.set(path, frame);
    // Only its own: a frame that replaced this one at the path stays.
    return () => {
      if (frames.get(path) === frame) frames.delete(path);
    };
  }, [frames, path, frame]);
}
