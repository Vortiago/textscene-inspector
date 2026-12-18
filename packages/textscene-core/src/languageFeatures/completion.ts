/**
 * Completion for the four things a `.tscn` writer reaches for: a class on a heading's
 * `type=`, a node name on `parent=`, a property key, and a value the property's hint
 * enumerates. A reference to a resource id completes from the file's own headings, and
 * a `res://` path completes through the host's listing when one is supplied.
 */

import { isDeprecatedPropertyName } from '../godot/classdb/deprecated.js';
import { VARIANT_TYPE, variantTypeName } from '../godot/variant/variantType.js';
import { classBaseChain } from '../godot/classdb/classBaseTypes.js';
import { classProperties, type ClassProperty } from '../godot/classdb/classProperty.js';
import { nodeClassNames, resourceClassNames, slotProperty } from './classInfo.js';
import type { DocumentSection, LanguageDocument, PropertyLocation } from './document.js';
import { enumEntriesOf } from './hints.js';
import { inPathOrder } from '../resources/resPath.js';
import { declaredResources, openReferenceAt, type ResourceRefKind } from './resourceRefs.js';
import { replacedNodeSections, seatedNodePaths } from './nodeSeating.js';
import { SCENE_ROOT_PATH } from '../utils/nodePath.js';
import { atOrBefore, headingAttribute, propertyKeyRange, spanContains } from './ranges.js';
import { stringLiteral } from '../godot/string/string.js';
import type { CompletionItem, Position } from './types.js';
import { TEXT_RESOURCE_ROOT_PARENT } from '../godot/scene/textResourceTags.js';

/**
 * A line outside every property that holds one word and no `=` yet: a key being typed. A
 * blank line does not match, so it offers nothing.
 */
const PARTIAL_KEY_RE = /^\s*[A-Za-z_][\w/]*$/;

/**
 * The characters a host asks for completion on: a quote opens a class or a path, `=` a
 * value, the rest a key or an id.
 */
export const COMPLETION_TRIGGER_CHARACTERS: readonly string[] = ['"', '=', '.', '/', '('];

/**
 * The seam an editor host supplies: it lists the project's `res://` paths. The engine calls it
 * only for a cursor inside a `res://` value, so a host lists the project only when one is asked for.
 */
export interface CompletionContext {
  readonly listPaths?: () => Promise<readonly string[]>;
}

function extendsDetail(className: string): string {
  const chain = classBaseChain(className);
  return chain.length > 0 ? `extends ${chain[0]}` : 'Godot class';
}

function typeItems(names: readonly string[], kind: 'nodeType' | 'resourceType'): readonly CompletionItem[] {
  return names.map((name) => ({ label: name, kind, detail: extendsDetail(name) }));
}

function propertyItems(className: string, present: ReadonlySet<string>): readonly CompletionItem[] {
  return classProperties(className)
    .filter((property) => !present.has(property.name))
    .map((property) => ({
      label: property.name,
      kind: 'property',
      detail: variantTypeName(property.type),
      deprecated: isDeprecatedPropertyName(className, property.name),
    }));
}

/** The properties a section's class declares and the section does not set yet. */
function keyItems(section: DocumentSection): readonly CompletionItem[] {
  if (!section.ownerType) return [];
  const present = new Set(section.properties.map((slot) => slot.storedKey));
  return propertyItems(section.ownerType, present);
}

function enumItems(property: ClassProperty): readonly CompletionItem[] {
  return enumEntriesOf(property).map((entry) => ({
    label: entry.label,
    kind: 'value',
    detail: `= ${entry.value}`,
    insertText: entry.value,
  }));
}

function booleanItems(property: ClassProperty): readonly CompletionItem[] {
  if (property.type !== VARIANT_TYPE.BOOL) return [];
  return [
    { label: 'true', kind: 'value' },
    { label: 'false', kind: 'value' },
  ];
}

/** Ids of the references' own kind, offered inside `ExtResource("…")` or `SubResource("…")`. */
function resourceIdItems(
  document: LanguageDocument,
  kind: ResourceRefKind,
  prefix: string
): readonly CompletionItem[] {
  const items: CompletionItem[] = [];
  for (const { kind: declaredKind, id, section } of declaredResources(document).values()) {
    if (declaredKind !== kind || !id.startsWith(prefix)) continue;
    const type = section.attributes.type ?? 'Resource';
    const path = section.attributes.path;
    items.push({
      label: id,
      kind: 'resourceId',
      detail: type,
      documentation: path,
      insertText: quotedBody(id),
    });
  }
  return items;
}

/** `text` as it sits between the quotes of a value Godot writes: every completion lands inside quotes. */
function quotedBody(text: string): string {
  return stringLiteral(text).slice(1, -1);
}

/** Paths under `res://` that start with the prefix already typed, in path order. */
async function pathItems(
  listPaths: () => Promise<readonly string[]>,
  prefix: string
): Promise<readonly CompletionItem[]> {
  return inPathOrder((await listPaths()).filter((path) => path.startsWith(prefix))).map((path) => ({
    label: path,
    kind: 'path',
    insertText: path,
  }));
}

function classNameItems(section: DocumentSection): readonly CompletionItem[] {
  if (section.tag === 'node') return typeItems(nodeClassNames(), 'nodeType');
  return typeItems(resourceClassNames(), 'resourceType');
}

/** What `parent=` may name: a node in the tree when Godot reads the heading (packed_scene.cpp:157). */
function parentItems(document: LanguageDocument, heading: DocumentSection): readonly CompletionItem[] {
  // File order, not the line: a heading earlier on the same line is above this one too.
  const before = new Set(document.sections.slice(0, document.sections.indexOf(heading)));
  const replaced = replacedNodeSections(document);
  const isInTreeBefore = (section: DocumentSection) => {
    const later = replaced.get(section);
    return before.has(section) && (later === undefined || !before.has(later));
  };
  const paths = [...seatedNodePaths(document)]
    .filter(([section]) => isInTreeBefore(section))
    .map(([, path]) => (path === SCENE_ROOT_PATH ? TEXT_RESOURCE_ROOT_PARENT : path));
  return [...new Set(paths)].map((path) => ({
    label: path,
    kind: 'nodeName' as const,
    insertText: quotedBody(path),
    detail: path === TEXT_RESOURCE_ROOT_PARENT ? 'scene root' : 'node',
  }));
}

/** The values a property's ClassDB row offers: its enum labels, or `true` and `false`. */
function declaredValueItems(location: PropertyLocation): readonly CompletionItem[] {
  const declared = slotProperty(location);
  if (!declared) return [];
  const enums = enumItems(declared);
  return enums.length > 0 ? enums : booleanItems(declared);
}

/**
 * The items, each marked to replace the text from `start` to the cursor. A host that guesses the
 * word to replace splits it at `/` or `:`, so a path, a node path or a key would double.
 */
function replacing(
  items: readonly CompletionItem[],
  position: Position,
  start: number
): readonly CompletionItem[] {
  const replaces = { start: { line: position.line, character: start }, end: position };
  return items.map((item) => ({ ...item, replaces }));
}

/** The unfinished `res://` path after the last quote of `textBeforeCursor`, from its first `res://`. */
function resPathPrefixAt(textBeforeCursor: string): string | undefined {
  const afterQuote = textBeforeCursor.slice(textBeforeCursor.lastIndexOf('"') + 1);
  const start = afterQuote.indexOf('res://');
  return start < 0 ? undefined : afterQuote.slice(start);
}

/** The project paths that start with the `res://` text the cursor ends, or none. */
async function resPathItemsAt(
  textBeforeCursor: string,
  position: Position,
  context: CompletionContext | undefined
): Promise<readonly CompletionItem[]> {
  const prefix = resPathPrefixAt(textBeforeCursor);
  if (!context?.listPaths || prefix === undefined) return [];
  return replacing(await pathItems(context.listPaths, prefix), position, position.character - prefix.length);
}

/** The ids an open `ExtResource("…")` or `SubResource("…")` before the cursor may name, or undefined. */
function referenceItemsAt(
  document: LanguageDocument,
  textBeforeCursor: string,
  position: Position
): readonly CompletionItem[] | undefined {
  const reference = openReferenceAt(textBeforeCursor);
  if (!reference) return undefined;
  const items = resourceIdItems(document, reference.kind, reference.id);
  return replacing(items, position, position.character - reference.typedLength);
}

async function valueItems(
  document: LanguageDocument,
  location: PropertyLocation,
  textBeforeCursor: string,
  position: Position,
  context: CompletionContext | undefined
): Promise<readonly CompletionItem[]> {
  const ids = referenceItemsAt(document, textBeforeCursor, position);
  if (ids) return ids;
  const declaredValues = declaredValueItems(location);
  if (declaredValues.length > 0) return declaredValues;
  return resPathItemsAt(textBeforeCursor, position, context);
}

/** Where the value of the heading attribute under the cursor starts, or undefined off it. */
function headingValueStartAt(line: string, key: string, character: number): number | undefined {
  const attribute = headingAttribute(line, key);
  return attribute !== undefined && spanContains(attribute.span, character)
    ? attribute.span.start
    : undefined;
}

/**
 * The classes a heading's `type=` may name, the nodes its `parent=` may name, the ids an
 * `instance=ExtResource("…")` may name, or the files its `path="res://…"` may name.
 */
async function headingItems(
  document: LanguageDocument,
  section: DocumentSection,
  line: string,
  position: Position,
  context: CompletionContext | undefined
): Promise<readonly CompletionItem[]> {
  const typeStart = headingValueStartAt(line, 'type', position.character);
  if (typeStart !== undefined) return replacing(classNameItems(section), position, typeStart);
  const parentStart = headingValueStartAt(line, 'parent', position.character);
  if (parentStart !== undefined) {
    return replacing(parentItems(document, section), position, parentStart);
  }
  const textBeforeCursor = line.slice(0, position.character);
  return (
    referenceItemsAt(document, textBeforeCursor, position) ??
    resPathItemsAt(textBeforeCursor, position, context)
  );
}

/** The keys for a body from `bodyStart` that holds only a key being typed, replacing that key. */
function partialKeyItems(
  section: DocumentSection,
  line: string,
  bodyStart: number,
  position: Position
): readonly CompletionItem[] {
  const body = line.slice(bodyStart);
  if (!PARTIAL_KEY_RE.test(body)) return [];
  return replacing(keyItems(section), position, bodyStart + body.length - body.trimStart().length);
}

/**
 * Completions at a zero-based position. An empty result means the position offers
 * nothing, which a host shows as no popup.
 */
export async function completionsAt(
  document: LanguageDocument,
  position: Position,
  context?: CompletionContext
): Promise<readonly CompletionItem[]> {
  const line = document.lines[position.line];
  if (line === undefined) return [];
  const documentLine = position.line + 1;
  const section = document.sectionAt(documentLine, position.character);
  if (!section) return [];
  if (document.isInHeading(documentLine, position.character)) {
    return headingItems(document, section, document.headingText(section), position, context);
  }

  const location = document.propertyAt(documentLine, position.character);
  if (!location) {
    const bodyStart = section.headingLine === documentLine ? section.headingColumns.end : 0;
    return partialKeyItems(section, line, bodyStart, position);
  }

  const key = propertyKeyRange(location.property);
  if (atOrBefore(position, key.end)) {
    // Completion edits in VS Code and LSP are single-line.
    if (key.start.line !== key.end.line) return [];
    const items = keyItems(location.section);
    if (line.slice(key.start.character, key.end.character).includes('"')) {
      return items.map((item) => {
        const quotedKey = stringLiteral(item.label);
        return { ...item, insertText: quotedKey, filterText: quotedKey, replaces: key };
      });
    }
    return replacing(items, position, key.start.character);
  }
  return valueItems(document, location, line.slice(0, position.character), position, context);
}
