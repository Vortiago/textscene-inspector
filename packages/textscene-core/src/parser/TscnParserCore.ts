/**
 * The one TSCN scanning loop, shared by renderer and linter, with no three.js
 * dependency. A node-creator callback builds each node. An optional ParseObserver lets
 * the strict path collect errors and run validators. With no observer the loop keeps
 * the lenient skip-and-continue recovery.
 */

import {
  headerRefusalMessage,
  headingOrder,
  misplacedMessage,
  type MisplacedHeading,
} from './headingOrder.js';
import {
  FORMAT_VERSION,
  hasBody,
  isTextResourceHeader,
  missingField,
  readTagFormat,
} from '../godot/scene/textResourceTags.js';
import { resolveDeprecatedProperty, type ResolvedProperty } from '../godot/classdb/deprecated.js';
import type {
  TscnScene,
  SceneNode,
  TscnExternalResource,
  TscnInternalResource,
  TscnMainResource,
  NodeOrigin,
  BuiltSection,
  FileValue,
} from './types.js';
import {
  parseHeading,
  parseProperty,
  isHeading,
  isSectionHeading,
  leadingSpace,
  godotIndent,
  headerIndent,
  trimEndSpace,
  isGodotBlank,
  isLenientBlank,
  splitLines,
} from './utils.js';
import type { ParsedHeading } from './utils.js';
import {
  INITIAL_SCAN_STATE,
  isIncompleteState,
  scanValueChunk,
  stripLineComment,
  withoutComments,
  type ValueScanState,
} from '../godot/variant/valueScan.js';
import {
  HEADER_READING,
  keptField,
  readTag,
  SECTION_READING,
  type ReadTag,
  type TagField,
  type TagFields,
} from '../godot/variant/tagReader.js';
import { firstTokenRefusal, readVariant, strToVar, ValueReader } from '../godot/variant/strToVar.js';
import { EXPECTED_TAG_OPEN, Tokens, VALUE_AT_END } from '../godot/variant/tokens.js';
import { VARIANT_TYPE } from '../godot/variant/variantType.js';
import { parseExternalResource, parseInternalResource } from './resourceParsers.js';
import {
  escapedNewlinesIn,
  escapesItsNewline,
  headingText,
  lineAndColumnOf,
  lineStartsOf,
  opensKey,
} from './sourceOffsets.js';
import { closesBeforeBracket, headingAfterValue, headingInLastChunk } from './headingAfterValue.js';
import { seatScene, type SceneSeating } from './sceneTreeBuilder.js';
import { refusesToInstantiate } from './instantiateRefusal.js';
import * as logger from '@textscene/utils/logger';
import { nodeOrigin } from './rawNode.js';
import { simplifiedNodePath } from '../godot/string/nodePath.js';
import { GodotError, refusalOf } from '../godot/variant/parseError.js';

/** Where the loader reads a heading's fields. */
type FieldPlace = Pick<FileValue, 'place' | 'isOpeningTag'>;

const HEADER_FIELD: FieldPlace = { place: 'header', isOpeningTag: false };

const NO_FIELDS: TagFields = { fields: [] };

/** A line as the loop reads it: its text from `column`, its number, and the line Godot counts. */
interface LineRead {
  line: string;
  lineNumber: number;
  column: number;
  godotLine: number;
}

export type SectionType = 'none' | 'node' | 'ext_resource' | 'sub_resource' | 'resource';

/**
 * Builds a node from a parsed heading and its properties. The renderer builds a `TscnNode`
 * through NodeRegistry. The linter builds a `RawNode` with no three.js dependency.
 */
export type NodeCreator<N extends SceneNode<N>> = (
  heading: ParsedHeading,
  properties: Record<string, string>
) => N | null;

/** What one scan returns: the tree, and the headings it was built from. */
interface CoreParseResult<N extends SceneNode<N>> {
  scene: TscnScene<N>;
  /**
   * Each `[node]` heading's node beside its line, in scan order, for checks against the tree. A
   * heading whose node creator returns null is absent, so index 0 is Godot's root only when the
   * creator builds every node.
   */
  origins: readonly NodeOrigin<N>[];
  /** The seating of `origins`: the tree, and the copy each heading's node became in it. */
  seating: SceneSeating<N>;
}

/** One property value the scan completed, after any multiline accumulation. */
export interface ParsedProperty {
  section: SectionType;
  /**
   * The heading's `type=` for node/sub_resource, the `[gd_resource type="…"]` header's for a
   * `[resource]` body, else undefined.
   */
  ownerType: string | undefined;
  key: string;
  /** The value as written. */
  value: string;
  /** The line where the key starts. */
  line: number;
  /** The 0-based column the key starts at, past a heading's `]` where it follows one. */
  column: number;
  /** The one-based line and exclusive 0-based column where the key's source text ends. */
  keyEnd: { line: number; column: number };
  /** The line and 0-based column the value's text starts at, a later line where it starts after its key's. */
  valueStart: { line: number; column: number };
  /** The line the value ends on, a later line where the value starts after its key's line. */
  endLine: number;
  isMultiline: boolean;
  /** The pair the section's bag holds, a deprecated spelling resolved, so no observer derives it again. */
  stored: ResolvedProperty;
}

/** The 0-based columns a heading spans on its first line, the end exclusive. */
export interface HeadingColumns {
  start: number;
  end: number;
}

export interface ParseObserver {
  /** A line where Godot stops the load, under one of the four codes of `docs/comparison/README.md`. */
  onError?(error: { message: string; line: number; column: number; code: string }): void;
  /** A heading parsed successfully and a new section begins. `columns` spans its text on its first line. */
  onSectionStart?(heading: ParsedHeading, section: SectionType, line: number, columns: HeadingColumns): void;
  /** A property value completed. */
  onProperty?(property: ParsedProperty): void;
  /** Runs before the node parser reads the bag, so it can see repeated setters. */
  onNodeProperties?(properties: Record<string, string>, line: number): void;
  /**
   * An `[ext_resource]`, `[sub_resource]`, `[node]` or `[resource]` section closed, and the scan
   * built `built` from it. `line` is its heading's line. It fires after the section's last `onProperty`, so an
   * observer can file what it collected under the object.
   */
  onSectionBuilt?(built: BuiltSection, line: number): void;
}

/**
 * Lenient rendering uses the loop bare. Strict linting attaches a ParseObserver (see
 * StrictTscnParser) to collect errors and run validators.
 */
export class TscnParserCore {
  /**
   * Parse TSCN content using a custom node creator
   * @param content - Raw TSCN file content
   * @param nodeCreator - Callback to create nodes (renderer-specific or linter-specific)
   * @param observer - Optional hooks for strict consumers (errors, sections, properties)
   * @returns The scene and its headings
   */
  parse<N extends SceneNode<N>>(
    content: string,
    nodeCreator: NodeCreator<N>,
    observer?: ParseObserver,
    sourceFile?: string
  ): CoreParseResult<N> {
    // Debug, not info: an editor host parses on each keystroke.
    logger.debug('[Parser] Starting TSCN parsing');
    const lines = splitLines(content);
    const lineStarts = lineStartsOf(content);

    // Every node beside its heading's line, in scan order. The line stays off the node:
    // the orphan report reads it here, and a strict observer gets it from `onSectionBuilt`.
    // One array, not a parallel `nodes` list, which two push sites would keep in step.
    const origins: NodeOrigin<N>[] = [];
    const externalResources: TscnExternalResource[] = [];
    const internalResources: TscnInternalResource[] = [];
    // One per file: the loader refuses any tag after the `[resource]` body
    // (`resource_format_text.cpp:837-841`), so a later one is a corrupt file, and the last one read stays.
    let mainResource: TscnMainResource | undefined;
    const editableInstances: string[] = [];
    const headings = headingOrder();
    const fileValues: FileValue[] = [];
    let openingValues: FileValue[] | undefined;

    let currentSection: SectionType = 'none';
    let currentHeading: ParsedHeading | null = null;
    let currentHeadingLine = 0;
    let currentHeadingColumns: HeadingColumns = { start: 0, end: 0 };
    // Where the next pass starts on its line: past a heading's `]`, Godot reads the rest of the line as body.
    let resumeColumn = 0;
    // A resumed line slices this strip: every resume column is outside a string, so its comment stays put.
    let stripped = { lineIndex: -1, fromColumn: 0, code: '' };
    // The newlines a string escapes so far, which Godot's line counter skips (variant_parser.cpp:386).
    let skippedLines = 0;
    // The type a `.tres` header declares. Its `[resource]` body has no type:
    // `res_type` comes from the header (resource_format_text.cpp:1166) and
    // `ClassDB::instantiate(res_type)` builds it when the tag opens (:741). A `.tscn`
    // has no such header, so this stays undefined there.
    let headerResourceType: string | undefined;
    let currentProperties: Record<string, string> = {};
    // A value open past its line, joined once: O(length), not a rescan per line. The cast stops narrowing.
    let pendingMultiline = null as {
      key: string;
      lines: string[];
      /** The length of `lines` joined, so the offset of the newline after the last line. */
      joinedLength: number;
      /** The offset of each newline in the joined value that a string escapes. */
      skippedNewlines: number[];
      startLine: number;
      startColumn: number;
      keyEnd: number;
      valueStart: { line: number; column: number };
      endLine: number;
      godotStartLine: number;
      scanState: ValueScanState;
    } | null;

    const finalizeSection = () => {
      if (!currentHeading) return;

      if (currentSection === 'node') {
        observer?.onNodeProperties?.(currentProperties, currentHeadingLine);
        const node = nodeCreator(currentHeading, currentProperties);
        if (node) {
          origins.push(
            nodeOrigin(currentHeading, node, {
              line: currentHeadingLine,
              column: currentHeadingColumns.start + 1,
            })
          );
          observer?.onSectionBuilt?.(node, currentHeadingLine);
        }
      } else if (currentSection === 'ext_resource') {
        const resource = parseExternalResource(currentHeading);
        if (resource) {
          externalResources.push(resource);
          observer?.onSectionBuilt?.(resource, currentHeadingLine);
        }
      } else if (currentSection === 'sub_resource') {
        const resource = parseInternalResource(currentHeading, currentProperties);
        if (resource) {
          if (sourceFile) resource.sourceFile = sourceFile;
          internalResources.push(resource);
          observer?.onSectionBuilt?.(resource, currentHeadingLine);
        }
      } else if (currentSection === 'resource') {
        mainResource = { data: currentProperties };
        observer?.onSectionBuilt?.(mainResource, currentHeadingLine);
      }

      currentHeading = null;
      currentProperties = {};
    };

    // ownerType for the observer: the type the current section's body
    // properties belong to, or undefined where the section names none.
    const currentOwnerType = (): string | undefined => {
      if (currentSection === 'node' || currentSection === 'sub_resource') {
        return currentHeading?.attributes.type;
      }
      return currentSection === 'resource' ? headerResourceType : undefined;
    };

    // The value as written, not as stored: the loader parses the text the file holds.
    const addFileValue = (
      value: Omit<FileValue, 'subResourcesNamed' | 'extResourcesBefore'>,
      subResourcesNamed: number,
      destination = fileValues
    ) => {
      // Every read names `Resource`, so a value without it holds no read and costs no object.
      if (headings.isStopped() || !value.text.includes('Resource')) return;
      destination.push({ ...value, subResourcesNamed, extResourcesBefore: externalResources.length });
    };
    // A body is read after the file opens, so no body value sits in the opening tag.
    const addBodyValue = (text: string, line: number, skippedNewlines: readonly number[] = []) => {
      const place = currentSection === 'node' ? 'node' : 'section';
      // The loader names a `[sub_resource]` before it reads the body (resource_format_text.cpp:629).
      const ownSection = currentSection === 'sub_resource' ? 1 : 0;
      if (currentSection === 'node' || currentSection === 'sub_resource' || currentSection === 'resource')
        addFileValue(
          { text, line, place, isOpeningTag: false, isHeadingField: false, skippedNewlines },
          internalResources.length + ownSection
        );
    };

    const keyEndAt = (offset: number, startLine: number) => {
      const end = lineAndColumnOf(lineStarts, offset, startLine - 1);
      return { line: end.line + 1, column: end.column };
    };

    // A first-tag refusal ends Godot's load, but the strict observer still checks the recovered source.
    const observerForLoadStop = () => (headings.hasHeaderRefusal() ? undefined : observer);

    // An empty key ends the body, and the loader reads its tag again (resource_format_text.cpp:306).
    const readTagAgain = (godotLine: number, at: { line: number; column: number }) => {
      const heading = currentHeading!;
      // The main resource refuses it (resource_format_text.cpp:838), and the lenient scan keeps one body.
      const stop = headings.read(heading.type, godotLine);
      if (stop) {
        if ('reason' in stop) reportMisplacedHeading(stop, at.line, at.column);
        return;
      }
      finalizeSection();
      currentHeading = heading;
      observer?.onSectionStart?.(heading, currentSection, currentHeadingLine, currentHeadingColumns);
    };

    const finishEmptyAssignment = (godotLine: number, at: { line: number; column: number }) => {
      if (headings.isStopped()) return;

      const start = lineStarts[at.line - 1]! + at.column;
      const tokens = new Tokens(content, start, godotLine);
      let refusal: ReturnType<typeof refusalOf> | undefined;
      try {
        new ValueReader(tokens, SECTION_READING).value(tokens.next());
      } catch (error) {
        refusal = refusalOf(error);
      }
      const consumed = content.slice(start, tokens.offset);
      if (consumed.includes('Resource')) {
        const text = withoutComments(consumed);
        addBodyValue(text, godotLine, escapedNewlinesIn(text));
      }
      if (!refusal) {
        readTagAgain(tokens.line, at);
        return;
      }

      const stop = lineAndColumnOf(lineStarts, tokens.tokenStart.offset, at.line - 1);
      headings.refuse({ error: refusal.message, code: refusal.code, line: tokens.line });
      observerForLoadStop()?.onError?.({
        message: refusal.message,
        line: stop.line + 1,
        column: stop.column + 1,
        code: 'INVALID_PROPERTY_FORMAT',
      });
    };

    const storePending = () => {
      const pending = pendingMultiline;
      pendingMultiline = null;
      if (!pending || !currentHeading) return;
      if (pending.key === '') {
        finishEmptyAssignment(pending.godotStartLine, pending.valueStart);
        return;
      }
      // The one join per value: O(total length), not one per appended line.
      const joined = pending.lines.join('\n');
      // A complete value ends where its key's line would trim it, so a value reads the same on either line.
      const value = isIncompleteState(pending.scanState) ? joined : trimEndSpace(joined);
      const resolved = resolveDeprecatedProperty(currentOwnerType(), pending.key, value);
      currentProperties[resolved.key] = resolved.value;
      addBodyValue(value, pending.godotStartLine, pending.skippedNewlines);
      observer?.onProperty?.({
        section: currentSection,
        ownerType: currentOwnerType(),
        key: pending.key,
        value,
        line: pending.startLine,
        column: pending.startColumn,
        keyEnd: keyEndAt(pending.keyEnd, pending.startLine),
        valueStart: pending.valueStart,
        endLine: pending.endLine,
        isMultiline: pending.endLine > pending.startLine,
        stored: resolved,
      });
    };

    const addFieldValue = (text: string, line: number, place: FieldPlace, destination = fileValues) =>
      addFileValue(
        { ...place, text, line, isHeadingField: true, skippedNewlines: escapedNewlinesIn(text) },
        internalResources.length,
        destination
      );

    const addFieldValues = (tag: TagFields, place: FieldPlace, destination?: FileValue[]) => {
      for (const { start, end, line } of tag.fields) {
        // A field is one value, so one that opens with a quote is a string and holds no read.
        if (content[start] === '"') continue;
        addFieldValue(withoutComments(content.slice(start, end)), line, place, destination);
      }
      if (!tag.unfinished) return;
      const { start, end, line } = tag.unfinished;
      // variant_parser.cpp:1169, resource_format_text.cpp:147
      addFieldValue(`${withoutComments(content.slice(start, end))})`, line, place, destination);
    };

    const addSectionFields = (tag: TagFields, type: string) => {
      const previous = headings.previous();
      addFieldValues(tag, {
        place: type === 'connection' ? 'binds' : previous === 'node' ? 'node' : 'section',
        isOpeningTag: previous === null || isTextResourceHeader(previous),
      });
    };

    const reportInvalidHeader = (message: string, line: number, column: number) =>
      observer?.onError?.({
        message: `Invalid file header: ${message || 'the file ends before it'}`,
        line,
        column,
        code: 'INVALID_HEADING_FORMAT',
      });

    const openSection = (
      heading: ParsedHeading,
      line: number,
      columns: HeadingColumns,
      endLine: number,
      tag: TagFields,
      opening?: { name: string; format: number | null }
    ) => {
      currentHeading = heading;
      currentSection = this.identifySection(heading);
      currentHeadingLine = line;
      currentHeadingColumns = columns;
      if (heading.type === 'gd_resource') headerResourceType = heading.attributes.type;
      const editablePath = heading.type === 'editable' ? heading.attributes.path : undefined;
      if (editablePath !== undefined) editableInstances.push(simplifiedNodePath(editablePath));
      if (opening && isTextResourceHeader(opening.name)) addFieldValues(tag, HEADER_FIELD);
      else addSectionFields(tag, heading.type);
      // Godot judges a tag once it has read the `]`, so a refusal names the line it ends on.
      const missing = missingField(
        heading.type,
        tag.fields.map(({ key }) => key)
      );
      const stop = headings.read(opening?.name ?? heading.type, endLine, missing, opening?.format);
      if (stop && 'headerReason' in stop) {
        openingValues ??= fileValues.slice();
        reportInvalidHeader(headerRefusalMessage(stop.type, stop.headerReason), line, columns.start + 1);
      }
      if (stop && 'reason' in stop) reportMisplacedHeading(stop, line, columns.start);
      if (stop && 'missing' in stop && !RULE_REPORTED.has(heading.type))
        reportMissingField(heading.type, stop.missing, line, columns);
      observer?.onSectionStart?.(heading, currentSection, line, columns);
    };

    const reportMisplacedHeading = (stop: MisplacedHeading, line: number, column: number) =>
      observerForLoadStop()?.onError?.({
        message: `Godot stops the load at this [${stop.type}] heading: ${misplacedMessage(stop)}`,
        line,
        column: column + 1,
        code: 'MISPLACED_HEADING',
      });

    const reportMissingField = (type: string, field: string, line: number, columns: HeadingColumns) =>
      observerForLoadStop()?.onError?.({
        message: `Godot stops the load at a [${type}] heading with no '${field}' field`,
        line,
        column: columns.start + 1,
        code: 'MISSING_HEADING_FIELD',
      });

    // Godot reads the token after `=` as the value, on its line or a later one (variant_parser.cpp:1952).
    const refuseFirstToken = (key: string, afterEquals: number, from: number) => {
      const refused = firstTokenRefusal(content, afterEquals);
      if (!refused) return;
      const at = lineAndColumnOf(lineStarts, refused.offset, from);
      headings.refuse({
        error: refused.message,
        code: GodotError.ParseError,
        line: at.line + 1 - skippedLines,
      });
      observerForLoadStop()?.onError?.({
        message: `Godot reads this as the value of "${key} =" and stops: ${refused.message}`,
        line: at.line + 1,
        column: at.column + 1,
        code: 'INVALID_PROPERTY_FORMAT',
      });
    };

    // Godot reads the next token as the value, so a key or heading stops it (resource_format_text.cpp:291).
    const refuseAwaitedValue = (
      key: string,
      line: string,
      at: { line: number; column: number; godotLine: number }
    ) => {
      const indent = leadingSpace(line);
      const read = readVariant(line.slice(indent));
      if (!('error' in read)) return;
      headings.refuse({ error: read.error, code: GodotError.ParseError, line: at.godotLine });
      observerForLoadStop()?.onError?.({
        message: `Godot reads this line as the value of "${key} =" and stops: ${read.error}`,
        line: at.line,
        column: at.column + indent + 1,
        code: 'INVALID_PROPERTY_FORMAT',
      });
    };

    // A key with no value at the end: Godot reads the end as its value (variant_parser.cpp:1953, :1638).
    const refuseValueAtEnd = (pending: { key: string; startLine: number; startColumn: number }) => {
      headings.refuse({
        error: VALUE_AT_END,
        code: GodotError.ParseError,
        line: lines.length - skippedLines,
      });
      observerForLoadStop()?.onError?.({
        message: `"${pending.key} =" has no value, and Godot stops at the end of the file: ${VALUE_AT_END}`,
        line: pending.startLine,
        column: pending.startColumn + 1,
        code: 'INVALID_PROPERTY_FORMAT',
      });
    };

    // After a heading with no body, plain `parse_tag` refuses text (resource_format_text.cpp:40, :1185).
    const refuseBody = (line: string, lineNumber: number, godotLine: number, column: number) => {
      headings.refuse({ error: EXPECTED_TAG_OPEN, code: GodotError.ParseError, line: godotLine });
      observerForLoadStop()?.onError?.({
        message: `Godot reads no body after [${headings.previous()}]: "${line.trim()}"`,
        line: lineNumber,
        column: column + 1,
        code: 'INVALID_PROPERTY_FORMAT',
      });
    };

    // resource_format_text.cpp:531, :645, :1182
    const refuseMissingHeading = (godotLine: number) => {
      if (headings.stop()) return;
      headings.refuse({ error: '', code: GodotError.FileEof, line: godotLine });
      observerForLoadStop()?.onError?.({
        message: `Godot reads another heading after [${headings.previous()}] and stops at the end of the file`,
        line: currentHeadingLine,
        column: currentHeadingColumns.start + 1,
        code: 'INVALID_HEADING_FORMAT',
      });
    };

    const refuseEndAfterHeading = ({ name, end, endLine }: ReadTag) => {
      if (!isTextResourceHeader(name) && name !== 'ext_resource') return;
      const tokens = new Tokens(content, end, endLine);
      if (tokens.next().kind === 'eof') refuseMissingHeading(tokens.line);
    };

    let i = 0;

    // The next pass reads any text still on the line the token ended on.
    const resumeAfterToken = (end: { line: number; column: number }, godotLine: number) => {
      skippedLines = end.line + 1 - godotLine;
      const hasRest = !isGodotBlank(lines[end.line]!.slice(end.column));
      resumeColumn = hasRest ? end.column : 0;
      i = hasRest ? end.line - 1 : end.line;
    };

    // A failed quoted key may read across a heading. Keep that heading in the preview.
    const skipInvalidKeyThrough = (lastLine: number) => {
      while (i < lastLine && !isSectionHeading(lines[i + 1]!)) i++;
    };

    const readAwaitedString = (column: number, godotLine: number): boolean => {
      const start = lineStarts[i]! + column;
      const tokens = new Tokens(content, start, godotLine);
      if (tokens.next().kind !== 'string') return false;
      const end = lineAndColumnOf(lineStarts, tokens.offset, i);
      const value = content.slice(start, tokens.offset);
      const pending = pendingMultiline!;
      pending.lines.push(value);
      pending.endLine = end.line + 1;
      if (pending.endLine - tokens.line !== skippedLines) pending.skippedNewlines = escapedNewlinesIn(value);
      storePending();
      resumeAfterToken(end, tokens.line);
      return true;
    };

    // True when an open value reads the line. Only a section heading, not BBCode, ends an unclosed string.
    const appendPendingLine = ({ line, lineNumber, column, godotLine }: LineRead): boolean => {
      if (!pendingMultiline) return false;
      const awaitsValue = pendingMultiline.lines.length === 0;
      if (isSectionHeading(line) || (awaitsValue && opensKey(line))) {
        if (awaitsValue && !headings.isStopped())
          refuseAwaitedValue(pendingMultiline.key, line, { line: lineNumber, column, godotLine });
        // The lenient path keeps the next key, so an empty value stays empty.
        storePending();
      } else if (awaitsValue && isLenientBlank(line)) {
        return true;
      } else {
        // Godot reads the value from the token after the `=`, so a value on a later line starts there.
        const indent = awaitsValue ? leadingSpace(line) : 0;
        const chunk = line.slice(indent);
        if (awaitsValue) {
          pendingMultiline.godotStartLine = godotLine;
          pendingMultiline.valueStart = { line: lineNumber, column: column + indent };
          if (chunk[0] === '"' && readAwaitedString(column + indent, godotLine)) return true;
        }
        // A `\n` separator moves neither `inString` nor `depth`, so this chunk gives the joined state.
        pendingMultiline.joinedLength += (awaitsValue ? 0 : 1) + chunk.length;
        pendingMultiline.lines.push(chunk);
        pendingMultiline.endLine = lineNumber;
        const stateBefore = pendingMultiline.scanState;
        pendingMultiline.scanState = scanValueChunk(chunk, stateBefore);
        const isComplete = !isIncompleteState(pendingMultiline.scanState);
        // A heading's own `[` or quote leaves the scan open, so an unclosed heading is looked for too.
        const mayHoldHeading = isComplete || closesBeforeBracket(chunk, stateBefore);
        const headingAt = mayHoldHeading ? headingInLastChunk(pendingMultiline.lines) : null;
        if (headingAt !== null) {
          // The line's end now belongs to the heading, and the tag reader counts its newline.
          pendingMultiline.lines[pendingMultiline.lines.length - 1] = chunk.slice(0, headingAt);
          resumeColumn = column + indent + headingAt;
          i--;
        } else if (pendingMultiline.scanState.inString && escapesItsNewline(content, lineStarts, i)) {
          pendingMultiline.skippedNewlines.push(pendingMultiline.joinedLength);
          skippedLines++;
        }
        if (isComplete || headingAt !== null) storePending();
        return true;
      }
      return false;
    };

    const readTagLine = (
      { line, lineNumber, column, godotLine }: LineRead,
      indent: number,
      readsHeader: boolean
    ) => {
      const start = lineStarts[i]! + column + indent;
      const readsAsHeader = headings.previous() === null && (readsHeader || headings.isStopped());
      const reading = readsAsHeader ? HEADER_READING : SECTION_READING;
      const tag = readTag(content, start, godotLine, reading);
      const headerless = readsHeader && tag?.name !== undefined && !isTextResourceHeader(tag.name);
      const sectionTag = headerless ? readTag(content, start, godotLine, SECTION_READING) : tag;
      if (headerless) {
        openingValues = [];
        addFieldValues(tag, HEADER_FIELD, openingValues);
      }
      if (tag && !('error' in tag)) {
        const end = lineAndColumnOf(lineStarts, tag.end, i);
        finalizeSection();
        const columns = { start: column + indent, end: end.line === i ? end.column : column + line.length };
        openSection(
          parseHeading(headingText(lines, i, column, end))!,
          lineNumber,
          columns,
          tag.endLine,
          sectionTag ?? NO_FIELDS,
          readsHeader ? { name: tag.name, format: readTagFormat(content, tag.fields) } : undefined
        );
        refuseEndAfterHeading(tag);
        resumeAfterToken(end, tag.endLine);
        return;
      }
      // The section before closes as the tag opens, so a field reads what it declared.
      finalizeSection();
      const errorColumn = column + indent + 1;
      if (tag) {
        const refusal = { error: tag.error, code: tag.code, line: tag.line };
        if (readsHeader && !headerless) addFieldValues(tag, HEADER_FIELD);
        else addSectionFields(sectionTag ?? NO_FIELDS, sectionTag?.name ?? '');
        // Lint uses the section read for a headerless fragment, while the load failure uses the header read.
        if (headerless && sectionTag && !('error' in sectionTag)) {
          headings.refuseHeaderReading(refusal);
          if (observer?.onError) {
            const format = readTagFormat(content, sectionTag.fields);
            const reason = format !== null && format > FORMAT_VERSION ? 'newer format' : 'unrecognized type';
            reportInvalidHeader(headerRefusalMessage(sectionTag.name, reason), lineNumber, errorColumn);
          }
        } else {
          headings.refuse(refusal);
          if (readsHeader) {
            const message = sectionTag && 'error' in sectionTag ? sectionTag.error : tag.error;
            reportInvalidHeader(message, lineNumber, errorColumn);
          }
        }
      } else if (readsHeader) {
        headings.refuse({ error: '', code: GodotError.FileEof, line: godotLine });
        reportInvalidHeader('', lineNumber, errorColumn);
      }
      if (!readsHeader)
        observer?.onError?.({
          message: `Invalid heading format: "${line.trim()}"`,
          line: lineNumber,
          column: errorColumn,
          code: 'INVALID_HEADING_FORMAT',
        });
      // A refused header still names its type, so the file reads as a resource.
      if (tag?.name === 'gd_resource') headerResourceType ??= typeField(content, tag.fields);
      const stop = tag && lineAndColumnOf(lineStarts, tag.stop, i);
      // The lenient tree reads a heading the tag stopped at, from its `[`, wherever it opens.
      if (tag && stop && content[tag.stop] === '[' && (stop.line > i || stop.column > column + indent)) {
        resumeColumn = stop.column;
        i = stop.line - 1;
        return;
      }
      // The lenient path draws what it can of a heading Godot refuses.
      if (isHeading(line)) {
        openSection(
          parseHeading(line)!,
          lineNumber,
          { start: column + indent, end: column + line.length },
          godotLine,
          NO_FIELDS
        );
        return;
      }
      // An unclosed heading draws nothing, and the lines its tag read are no section's body.
      if (stop) {
        const opensNextLine = stop.line > i && isSectionHeading(stripLineComment(lines[stop.line]!));
        i = Math.max(i, opensNextLine ? stop.line - 1 : stop.line);
      }
      return;
    };

    const readPropertyLine = ({ line, lineNumber, column, godotLine: startLine }: LineRead) => {
      const start = lineStarts[i]! + column;
      const indent = leadingSpace(line);
      const written = parseProperty(line, content, start, startLine);
      if (written && 'headingAt' in written) {
        resumeAfterToken(lineAndColumnOf(lineStarts, written.headingAt, i), written.godotLine);
        return;
      }
      if (written && 'error' in written) {
        const end = lineAndColumnOf(lineStarts, written.offset, i);
        if (!headings.isStopped()) {
          headings.refuse({ error: written.error, code: GodotError.ParseError, line: written.godotLine });
          observerForLoadStop()?.onError?.({
            message: written.error,
            line: end.line + 1,
            column: end.column + 1,
            code: 'INVALID_PROPERTY_FORMAT',
          });
        }
        skipInvalidKeyThrough(end.line);
        return;
      }
      if (!written || 'stoppedAt' in written) {
        observer?.onError?.({
          message: `Invalid property format: "${line.trim()}"`,
          line: lineNumber,
          column: column + indent + 1,
          code: 'INVALID_PROPERTY_FORMAT',
        });
        if (written) skipInvalidKeyThrough(lineAndColumnOf(lineStarts, written.stoppedAt, i).line);
        return;
      }

      // Read before `i` steps back to reread the line from the heading.
      const afterEquals = written.afterEquals;
      const nextLine = lineStarts[i + 1];
      if (nextLine !== undefined && nextLine <= afterEquals) {
        i = lineAndColumnOf(lineStarts, afterEquals, i).line;
        skippedLines = i + 1 - written.godotLine;
      }
      const endLine = i + 1;
      const { godotLine } = written;
      const valueColumn = written.valueStart - lineStarts[i]!;
      const fromLine = i;
      const headingAt = headingAfterValue(written.value);
      const property =
        headingAt === null ? written : { ...written, value: trimEndSpace(written.value.slice(0, headingAt)) };
      if (headingAt !== null) {
        resumeColumn = valueColumn + headingAt;
        i--;
      }

      if (currentHeading) {
        if (!headings.isStopped()) refuseFirstToken(property.key, afterEquals, fromLine);
        const scanState = scanValueChunk(property.value, INITIAL_SCAN_STATE);
        const awaitsValue = property.value === '';
        if (awaitsValue || isIncompleteState(scanState)) {
          // The spaces before a newline inside a string belong to the string.
          const firstLine = scanState.inString ? lines[fromLine]!.slice(valueColumn) : property.value;
          pendingMultiline = {
            key: property.key,
            lines: awaitsValue ? [] : [firstLine],
            joinedLength: firstLine.length,
            skippedNewlines: [],
            startLine: lineNumber,
            startColumn: column + indent,
            keyEnd: written.keyEnd,
            valueStart: { line: endLine, column: valueColumn },
            endLine,
            godotStartLine: godotLine,
            scanState,
          };
          if (scanState.inString && escapesItsNewline(content, lineStarts, i)) {
            pendingMultiline.skippedNewlines.push(firstLine.length);
            skippedLines++;
          }
        } else if (property.key === '') {
          finishEmptyAssignment(godotLine, { line: endLine, column: valueColumn });
        } else {
          // Stored as the setter takes it, `frames` as `sprite_frames`. A diagnostic names the text.
          const resolved = resolveDeprecatedProperty(currentOwnerType(), property.key, property.value);
          currentProperties[resolved.key] = resolved.value;
          addBodyValue(property.value, godotLine);
          observer?.onProperty?.({
            section: currentSection,
            ownerType: currentOwnerType(),
            key: property.key,
            value: property.value,
            line: lineNumber,
            column: column + indent,
            keyEnd: keyEndAt(written.keyEnd, lineNumber),
            valueStart: { line: endLine, column: valueColumn },
            endLine,
            isMultiline: false,
            stored: resolved,
          });
        }
      }
    };

    for (; i < lines.length; i++) {
      // A `;` comment ends the line for Godot's reader wherever it sits, so it goes before any read.
      const column = resumeColumn;
      resumeColumn = 0;
      if (stripped.lineIndex !== i || column < stripped.fromColumn) {
        const inString = pendingMultiline?.scanState.inString ?? false;
        stripped = {
          lineIndex: i,
          fromColumn: column,
          code: stripLineComment(lines[i]!.slice(column), inString),
        };
      }
      const line = stripped.code.slice(column - stripped.fromColumn);
      const lineNumber = i + 1;
      const godotLine = lineNumber - skippedLines;

      const at = { line, lineNumber, column, godotLine };
      if (appendPendingLine(at)) continue;

      // Godot reads the header from the first token, so any text before it, a BOM too, is a refused tag.
      const readsHeader = headings.previous() === null && headings.stop() === null;
      const indent = readsHeader ? headerIndent(line) : godotIndent(line);
      // A comment-only line is already blank: `stripLineComment` above is the one place a `;` is read.
      if (indent === line.length) continue;

      const opensTag = readsHeader || line[indent] === '[';
      if (!opensTag && !headings.isStopped() && readsNoBody(headings.previous())) {
        refuseBody(line, lineNumber, godotLine, column + indent);
        continue;
      }
      if (!opensTag && isLenientBlank(line)) continue;
      if (opensTag) {
        readTagLine(at, indent, readsHeader);
        continue;
      }
      readPropertyLine(at);
    }

    if (pendingMultiline?.lines.length === 0 && !headings.isStopped()) refuseValueAtEnd(pendingMultiline);
    // The body of a [sub_resource] comes before its next heading, so only the end of the scan decides it.
    if (!pendingMultiline && headings.previous() === 'sub_resource')
      refuseMissingHeading(lines.length - skippedLines);
    storePending(); // flush a string that ran to EOF unclosed
    finalizeSection();
    if (headings.previous() === null && headings.stop() === null) {
      headings.refuse({ error: '', code: GodotError.FileEof, line: lines.length });
      reportInvalidHeader('', 1, 1);
    }

    // Each lookup by id indexes a table once (`utils/keyedLookup.ts`), so a table never changes after the scan.
    Object.freeze(origins);
    const headingStop = headings.stop();
    Object.freeze(externalResources);
    Object.freeze(internalResources);
    const seating = seatScene(origins);

    logger.debug(
      `[Parser] Parsing complete: ${origins.length} nodes, ${externalResources.length} external resources, ${internalResources.length} internal resources`
    );

    return {
      scene: {
        nodes: seating.roots,
        externalResources,
        internalResources,
        refusesToInstantiate: refusesToInstantiate(origins),
        ...(headerResourceType !== undefined ? { resourceType: headerResourceType } : {}),
        ...(editableInstances.length > 0 ? { editableInstances } : {}),
        ...(fileValues.length > 0 ? { fileValues } : {}),
        ...(headingStop
          ? { headingStop: openingValues ? { ...headingStop, openingValues } : headingStop }
          : {}),
        ...(mainResource ? { mainResource } : {}),
      },
      origins,
      seating,
    };
  }

  private identifySection(heading: ParsedHeading | null): SectionType {
    if (!heading) return 'none';

    if (heading.type === 'node') return 'node';
    if (heading.type === 'ext_resource') return 'ext_resource';
    if (heading.type === 'sub_resource') return 'sub_resource';
    if (heading.type === 'resource') return 'resource';

    return 'none';
  }
}

// The linter's `connection-missing-field` and `editable-missing-path` rules report these kinds.
const RULE_REPORTED: ReadonlySet<string> = new Set(['connection', 'editable']);

/** The last `type=` string a tag read before it stopped, as its field map keeps it, or undefined. */
function typeField(content: string, fields: readonly TagField[]): string | undefined {
  const field = keptField(fields, 'type');
  const value = field && strToVar(content.slice(field.start, field.end));
  return value?.type === VARIANT_TYPE.STRING ? value.value : undefined;
}

/** Whether Godot refuses a body after a heading of `type`. Null, before any heading, is not one. */
function readsNoBody(type: string | null): boolean {
  return type !== null && !hasBody(type);
}
