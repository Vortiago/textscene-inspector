import type { Diagnostic } from './types.js';
import { FILE_DIAGNOSTICS } from './fileDiagnostics.js';
import { armDiagnostic } from './ruleArms.js';
import type { NodeOrigin, RawNode, StrictScene } from '../parser/types.js';

/** Where the later sibling comes from: another heading, or this one read again after an empty key. */
function laterSource(earlier: NodeOrigin<RawNode>, later: NodeOrigin<RawNode>): string {
  if (later.line === earlier.line && later.column === earlier.column) {
    return 'An empty key in its body ends the body, and Godot reads this heading again as a second node';
  }
  return `The heading on line ${later.line} adds a second node`;
}

/** One warning per heading a later sibling of its name replaces: Phase 2 runs no node rule on it. */
export function replacedSiblingDiagnostics(scene: StrictScene): Diagnostic[] {
  return [...scene.replacedSiblings].map(([earlier, later]) =>
    armDiagnostic(
      FILE_DIAGNOSTICS.replacedSibling,
      earlier.node,
      `${laterSource(earlier, later)} named '${earlier.node.name}' under the same parent. Godot keeps only ` +
        'the later node in the tree, so this one never enters it. No semantic rule ran on it or on anything below it.',
      { line: earlier.line, column: earlier.column }
    )
  );
}
