import type { CallNode } from '../language/shaderTree.js';
import { everyExpressionIn, isCall } from '../language/treeWalk.js';
import type { TemplateDeclaration } from './templateTree.js';

/** A call that closes a cycle of calls, which glslang refuses (linkValidate.cpp checkCallGraphCycles). */
export function recursiveCall(declarations: readonly TemplateDeclaration[]): CallNode | undefined {
  const callees = calleesByFunction(declarations);
  const finished = new Set<string>();
  for (const root of callees.keys()) {
    const open = new Set<string>([root]);
    const pending = [{ name: root, next: callees.get(root)!.values() }];
    while (pending.length > 0) {
      const top = pending.at(-1)!;
      const step = top.next.next();
      if (step.done) {
        pending.pop();
        open.delete(top.name);
        finished.add(top.name);
        continue;
      }
      const call = step.value;
      const callee = call.function;
      if (open.has(callee)) return call;
      if (finished.has(callee) || !callees.has(callee)) continue;
      open.add(callee);
      pending.push({ name: callee, next: callees.get(callee)!.values() });
    }
  }
  return undefined;
}

/** Each defined function's first call to each callee, by the callee's name. */
function calleesByFunction(declarations: readonly TemplateDeclaration[]): Map<string, Map<string, CallNode>> {
  const callees = new Map<string, Map<string, CallNode>>();
  for (const declaration of declarations) {
    if (declaration.kind !== 'function') continue;
    const calls = new Map<string, CallNode>();
    for (const expression of everyExpressionIn(declaration.body))
      if (isCall(expression) && !calls.has(expression.function)) calls.set(expression.function, expression);
    callees.set(declaration.name, calls);
  }
  return callees;
}
