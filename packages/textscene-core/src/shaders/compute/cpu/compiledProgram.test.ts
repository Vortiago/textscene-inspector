import { describe, expect, it } from 'vitest';
import { ComputeDispatchError } from '../checkDispatch.js';
import { compileComputeStage } from '../compileCompute.js';
import { ComputeRefusal } from '../computeRefusal.js';
import type { ComputeProgram } from '../computeProgram.js';
import { CompiledProgram } from './compiledProgram.js';
import { harnessOf, RESULT_BUFFER } from './compilerHarness.testkit.js';
import type { ComputeTraceEntry, Frame } from './frame.js';

const NO_SPECIALISATION = new Map<number, number | boolean>();

/** A stage of `layout` for its `in` and `body` after the result buffer and the `declarations`. */
const stageText = (layout: string, declarations: string, body = '') => `#version 450
${layout}
${RESULT_BUFFER}
${declarations}
void main() {
${body}
}
`;

function programOf(text: string): ComputeProgram {
  const { program, refusal } = compileComputeStage({ path: 'compiled.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

const compiledOf = (
  text: string,
  specialization: ReadonlyMap<number, number | boolean> = NO_SPECIALISATION,
  isTraced = false
) => new CompiledProgram(programOf(text), specialization, isTraced);

const SINGLE = 'layout(local_size_x = 1) in;';

describe('CompiledProgram', () => {
  describe('workgroupSize', () => {
    it('holds the size the layout declares, 1 for an axis it leaves out', () => {
      const compiled = compiledOf(stageText('layout(local_size_x = 4, local_size_y = 2) in;', ''));
      expect(compiled.workgroupSize).toEqual([4, 2, 1]);
    });

    it('holds the size a dispatch gives an axis named by a specialisation id', () => {
      const text = stageText('layout(local_size_x = 2, local_size_x_id = 0) in;', '');
      expect(compiledOf(text).workgroupSize).toEqual([2, 1, 1]);
      expect(compiledOf(text, new Map([[0, 8]])).workgroupSize).toEqual([8, 1, 1]);
    });
  });

  describe('mainWaits and hasBarrier', () => {
    const CHAIN = `
void sync() { barrier(); }
void wrapper() { sync(); }
void other() { }`;

    it('hold main as waiting when it reaches a barrier through the functions it calls', () => {
      const compiled = compiledOf(stageText(SINGLE, CHAIN, 'wrapper();'));
      expect(compiled.mainWaits).toBe(true);
      expect(['sync', 'wrapper', 'main'].map((name) => compiled.hasBarrier(name))).toEqual([
        true,
        true,
        true,
      ]);
    });

    it('hold a function that reaches no barrier as not waiting', () => {
      const compiled = compiledOf(stageText(SINGLE, CHAIN, 'wrapper();'));
      expect(compiled.hasBarrier('other')).toBe(false);
      expect(compiled.hasBarrier('noSuchFunction')).toBe(false);
    });

    it('hold main as not waiting when no function reaches a barrier', () => {
      const compiled = compiledOf(stageText(SINGLE, CHAIN, 'other();'));
      expect(compiled.mainWaits).toBe(false);
      expect(compiled.hasBarrier('main')).toBe(false);
    });
  });

  describe('functionNamed', () => {
    const HELPER = 'uint helper(uint x) { return x + 1u; }';

    it('gives the compiled main as the entry', () => {
      const compiled = compiledOf(stageText(SINGLE, HELPER));
      expect(compiled.functionNamed('main')).toBe(compiled.main);
    });

    it('compiles a function once and gives the same one again', () => {
      const compiled = compiledOf(stageText(SINGLE, HELPER));
      expect(compiled.functionNamed('helper')).toBe(compiled.functionNamed('helper'));
    });

    it('gives a function the slots of its parameters', () => {
      const compiled = compiledOf(stageText(SINGLE, 'uint two(uint a, uint b) { return a + b; }'));
      expect(compiled.functionNamed('two')!.parameterSlots).toEqual([0, 1]);
    });

    it('gives nothing for a name no function declares', () => {
      expect(compiledOf(stageText(SINGLE, HELPER)).functionNamed('noSuchFunction')).toBeUndefined();
    });
  });

  describe('a program without main', () => {
    it('refuses, naming the missing entry point', () => {
      const program = programOf(stageText(SINGLE, ''));
      const withoutMain: ComputeProgram = {
        ...program,
        stage: {
          ...program.stage,
          declarations: program.stage.declarations.filter(
            (declaration) => !(declaration.kind === 'function' && declaration.name === 'main')
          ),
        },
      };
      expect(() => new CompiledProgram(withoutMain, NO_SPECIALISATION)).toThrow(ComputeRefusal);
      expect(() => new CompiledProgram(withoutMain, NO_SPECIALISATION)).toThrow(
        'Missing entry point function: main'
      );
    });
  });

  describe('newShared', () => {
    const SHARED = 'shared uint items[2]; shared vec2 point;';

    it('gives the zero of each shared variable, in declaration order', () => {
      const harness = harnessOf(stageText(SINGLE, SHARED));
      expect(harness.compiled.newShared(harness.frame.run)).toEqual([
        [0, 0],
        [0, 0],
      ]);
    });

    it('gives each workgroup its own copy', () => {
      const harness = harnessOf(stageText(SINGLE, SHARED));
      const first = harness.compiled.newShared(harness.frame.run);
      (first[0] as number[])[0] = 5;
      expect(harness.compiled.newShared(harness.frame.run)[0]).toEqual([0, 0]);
    });

    it('gives nothing for a program with no shared variable', () => {
      const harness = harnessOf(stageText(SINGLE, ''));
      expect(harness.compiled.newShared(harness.frame.run)).toEqual([]);
    });
  });

  describe('initialGlobals', () => {
    const GLOBALS = 'layout(constant_id = 1) const uint K = 3u;\nuint seed = K + 1u;\nuvec2 pair;';

    /** A frame of a new invocation, whose globals `initialGlobals` fills. */
    const freshFrame = (frame: Frame): Frame => ({
      ...frame,
      invocation: { ...frame.invocation, globals: [] },
    });

    it('runs the initialiser of each global and gives one with none its zero', () => {
      const harness = harnessOf(stageText(SINGLE, GLOBALS));
      const frame = freshFrame(harness.frame);
      harness.compiled.initialGlobals(frame);
      expect(frame.invocation.globals).toEqual([4, [0, 0]]);
    });

    it('reads a specialisation constant at the value the dispatch gives', () => {
      const harness = harnessOf(stageText(SINGLE, GLOBALS));
      const specialised = new CompiledProgram(harness.program, new Map([[1, 9]]));
      const frame = freshFrame(harness.frame);
      specialised.initialGlobals(frame);
      expect(frame.invocation.globals[0]).toBe(10);
    });
  });

  describe('checkWorkgroupLanes', () => {
    const BARRIER = 'barrier();';

    it('allows a workgroup that holds few lanes', () => {
      const compiled = compiledOf(stageText('layout(local_size_x = 64) in;', 'uint small[10];', BARRIER));
      expect(() => compiled.checkWorkgroupLanes()).not.toThrow();
    });

    it('refuses a workgroup whose invocations together hold more than 2^24 lanes', () => {
      const compiled = compiledOf(stageText('layout(local_size_x = 1024) in;', 'uint big[20000];', BARRIER));
      expect(() => compiled.checkWorkgroupLanes()).toThrow(ComputeDispatchError);
      expect(() => compiled.checkWorkgroupLanes()).toThrow(/a workgroup of 1024 invocations of \d+ lanes/);
    });
  });

  describe('main', () => {
    const TRACED_BODY = 'uint a = 1u; result.values[0] = a + 1u;';

    /** Runs the entry of `compiled` once over the buffers and frame of `harness`. */
    function runMain(compiled: CompiledProgram, frame: Frame): void {
      const mainFrame: Frame = { ...frame, locals: compiled.main.newLocals() };
      compiled.main.count(mainFrame);
      compiled.main.run(mainFrame);
    }

    it('runs the body of the shader against the bound buffers', () => {
      const harness = harnessOf(stageText(SINGLE, '', TRACED_BODY));
      runMain(harness.compiled, harness.frame);
      expect(new Uint32Array(harness.bytesOf(0))[0]).toBe(2);
    });

    it('counts the call as one step', () => {
      const harness = harnessOf(stageText(SINGLE, '', ''));
      const mainFrame: Frame = { ...harness.frame, locals: harness.compiled.main.newLocals() };
      harness.compiled.main.count(mainFrame);
      expect(harness.frame.run.steps).toBe(1);
    });

    it('records each statement with its value when the program is compiled for a trace', () => {
      const harness = harnessOf(stageText(SINGLE, '', TRACED_BODY));
      const traced = new CompiledProgram(harness.program, NO_SPECIALISATION, true);
      const trace: ComputeTraceEntry[] = [];
      runMain(traced, { ...harness.frame, invocation: { ...harness.frame.invocation, trace } });
      expect(trace.map((entry) => entry.value)).toEqual([1, 2]);
    });

    it('records nothing when the program is compiled for no trace', () => {
      const harness = harnessOf(stageText(SINGLE, '', TRACED_BODY));
      const trace: ComputeTraceEntry[] = [];
      runMain(harness.compiled, { ...harness.frame, invocation: { ...harness.frame.invocation, trace } });
      expect(trace).toEqual([]);
    });
  });
});
