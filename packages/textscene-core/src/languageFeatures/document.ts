/**
 * One parsed document, as the language features read it: the section each line belongs
 * to and the slot each property fills. Built by the one scanning loop the parser and
 * linter share, through a `ParseObserver`, so no second `.tscn` grammar exists here.
 *
 * Section and property lines are one-based, the parser's and `Diagnostic.location`'s
 * convention. Every range a feature returns is zero-based. See `types.ts`.
 */

import {
  TscnParserCore,
  type HeadingColumns,
  type ParseObserver,
  type SectionType,
} from '../parser/TscnParserCore.js';
import { stripLineComment } from '../godot/variant/valueScan.js';
import { godotIndent, splitLines, type ParsedHeading } from '../parser/utils.js';

/** The four section tags a feature reads, and `other` for the rest (`gd_scene`, `connection`). */
type SectionKind = 'node' | 'sub_resource' | 'ext_resource' | 'resource' | 'other';

/** A property and its original source bounds. */
export interface PropertySlot {
  /** The decoded name as Godot reads it. */
  readonly key: string;
  /** The key the engine stores it under, a deprecated spelling resolved. */
  readonly storedKey: string;
  readonly value: string;
  /** One-based line the key starts on. */
  readonly startLine: number;
  /** The 0-based column its key starts at, past a heading's `]` where it follows one. */
  readonly startColumn: number;
  readonly keyEnd: { readonly line: number; readonly column: number };
  readonly valueStart: { readonly line: number; readonly column: number };
  /** One-based line where the value ends. The key or value can span lines. */
  readonly endLine: number;
  readonly isMultiline: boolean;
}

/** One heading and its body. */
export interface DocumentSection {
  readonly kind: SectionKind;
  /** The heading's tag, for example `node`. */
  readonly tag: string;
  readonly headingLine: number;
  /** The columns the heading spans on its first line, so a second heading on that line reads alone. */
  readonly headingColumns: HeadingColumns;
  readonly endLine: number;
  readonly attributes: Readonly<Record<string, string>>;
  /**
   * The class the body's properties belong to. A node's or sub-resource's `type=`, and
   * for a `.tres` `[resource]` body the class its `[gd_resource]` header names.
   */
  readonly ownerType?: string;
  readonly properties: readonly PropertySlot[];
}

/** A property and the section that holds it. */
export interface PropertyLocation {
  readonly section: DocumentSection;
  readonly property: PropertySlot;
}

/** Where a property starts on a one-based line: its key's column on its first line, else the line start. */
function startColumnOn(property: PropertySlot, line: number): number {
  return property.startLine === line ? property.startColumn : 0;
}

function toKind(section: SectionType): SectionKind {
  return section === 'none' ? 'other' : section;
}

/**
 * The class a heading's body properties belong to. An `ext_resource` or a file header holds no
 * properties, so its `type=` owns none.
 */
function ownerTypeOf(heading: ParsedHeading, resourceHeaderType: string | undefined): string | undefined {
  if (heading.type === 'node' || heading.type === 'sub_resource') return heading.attributes.type;
  if (heading.type === 'resource') return heading.attributes.type ?? resourceHeaderType;
  return undefined;
}

/** A heading as the scan meets it, before the next heading fixes where its body ends. */
interface ScannedHeading {
  readonly line: number;
  readonly columns: HeadingColumns;
  readonly tag: string;
  readonly kind: SectionKind;
  readonly ownerType?: string;
  readonly attributes: Record<string, string>;
  readonly properties: PropertySlot[];
}

/**
 * The last line of a body that holds content. Trailing blank lines belong to no heading,
 * so a fold ends on the last content line.
 */
function lastContentLine(lines: readonly string[], headingLine: number, lastLine: number): number {
  let end = lastLine;
  while (end > headingLine && lines[end - 1]!.trim().length === 0) end--;
  return end;
}

function scanHeadings(text: string): ScannedHeading[] {
  const headings: ScannedHeading[] = [];
  // The class a `.tres` header names, which its later `[resource]` body belongs to.
  let resourceHeaderType: string | undefined;

  // An empty key makes the scan open the same heading again: its keys stay with the section the file shows.
  let previousHeading: ParsedHeading | null = null;

  const observer: ParseObserver = {
    onSectionStart(heading: ParsedHeading, section: SectionType, line: number, columns: HeadingColumns) {
      const isReadAgain = heading === previousHeading;
      previousHeading = heading;
      if (isReadAgain) return;
      if (heading.type === 'gd_resource') resourceHeaderType = heading.attributes.type;
      headings.push({
        line,
        columns,
        tag: heading.type,
        kind: toKind(section),
        ownerType: ownerTypeOf(heading, resourceHeaderType),
        attributes: { ...heading.attributes },
        properties: [],
      });
    },
    onProperty(property) {
      headings.at(-1)?.properties.push({
        key: property.key,
        storedKey: property.stored.key,
        value: property.value,
        startLine: property.line,
        startColumn: property.column,
        keyEnd: property.keyEnd,
        valueStart: property.valueStart,
        endLine: property.endLine,
        isMultiline: property.isMultiline,
      });
    },
  };

  // A null node creator: the scan only needs the observer's headings and properties.
  new TscnParserCore().parse(text, () => null, observer);
  return headings;
}

function scanSections(text: string, lines: readonly string[]): DocumentSection[] {
  const headings = scanHeadings(text);
  return headings.map((heading, index) => {
    const next = headings[index + 1];
    // A heading that shares its line with the next one still holds that line.
    const lastLine = next ? Math.max(heading.line, next.line - 1) : lines.length;
    return {
      kind: heading.kind,
      tag: heading.tag,
      headingLine: heading.line,
      headingColumns: heading.columns,
      endLine: lastContentLine(lines, heading.line, lastLine),
      attributes: heading.attributes,
      ...(heading.ownerType !== undefined ? { ownerType: heading.ownerType } : {}),
      properties: heading.properties,
    };
  });
}

/**
 * A parsed `.tscn` the language features query by line. The scan runs once at
 * construction. The lookups are maps, so a hover or completion costs no second parse.
 */
export class LanguageDocument {
  readonly lines: readonly string[];
  readonly sections: readonly DocumentSection[];
  private readonly sectionByLine: Map<number, DocumentSection>;
  /** The sections whose heading starts on each line, in order: a line can hold several. */
  private readonly headingsByLine: Map<number, DocumentSection[]>;
  /** The properties on each line, in order: a heading between two puts both on one line. */
  private readonly propertiesByLine: Map<number, PropertyLocation[]>;

  constructor(readonly text: string) {
    this.lines = splitLines(text);
    this.sections = scanSections(text, this.lines);
    this.sectionByLine = new Map();
    this.headingsByLine = new Map();
    this.propertiesByLine = new Map();
    for (const section of this.sections) {
      const sharing = this.headingsByLine.get(section.headingLine);
      if (sharing) sharing.push(section);
      else this.headingsByLine.set(section.headingLine, [section]);
      for (let line = section.headingLine; line <= section.endLine; line++) {
        this.sectionByLine.set(line, section);
      }
      for (const property of section.properties) {
        for (let line = property.startLine; line <= property.endLine; line++) {
          const sharing = this.propertiesByLine.get(line);
          if (sharing) sharing.push({ section, property });
          else this.propertiesByLine.set(line, [{ section, property }]);
        }
      }
    }
  }

  /** The section a one-based line and a zero-based column belong to, or undefined outside every heading. */
  sectionAt(line: number, character: number): DocumentSection | undefined {
    const section = this.sectionByLine.get(line);
    if (section?.headingLine !== line) return section;
    // The last heading started at the column wins. Before them all, body text is the section before's.
    const onLine = this.headingsByLine.get(line)!;
    const started = onLine.filter((found) => found.headingColumns.start <= character);
    if (started.length === 0 && this.holdsBodyBefore(onLine[0]!)) return this.sectionBefore(onLine[0]!);
    return started.at(-1) ?? onLine[0];
  }

  /** Whether text, not only an indent, comes before a heading on its line: the body of the section before. */
  private holdsBodyBefore(section: DocumentSection): boolean {
    const line = this.lines[section.headingLine - 1] ?? '';
    return godotIndent(line) < section.headingColumns.start;
  }

  private sectionBefore(section: DocumentSection): DocumentSection | undefined {
    return this.sections[this.sections.indexOf(section) - 1];
  }

  /** A heading's first line, blank outside its own columns and without a comment: each offset is a column. */
  headingText(section: DocumentSection): string {
    const line = this.lines[section.headingLine - 1] ?? '';
    const { start, end } = section.headingColumns;
    return stripLineComment(' '.repeat(start) + line.slice(start, end)).trimEnd();
  }

  /** Whether a one-based line and a zero-based column fall in a heading, not in a property after its `]`. */
  isInHeading(line: number, character: number): boolean {
    const section = this.sectionAt(line, character);
    if (section?.headingLine !== line) return false;
    // Past a `]` that closes the heading before its line ends is body: a property, or a key being typed.
    const { end } = section.headingColumns;
    return character < end || end === (this.lines[line - 1]?.length ?? 0);
  }

  /** The property at a one-based line and a zero-based column: the last started there, else the first. */
  propertyAt(line: number, character: number): PropertyLocation | undefined {
    const onLine = this.propertiesByLine.get(line);
    if (!onLine) return undefined;
    const started = onLine.filter(({ property }) => startColumnOn(property, line) <= character);
    return started.at(-1) ?? onLine[0];
  }
}
