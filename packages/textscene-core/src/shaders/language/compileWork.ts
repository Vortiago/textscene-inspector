import { ShadingLanguageError, type SourcePosition } from './shadingLanguageError.js';

/** The steps one compile may take: 76 times the largest of Godot's own compute templates (54,915). */
const COMPILE_WORK_AT_MOST = 2 ** 22;

/** Thrown when a compile takes more steps than `COMPILE_WORK_AT_MOST`. */
export class CompileWorkError extends ShadingLanguageError {
  constructor(spent: number, position: SourcePosition) {
    super(
      `compile work: expected at most ${COMPILE_WORK_AT_MOST} steps, found ${spent}`,
      position,
      'compile work'
    );
    this.name = 'CompileWorkError';
  }
}

/** The steps spent so far. Written by `withCompileWork` and `spendCompileWork`, cleared as a run ends. */
let spent: number | undefined;

/** Runs `compile` against one budget. A run inside another draws from the outer budget. */
export function withCompileWork<T>(compile: () => T): T {
  if (spent !== undefined) return compile();
  spent = 0;
  try {
    return compile();
  } finally {
    spent = undefined;
  }
}

/** Counts `steps` against the running budget and throws past it. Outside a run, it counts nothing. */
export function spendCompileWork(steps: number, position: SourcePosition): void {
  if (spent === undefined) return;
  spent += steps;
  if (spent > COMPILE_WORK_AT_MOST) throw new CompileWorkError(spent, position);
}
