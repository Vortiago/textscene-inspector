import type { ControlFlowNode, FunctionNode, Statement } from '../../language/shaderTree.js';
import { everyStatement } from '../../language/treeWalk.js';
import type { ComputeProgram } from '../computeProgram.js';

const isSwitch = (statement: Statement): statement is ControlFlowNode =>
  statement.kind === 'control flow' && statement.flow === 'FLOW_OP_SWITCH';

/** Whether a label before the last declares a variable, which a later label may read through fall-through. */
function declaresBeforeLastLabel(statement: ControlFlowNode): boolean {
  const labels = statement.blocks[0]!.statements as ControlFlowNode[];
  return labels
    .slice(0, -1)
    .some((label) => label.blocks[0]!.statements.some((part) => part.kind === 'declaration'));
}

/** The first switch whose labels share a declaration, which the lowering's block per label would split. */
export function switchSharingDeclaration(program: ComputeProgram): ControlFlowNode | undefined {
  for (const declaration of program.stage.declarations) {
    if (declaration.kind !== 'function') continue;
    for (const statement of everyStatement((declaration as FunctionNode).body))
      if (isSwitch(statement) && declaresBeforeLastLabel(statement)) return statement;
  }
  return undefined;
}
