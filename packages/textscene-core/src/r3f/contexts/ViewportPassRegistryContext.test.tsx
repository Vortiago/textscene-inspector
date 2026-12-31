/**
 * The one `useFrame` that drives every offscreen viewport pass in dependency
 * order. `@react-three/test-renderer` runs it, since it needs a canvas frame loop.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { useEffect, type ReactNode } from 'react';
import * as THREE from 'three';
import { readableLiveTarget } from '../liveTargets.testkit';
import {
  decalAtlasRect,
  decalAtlasTexture,
  holdDecalTexture,
  releaseDecalTexture,
} from '../../nodes/3d/decal/decalAtlas';
import { areaLightAtlasTexture, holdAreaTexture, releaseAreaTexture } from '../areaLight/areaLightAtlas';

const warnCalls: unknown[][] = [];
vi.mock('@textscene/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@textscene/utils/logger')>();
  return {
    ...actual,
    warn: (...args: unknown[]) => {
      warnCalls.push(args);
    },
  };
});

const project = vi.hoisted(() => ({ renderer: 'forward_plus' }));
vi.mock('../hooks/useProjectRenderer', () => ({ useProjectRenderer: () => project.renderer }));

import {
  ViewportPassProvider,
  ViewportPassOrchestrator,
  useRegisterViewportPass,
  useViewportPassCycle,
  usePlaceViewport,
  type ViewportPass,
} from './ViewportPassRegistryContext';
import { AnimatedTextureContext } from '../../resources/textures/animatedtexture/context';
import { AnimatedTexturePlayers } from '../../resources/textures/animatedtexture/players';
import { PreviewVisibilityProvider } from './PreviewVisibilityContext';
import { TreeOrderProvider, type TreeOrder } from './TreeOrderContext';
import { passGate, TargetRenderState } from '../viewportRender/renderGate';
import { finishedRender } from '../viewportRender/renderGate.testkit';
import { SubViewportClearMode, SubViewportUpdateMode } from '../../godot/scene/viewport';
import { HierarchyProvider } from './HierarchyContext';
import type { SceneGraph } from '../../core/SceneGraph';

/** Registers `pass` at `path` for the lifetime of this component. */
function Registrar({ path, pass }: { path: string; pass: ViewportPass }) {
  const register = useRegisterViewportPass();
  useEffect(() => register(path, pass), [register, path, pass]);
  return null;
}

/** Places the viewport node at `path` at `order`, as the dispatcher does. */
function Placer({ path, order }: { path: string | null; order: TreeOrder }) {
  return (
    <TreeOrderProvider order={order}>
      <PlaceAt path={path} />
    </TreeOrderProvider>
  );
}

function PlaceAt({ path }: { path: string | null }) {
  usePlaceViewport(path);
  return null;
}

/** Reports the cycle at `path`, if any, into `seen` on every render. */
function CycleWatch({ path, seen }: { path: string; seen: (unknown | null)[] }) {
  seen.push(useViewportPassCycle(path));
  return null;
}

function mount(children: ReactNode) {
  return ReactThreeTestRenderer.create(
    <ViewportPassProvider>
      {children}
      <ViewportPassOrchestrator />
    </ViewportPassProvider>
  );
}

const A_IN_CYCLE: ViewportPass = { dependsOn: ['b'], render: () => {} };
const B_IN_CYCLE: ViewportPass = { dependsOn: ['a'], render: () => {} };

describe('useRegisterViewportPass (no provider)', () => {
  it('is a safe no-op, returning a cleanup function', async () => {
    let register: ReturnType<typeof useRegisterViewportPass> | null = null;
    function Read() {
      register = useRegisterViewportPass();
      return null;
    }
    await ReactThreeTestRenderer.create(<Read />);
    expect(typeof register).toBe('function');
    expect(typeof register!('x', { dependsOn: [], render: () => {} })).toBe('function');
  });
});

describe('usePlaceViewport (no provider)', () => {
  it('is a safe no-op', async () => {
    const renderer = await ReactThreeTestRenderer.create(<Placer path="a" order={[0]} />);
    await expect(renderer.unmount()).resolves.toBeUndefined();
  });
});

describe('<ViewportPassOrchestrator>', () => {
  it('drives a registered pass with no dependencies once per frame', async () => {
    let calls = 0;
    const renderer = await mount(<Registrar path="a" pass={{ dependsOn: [], render: () => calls++ }} />);
    await renderer.advanceFrames(1, 16);
    expect(calls).toBe(1);
    await renderer.advanceFrames(1, 16);
    expect(calls).toBe(2);
  });

  it('runs a dependency before its dependent every frame', async () => {
    const order: string[] = [];
    const renderer = await mount(
      <>
        <Registrar path="b" pass={{ dependsOn: ['a'], render: () => order.push('b') }} />
        <Registrar path="a" pass={{ dependsOn: [], render: () => order.push('a') }} />
      </>
    );
    await renderer.advanceFrames(1, 16);
    expect(order).toEqual(['a', 'b']);
  });

  it('a 3-deep nesting chain runs inner before outer', async () => {
    const order: string[] = [];
    const renderer = await mount(
      <>
        <Registrar path="Outer" pass={{ dependsOn: ['Outer/Middle'], render: () => order.push('Outer') }} />
        <Registrar
          path="Outer/Middle"
          pass={{ dependsOn: ['Outer/Middle/Inner'], render: () => order.push('Middle') }}
        />
        <Registrar path="Outer/Middle/Inner" pass={{ dependsOn: [], render: () => order.push('Inner') }} />
      </>
    );
    await renderer.advanceFrames(1, 16);
    expect(order).toEqual(['Inner', 'Middle', 'Outer']);
  });

  it('runs the passes of one level in the tree order the dispatcher places, not in registration order', async () => {
    const order: string[] = [];
    const renderer = await mount(
      <>
        <Registrar path="b" pass={{ dependsOn: [], render: () => order.push('b') }} />
        <Registrar path="a" pass={{ dependsOn: [], render: () => order.push('a') }} />
        <Placer path="b" order={[1]} />
        <Placer path="a" order={[0]} />
      </>
    );
    await renderer.advanceFrames(1, 16);
    expect(order).toEqual(['a', 'b']);
  });

  it('keeps the tree order when a pass registers again', async () => {
    const order: string[] = [];
    const first: TreeOrder = [0];
    const second: TreeOrder = [1];
    const passB: ViewportPass = { dependsOn: [], render: () => order.push('b') };
    function Passes({ passA }: { passA: ViewportPass }) {
      return (
        <ViewportPassProvider>
          <Registrar path="a" pass={passA} />
          <Registrar path="b" pass={passB} />
          <Placer path="a" order={first} />
          <Placer path="b" order={second} />
          <ViewportPassOrchestrator />
        </ViewportPassProvider>
      );
    }
    const renderer = await ReactThreeTestRenderer.create(
      <Passes passA={{ dependsOn: [], render: () => order.push('a') }} />
    );
    // A new pass object, as a resized target makes: the registry drops `a` and adds it last.
    await renderer.update(<Passes passA={{ dependsOn: [], render: () => order.push('a') }} />);
    await renderer.advanceFrames(1, 16);
    expect(order).toEqual(['a', 'b']);
  });

  it('keeps a node placed while another canvas still places it', async () => {
    const order: string[] = [];
    const passA: ViewportPass = { dependsOn: [], render: () => order.push('a') };
    const passB: ViewportPass = { dependsOn: [], render: () => order.push('b') };
    const first: TreeOrder = [0];
    const second: TreeOrder = [1];
    function TwoCanvases({ hasFirstCanvas }: { hasFirstCanvas: boolean }) {
      return (
        <ViewportPassProvider>
          <Registrar path="b" pass={passB} />
          <Registrar path="a" pass={passA} />
          <Placer path="b" order={second} />
          {hasFirstCanvas && <Placer path="a" order={first} />}
          <Placer path="a" order={first} />
          <ViewportPassOrchestrator />
        </ViewportPassProvider>
      );
    }
    const renderer = await ReactThreeTestRenderer.create(<TwoCanvases hasFirstCanvas />);
    await renderer.update(<TwoCanvases hasFirstCanvas={false} />);
    await renderer.advanceFrames(1, 16);
    expect(order).toEqual(['a', 'b']);
  });

  it('places nothing for a null path, so that pass draws after the placed ones', async () => {
    const order: string[] = [];
    const renderer = await mount(
      <>
        <Registrar path="a" pass={{ dependsOn: [], render: () => order.push('a') }} />
        <Registrar path="b" pass={{ dependsOn: [], render: () => order.push('b') }} />
        <Placer path={null} order={[0]} />
        <Placer path="b" order={[1]} />
      </>
    );
    await renderer.advanceFrames(1, 16);
    expect(order).toEqual(['b', 'a']);
  });

  it('draws a pass after the placed ones of its level once its placement unmounts', async () => {
    const order: string[] = [];
    const passA: ViewportPass = { dependsOn: [], render: () => order.push('a') };
    const passB: ViewportPass = { dependsOn: [], render: () => order.push('b') };
    const first: TreeOrder = [0];
    const second: TreeOrder = [1];
    function Passes({ isAPlaced }: { isAPlaced: boolean }) {
      return (
        <ViewportPassProvider>
          <Registrar path="a" pass={passA} />
          <Registrar path="b" pass={passB} />
          {isAPlaced && <Placer path="a" order={first} />}
          <Placer path="b" order={second} />
          <ViewportPassOrchestrator />
        </ViewportPassProvider>
      );
    }
    const renderer = await ReactThreeTestRenderer.create(<Passes isAPlaced />);
    await renderer.update(<Passes isAPlaced={false} />);
    await renderer.advanceFrames(1, 16);
    expect(order).toEqual(['b', 'a']);
  });

  it('unregisters on unmount, so a later frame no longer drives it', async () => {
    let calls = 0;
    const renderer = await mount(<Registrar path="a" pass={{ dependsOn: [], render: () => calls++ }} />);
    await renderer.advanceFrames(1, 16);
    expect(calls).toBe(1);
    await renderer.update(
      <ViewportPassProvider>
        <ViewportPassOrchestrator />
      </ViewportPassProvider>
    );
    await renderer.advanceFrames(1, 16);
    expect(calls).toBe(1);
  });

  describe('a cycle', () => {
    /**
     * Only the sampler whose dependency closes the cycle is skipped. Its
     * counterpart still renders from a frozen input, so the output stays the
     * same frame over frame.
     */
    it('never drives the offending sampler, but still drives its counterpart and an unrelated pass', async () => {
      let aCalls = 0;
      let bCalls = 0;
      let otherCalls = 0;
      const renderer = await mount(
        <>
          <Registrar path="a" pass={{ dependsOn: ['b'], render: () => aCalls++ }} />
          <Registrar path="b" pass={{ dependsOn: ['a'], render: () => bCalls++ }} />
          <Registrar path="other" pass={{ dependsOn: [], render: () => otherCalls++ }} />
        </>
      );
      await renderer.advanceFrames(1, 16);
      // `orderViewportPasses` (visiting registration order a, then b) reports
      // 'b' as the sampler whose dependency on 'a' closes the cycle.
      expect(aCalls).toBe(1);
      expect(bCalls).toBe(0);
      expect(otherCalls).toBe(1);
    });

    it('exposes the cycle to useViewportPassCycle for the offending sampler only', async () => {
      const seenA: (unknown | null)[] = [];
      const seenOther: (unknown | null)[] = [];
      await mount(
        <>
          <Registrar path="a" pass={{ dependsOn: ['b'], render: () => {} }} />
          <Registrar path="b" pass={{ dependsOn: ['a'], render: () => {} }} />
          <Registrar path="other" pass={{ dependsOn: [], render: () => {} }} />
          <CycleWatch path="b" seen={seenA} />
          <CycleWatch path="other" seen={seenOther} />
        </>
      );
      expect(seenA.at(-1)).toMatchObject({ sampler: 'b' });
      expect(seenOther.at(-1)).toBeNull();
    });

    it('keeps the cycle its reader holds when an unrelated pass registers', async () => {
      const seen: (unknown | null)[] = [];
      const cycle = (
        <>
          <Registrar path="a" pass={A_IN_CYCLE} />
          <Registrar path="b" pass={B_IN_CYCLE} />
        </>
      );
      const renderer = await mount(
        <>
          {cycle}
          <CycleWatch path="b" seen={seen} />
        </>
      );
      const before = seen.at(-1);
      await renderer.update(
        <ViewportPassProvider>
          <>
            {cycle}
            <CycleWatch path="b" seen={seen} />
            <Registrar path="other" pass={{ dependsOn: [], render: () => {} }} />
          </>
          <ViewportPassOrchestrator />
        </ViewportPassProvider>
      );
      expect(seen.at(-1)).toBe(before);
    });

    it('logs a warning naming the offending sampler', async () => {
      warnCalls.length = 0;
      await mount(
        <>
          <Registrar path="a" pass={{ dependsOn: ['b'], render: () => {} }} />
          <Registrar path="b" pass={{ dependsOn: ['a'], render: () => {} }} />
        </>
      );
      const matched = warnCalls.filter((args) => String(args[0]).includes('b'));
      expect(matched.length).toBeGreaterThan(0);
    });
  });
});

/** Counts its renders into `renders`, as a texture slot that names no ViewportTexture reads the cycle. */
function NoCycleWatch({ renders }: { renders: number[] }) {
  useViewportPassCycle(null);
  renders[0]!++;
  return null;
}

describe('useViewportPassCycle', () => {
  it('leaves a reader of no path alone when a pass registers', async () => {
    const renders = [0];
    const watch = <NoCycleWatch renders={renders} />;
    const renderer = await mount(watch);
    await renderer.update(
      <ViewportPassProvider>
        {watch}
        <Registrar path="a" pass={{ dependsOn: [], render: () => {} }} />
        <ViewportPassOrchestrator />
      </ViewportPassProvider>
    );
    expect(renders[0]).toBe(1);
  });
});

/**
 * Godot rebuilds its decal and area light atlases before it draws the viewports
 * (`renderer_rd/storage_rd/utilities.cpp:256-258`, `rendering_server_default.cpp:102`), so an atlas
 * copies a target as it stood before this frame's passes.
 */
describe('<ViewportPassOrchestrator> and the texture atlases', () => {
  const BLUE = [0, 0, 255, 255];
  const GREEN = [0, 255, 0, 255];

  /** A target that reads blue until its pass paints it green, and the pass that paints it. */
  function paintedTarget() {
    const target = readableLiveTarget(2, BLUE, BLUE);
    const pass: ViewportPass = { dependsOn: [], render: () => target.paint(GREEN, GREEN) };
    return { target, pass };
  }

  it('rebuilds the decal atlas before the passes draw', async () => {
    const { target, pass } = paintedTarget();
    holdDecalTexture(target.texture);
    const renderer = await mount(
      <>
        <GpuTextureLimit />
        <Registrar path="a" pass={pass} />
      </>
    );
    await renderer.advanceFrames(1, 16);
    expect(decalAtlasTexel(target.texture)).toEqual(BLUE);
    releaseDecalTexture(target.texture);
    target.withdraw();
    await renderer.unmount();
  });

  it('rebuilds the area light atlas before the passes draw', async () => {
    const { target, pass } = paintedTarget();
    holdAreaTexture(target.texture);
    const renderer = await mount(<Registrar path="a" pass={pass} />);
    await renderer.advanceFrames(1, 16);
    const atlas = areaLightAtlasTexture() as THREE.DataTexture;
    expect([...(atlas.image.data as Uint8Array).subarray(0, 4)]).toEqual(BLUE);
    releaseAreaTexture(target.texture);
    target.withdraw();
    await renderer.unmount();
  });
});

/** The fake renderer reports no texture size limit, which the decal atlas fits against. */
function GpuTextureLimit() {
  useThree((state) => state.gl).capabilities.maxTextureSize = 4096;
  return null;
}

/** The first level 0 texel the decal atlas holds for `texture`. */
function decalAtlasTexel(texture: THREE.Texture): number[] {
  const atlas = decalAtlasTexture();
  const { width, height } = atlas.image as { width: number; height: number };
  const rect = decalAtlasRect(texture)!;
  const offset = (Math.round(rect.y * height) * width + Math.round(rect.x * width)) * 4;
  return [...(atlas.mipmaps[0] as unknown as { data: Uint8Array }).data.subarray(offset, offset + 4)];
}

describe('<ViewportPassOrchestrator> and the update mode', () => {
  const { DISABLED, ONCE, WHEN_VISIBLE, WHEN_PARENT_VISIBLE, ALWAYS } = SubViewportUpdateMode;

  /** A gated pass that logs each render and counts it, as a pass component does. */
  function gatedPass(
    updateMode: number,
    options: { enclosingPath?: string | null; isSampled?: () => boolean } = {}
  ) {
    const state = new TargetRenderState();
    const log = { renders: 0 };
    const gate = passGate(
      { updateMode, enclosingPath: options.enclosingPath ?? null },
      state,
      options.isSampled
    );
    const pass: ViewportPass = {
      dependsOn: [],
      gate,
      render: () => {
        log.renders++;
        finishedRender(state, SubViewportClearMode.ALWAYS);
      },
    };
    return { pass, log };
  }

  async function rendersPerFrame(modes: ReturnType<typeof gatedPass>[], frames: number): Promise<number[][]> {
    const renderer = await mount(
      <>
        {modes.map(({ pass }, i) => (
          <Registrar key={i} path={`p${i}`} pass={pass} />
        ))}
      </>
    );
    const seen: number[][] = [];
    for (let frame = 0; frame < frames; frame++) {
      await renderer.advanceFrames(1, 16);
      seen.push(modes.map(({ log }) => log.renders));
    }
    return seen;
  }

  it('never renders a DISABLED pass', async () => {
    const seen = await rendersPerFrame([gatedPass(DISABLED)], 3);
    expect(seen).toEqual([[0], [0], [0]]);
  });

  it('renders a ONCE pass on frame 1 only', async () => {
    const seen = await rendersPerFrame([gatedPass(ONCE)], 3);
    expect(seen).toEqual([[1], [1], [1]]);
  });

  it('renders an ALWAYS pass on every frame', async () => {
    const seen = await rendersPerFrame([gatedPass(ALWAYS)], 3);
    expect(seen).toEqual([[1], [2], [3]]);
  });

  it('starts a WHEN_VISIBLE pass one frame after its target is first sampled', async () => {
    const seen = await rendersPerFrame([gatedPass(WHEN_VISIBLE, { isSampled: () => true })], 3);
    expect(seen).toEqual([[0], [1], [2]]);
  });

  it('never renders a WHEN_VISIBLE pass that nothing samples', async () => {
    const seen = await rendersPerFrame([gatedPass(WHEN_VISIBLE)], 3);
    expect(seen).toEqual([[0], [0], [0]]);
  });

  it('renders a WHEN_PARENT_VISIBLE pass in the frames its enclosing pass renders', async () => {
    const outer = gatedPass(ONCE);
    const inner = gatedPass(WHEN_PARENT_VISIBLE, { enclosingPath: 'p0' });
    const seen = await rendersPerFrame([outer, inner], 3);
    expect(seen).toEqual([
      [1, 1],
      [1, 1],
      [1, 1],
    ]);
  });

  it('skips a WHEN_PARENT_VISIBLE pass under a DISABLED pass', async () => {
    const seen = await rendersPerFrame(
      [gatedPass(DISABLED), gatedPass(WHEN_PARENT_VISIBLE, { enclosingPath: 'p0' })],
      2
    );
    expect(seen).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it('renders a pass without a gate on every frame', async () => {
    let calls = 0;
    const renderer = await mount(<Registrar path="a" pass={{ dependsOn: [], render: () => calls++ }} />);
    await renderer.advanceFrames(2, 16);
    expect(calls).toBe(2);
  });

  it('starts the count over when a new scene graph arrives, its first frame unloaded', async () => {
    const first = {} as SceneGraph;
    const second = {} as SceneGraph;
    const tree = (sceneGraph: SceneGraph, pass: ViewportPass) => (
      <HierarchyProvider value={{ sceneGraph, panelId: 'test' }}>
        <ViewportPassProvider>
          <Registrar path="a" pass={pass} />
          <ViewportPassOrchestrator />
        </ViewportPassProvider>
      </HierarchyProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(tree(first, gatedPass(ONCE).pass));
    await renderer.advanceFrames(2, 16);
    // A new parse makes a new viewport, and so a new pass with a new render state.
    const next = gatedPass(ONCE);
    await renderer.update(tree(second, next.pass));
    await renderer.advanceFrames(1, 16);
    expect(next.log.renders).toBe(0);
    await renderer.advanceFrames(1, 16);
    expect(next.log.renders).toBe(1);
  });

  it.each([
    ['another renderer', ['gl_compatibility']],
    ['the renderer it mounted with', ['gl_compatibility', 'forward_plus']],
  ])('starts the count over under %s, its first frame unloaded', async (_case, renderers) => {
    onTestFinished(() => void (project.renderer = 'forward_plus'));
    const tree = (pass: ViewportPass) => (
      <ViewportPassProvider>
        <Registrar path="a" pass={pass} />
        <ViewportPassOrchestrator />
      </ViewportPassProvider>
    );
    const mounted = await ReactThreeTestRenderer.create(tree(gatedPass(ONCE).pass));
    await mounted.advanceFrames(2, 16);
    const renders: number[] = [];
    for (project.renderer of renderers) {
      const next = gatedPass(ONCE);
      await mounted.update(tree(next.pass));
      await mounted.advanceFrames(1, 16);
      renders.push(next.log.renders);
      await mounted.advanceFrames(1, 16);
      renders.push(next.log.renders);
    }
    expect(renders).toEqual(renderers.flatMap(() => [0, 1]));
  });
});

it('gives a hidden capture zero player time and resumes with a fresh zero-delta frame', async () => {
  const players = new AnimatedTexturePlayers();
  const draw = vi.spyOn(players, 'draw');
  const stage = (visible: boolean) => (
    <PreviewVisibilityProvider isVisible={visible}>
      <AnimatedTextureContext.Provider value={players}>
        <ViewportPassOrchestrator />
      </AnimatedTextureContext.Provider>
    </PreviewVisibilityProvider>
  );
  const root = await ReactThreeTestRenderer.create(stage(false));
  await root.advanceFrames(1, 10);
  expect(draw.mock.lastCall?.slice(1, 4)).toEqual([0, false, undefined]);
  await root.update(stage(true));
  await root.advanceFrames(1, 10);
  expect(draw.mock.lastCall?.[1]).toBe(0);
  await root.advanceFrames(1, 0.25);
  expect(draw.mock.lastCall?.[1]).toBe(0.25);
  await root.unmount();
});
