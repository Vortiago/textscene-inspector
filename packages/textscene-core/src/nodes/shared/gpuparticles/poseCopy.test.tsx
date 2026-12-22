import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { GpuDrawOrder, GpuTransformAlign } from '../../../godot/scene/particles3d';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';
import { prepareCopy } from './instanceCopy';
import { PoseCopy, useCopiedPose, type CopiedPose } from './poseCopy';
import type { SettledGpuParticles } from './settle';
import type { LiveGpuPose } from './useSettledParticles';

const AMOUNT = 2;
const COPY = prepareCopy({
  amount: AMOUNT,
  drawOrder: GpuDrawOrder.INDEX,
  transformAlign: GpuTransformAlign.DISABLED,
  localCoords: true,
  emissionTransform: identityTransform3D(),
  view: null,
});

/** One live particle, particle 0, at `x` on the x axis. */
function oneParticleAt(x: number): SettledGpuParticles {
  const buffer = new Float32Array(PARTICLE_INSTANCE_FLOATS);
  buffer.set([1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0]);
  return {
    buffer,
    velocity: new Float32Array(3),
    trail: null,
    indices: Int32Array.of(0),
    phase: 0,
    frameRemainder: 0,
  };
}

const originX = (rows: Float32Array, row: number) => rows[row * PARTICLE_INSTANCE_FLOATS + 3];

describe('useCopiedPose', () => {
  it('copies the pose at once, with a row for every slot of the amount', () => {
    const live: LiveGpuPose = { pose: oneParticleAt(2), version: 0 };
    const { result } = renderHook(() => useCopiedPose(live, COPY, 1));

    expect(result.current.rows.rows.length).toBe(AMOUNT * PARTICLE_INSTANCE_FLOATS);
    expect([originX(result.current.rows.rows, 0), originX(result.current.rows.rows, 1)]).toEqual([
      2,
      -Infinity,
    ]);
    expect(result.current.rows.version).toBe(1);
  });
});

describe('PoseCopy', () => {
  async function mounted(live: LiveGpuPose): Promise<{ copied: CopiedPose; advance(): Promise<void> }> {
    const copied: { current?: CopiedPose } = {};
    function Copying() {
      copied.current = useCopiedPose(live, COPY, 1);
      return <PoseCopy pose={copied.current} />;
    }
    const renderer = await ReactThreeTestRenderer.create(<Copying />);
    return { copied: copied.current!, advance: () => renderer.advanceFrames(1, 0.016) };
  }

  it('copies a new pose in the next frame', async () => {
    const live: LiveGpuPose = { pose: oneParticleAt(2), version: 0 };
    const { copied, advance } = await mounted(live);

    live.pose = oneParticleAt(5);
    live.version++;
    await advance();

    expect(originX(copied.rows.rows, 0)).toBe(5);
    expect(copied.rows.version).toBe(2);
  });

  it('copies nothing while the pose version stays', async () => {
    const live: LiveGpuPose = { pose: oneParticleAt(2), version: 0 };
    const { copied, advance } = await mounted(live);

    await advance();

    expect(copied.rows.version).toBe(1);
  });

  it('copies again for each further version', async () => {
    const live: LiveGpuPose = { pose: oneParticleAt(2), version: 0 };
    const { copied, advance } = await mounted(live);

    for (const x of [3, 4]) {
      live.pose = oneParticleAt(x);
      live.version++;
      await advance();
    }

    expect([originX(copied.rows.rows, 0), copied.rows.version]).toEqual([4, 3]);
  });
});
