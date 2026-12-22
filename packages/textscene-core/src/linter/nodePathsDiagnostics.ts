import type { RawNode, RawScene } from '../parser/types.js';
import { isTypeUnknowable } from '../parser/typeUnknowable.js';
import { findClassProperty, type ClassProperty } from '../godot/classdb/classProperty.js';
import { PROPERTY_HINT } from '../godot/classdb/propertyHint.js';
import { nodePathLiteral } from '../godot/variant/variantParser.js';
import { VARIANT_TYPE } from '../godot/variant/variantType.js';
import { FILE_DIAGNOSTICS } from './fileDiagnostics.js';
import { armDiagnostic } from './ruleArms.js';
import { propertyLocation } from './sourceLocation.js';
import type { Diagnostic, SourceLines } from './types.js';

const takesNode = ({ type, hint }: ClassProperty): boolean =>
  type === VARIANT_TYPE.OBJECT && hint === PROPERTY_HINT.NODE_TYPE;

const takesNodePath = ({ type }: ClassProperty): boolean => type === VARIANT_TYPE.NODE_PATH;

function notListedDiagnostic(node: RawNode, key: string, lines: SourceLines): Diagnostic {
  return armDiagnostic(
    FILE_DIAGNOSTICS.nodeTypedPropertyNotInNodePaths,
    node,
    `Property '${key}' takes a node, and node_paths in the heading does not list it, so Godot does not ` +
      `resolve the path and loads the property as null. Add "${key}" to node_paths.`,
    propertyLocation(lines, node, key)
  );
}

function listedInErrorDiagnostic(node: RawNode, key: string, lines: SourceLines): Diagnostic {
  return armDiagnostic(
    FILE_DIAGNOSTICS.nodePathPropertyInNodePaths,
    node,
    `Property '${key}' takes a NodePath, and node_paths in the heading lists it, so Godot resolves the path ` +
      `to a node, which the property refuses, and the path is lost. Remove "${key}" from node_paths.`,
    propertyLocation(lines, node, key)
  );
}

function propertyDiagnostic(node: RawNode, key: string, lines: SourceLines): Diagnostic | null {
  const property = findClassProperty(node.type, key);
  if (!property) return null;
  const isListed = node.nodePaths?.includes(key) ?? false;
  if (takesNode(property) && !isListed) return notListedDiagnostic(node, key, lines);
  if (takesNodePath(property) && isListed) return listedInErrorDiagnostic(node, key, lines);
  return null;
}

function sweepNode(node: RawNode, lines: SourceLines, into: Diagnostic[]): void {
  if (node.hasUnreadableNodePaths) return;
  for (const [key, value] of Object.entries(node.rawProperties)) {
    // An empty path or null names no node, so neither fault loses one.
    if (!nodePathLiteral(value)) continue;
    const diagnostic = propertyDiagnostic(node, key, lines);
    if (diagnostic) into.push(diagnostic);
  }
}

function sweepOutsideInstances(nodes: readonly RawNode[], lines: SourceLines, into: Diagnostic[]): void {
  for (const node of nodes) {
    if (isTypeUnknowable(node)) continue;
    sweepNode(node, lines, into);
    sweepOutsideInstances(node.children, lines, into);
  }
}

/** Each property that loads empty because its type and its heading's `node_paths` disagree. */
export function nodePathsDiagnostics(scene: RawScene, lines: SourceLines): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  sweepOutsideInstances(scene.nodes, lines, diagnostics);
  return diagnostics;
}
