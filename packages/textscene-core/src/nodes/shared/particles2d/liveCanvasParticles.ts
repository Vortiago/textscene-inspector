import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ROWS_COPY_PRIORITY, type LiveRows } from '../particles3d/liveRows';
import { PARTICLE_COLOR_OFFSET, PARTICLE_CUSTOM_OFFSET } from '../particles3d/particleBuffer';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';
import { MULTIMESH_TRANSFORM_2D_FLOATS } from '../../../godot/rendering/meshStorage.js';
import { VECTOR_FLOATS, type CanvasInstances } from '../../../shaders/canvas/canvasMultiMesh';
import type { CanvasSurface } from '../../../r3f/canvasMesh/canvasSurface';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import { instancedCommands, type CanvasShaderCommand } from '../../../r3f/canvasShader/canvasCommands';
import type { Transform2DColumns } from '../../../godot/math/transform2d';

/** One canvas instance: its 2D transform, colour and custom data (particles_copy.glsl:216). */
const CANVAS_INSTANCE_FLOATS = MULTIMESH_TRANSFORM_2D_FLOATS + 2 * VECTOR_FLOATS;

/** The canvas instances of a 2D emitter's live rows, packed again on a read after the rows move. */
class LiveCanvasInstances implements CanvasInstances {
  readonly count: number;
  readonly usesColors = true;
  readonly usesCustomData = true;
  readonly trailSize: number;
  private readonly floats: Float32Array;
  private readonly packed: Uint32Array;
  private packedVersion = -1;

  constructor(
    private readonly live: LiveRows,
    rowsPerParticle: number
  ) {
    const rows = live.rows.length / PARTICLE_INSTANCE_FLOATS;
    this.count = rows / rowsPerParticle;
    this.trailSize = rowsPerParticle;
    this.floats = new Float32Array(rows * CANVAS_INSTANCE_FLOATS);
    this.packed = new Uint32Array(this.floats.buffer);
  }

  /** @perFrame */
  get words(): Uint32Array {
    this.pack();
    return this.packed;
  }

  /** @perFrame */
  get version(): number {
    return this.live.version;
  }

  /** @perFrame */
  private pack(): void {
    if (this.packedVersion === this.live.version) return;
    this.packedVersion = this.live.version;
    const { rows } = this.live;
    const { floats } = this;
    for (let row = 0; row * PARTICLE_INSTANCE_FLOATS < rows.length; row++) {
      const from = row * PARTICLE_INSTANCE_FLOATS;
      const to = row * CANVAS_INSTANCE_FLOATS;
      for (let lane = 0; lane < MULTIMESH_TRANSFORM_2D_FLOATS; lane++) floats[to + lane] = rows[from + lane]!;
      for (let lane = 0; lane < VECTOR_FLOATS; lane++) {
        floats[to + MULTIMESH_TRANSFORM_2D_FLOATS + lane] = rows[from + PARTICLE_COLOR_OFFSET + lane]!;
        floats[to + MULTIMESH_TRANSFORM_2D_FLOATS + VECTOR_FLOATS + lane] =
          rows[from + PARTICLE_CUSTOM_OFFSET + lane]!;
      }
    }
  }
}

/**
 * The canvas_item shader commands of `geometry` over the live rows, `rowsPerParticle` rows a particle.
 * @canonical The shader commands of a 2D emitter's live rows
 */
export function liveCanvasCommands(
  geometry: THREE.BufferGeometry,
  live: LiveRows,
  rowsPerParticle: number,
  transform?: Transform2DColumns
): CanvasShaderCommand[] {
  return instancedCommands([geometry], new LiveCanvasInstances(live, rowsPerParticle), transform);
}

/** A merged geometry that a write places again from particle rows: a quad a particle, or a trail ribbon. */
export interface RowsGeometry {
  readonly geometry: THREE.BufferGeometry;
  write(rows: Float32Array): void;
}

/** Writes `drawn` again once `live` has moved, and at once, so the first draw has it. */
class LiveRefresh {
  private writtenVersion = -1;

  constructor(
    private readonly live: LiveRows,
    private readonly drawn: RowsGeometry
  ) {
    // Unbounded: three bounds a hidden row at infinity as NaN.
    drawn.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    this.refresh();
  }

  /**
   * A kept function, as `useFrame` takes it.
   * @perFrame
   */
  readonly refresh = (): void => {
    if (this.writtenVersion === this.live.version) return;
    this.writtenVersion = this.live.version;
    this.drawn.write(this.live.rows);
  };
}

/**
 * `drawn` over the live rows as one classic surface, placed by `matrix` when it is set.
 * @canonical The classic surface of a 2D emitter's live rows
 */
export function useLiveCanvasSurfaces(
  live: LiveRows,
  drawn: RowsGeometry,
  matrix?: THREE.Matrix4
): readonly CanvasSurface[] {
  const { refresh } = useMemo(() => new LiveRefresh(live, drawn), [live, drawn]);
  useFrame(refresh, ROWS_COPY_PRIORITY);
  useDisposeOnRelease(drawn.geometry);
  return useMemo(
    () => [
      {
        geometry: drawn.geometry,
        vertexColors: 'instance' as const,
        isMoving: true,
        ...(matrix && { matrix }),
      },
    ],
    [drawn, matrix]
  );
}
