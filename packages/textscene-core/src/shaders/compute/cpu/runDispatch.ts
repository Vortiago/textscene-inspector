import type { CompiledProgram } from './compiledProgram.js';
import type { Frame, Invocation, RunState } from './frame.js';
import type { Value } from './lanes.js';
import { cloned } from './values.js';

/** The workgroups `first` up to `end`, counted x fastest, as `gl_WorkGroupID` numbers them. */
export interface GroupRange {
  readonly first: number;
  readonly end: number;
}

/** Runs each workgroup of `range` in turn: one workgroup's invocations share memory and wait together. */
export function runGroups(program: CompiledProgram, run: RunState, range: GroupRange): void {
  const [countX, countY] = run.groupCount;
  for (let group = range.first; group < range.end; group++) {
    const groupId = [
      group % countX!,
      Math.floor(group / countX!) % countY!,
      Math.floor(group / (countX! * countY!)),
    ];
    runGroup(program, run, groupId);
  }
}

const isSameGroup = (a: readonly number[], b: readonly number[]) => a.every((id, axis) => id === b[axis]);

/** The entries the traced lane fills, where `groupId` is the traced workgroup. */
function traceOf(run: RunState, groupId: readonly number[]) {
  if (!run.traceTarget || !isSameGroup(run.traceTarget.group, groupId)) return undefined;
  run.trace = [];
  return run.trace;
}

function invocationsOf(program: CompiledProgram, run: RunState, groupId: readonly number[]): Invocation[] {
  const [sizeX, sizeY, sizeZ] = program.workgroupSize;
  const trace = traceOf(run, groupId);
  const invocations: Invocation[] = [];
  for (let z = 0; z < sizeZ; z++)
    for (let y = 0; y < sizeY; y++)
      for (let x = 0; x < sizeX; x++) {
        const localId = [x, y, z];
        invocations.push({
          localId,
          groupId,
          globalId: localId.map((id, axis) => groupId[axis]! * program.workgroupSize[axis]! + id),
          localIndex: invocations.length,
          globals: [],
          ...(trace && run.traceTarget!.lane === invocations.length ? { trace } : {}),
        });
      }
  return invocations;
}

/** Every invocation reaches a barrier before any passes it, all a barrier promises (GLSL 4.60, 8.16). */
function runGroup(program: CompiledProgram, run: RunState, groupId: readonly number[]): void {
  const shared = program.sharedZeros.map(cloned) as Value[];
  const frames = invocationsOf(program, run, groupId).map((invocation): Frame => {
    program.initialGlobals(invocation, shared, run);
    return program.main.enter({ locals: [], invocation, shared, run }, []);
  });
  if (!program.mainWaits) {
    for (const frame of frames) program.main.run(frame);
    return;
  }
  let waiting = frames.map((frame) => program.main.steps(frame));
  while (waiting.length > 0) waiting = waiting.filter((steps) => !steps.next().done);
}
