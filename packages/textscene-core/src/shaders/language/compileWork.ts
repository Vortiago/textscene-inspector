import { ShadingLanguageError, type SourcePosition } from './shadingLanguageError.js';

/** The steps one compile may take: 19 times the largest of Godot's own compute templates (54,915). */
const COMPILE_WORK_AT_MOST = 2 ** 20;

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

/**
 * Runs `compile` against one budget. A run inside another draws from the outer budget.
 * @canonical Run a compile against the compile work budget
 */
export function withCompileWork<T>(compile: () => T): T {
  if (spent !== undefined) return compile();
  spent = 0;
  try {
    return compile();
  } finally {
    spent = undefined;
  }
}

/**
 * Counts `steps` against the running budget and throws past it. Outside a run, it counts nothing.
 * @canonical Spend compile work at a source position
 */
export function spendCompileWork(steps: number, position: SourcePosition): void {
  if (spent === undefined) return;
  spent += steps;
  if (spent > COMPILE_WORK_AT_MOST) throw new CompileWorkError(spent, position);
}

/** The lines of `text`, counted without the object a line that a split makes. */
export function lineCountOf(text: string): number {
  let lines = 1;
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) lines++;
  return lines;
}

/** The steps a line costs: a split builds a string and a stage line for each, so a file holds 65,536. */
export const LINE_STEPS = 16;

/** Counts the lines of `text` against the running budget, before a caller splits it. */
export const spendLinesOf = (text: string, position: SourcePosition): void =>
  spendCompileWork(lineCountOf(text) * LINE_STEPS, position);
