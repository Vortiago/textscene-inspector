import type { ConstantNode, ControlFlowNode, DeclarationNode, Statement } from '../../language/shaderTree.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { isBarrier } from './calls.js';
import type { ExpressionCompiler } from './expressions.js';
import { step, type ComputeTraceEntry, type Frame } from './frame.js';
import type { Value } from './lanes.js';
import { cloned, zeroValue } from './values.js';

/** How a statement ends: next, out of a loop or switch, a loop's next pass, or out of the function. */
export const FLOW = { Next: 0, Break: 1, Continue: 2, Return: 3 } as const;
export type Flow = (typeof FLOW)[keyof typeof FLOW];

/** A statement that runs to its end without waiting. */
export type Execute = (frame: Frame) => Flow;

/** A statement that may wait at a barrier: it yields at each wait and returns how it ends. */
export type Steps = (frame: Frame) => Generator<void, Flow>;

/** Whether a statement waits at a barrier, directly or in a function it calls. */
export type Waits = (statement: Statement) => boolean;

/** Compiles statements twice over: plainly, and as generators for the ones that wait at a barrier. */
export class StatementCompiler {
  constructor(
    private compiler: ExpressionCompiler,
    private readonly waits: Waits,
    private readonly isTraced: boolean
  ) {}

  block(statements: readonly Statement[]): Execute {
    const outer = this.compiler;
    this.compiler = outer.child();
    try {
      const compiled = statements.map((statement) => this.statement(statement));
      return (frame) => {
        for (const run of compiled) {
          const flow = run(frame);
          if (flow !== FLOW.Next) return flow;
        }
        return FLOW.Next;
      };
    } finally {
      this.compiler = outer;
    }
  }

  steppedBlock(statements: readonly Statement[]): Steps {
    const outer = this.compiler;
    this.compiler = outer.child();
    try {
      const compiled = statements.map((statement) =>
        this.waits(statement) ? this.tracedSteps(statement) : plainSteps(this.statement(statement))
      );
      return function* (frame) {
        for (const run of compiled) {
          const flow = yield* run(frame);
          if (flow !== FLOW.Next) return flow;
        }
        return FLOW.Next;
      };
    } finally {
      this.compiler = outer;
    }
  }

  statement(statement: Statement): Execute {
    const run = this.untracedStatement(statement);
    if (!this.isTraced || statement.kind === 'block') return run;
    const { position } = statement;
    if (isValueStatement(statement)) return run;
    return (frame) => {
      frame.invocation.trace?.push({ position });
      return run(frame);
    };
  }

  private tracedSteps(statement: Statement): Steps {
    const steps = this.steppedStatement(statement);
    if (!this.isTraced || statement.kind === 'block') return steps;
    const { position } = statement;
    return (frame) => {
      frame.invocation.trace?.push({ position });
      return steps(frame);
    };
  }

  private untracedStatement(statement: Statement): Execute {
    switch (statement.kind) {
      case 'declaration':
        return this.declaration(statement);
      case 'block':
        return this.block(statement.statements);
      case 'control flow':
        return this.controlFlow(statement);
      case 'slot':
        throw new ComputeRefusal(
          'unsupported',
          'expected no material slot in a compute shader',
          statement.position
        );
      default: {
        const evaluate = this.compiler.expression(statement);
        if (this.isTraced)
          return (frame) => {
            traced(frame.invocation.trace, statement.position, evaluate(frame));
            return FLOW.Next;
          };
        return (frame) => {
          evaluate(frame);
          return FLOW.Next;
        };
      }
    }
  }

  /** A name is in scope after its initialiser (GLSL 4.60, 4.2.2), so `int x = x;` reads the outer `x`. */
  private declaration(node: DeclarationNode): Execute {
    const stores = node.declarators.map((declarator) => {
      const value = declarator.value && this.compiler.expression(declarator.value);
      const slot = this.compiler.slots.count++;
      this.compiler.scope.declare(declarator.name, { kind: 'local', slot });
      const { structOf } = this.compiler;
      const zero = zeroValue(node.type, declarator.arraySize, structOf);
      const store = (frame: Frame) => {
        frame.locals[slot] = value ? cloned(value(frame)) : cloned(zero);
      };
      if (!this.isTraced) return store;
      return (frame: Frame) => {
        store(frame);
        traced(frame.invocation.trace, node.position, frame.locals[slot]!);
      };
    });
    return (frame) => {
      for (const store of stores) store(frame);
      return FLOW.Next;
    };
  }

  private controlFlow(node: ControlFlowNode): Execute {
    const { expressions, blocks, position } = node;
    switch (node.flow) {
      case 'FLOW_OP_IF': {
        const condition = this.compiler.expression(expressions[0]!);
        const [then, otherwise] = blocks.map((block) => this.block(block.statements));
        return (frame) => (condition(frame) ? then!(frame) : otherwise ? otherwise(frame) : FLOW.Next);
      }
      case 'FLOW_OP_RETURN': {
        const value = expressions[0] && this.compiler.expression(expressions[0]);
        return (frame) => {
          if (value) frame.returned = cloned(value(frame));
          return FLOW.Return;
        };
      }
      case 'FLOW_OP_BREAK':
        return () => FLOW.Break;
      case 'FLOW_OP_CONTINUE':
        return () => FLOW.Continue;
      case 'FLOW_OP_SWITCH':
        return this.switchStatement(node);
      case 'FLOW_OP_FOR':
      case 'FLOW_OP_WHILE':
      case 'FLOW_OP_DO':
        return this.loop(node);
      default:
        throw new ComputeRefusal(
          'unsupported',
          `expected a statement a compute shader runs, found ${node.flow}`,
          position
        );
    }
  }

  private loop(node: ControlFlowNode): Execute {
    const outer = this.compiler;
    this.compiler = outer.child();
    try {
      const parts = this.loopParts(node);
      const { init, condition, body, next, isDo } = parts;
      return (frame) => {
        init(frame);
        for (let first = true; ; first = false) {
          if (!(isDo && first) && !condition(frame)) return FLOW.Next;
          step(frame, node.position);
          const flow = body!(frame);
          if (flow === FLOW.Break) return FLOW.Next;
          if (flow === FLOW.Return) return flow;
          next(frame);
        }
      };
    } finally {
      this.compiler = outer;
    }
  }

  /** The parts of a `for`, `while` or `do`: a missing condition is true. */
  private loopParts(node: ControlFlowNode, isStepped = false) {
    const { expressions, blocks } = node;
    const isFor = node.flow === 'FLOW_OP_FOR';
    const init = isFor ? this.sameScope(blocks[0]!.statements) : () => FLOW.Next;
    const conditionNode = isFor ? blocks[1]!.statements.at(-1) : expressions[0];
    const condition = conditionNode ? this.compiler.expression(conditionNode as never) : () => true;
    const bodyBlock = isFor ? blocks[3]! : blocks[0]!;
    const steps = isFor
      ? blocks[2]!.statements.map((statement) => this.compiler.expression(statement as never))
      : [];
    const next = (frame: Frame) => {
      for (const run of steps) run(frame);
    };
    return {
      init,
      condition: condition as (frame: Frame) => Value,
      body: isStepped ? undefined : this.block(bodyBlock.statements),
      steppedBody: isStepped ? this.steppedBlock(bodyBlock.statements) : undefined,
      next,
      isDo: node.flow === 'FLOW_OP_DO',
    };
  }

  /** A `for` initialiser declares into the loop's own scope, so its condition and body see it. */
  private sameScope(statements: readonly Statement[]): Execute {
    const compiled = statements.map((statement) => this.statement(statement));
    return (frame) => {
      for (const run of compiled) run(frame);
      return FLOW.Next;
    };
  }

  /** Execution falls through from the matching label until a `break` (GLSL 4.60, 6.2). */
  private switchStatement(node: ControlFlowNode): Execute {
    const selector = this.compiler.expression(node.expressions[0]!);
    const labels = node.blocks[0]!.statements as ControlFlowNode[];
    const bodies = labels.map((label) => this.block(label.blocks[0]!.statements));
    const entry = new Map<Value, number>();
    labels.forEach((label, index) => {
      if (label.flow === 'FLOW_OP_CASE') entry.set((label.expressions[0] as ConstantNode).values[0]!, index);
    });
    const fallback = labels.findIndex((label) => label.flow === 'FLOW_OP_DEFAULT');
    return (frame) => {
      const first = entry.get(selector(frame)) ?? fallback;
      if (first === -1) return FLOW.Next;
      for (let index = first; index < bodies.length; index++) {
        const flow = bodies[index]!(frame);
        if (flow === FLOW.Break) return FLOW.Next;
        if (flow !== FLOW.Next) return flow;
      }
      return FLOW.Next;
    };
  }

  /** A statement that waits: a barrier, a call of a function that waits, or a block or branch around one. */
  steppedStatement(statement: Statement): Steps {
    if (statement.kind === 'block') return this.steppedBlock(statement.statements);
    if (statement.kind === 'operator' && statement.op === 'OP_CALL') {
      const call = statement as Statement & { function: string };
      if (isBarrier(call.function))
        return function* () {
          yield;
          return FLOW.Next;
        };
      return this.compiler.program.steppedCall(call as never, this.compiler);
    }
    if (statement.kind === 'control flow' && statement.flow === 'FLOW_OP_IF') {
      const condition = this.compiler.expression(statement.expressions[0]!);
      const [then, otherwise] = statement.blocks.map((block) => this.steppedBlock(block.statements));
      return function* (frame) {
        if (condition(frame)) return yield* then!(frame);
        return otherwise ? yield* otherwise(frame) : FLOW.Next;
      };
    }
    if (statement.kind === 'control flow' && /^FLOW_OP_(FOR|WHILE|DO)$/.test(statement.flow))
      return this.steppedLoop(statement);
    throw new ComputeRefusal(
      'unsupported',
      `expected a barrier only in blocks, branches, loops and calls, found ${statement.kind}`,
      statement.position
    );
  }

  private steppedLoop(node: ControlFlowNode): Steps {
    const outer = this.compiler;
    this.compiler = outer.child();
    try {
      const { init, condition, steppedBody, next, isDo } = this.loopParts(node, true);
      return function* (frame) {
        init(frame);
        for (let first = true; ; first = false) {
          if (!(isDo && first) && !condition(frame)) return FLOW.Next;
          step(frame, node.position);
          const flow = yield* steppedBody!(frame);
          if (flow === FLOW.Break) return FLOW.Next;
          if (flow === FLOW.Return) return flow;
          next(frame);
        }
      };
    } finally {
      this.compiler = outer;
    }
  }
}

/** A declaration or an expression statement, which the trace records with the value it computes. */
const isValueStatement = (statement: Statement) =>
  statement.kind !== 'control flow' && statement.kind !== 'slot';

function traced(trace: ComputeTraceEntry[] | undefined, position: Statement['position'], value: Value) {
  trace?.push({ position, value: cloned(value) });
}

/** A statement that never waits, run as one step of a generator. */
function plainSteps(run: Execute): Steps {
  // eslint-disable-next-line require-yield -- a statement that never waits yields nothing
  return function* (frame) {
    return run(frame);
  };
}
