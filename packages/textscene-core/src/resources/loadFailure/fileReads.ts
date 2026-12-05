import { hasNativeTextureHeader } from '../formats/image/extensions';
import { fileExtension } from '../fileExtension';
import type { ParsedResource } from '../../parser/parsedResource';
import type { FileValue, RawNode, TscnExternalResource, TscnScene } from '../../parser/types';
import type { HeadingStop } from '../../parser/headingOrder';
import {
  headerResourceReadsAt,
  valueReadsAt,
  valueReadsIn,
  type LiteralRead,
  type ValueRead,
} from '../../godot/variant/resourceRef';
import { findExtResource, literalPathOf, pathOfDeclaration } from '../SubResourceResolver';

type Values = Readonly<Record<string, string>>;

type TextSections = Pick<TscnScene, 'externalResources' | 'internalResources' | 'fileValues' | 'headingStop'>;

type SceneSections = TextSections & { readonly nodes: readonly RawNode[] };

/** The type is the `[ext_resource]` heading's, or null for a `Resource("…")` literal. */
export interface FileRead {
  readonly path: string;
  readonly type: string | null;
}

/** Where a failing read sits, which names the error line Godot prints for it. */
export type FailingReadKind =
  'section ExtResource' | 'section Resource' | 'opening Resource' | 'node Resource';

export interface FailingFileRead {
  readonly typeHint?: string;
  readonly path: string;
  /** The path as written, which Godot's message prints, where a relative literal loads under `res://`. */
  readonly written: string;
  readonly kind: FailingReadKind;
  /** The literal's `uid://` argument, empty where it has none. */
  readonly uid: string;
  /** The line Godot prints: a reference's id, or a literal's closing `)` (resource_format_text.cpp:40). */
  readonly line: number;
}

/** The reads that fail the whole file, judged on the file's text as the loader reads it. */
export interface FailingReads {
  /** In file order, up to where the parse stops. */
  readonly failing: FailingFileRead[];
  /** Where the parse stops, null where the file parses. */
  readonly parseStop: ParseStop | null;
}

/** An undeclared or later id, or a refused literal: where it sits, and the line Godot prints for it. */
export interface ReadStop {
  readonly read: Exclude<ValueRead, LiteralRead>;
  readonly place: FileValue['place'];
  readonly isOpeningTag: boolean;
  readonly line: number;
}

/** A read the parse stops at, or a heading the loader stops at. */
export type ParseStop = ReadStop | HeadingStop;

/** A `.tscn`'s files: the written nodes as the live tree reads them, and each heading field. */
export function sceneFileReads(file: string, scene: SceneSections): FileRead[] {
  const sections = scene.internalResources.map((section) => section.data);
  return filesRead(file, scene.externalResources, [
    ...readsOf(sections),
    ...readsOf(nodeValues(scene.nodes)),
    ...headingFieldReadsOf(scene.fileValues),
  ]);
}

/** A `.tres`'s files: its `[sub_resource]` sections, its `[resource]` section and each heading field. */
export function resourceFileReads(file: string, parsed: ParsedResource): FileRead[] {
  const sections = [...parsed.subResources.map((section) => section.data), parsed.properties];
  return filesRead(file, parsed.extResources, [
    ...readsOf(sections),
    ...headingFieldReadsOf(parsed.fileValues),
  ]);
}

/** The reads of each heading field, a header's read as a path. A body value is the live tree's to read. */
function headingFieldReadsOf(values: readonly FileValue[] = []): ValueRead[][] {
  return values
    .filter(({ isHeadingField }) => isHeadingField)
    .map((value) => fileValueReadsAt(value).map(({ read }) => read));
}

/** A `.tscn`'s failing reads, from its text in file order. */
export function sceneFailingReads(file: string, scene: TextSections): FailingReads {
  return failingFileReads(file, sceneReadsToStop(scene));
}

/** A `.tres`'s failing reads, from its text in file order. */
export function resourceFailingReads(file: string, parsed: ParsedResource): FailingReads {
  const sections = { externalResources: parsed.extResources, subResources: parsed.subResources };
  return failingFileReads(file, readsUpToStop(sections, parsed.fileValues, parsed.headingStop ?? null));
}

/** The lenient scan's reads before a parse stop, in file order. */
export function readsBeforeParseStop(scene: TextSections): readonly OrderedRead[] {
  const headingStop = scene.headingStop?.openingValues ? null : (scene.headingStop ?? null);
  const { ordered, stop } = sceneReadsToStop(scene, headingStop);
  return stop < 0 ? ordered : ordered.slice(0, stop);
}

function sceneReadsToStop(scene: TextSections, headingStop = scene.headingStop ?? null): ReadsToStop {
  return readsUpToStop(
    { externalResources: scene.externalResources, subResources: scene.internalResources },
    scene.fileValues,
    headingStop
  );
}

function readsOf(values: readonly Values[]): ValueRead[][] {
  return values.flatMap(Object.values).map(valueReadsIn);
}

/** A provider can observe a key it assigned to a declaration. */
function canObserve(path: string, declaration?: TscnExternalResource): boolean {
  return path.startsWith('res://') || declaration?.isProviderKey === true;
}

/** Values only, as only a read reports a failed load (resource_format_text.cpp:147-157). */
function filesRead(
  file: string,
  externalResources: readonly TscnExternalResource[],
  values: readonly ValueRead[][]
): FileRead[] {
  const types = new Map<string, string | null>();
  for (const read of values.flat()) {
    const ext = read.kind === 'ExtResource' ? findExtResource(externalResources, read.id) : null;
    const path = ext ? pathOfDeclaration(ext, file) : read.kind === 'Resource' && read.path;
    if (!path) continue;
    const at = ext ? path : literalPathOf(path);
    if (!canObserve(at, ext ?? undefined)) continue;
    // The `[ext_resource]` heading's type wins over a literal's none.
    if (!types.has(at) || types.get(at) === null) types.set(at, ext?.type ?? null);
  }
  return [...types].map(([path, type]) => ({ path, type }));
}

/** What a read is judged against: the file's `[ext_resource]` headings and its sections in order. */
interface Sections {
  readonly externalResources: readonly TscnExternalResource[];
  readonly subResources: readonly { readonly id: string }[];
}

/** One read in file order, the value it sits in, and the line Godot prints for it. */
export interface OrderedRead {
  readonly read: ValueRead;
  /** The `[ext_resource]` headings before the value, the only ones its reads can name. */
  readonly declared: readonly TscnExternalResource[];
  readonly value: FileValue;
  readonly line: number;
}

/** The reads up to the heading stop, and the index of the read the parse stops at, or -1. */
interface ReadsToStop {
  readonly ordered: readonly OrderedRead[];
  readonly stop: number;
  readonly headingStop: HeadingStop | null;
}

function readsUpToStop(
  sections: Sections,
  fileValues: readonly FileValue[] = [],
  headingStop: HeadingStop | null
): ReadsToStop {
  // The loader reads a heading's own fields before it refuses the heading.
  const read =
    headingStop?.openingValues ??
    (headingStop ? fileValues.filter((value) => value.line <= headingStop.line) : fileValues);
  const ordered = read.flatMap((value) => orderedReadsOf(sections.externalResources, value));
  const declaredAt = new Map<string, number>();
  sections.subResources.forEach(({ id }, at) => declaredAt.has(id) || declaredAt.set(id, at));
  // In file order, as the parse stops at the first value that fails (resource_format_text.cpp:152, :291).
  return { ordered, stop: ordered.findIndex((one) => failsParse(declaredAt, one)), headingStop };
}

// A section read fails the file and a [node] ExtResource read does not (resource_format_text.cpp:647-650).
function failingFileReads(file: string, { ordered, stop, headingStop }: ReadsToStop): FailingReads {
  const failing = new Map<string, FailingFileRead>();
  for (const { read, declared, value, line } of stop < 0 ? ordered : ordered.slice(0, stop)) {
    const failure = failingReadOf({ file, externalResources: declared, line }, read, value);
    if (!failure || failing.has(failure.path)) continue;
    const typeHint = nativeTextureHint(failure.path, declared, file);
    failing.set(failure.path, typeHint ? { ...failure, typeHint } : failure);
  }
  return { failing: [...failing.values()], parseStop: stop < 0 ? headingStop : readStopOf(ordered[stop]!) };
}

/** The first external declaration starts the native texture load (resource_format_text.cpp:519). */
export function nativeTextureHint(
  path: string,
  declarations: readonly TscnExternalResource[],
  origin?: string
): string | undefined {
  if (!hasNativeTextureHeader(fileExtension(path))) return undefined;
  return declarations.find((ext) => pathOfDeclaration(ext, origin) === path)?.type;
}

function readStopOf({ read, value, line }: OrderedRead): ReadStop {
  if (read.kind === 'Resource') throw new Error(`expected a read that fails the parse, got ${read.path}`);
  return { read, place: value.place, isOpeningTag: value.isOpeningTag, line };
}

function fileValueReadsAt({ text, place }: FileValue) {
  return place === 'header' ? headerResourceReadsAt(text) : valueReadsAt(text);
}

/** A value's reads, each with its line and the `[ext_resource]` headings before it. */
function orderedReadsOf(externalResources: readonly TscnExternalResource[], value: FileValue): OrderedRead[] {
  const declared =
    value.extResourcesBefore < externalResources.length
      ? externalResources.slice(0, value.extResourcesBefore)
      : externalResources;
  const lineOf = lineCounter(value);
  return fileValueReadsAt(value).map(({ read, printedAt }) => ({
    read,
    declared,
    value,
    line: lineOf(printedAt),
  }));
}

/** Godot's line of each offset, asked in rising order, so the text is scanned once. */
function lineCounter({ text, line: firstLine, skippedNewlines }: FileValue): (offset: number) => number {
  const skipped = new Set(skippedNewlines);
  let line = firstLine;
  let next = text.indexOf('\n');
  return (offset) => {
    for (; next >= 0 && next < offset; next = text.indexOf('\n', next + 1)) if (!skipped.has(next)) line++;
    return line;
  };
}

/** Measured: a binds `ExtResource` prints the section line, and a binds literal the `Parse error.` line. */
function failingReadOf(
  at: ReadAt,
  read: ValueRead,
  { place, isOpeningTag }: FileValue
): FailingFileRead | null {
  if (read.kind === 'Resource') return literalFailingRead(at, read, literalKind(place, isOpeningTag));
  return place === 'node' ? null : extFailingRead(at, read);
}

function literalKind(place: FileValue['place'], isOpeningTag: boolean): FailingReadKind {
  if (isOpeningTag) return 'opening Resource';
  return place === 'section' || place === 'header' ? 'section Resource' : 'node Resource';
}

/** Where a read sits: its file, the `[ext_resource]` headings before it, and the line Godot prints. */
interface ReadAt {
  readonly file: string;
  readonly externalResources: readonly TscnExternalResource[];
  readonly line: number;
}

/** An `ExtResource` id no heading before it declares, a refused literal, or a later `SubResource` id. */
function failsParse(
  declaredAt: ReadonlyMap<string, number>,
  { read, declared, value }: OrderedRead
): boolean {
  if (read.kind === 'Refused') return true;
  if (read.kind === 'ExtResource') return !findExtResource(declared, read.id);
  if (read.kind !== 'SubResource') return false;
  const at = declaredAt.get(read.id);
  return at === undefined || at >= value.subResourcesNamed;
}

function extFailingRead({ file, externalResources, line }: ReadAt, read: ValueRead): FailingFileRead | null {
  const ext = read.kind === 'ExtResource' ? findExtResource(externalResources, read.id) : undefined;
  if (!ext) return null;
  const path = pathOfDeclaration(ext, file);
  return canObserve(path, ext) ? { path, written: path, kind: 'section ExtResource', uid: '', line } : null;
}

function literalFailingRead(
  { line }: ReadAt,
  read: LiteralRead,
  kind: FailingReadKind
): FailingFileRead | null {
  if (read.path === null) return null;
  const path = literalPathOf(read.path);
  return canObserve(path) ? { path, written: read.path, kind, uid: read.uid, line } : null;
}

/** Each node's `instance=` and properties, written ones included, as the live tree reads them. */
function nodeValues(nodes: readonly RawNode[]): Values[] {
  return nodes.flatMap((node) => [
    ...(node.instance ? [{ instance: node.instance }] : []),
    node.rawProperties,
    ...nodeValues(node.children),
  ]);
}
