import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useFrame } from '@react-three/fiber';
import { PARTICLE_COLOR_OFFSET, PARTICLE_CUSTOM_OFFSET } from '../particles3d/particleBuffer';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';
import { POSE_WRITE_PRIORITY, type LiveRows } from '../particles3d/liveRows';
import type { CanvasInstances } from '../../../shaders/canvas/canvasMultiMesh';
import { liveCanvasCommands, useLiveCanvasSurfaces, type RowsGeometry } from './liveCanvasParticles';

const TRANSFORM = [1, 0, 0, 7, 0, 1, 0, 9];
const COLOR = [1, 0.5, 0.25, 0.75];
const CUSTOM = [0, 0, 0.5, 0];

/** `count` particle rows, each at `x` in its origin. */
function liveRows(count: number, x = 7): LiveRows {
  const rows = new Float32Array(count * PARTICLE_INSTANCE_FLOATS);
  for (let row = 0; row < count; row++) {
    const at = row * PARTICLE_INSTANCE_FLOATS;
    rows.set(TRANSFORM, at);
    rows[at + 3] = x;
    rows.set(COLOR, at + PARTICLE_COLOR_OFFSET);
    rows.set(CUSTOM, at + PARTICLE_CUSTOM_OFFSET);
  }
  return { rows, version: 0 };
}

const floatsOf = (words: Uint32Array) => [...new Float32Array(words.buffer)];

/** The instances the multimesh command of `live` draws. */
function instancesOf(live: LiveRows, rowsPerParticle: number): CanvasInstances {
  const [command] = liveCanvasCommands(new THREE.PlaneGeometry(1, 1), live, rowsPerParticle);
  if (command?.kind !== 'multimesh') throw new Error(`expected a multimesh command, got ${command?.kind}`);
  return command.instances;
}

describe('the instances of liveCanvasCommands', () => {
  it('packs each row as its transform, then its colour, then its custom data', () => {
    expect(floatsOf(instancesOf(liveRows(1), 1).words)).toEqual([...TRANSFORM, ...COLOR, ...CUSTOM]);
  });

  it('draws one instance a particle, each `trailSize` rows long (`renderer_canvas_render_rd.cpp:2815-2818`)', () => {
    const instances = instancesOf(liveRows(6), 3);
    expect([instances.count, instances.trailSize, floatsOf(instances.words).length]).toEqual([2, 3, 6 * 16]);
  });

  it('packs the rows again once they have moved in place', () => {
    const live = liveRows(1);
    const instances = instancesOf(live, 1);
    expect(floatsOf(instances.words)[3]).toBe(7);
    live.rows[3] = 8;
    live.version++;
    expect([floatsOf(instances.words)[3], instances.version]).toEqual([8, 1]);
  });
});

describe('liveCanvasCommands', () => {
  const quad = () => new THREE.PlaneGeometry(1, 1);

  it('gives one multimesh command over the live rows, placed by the transform', () => {
    const live = liveRows(2);
    const transform = { a: 1, b: 0, c: 0, d: 1, tx: 5, ty: 6 };
    const [command, ...rest] = liveCanvasCommands(quad(), live, 1, transform);

    expect(rest).toEqual([]);
    expect(command).toMatchObject({ kind: 'multimesh', transform });
    expect(command!.kind === 'multimesh' && command!.instances.count).toBe(2);
  });

  it('gives no command while no row lives', () => {
    expect(liveCanvasCommands(quad(), liveRows(0), 1)).toEqual([]);
  });
});

describe('useLiveCanvasSurfaces', () => {
  /** A geometry that records the x of each write's first row. */
  function recorder() {
    const writes: number[] = [];
    const drawn = {
      geometry: new THREE.BufferGeometry(),
      write: (rows: Float32Array) => writes.push(rows[3]!),
    };
    drawn.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    return { drawn, writes };
  }

  /** Surfaces over `live`, beside a pose writer that moves the first row to `nextX()` in each frame. */
  async function mountedWithWriter(live: LiveRows, drawn: RowsGeometry, nextX: () => number) {
    function Surfaces() {
      useLiveCanvasSurfaces(live, drawn);
      return null;
    }
    // A parent subscribes after its child, so only the priority puts the write first.
    function Writer({ children }: { children: ReactNode }) {
      useFrame(() => {
        live.rows[3] = nextX();
        live.version++;
      }, POSE_WRITE_PRIORITY);
      return <>{children}</>;
    }
    return ReactThreeTestRenderer.create(
      <Writer>
        <Surfaces />
      </Writer>
    );
  }

  /** Surfaces over `live`, mounted with no writer. */
  function mounted(live: LiveRows, drawn: RowsGeometry) {
    function Surfaces() {
      useLiveCanvasSurfaces(live, drawn);
      return null;
    }
    return ReactThreeTestRenderer.create(<Surfaces />);
  }

  it('writes the rows at once, so the first draw has them', async () => {
    const { drawn, writes } = recorder();
    await mounted(liveRows(1), drawn);
    expect(writes).toEqual([7]);
  });

  it("writes a frame's new pose in that frame, before its draw, with no React render", async () => {
    const { drawn, writes } = recorder();
    let x = 7;
    const renderer = await mountedWithWriter(liveRows(1), drawn, () => ++x);
    // One frame a call: the test renderer runs each subscriber through all its frames in turn.
    await renderer.advanceFrames(1, 0.016);
    await renderer.advanceFrames(1, 0.016);
    expect(writes).toEqual([7, 8, 9]);
  });

  it('leaves the geometry unculled', async () => {
    const { drawn } = recorder();
    await mounted(liveRows(1), drawn);
    expect(drawn.geometry.boundingSphere?.radius).toBe(Infinity);
  });

  it('bounds a hidden row at infinity with no NaN radius (edge case)', async () => {
    const drawn = {
      geometry: new THREE.BufferGeometry(),
      write: (rows: Float32Array) =>
        drawn.geometry.setAttribute(
          'position',
          new THREE.BufferAttribute(Float32Array.of(rows[3]!, 0, 0), 3)
        ),
    };
    const hidden = liveRows(1, -Infinity);
    await mounted(hidden, drawn);
    expect(Number.isNaN(drawn.geometry.boundingSphere!.radius)).toBe(false);
  });
});
