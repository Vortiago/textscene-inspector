import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_QUALITY, RUNNING_GAME_SHOW } from '@textscene/utils/viewShow';
import { CANVAS_RENDERER_GL } from '../canvasRenderer/canvasRendererProps';
import { act, renderHook } from '@testing-library/react';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { fakeDisplay } from '../viewShow/fakeDisplay.testkit';
import { picksNodes, stageDprOf, stageGlOf, stageShowOf, useStageCanvas } from './viewStage';

afterEach(() => vi.unstubAllGlobals());

describe('stageGlOf', () => {
  it.each(['2D', '3D', 'in-game'] as const)('keeps the %s drawing buffer free of depth', (mode) => {
    expect(stageGlOf(mode)).toMatchObject({ depth: false });
  });

  it('draws the 2D world with alpha, over the chrome behind it', () => {
    expect(stageGlOf('2D')).toEqual({ ...CANVAS_RENDERER_GL, alpha: true });
  });

  it('draws the 3D and In-game modes opaque', () => {
    expect(stageGlOf('3D')).toBe(CANVAS_RENDERER_GL);
    expect(stageGlOf('in-game')).toBe(CANVAS_RENDERER_GL);
  });
});

describe('stageDprOf', () => {
  it('scales the editor modes by the render scale', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const half = { ...DEFAULT_QUALITY, renderScale: 0.5 };
    expect(stageDprOf('3D', half)).toBe(1);
    expect(stageDprOf('2D', half)).toBe(1);
  });

  it('gives the In-game mode the device ratio, whatever the render scale', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    expect(stageDprOf('in-game', { ...DEFAULT_QUALITY, renderScale: 0.5 })).toBe(2);
  });
});

describe('picksNodes', () => {
  it('picks a node in the 3D and 2D modes, and none in the In-game mode', () => {
    expect([picksNodes('3D'), picksNodes('2D'), picksNodes('in-game')]).toEqual([true, true, false]);
  });
});

describe('stageShowOf', () => {
  it('shows the In-game mode as the running game, over the host show', () => {
    expect(stageShowOf('in-game', { performance: true })).toEqual({
      performance: true,
      ...RUNNING_GAME_SHOW,
    });
  });

  it('leaves the show of an editor mode as the host gave it', () => {
    const show = { grid: true };
    expect(stageShowOf('3D', show)).toBe(show);
  });
});

describe('useStageCanvas', () => {
  it('follows the view quality the stage reads', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const half = { ...DEFAULT_QUALITY, renderScale: 0.5 };
    const { result } = renderHook(() => useStageCanvas('2D'), {
      wrapper: ({ children }) => <ViewShowProvider quality={half}>{children}</ViewShowProvider>,
    });
    expect(result.current).toMatchObject({ gl: stageGlOf('2D'), dpr: 1, frameloop: 'always' });
  });

  it('follows the window’s ratio after a zoom or a move to another display', () => {
    const display = fakeDisplay(1);
    const { result } = renderHook(() => useStageCanvas('3D'));
    expect(result.current.dpr).toBe(1);
    act(() => display.moveTo(2));
    expect(result.current.dpr).toBe(2);
  });

  it('follows the window’s ratio in the In-game mode too', () => {
    const display = fakeDisplay(1);
    const { result } = renderHook(() => useStageCanvas('in-game'));
    act(() => display.moveTo(1.5));
    expect(result.current.dpr).toBe(1.5);
  });
});
