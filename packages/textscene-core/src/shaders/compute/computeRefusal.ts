import type { SourcePosition } from '../language/shadingLanguageError.js';

/**
 * Why a compute program cannot run: Godot refuses its file or its stage; Godot accepts it and this
 * port does not run the construct at `position` yet; or this port failed where it should not.
 */
export type ComputeRefusalKind = 'file error' | 'compile error' | 'unsupported' | 'internal fault';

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
