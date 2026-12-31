/**
 * Pins the clip seam: empty by default, inherited through the provider, and the hook that
 * composes the steps `controlClipGeometry.test.ts` pins: world rect, intersection, rounding, planes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useEffect, type ReactElement, type ReactNode } from 'react';
import * as THREE from 'three';
import {
  ClippedContents,
  ClippedToRect,
  ControlClipProvider,
  useControlClipPlanes,
  useWorldClipPlanes,
} from './controlClipping';
import type { Rect2 } from '../../../godot/math/rect2';
import { CanvasItemPixels } from '../../canvasItemPixels';
import { frameOnScreen } from '../../canvasShader/sceneScreen';
import { CANVAS_ITEM_USER_DATA } from '../../snappedCanvasTransform';
import { applyOrthoFrame, orthoFrameForSize } from '../../viewportRender/viewportFraming';
import { World2DCamera } from '../../world2D/world2DCamera';

const renderers: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>[] = [];

afterEach(async () => {
  await Promise.all(renderers.splice(0).map((renderer) => renderer.unmount()));
});

/** Renders `element` to completion, unmounted after the test. */
async function mount(element: ReactElement): Promise<void> {
  renderers.push(await ReactThreeTestRenderer.create(element));
}

describe('useControlClipPlanes', () => {
  it('defaults to an empty plane list outside any provider', () => {
    const { result } = renderHook(() => useControlClipPlanes());
    expect(result.current).toEqual([]);
  });

  it('reads whatever the nearest provider carries', () => {
    const plane = new THREE.Plane();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ControlClipProvider value={{ planes: [plane], rect: null }}>{children}</ControlClipProvider>
    );
    const { result } = renderHook(() => useControlClipPlanes(), { wrapper });
    expect(result.current).toEqual([plane]);
  });
});

describe('useWorldClipPlanes', () => {
  /** Left, right, bottom, top plane constants, in `localRectClipPlanes` order. */
  function constants(planes: readonly THREE.Plane[]): number[] {
    return planes.map((p) => p.constant);
  }

  function Harness({
    rect,
    world,
    scale = 1,
    turn = 0,
    inner = [0, 0],
    onPlanes,
  }: {
    rect: Rect2;
    world: [number, number];
    scale?: number;
    turn?: number;
    inner?: [number, number];
    onPlanes: (planes: readonly THREE.Plane[]) => void;
  }) {
    const { anchorRef, clippingPlanes } = useWorldClipPlanes(rect);
    useEffect(() => {
      onPlanes(clippingPlanes);
    }, [clippingPlanes, onPlanes]);
    return (
      <group position={[world[0], world[1], 0]} rotation={[0, 0, turn]} scale={[scale, scale, 1]}>
        <group position={[inner[0], inner[1], 0]}>
          <group ref={anchorRef} />
        </group>
      </group>
    );
  }

  it('quantizes a fractional clip rect the way Godot quantizes a scissor', async () => {
    let captured: readonly THREE.Plane[] = [];
    await mount(
      <Harness
        rect={{ x: 0, y: 0, w: 322, h: 195 }}
        world={[600, -340]}
        scale={1.25}
        inner={[79, -17]}
        onPlanes={(p) => (captured = p)}
      />
    );
    // World rect (698.75, 361.25, 402.5, 243.75) -> (699, 361, 403, 244):
    // right edge x = 1102, bottom edge Godot y = 605, that is world y = -605.
    expect(constants(captured)).toEqual([-699, 1102, 605, -361]);
  });

  it('settles on a Control as wide as an infinite minimum size, whose clip holds a NaN', async () => {
    let publications = 0;
    let captured: readonly THREE.Plane[] = [];
    await mount(
      <Harness
        rect={{ x: 0, y: 0, w: Infinity, h: 20 }}
        world={[0, 0]}
        turn={0.3}
        onPlanes={(planes) => {
          captured = planes;
          publications += 1;
        }}
      />
    );
    expect(constants(captured).some(Number.isNaN)).toBe(true);
    // The empty clip of the first render, then the measured one.
    expect(publications).toBe(2);
  });

  it('agrees with a rounded edge when the origin is already whole', async () => {
    let captured: readonly THREE.Plane[] = [];
    await mount(
      <Harness
        rect={{ x: 0, y: 0, w: 500.25, h: 280.75 }}
        world={[20, -20]}
        onPlanes={(p) => (captured = p)}
      />
    );
    expect(constants(captured)).toEqual([-20, 520, 301, -20]);
  });

  it('rounds in Godot canvas space, not in the +Y-up world the planes live in', async () => {
    let captured: readonly THREE.Plane[] = [];
    await mount(
      <Harness rect={{ x: 0, y: 20.5, w: 100, h: 100.5 }} world={[0, 0]} onPlanes={(p) => (captured = p)} />
    );
    // Godot space: round(20.5) = 21 and round(100.5) = 101, so the bottom edge
    // is 122. Rounding the +Y-up position (the BOTTOM, -121) instead would put
    // the top at 20 and the bottom at 121.
    expect(constants(captured)).toEqual([-0, 100, 122, -21]);
  });

  it('intersects an inherited rect before rounding, and publishes 4 planes, not 8', async () => {
    let captured: readonly THREE.Plane[] = [];
    await mount(
      <ControlClipProvider value={{ planes: [], rect: { x: 0, y: 0, w: 60, h: 400 } }}>
        <Harness rect={{ x: 0, y: 0, w: 500, h: 100 }} world={[10, -10]} onPlanes={(p) => (captured = p)} />
      </ControlClipProvider>
    );
    expect(captured).toHaveLength(4);
    expect(constants(captured)).toEqual([-10, 60, 110, -10]);
  });

  it('falls back to accumulated planes under a rotated ancestor (no rect to round)', async () => {
    let captured: readonly THREE.Plane[] = [];
    const inherited = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    function RotatedHarness() {
      const { anchorRef, clippingPlanes } = useWorldClipPlanes({ x: 0, y: 0, w: 40, h: 20 });
      useEffect(() => {
        captured = clippingPlanes;
      }, [clippingPlanes]);
      return (
        <group rotation={[0, 0, 0.3]}>
          <group ref={anchorRef} />
        </group>
      );
    }
    await mount(
      <ControlClipProvider value={{ planes: [inherited], rect: null }}>
        <RotatedHarness />
      </ControlClipProvider>
    );
    expect(captured).toHaveLength(5);
    expect(captured[0]).toBe(inherited);
  });

  it('passes the inherited planes through as the same array while no anchor is attached', async () => {
    const inherited: readonly THREE.Plane[] = [new THREE.Plane()];
    let captured: readonly THREE.Plane[] = [];
    function Unanchored() {
      const { clippingPlanes } = useWorldClipPlanes({ x: 0, y: 0, w: 40, h: 20 });
      useEffect(() => {
        captured = clippingPlanes;
      }, [clippingPlanes]);
      return null;
    }
    await mount(
      <ControlClipProvider value={{ planes: inherited, rect: null }}>
        <Unanchored />
      </ControlClipProvider>
    );
    expect(captured).toBe(inherited);
  });
});

/** Reports the constants of the clip planes it stands below: left, right, bottom and top. */
function ClipProbe({ onClip }: { onClip: (constants: number[]) => void }) {
  const planes = useControlClipPlanes();
  useEffect(() => onClip(planes.map(({ constant }) => constant + 0)), [planes, onClip]);
  return null;
}

describe('ClippedToRect', () => {
  const RECT = { x: 4, y: 6, w: 40, h: 20 };

  it('cuts what it holds at a rect away from its own origin', async () => {
    const onClip = vi.fn();
    await mount(
      <ClippedToRect rect={RECT}>
        <ClipProbe onClip={onClip} />
      </ClippedToRect>
    );
    expect(onClip).toHaveBeenLastCalledWith([-4, 44, 26, -6]);
  });

  it('cuts at the part of its rect inside an enclosing one', async () => {
    const onClip = vi.fn();
    await mount(
      <ClippedToRect rect={{ x: 0, y: 0, w: 30, h: 10 }}>
        <ClippedToRect rect={RECT}>
          <ClipProbe onClip={onClip} />
        </ClippedToRect>
      </ClippedToRect>
    );
    expect(onClip).toHaveBeenLastCalledWith([-4, 30, 10, -6]);
  });

  it('leaves the enclosing cut alone where it clips nothing', async () => {
    const onClip = vi.fn();
    await mount(
      <ClippedToRect rect={RECT}>
        <ClippedToRect rect={{ x: 8, y: 8, w: 2, h: 2 }} isClipping={false}>
          <ClipProbe onClip={onClip} />
        </ClippedToRect>
      </ClippedToRect>
    );
    expect(onClip).toHaveBeenLastCalledWith([-4, 44, 26, -6]);
  });
});

describe('ClippedContents', () => {
  it.each([
    ['cuts what it holds at its rect', { size: { w: 40, h: 20 } }, [0, 40, 20, 0]],
    ['takes another size', { size: { w: 8, h: 6 } }, [0, 8, 6, 0]],
    ['cuts nothing with clip_contents off', { size: { w: 40, h: 20 }, isClipping: false }, []],
  ])('%s', async (_case, props, constants) => {
    const onClip = vi.fn();
    await mount(
      <ClippedContents {...props}>
        <ClipProbe onClip={onClip} />
      </ClippedContents>
    );
    expect(onClip).toHaveBeenLastCalledWith(constants);
  });

  it('keeps what it holds mounted as clip_contents toggles', async () => {
    const mounted = vi.fn();
    function Held() {
      useEffect(() => mounted(), []);
      return null;
    }
    const at = (isClipping: boolean) => (
      <ClippedContents size={{ w: 40, h: 20 }} isClipping={isClipping}>
        <Held />
      </ClippedContents>
    );
    await mount(at(true));
    await renderers.at(-1)!.update(at(false));
    expect(mounted).toHaveBeenCalledTimes(1);
  });
});

describe('a clip in a viewport that snaps 2D transforms to pixels', () => {
  const RECT = { x: 0, y: 0, w: 30, h: 20 };

  /** An item below one at (1, 0), which draws at target pixel 1 at zoom 1 and at zoom 0.6. */
  async function zoomable(content: ReactElement) {
    await mount(
      <group position={[1, 0, 0]} userData={CANVAS_ITEM_USER_DATA}>
        <group userData={CANVAS_ITEM_USER_DATA}>
          <CanvasItemPixels snapsToPixel>{content}</CanvasItemPixels>
        </group>
      </group>
    );
    const scene = renderers.at(-1)!.scene.instance as unknown as THREE.Scene;
    return (zoom: number, rotation = 0) => {
      const camera = new World2DCamera();
      applyOrthoFrame(camera, { ...orthoFrameForSize({ x: 600 / zoom, y: 300 / zoom }), rotation });
      frameOnScreen(scene, camera, { x: 600, y: 300 });
      scene.updateMatrixWorld();
    };
  }

  /** Hands out the planes it stands below, each time React changes them. */
  function PlanesProbe({ onPlanes }: { onPlanes: (planes: readonly THREE.Plane[]) => void }) {
    const planes = useControlClipPlanes();
    useEffect(() => onPlanes(planes), [planes, onPlanes]);
    return null;
  }

  /** The edges the last planes cut at, in pixels of a target that shows the canvas at `zoom`. */
  function targetEdgesOf(onPlanes: { mock: { lastCall?: [readonly THREE.Plane[]] } }, zoom: number) {
    const [left, right, bottom, top] = onPlanes.mock.lastCall![0].map(({ constant }) => constant * zoom);
    const rounded = (edge: number) => Number(edge.toFixed(6)) + 0;
    return { left: rounded(-left!), right: rounded(right!), top: rounded(-top!), bottom: rounded(bottom!) };
  }

  it('follows its item as the view zooms, with no render', async () => {
    const onPlanes = vi.fn<(planes: readonly THREE.Plane[]) => void>();
    const zoomTo = await zoomable(
      <ClippedToRect rect={RECT}>
        <PlanesProbe onPlanes={onPlanes} />
      </ClippedToRect>
    );
    await ReactThreeTestRenderer.act(async () => zoomTo(1));
    const calls = onPlanes.mock.calls.length;
    await ReactThreeTestRenderer.act(async () => zoomTo(0.6));
    expect(targetEdgesOf(onPlanes, 0.6)).toEqual({ left: 1, right: 19, top: 0, bottom: 12 });
    expect(onPlanes).toHaveBeenCalledTimes(calls);
  });

  it.each([
    [1, { left: 1, right: 31, top: 0, bottom: 20 }],
    [0.6, { left: 1, right: 19, top: 0, bottom: 12 }],
    [1.5, { left: 2, right: 47, top: 0, bottom: 30 }],
  ])('cuts at the target pixels its item draws at under zoom %f', async (zoom, edges) => {
    const onPlanes = vi.fn<(planes: readonly THREE.Plane[]) => void>();
    const zoomTo = await zoomable(
      <ClippedToRect rect={RECT}>
        <PlanesProbe onPlanes={onPlanes} />
      </ClippedToRect>
    );
    zoomTo(4);
    zoomTo(zoom);
    expect(targetEdgesOf(onPlanes, zoom)).toEqual(edges);
  });

  it('keeps a nested clip under a view that stands on its head', async () => {
    const onPlanes = vi.fn<(planes: readonly THREE.Plane[]) => void>();
    const zoomTo = await zoomable(
      <ClippedToRect rect={RECT}>
        <ClippedToRect rect={{ x: 4, y: 6, w: 40, h: 40 }}>
          <PlanesProbe onPlanes={onPlanes} />
        </ClippedToRect>
      </ClippedToRect>
    );
    zoomTo(1, Math.PI);
    const { left, right, top, bottom } = targetEdgesOf(onPlanes, 1);
    expect([right - left, bottom - top]).toEqual([26, 14]);
  });

  it('cuts a nested clip at the place its enclosing clip has in the same frame', async () => {
    const onPlanes = vi.fn<(planes: readonly THREE.Plane[]) => void>();
    const zoomTo = await zoomable(
      <ClippedToRect rect={RECT}>
        <ClippedToRect rect={{ x: 4, y: 6, w: 40, h: 40 }}>
          <PlanesProbe onPlanes={onPlanes} />
        </ClippedToRect>
      </ClippedToRect>
    );
    zoomTo(1);
    zoomTo(0.6);
    expect(targetEdgesOf(onPlanes, 0.6)).toEqual({ left: 3, right: 19, top: 4, bottom: 12 });
  });
});
