import { spendCompileWork } from '../../language/compileWork.js';
import { innerScopes } from '../../language/nameScope.js';
import type {
  ConstantNode,
  ControlFlowNode,
  DeclarationNode,
  Expression,
  Statement,
} from '../../language/shaderTree.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { expressionsWork, statementWork } from '../statementWork.js';
import { isBarrier } from './calls.js';
import type { ExpressionCompiler } from './expressions.js';
import { record, spendSteps, type Frame } from './frame.js';
import { zeroCopierFor } from './meteredValues.js';
import type { Value } from './lanes.js';
import type { Scope } from './scope.js';
import type { Evaluate } from './places.js';

/** How a statement ends: next, out of a loop or switch, a loop's next pass, or out of the function. */
export const FLOW = { Next: 0, Break: 1, Continue: 2, Return: 3 } as const;
export type Flow = (typeof FLOW)[keyof typeof FLOW];

/** A statement that runs to its end without waiting. */
export type Execute = (frame: Frame) => Flow;

/** A statement that may wait at a barrier: it yields at each wait and returns how it ends. */
export type Steps = (frame: Frame) => Generator<void, Flow>;

/** Whether a statement waits at a barrier, directly or in a function it calls. */
export type Waits = (statement: Statement) => boolean;

/** A compiled statement: a plain function, or a generator when it waits at a barrier. */
export type Part =
  { readonly run: Execute; readonly steps?: undefined } | { readonly run?: undefined; readonly steps: Steps };

/** The statement as a generator, whether it waits or not. */
export const stepsOf = (part: Part): Steps => part.steps ?? plainSteps(part.run!);

/** Compiles each statement once; one that waits, and each statement around it, becomes a generator. */
export class StatementCompiler {
  constructor(
    private compiler: ExpressionCompiler,
    private readonly waits: Waits,
    private readonly isTraced: boolean
  ) {}

  block(statements: readonly Statement[]): Part {
    return this.inScope(this.compiler.scope.child(), () => this.sequence(statements));
  }

  /** Each block of `node`, in the scope `innerScopes` gives it. */
  private blocksOf(node: Statement): Part[] {
    return innerScopes(node, this.compiler.scope).map(([block, scope]) =>
      this.inScope(scope, () => this.sequence(block.statements))
    );
  }

  /** `statements` in the current scope, as a switch's labels share one. */
  private sequence(statements: readonly Statement[]): Part {
    const part = sequence(statements.map((statement) => this.statement(statement)));
    if (statements.length === 0) return part;
    let work = 0;
    for (const statement of statements) work += statementWork(statement);
    return metered(part, work, statements[0]!.position);
  }

  private inScope<T>(scope: Scope, compile: () => T): T {
    const outer = this.compiler;
    this.compiler = outer.inScope(scope);
    try {
      return compile();
    } finally {
      this.compiler = outer;
    }
  }

  private statement(statement: Statement): Part {
    spendCompileWork(1, statement.position);
    const part = this.untracedStatement(statement);
    if (!this.isTraced || statement.kind === 'block' || isValueStatement(statement)) return part;
    const { position } = statement;
    if (part.steps)
      return {
        steps: (frame) => {
          record(frame, position);
          return part.steps(frame);
        },
      };
    const { run } = part;
    return {
      run: (frame) => {
        record(frame, position);
        return run(frame);
      },
    };
  }

  private untracedStatement(statement: Statement): Part {
    switch (statement.kind) {
      case 'declaration':
        return { run: this.declaration(statement) };
      case 'block':
        return this.blocksOf(statement)[0]!;
      case 'control flow':
        return this.controlFlow(statement);
      case 'slot':
        throw new ComputeRefusal(
          'unsupported',
          'expected no material slot in a compute shader',
          statement.position
        );
      default:
        return this.waits(statement)
          ? { steps: this.waitingCall(statement) }
          : { run: this.expression(statement) };
    }
  }

  private expression(statement: Statement): Execute {
    const evaluate = this.compiler.expression(statement as never);
    if (this.isTraced)
      return (frame) => {
        record(frame, statement.position, evaluate(frame));
        return FLOW.Next;
      };
    return (frame) => {
      evaluate(frame);
      return FLOW.Next;
    };
  }

  /** A barrier, or a call of a function that waits at one. */
  private waitingCall(statement: Statement): Steps {
    if (statement.kind === 'operator' && statement.op === 'OP_CALL') {
      const call = statement as Statement & { function: string };
      if (isBarrier(call.function))
        return function* () {
          yield;
          return FLOW.Next;
        };
      return this.compiler.program.steppedCall(call as never, this.compiler);
    }
    throw new ComputeRefusal(
      'unsupported',
      `expected a barrier only in blocks, branches, loops, switches and calls, found ${statement.kind}`,
      statement.position
    );
  }

  /** A name is in scope after its initialiser (GLSL 4.60, 4.2.2), so `int x = x;` reads the outer `x`. */
  private declaration(node: DeclarationNode): Execute {
    const stores = node.declarators.map((declarator) => {
      const value = declarator.value && this.compiler.owned(declarator.value);
      const slot = this.compiler.slots.count++;
      this.compiler.scope.declare(declarator.name, { kind: 'local', slot });
      const { structOf, slots } = this.compiler;
      slots.budget.add(declarator.name, node.type, declarator.arraySize, structOf, declarator.position);
      const zero = zeroCopierFor(node.type, declarator.arraySize, structOf, declarator.position);
      const store = (frame: Frame) => {
        frame.locals[slot] = value ? value(frame) : zero(frame.run);
      };
      if (!this.isTraced) return store;
      return (frame: Frame) => {
        store(frame);
        record(frame, node.position, frame.locals[slot]!);
      };
    });
    if (stores.length === 1) {
      const [only] = stores;
      return (frame) => {
        only!(frame);
        return FLOW.Next;
      };
    }
    return (frame) => {
      for (const store of stores) store(frame);
      return FLOW.Next;
    };
  }

  private controlFlow(node: ControlFlowNode): Part {
    const { expressions, position } = node;
    switch (node.flow) {
      case 'FLOW_OP_IF':
        return this.branch(node);
      case 'FLOW_OP_RETURN': {
        const value = expressions[0] && this.compiler.owned(expressions[0]);
        return {
          run: (frame) => {
            if (value) frame.returned = value(frame);
            return FLOW.Return;
          },
        };
      }
      case 'FLOW_OP_BREAK':
        return { run: () => FLOW.Break };
      case 'FLOW_OP_CONTINUE':
        return { run: () => FLOW.Continue };
      case 'FLOW_OP_SWITCH':
        return this.switchStatement(node);
      case 'FLOW_OP_FOR':
      case 'FLOW_OP_WHILE':
      case 'FLOW_OP_DO':
        return this.inScope(firstBlockScope(node, this.compiler.scope), () => this.loop(node));
      default:
        throw new ComputeRefusal(
          'unsupported',
          `expected a statement a compute shader runs, found ${node.flow}`,
          position
        );
    }
  }

  private branch(node: ControlFlowNode): Part {
    const condition = this.compiler.expression(node.expressions[0]!);
    const [then, otherwise] = this.blocksOf(node) as [Part, Part?];
    if (!then.steps && !otherwise?.steps) {
      const [runThen, runOtherwise] = [then.run!, otherwise?.run];
      return {
        run: (frame) => (condition(frame) ? runThen(frame) : runOtherwise ? runOtherwise(frame) : FLOW.Next),
      };
    }
    return {
      steps: function* (frame) {
        const chosen = condition(frame) ? then : otherwise;
        if (!chosen) return FLOW.Next;
        return chosen.steps ? yield* chosen.steps(frame) : chosen.run(frame);
      },
    };
  }

  /** A `for`, `while` or `do`, in the scope its blocks share. */
  private loop(node: ControlFlowNode): Part {
    const { expressions, blocks, position } = node;
    const isFor = node.flow === 'FLOW_OP_FOR';
    const init = isFor
      ? sequence(blocks[0]!.statements.map((statement) => this.statement(statement)))
      : undefined;
    if (init?.steps)
      throw new ComputeRefusal('unsupported', 'expected no barrier in a for initialiser', position);
    const runInit = init?.run;
    const conditionNodes = isFor ? blocks[1]!.statements : expressions.slice(0, 1);
    const condition = conditionOf(this.compiler.operands(conditionNodes as Expression[]));
    const updates = isFor ? this.compiler.operands(blocks[2]!.statements as Expression[]) : [];
    const body = this.sequence((isFor ? blocks[3]! : blocks[0]!).statements);
    const next = updatesOf(updates);
    const passWork =
      1 +
      expressionsWork(conditionNodes as Expression[]) +
      (isFor ? expressionsWork(blocks[2]!.statements as Expression[]) : 0);
    // A `do` runs its body once before it tests the condition.
    const isDo = node.flow === 'FLOW_OP_DO';
    if (!body.steps) {
      const runBody = body.run!;
      return {
        run: (frame) => {
          runInit?.(frame);
          for (let isFirst = isDo; ; isFirst = false) {
            if (!isFirst && !condition(frame)) return FLOW.Next;
            spendSteps(frame.run, passWork, position);
            const exit = loopExit(runBody(frame));
            if (exit !== FLOW.Continue) return exit;
            next(frame);
          }
        },
      };
    }
    const stepsBody = body.steps;
    return {
      steps: function* (frame) {
        runInit?.(frame);
        for (let isFirst = isDo; ; isFirst = false) {
          if (!isFirst && !condition(frame)) return FLOW.Next;
          spendSteps(frame.run, passWork, position);
          const exit = loopExit(yield* stepsBody(frame));
          if (exit !== FLOW.Continue) return exit;
          next(frame);
        }
      },
    };
  }

  /** Execution falls through from the matching label until a `break` (GLSL 4.60, 6.2). */
  private switchStatement(node: ControlFlowNode): Part {
    const selector = this.compiler.expression(node.expressions[0]!);
    const labels = node.blocks[0]!.statements as ControlFlowNode[];
    const entry = new Map<Value, number>();
    labels.forEach((label, index) => {
      if (label.flow === 'FLOW_OP_CASE') entry.set((label.expressions[0] as ConstantNode).values[0]!, index);
    });
    const fallback = labels.findIndex((label) => label.flow === 'FLOW_OP_DEFAULT');
    const firstOf = (frame: Frame) => entry.get(selector(frame)) ?? fallback;
    const bodies = this.inScope(firstBlockScope(node, this.compiler.scope), () =>
      labels.map((label) => this.blocksOf(label)[0]!)
    );
    if (bodies.every((body) => !body.steps)) {
      const runs = bodies.map((body) => body.run!);
      return {
        run: (frame) => {
          const first = firstOf(frame);
          if (first === -1) return FLOW.Next;
          for (let index = first; index < runs.length; index++) {
            const flow = runs[index]!(frame);
            if (flow === FLOW.Break) return FLOW.Next;
            if (flow !== FLOW.Next) return flow;
          }
          return FLOW.Next;
        },
      };
    }
    return {
      steps: function* (frame) {
        const first = firstOf(frame);
        if (first === -1) return FLOW.Next;
        for (let index = first; index < bodies.length; index++) {
          const body = bodies[index]!;
          const flow = body.steps ? yield* body.steps(frame) : body.run(frame);
          if (flow === FLOW.Break) return FLOW.Next;
          if (flow !== FLOW.Next) return flow;
        }
        return FLOW.Next;
      },
    };
  }
}

/** Statements run in order until one ends otherwise than `Next`; only a part that waits is a generator. */
/** The scope the first block of `node` runs in, which a `for`'s or a `switch`'s blocks share. */
const firstBlockScope = (node: Statement, scope: Scope): Scope => innerScopes(node, scope)[0]![1];

function sequence(parts: readonly Part[]): Part {
  if (parts.every((part) => !part.steps)) {
    const runs = parts.map((part) => part.run!);
    return {
      run: (frame) => {
        for (const run of runs) {
          const flow = run(frame);
          if (flow !== FLOW.Next) return flow;
        }
        return FLOW.Next;
      },
    };
  }
  return {
    steps: function* (frame) {
      for (const part of parts) {
        const flow = part.steps ? yield* part.steps(frame) : part.run(frame);
        if (flow !== FLOW.Next) return flow;
      }
      return FLOW.Next;
    },
  };
}

/** The part, which spends the work of its block's statements before it runs them. */
function metered(part: Part, work: number, position: SourcePosition): Part {
  if (part.run) {
    const { run } = part;
    return {
      run: (frame) => {
        spendSteps(frame.run, work, position);
        return run(frame);
      },
    };
  }
  const { steps } = part;
  return {
    steps: function* (frame) {
      spendSteps(frame.run, work, position);
      return yield* steps(frame);
    },
  };
}

/** What a loop does once its body ends: `Continue` goes on, any other flow leaves the loop. */
function loopExit(flow: Flow): Flow {
  if (flow === FLOW.Break) return FLOW.Next;
  return flow === FLOW.Return ? flow : FLOW.Continue;
}

/** A loop test: none is true, and a `for` comma list runs in order and tests its last operand. */
function conditionOf(operands: readonly Evaluate[]): Evaluate {
  if (operands.length === 0) return () => true;
  if (operands.length === 1) return operands[0]!;
  const last = operands.at(-1)!;
  const before = operands.slice(0, -1);
  return (frame) => {
    for (const operand of before) operand(frame);
    return last(frame);
  };
}

/** The updates of a `for` run in order; one update, the common case, runs without a loop. */
function updatesOf(updates: readonly Evaluate[]): (frame: Frame) => void {
  if (updates.length === 1) return updates[0]! as (frame: Frame) => void;
  return (frame) => {
    for (const update of updates) update(frame);
  };
}

/** A declaration or an expression statement, which the trace records with the value it computes. */
const isValueStatement = (statement: Statement) =>
  statement.kind !== 'control flow' && statement.kind !== 'slot';

/** A statement that never waits, run as one step of a generator. */
function plainSteps(run: Execute): Steps {
  // eslint-disable-next-line require-yield -- a statement that never waits yields nothing
  return function* (frame) {
    return run(frame);
  };
}
