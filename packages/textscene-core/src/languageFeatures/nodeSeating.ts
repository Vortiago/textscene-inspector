/**
 * The `[node]` headings of a document, seated as the parsers seat them (`seatScene`), and the one
 * walk that resolves a root-relative node path over them. Built on the first request, since most
 * editor requests never read it.
 */

import { connectionEndResolver, type ConnectionEndResolver } from '../parser/connectionEnd.js';
import { createRawNode, nodeOrigin } from '../parser/rawNode.js';
import {
  replacingSiblings,
  seatedParents,
  seatScene,
  type SceneSeating,
} from '../parser/sceneTreeBuilder.js';
import type { NodePathResolution, RawNode } from '../parser/types.js';
import type { ParsedHeading } from '../parser/utils.js';
import { perObject } from '@textscene/utils/perObject';
import type { DocumentSection, LanguageDocument } from './document.js';

/** A `[node]` heading with the headings Godot seats under it. */
export interface SeatedSection {
  readonly section: DocumentSection;
  readonly children: readonly SeatedSection[];
}

interface DocumentSeating {
  readonly seating: SceneSeating<RawNode>;
  readonly resolveConnectionEnd: ConnectionEndResolver<RawNode>;
  /** Each seated tree node, and each unseated heading's node, to its heading. */
  readonly sectionByNode: ReadonlyMap<RawNode, DocumentSection>;
  /** The scene root, then each heading left out of the tree, in line order. */
  readonly tree: readonly SeatedSection[];
  /** The root-relative path of each seated heading with a name. Built on the first read: the outline never reads it. */
  paths(): ReadonlyMap<DocumentSection, string>;
  replaced(): ReadonlyMap<DocumentSection, DocumentSection>;
  /** The outline needs only the tree, so parent references are built on the first navigation request. */
  parents(): ReadonlyMap<DocumentSection, DocumentSection>;
}

/** A `[node]` section's properties, keyed as the parser's bag keys them. */
function rawPropertiesOf(section: DocumentSection): Record<string, string> {
  return Object.fromEntries(section.properties.map(({ storedKey, value }) => [storedKey, value]));
}

function headingOf(section: DocumentSection): ParsedHeading {
  return { type: section.tag, attributes: { ...section.attributes } };
}

/** Each section out of the tree to the later sibling heading that took it out. */
function sectionsReplaced(
  seating: SceneSeating<RawNode>,
  sectionByNode: ReadonlyMap<RawNode, DocumentSection>
): ReadonlyMap<DocumentSection, DocumentSection> {
  return new Map(
    [...replacingSiblings(seating)].map(([node, later]) => [
      sectionByNode.get(node)!,
      sectionByNode.get(later)!,
    ])
  );
}

function seat(document: LanguageDocument): DocumentSeating {
  const headings = document.sections
    .filter(({ kind }) => kind === 'node')
    .map((section) => {
      const heading = headingOf(section);
      const node = createRawNode(heading, rawPropertiesOf(section));
      const place = { line: section.headingLine, column: section.headingColumns.start + 1 };
      return { section, ...nodeOrigin(heading, node, place) };
    });
  const seating = seatScene(headings);
  const sectionByNode = new Map<RawNode, DocumentSection>();
  for (const { node, section } of headings) sectionByNode.set(seating.seated.get(node) ?? node, section);
  const seated = (node: RawNode): SeatedSection => ({
    section: sectionByNode.get(node)!,
    children: node.children.map(seated),
  });
  const unseated = headings.flatMap(({ node }) => {
    const seat = seating.seated.get(node);
    if (seat === undefined) return [node];
    return seating.displaced.has(seat) ? [seat] : [];
  });
  let paths: ReadonlyMap<DocumentSection, string> | undefined;
  let replaced: ReadonlyMap<DocumentSection, DocumentSection> | undefined;
  let parents: ReadonlyMap<DocumentSection, DocumentSection> | undefined;
  return {
    seating,
    resolveConnectionEnd: connectionEndResolver(headings, seating),
    sectionByNode,
    tree: [...seating.roots, ...unseated].map(seated),
    paths: () =>
      (paths ??= new Map([...seating.pathOf].map(([node, path]) => [sectionByNode.get(node)!, path]))),
    replaced: () => (replaced ??= sectionsReplaced(seating, sectionByNode)),
    parents: () =>
      (parents ??= new Map(
        [...seatedParents(seating.roots), ...seating.overrideParents].map(([child, parent]) => [
          sectionByNode.get(child)!,
          sectionByNode.get(parent)!,
        ])
      )),
  };
}

/** An entry lives as long as its document. */
const seatingOf = perObject(seat);

/** The `[node]` headings as Godot seats them: the scene root, then each heading left out of the tree, in line order. */
export function seatedNodeTree(document: LanguageDocument): readonly SeatedSection[] {
  return seatingOf(document).tree;
}

/** The root-relative path of each seated `[node]` heading with a name, a replaced one's included. */
export function seatedNodePaths(document: LanguageDocument): ReadonlyMap<DocumentSection, string> {
  return seatingOf(document).paths();
}

/** Each `[node]` heading out of the tree to the later sibling heading that took it out. */
export function replacedNodeSections(
  document: LanguageDocument
): ReadonlyMap<DocumentSection, DocumentSection> {
  return seatingOf(document).replaced();
}

/** The `[node]` heading a root-relative node path names, or undefined where no heading is seated there. */
export function nodeSectionOfPath(document: LanguageDocument, path: string): DocumentSection | undefined {
  const seating = seatingOf(document);
  return sectionOf(seating, seating.seating.resolve(path));
}

/** A parent reference can name an explicit override even when the outline seats both headings together. */
export function nodeSectionOfParent(
  document: LanguageDocument,
  heading: DocumentSection
): DocumentSection | undefined {
  return seatingOf(document).parents().get(heading);
}

/**
 * The `[node]` heading a `[connection]` end names: the node its written path walks to, else the one
 * its `from_uid_path=` or `to_uid_path=` lands on. The linter resolves an end the same way.
 */
export function nodeSectionOfConnectionEnd(
  document: LanguageDocument,
  path: string,
  idTrail: readonly number[] | undefined
): DocumentSection | undefined {
  const seating = seatingOf(document);
  return sectionOf(seating, seating.resolveConnectionEnd(path, idTrail));
}

/** The `[node]` heading a resolution found, or undefined. */
function sectionOf(
  { sectionByNode }: DocumentSeating,
  resolution: NodePathResolution<RawNode>
): DocumentSection | undefined {
  return resolution.status === 'found' ? sectionByNode.get(resolution.node) : undefined;
}
