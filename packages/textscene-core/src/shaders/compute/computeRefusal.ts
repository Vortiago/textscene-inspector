import type { SourcePosition } from '../language/shadingLanguageError.js';

/** Godot refuses the file, stage or pipeline; this port runs no such construct yet; or this port failed. */
export type ComputeRefusalKind =
  'file error' | 'compile error' | 'pipeline error' | 'unsupported' | 'internal fault';

export class ComputeRefusal extends Error {
  constructor(
    readonly kind: ComputeRefusalKind,
    readonly reason: string,
    readonly position: SourcePosition,
    /** The 1-based line in the stage text Godot compiles, which glslang's messages count. */
    readonly stageLine?: number
  ) {
    super(`${position.file}:${position.line}:${position.column}: ${reason}`);
    this.name = 'ComputeRefusal';
  }
}
