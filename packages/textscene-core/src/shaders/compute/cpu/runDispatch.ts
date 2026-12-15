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

/** The invocations that wait together, each with its own ids and globals. */
function invocationsOf(program: CompiledProgram, run: RunState, groupId: readonly number[]): Invocation[] {
  const [sizeX, sizeY, sizeZ] = program.workgroupSize;
  const [baseX, baseY, baseZ] = [groupId[0]! * sizeX!, groupId[1]! * sizeY!, groupId[2]! * sizeZ!];
  const trace = traceOf(run, groupId);
  const invocations: Invocation[] = [];
  for (let z = 0; z < sizeZ!; z++)
    for (let y = 0; y < sizeY!; y++)
      for (let x = 0; x < sizeX!; x++) {
        const localIndex = invocations.length;
        invocations.push({
          localId: [x, y, z],
          groupId,
          globalId: [baseX + x, baseY + y, baseZ + z],
          localIndex,
          globals: [],
          trace: trace && run.traceTarget!.lane === localIndex ? trace : undefined,
        });
      }
  return invocations;
}

function runGroup(program: CompiledProgram, run: RunState, groupId: readonly number[]): void {
  const shared = program.sharedZeros.map(cloned) as Value[];
  if (program.mainWaits || run.traceTarget) runTogether(program, run, groupId, shared);
  else runInTurn(program, run, groupId, shared);
}

/** Every invocation reaches a barrier before any passes it, all a barrier promises (GLSL 4.60, 8.16). */
function runTogether(program: CompiledProgram, run: RunState, groupId: readonly number[], shared: Value[]) {
  const frames = invocationsOf(program, run, groupId).map((invocation): Frame => {
    const frame: Frame = { locals: program.main.newLocals(), invocation, shared, run };
    program.initialGlobals(frame);
    program.main.count(frame);
    return frame;
  });
  if (!program.mainWaits) {
    for (const frame of frames) program.main.run(frame);
    return;
  }
  runToBarriers(frames.map((frame) => program.main.steps(frame)));
}

/** One frame serves every invocation in turn: each declaration and initialiser writes its slot first. */
function runInTurn(program: CompiledProgram, run: RunState, groupId: readonly number[], shared: Value[]) {
  const [sizeX, sizeY, sizeZ] = program.workgroupSize as [number, number, number];
  const base = [groupId[0]! * sizeX, groupId[1]! * sizeY, groupId[2]! * sizeZ];
  const localId = [0, 0, 0];
  const globalId = [0, 0, 0];
  const invocation: Invocation = { localId, groupId, globalId, localIndex: 0, globals: [] };
  const frame: Frame = { locals: program.main.newLocals(), invocation, shared, run };
  for (let z = 0; z < sizeZ; z++)
    for (let y = 0; y < sizeY; y++)
      for (let x = 0; x < sizeX; x++) {
        localId[0] = x;
        localId[1] = y;
        localId[2] = z;
        globalId[0] = base[0]! + x;
        globalId[1] = base[1]! + y;
        globalId[2] = base[2]! + z;
        invocation.localIndex = (z * sizeY + y) * sizeX + x;
        frame.returned = undefined;
        program.initialGlobals(frame);
        program.main.count(frame);
        program.main.run(frame);
      }
}

/** Steps every live invocation to its next barrier, round by round, and drops each one that finishes. */
function runToBarriers(invocations: Iterator<unknown>[]): void {
  let live = invocations.length;
  while (live > 0) {
    let kept = 0;
    for (let index = 0; index < live; index++) {
      const steps = invocations[index]!;
      if (!steps.next().done) invocations[kept++] = steps;
    }
    live = kept;
  }
}
