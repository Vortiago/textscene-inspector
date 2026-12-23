import { FORMAT_VERSION, isTextResourceHeader } from '../godot/scene/textResourceTags.js';
import type { ParseErrorCode } from '../godot/variant/parseError.js';
import type { FileValue } from './types.js';

/** Why the loader refuses a heading, each with the error Godot prints for it. */
export type MisplacedReason = 'unknown tag' | 'extra tag' | 'resource in scene' | 'node in resource';

export interface MisplacedHeading {
  readonly type: string;
  readonly line: number;
  readonly reason: MisplacedReason;
}

/** The loader call that reads a tag, named by what it read before: each prints its own error line. */
export type TagReader = 'header' | 'opening tag' | 'node body' | 'section';

/** A heading `parse_tag` refuses: its error, its code and its line. */
export interface UnparsedHeading {
  readonly error: string;
  readonly code: ParseErrorCode;
  readonly line: number;
  readonly readBy: TagReader;
}

/** A heading the loader takes in its place but refuses for a field it requires and lacks. */
export interface IncompleteHeading {
  readonly type: string;
  readonly line: number;
  readonly missing: string;
}

export interface InvalidHeader {
  readonly type: string;
  readonly line: number;
  readonly headerReason: 'unrecognized type' | 'newer format';
}

export type HeadingStop = (MisplacedHeading | IncompleteHeading | UnparsedHeading | InvalidHeader) & {
  readonly openingValues?: readonly FileValue[];
};

/**
 * resource_format_text.cpp:1142, :1169
 * @canonical Godot's error message for a refused first tag name or format
 */
export function headerRefusalMessage(type: string, headerReason: InvalidHeader['headerReason']): string {
  return headerReason === 'newer format'
    ? 'Saved with newer format version'
    : `Unrecognized file type '${type}'`;
}

/** @canonical Godot's error message for a misplaced heading (resource_format_text.cpp:415, :724, :840, :871, :903) */
export function misplacedMessage({ type, reason }: Pick<MisplacedHeading, 'type' | 'reason'>): string {
  if (reason === 'extra tag') return 'Extra tag found when parsing main resource file';
  if (reason === 'resource in scene') return "Unexpected 'resource' tag in a scene file";
  if (reason === 'node in resource') return "Unexpected 'node' tag in a resource file";
  return `Unknown tag '${type}' in file`;
}

/** The headings the loader takes next: `[ext_resource]`, then `[sub_resource]`, then the main tag. */
type Phase = 'ext_resource' | 'sub_resource' | 'node' | 'resource';

/** Null where the loader takes `type` in `phase` (resource_format_text.cpp:415, :719-728, :840, :869-903). */
function refusalOf(phase: Phase, type: string, isScene: boolean): MisplacedReason | null {
  if (phase === 'resource') return 'extra tag';
  if (type === 'ext_resource') return phase === 'ext_resource' ? null : 'unknown tag';
  if (type === 'sub_resource') return phase === 'node' ? 'unknown tag' : null;
  if (phase === 'node')
    return type === 'node' || type === 'connection' || type === 'editable' ? null : 'unknown tag';
  if (type === 'resource') return isScene ? 'resource in scene' : null;
  if (type === 'node') return isScene ? null : 'node in resource';
  return 'unknown tag';
}

function phaseAfter(phase: Phase, type: string): Phase {
  if (type === 'sub_resource' || type === 'node' || type === 'resource') return type;
  return phase;
}

function readerAfter(previous: string | null): TagReader {
  if (previous === null) return 'header';
  if (isTextResourceHeader(previous)) return 'opening tag';
  return previous === 'node' ? 'node body' : 'section';
}

/** Tracks the loader's heading order while the lenient scan recovers the file. */
export function headingOrder(): {
  /** Records one heading and returns a new refusal if it sets one. */
  read(type: string, line: number, missing?: string, format?: number | null): HeadingStop | null;
  /** The type of the last heading read, null before the first. */
  previous(): string | null;
  /** Records a heading `parse_tag` refuses, where the loader reads no further, the first heading included. */
  refuse(unparsed: Omit<UnparsedHeading, 'readBy'>): void;
  /** Records a refused header read and allows the lenient scan to keep recording values. */
  refuseHeaderReading(unparsed: Omit<UnparsedHeading, 'readBy'>): void;
  /** A first-tag format, name or header-mode read stopped Godot's load. */
  hasHeaderRefusal(): boolean;
  /** The first heading the loader stops at. */
  stop(): HeadingStop | null;
  /** True past a refusal that also stops the lenient scan from recording file values. */
  isStopped(): boolean;
} {
  let previous: string | null = null;
  let isScene: boolean | null = null;
  let phase: Phase = 'ext_resource';
  let stop: HeadingStop | null = null;
  let headerStop: InvalidHeader | UnparsedHeading | null = null;
  let isUnparsed = false;
  // The loader checks a heading's place before its fields, and the header's fields as it opens the file.
  const judge = (type: string, line: number, missing?: string): HeadingStop | null => {
    if (isScene === null || stop) return null;
    const reason = refusalOf(phase, type, isScene);
    if (reason) stop = { type, line, reason };
    else if (missing) stop = { type, line, missing };
    else phase = phaseAfter(phase, type);
    return stop;
  };
  return {
    read(type, line, missing, format) {
      if (previous === null) {
        previous = type;
        const isHeader = isTextResourceHeader(type);
        if (isHeader) isScene = type === 'gd_scene';
        if (stop || headerStop) return null;
        if (format != null && format > FORMAT_VERSION)
          return (headerStop = { type, line, headerReason: 'newer format' });
        if (!isHeader) return (headerStop = { type, line, headerReason: 'unrecognized type' });
        if (missing) return (stop = { type, line, missing });
        return null;
      }
      previous = type;
      return judge(type, line, missing);
    },
    previous: () => previous,
    refuse(unparsed) {
      if (isUnparsed) return;
      isUnparsed = true;
      if (!stop && (previous === null || isScene !== null))
        stop = { ...unparsed, readBy: readerAfter(previous) };
    },
    refuseHeaderReading(unparsed) {
      headerStop ??= { ...unparsed, readBy: 'header' };
    },
    hasHeaderRefusal: () => headerStop !== null,
    stop: () => headerStop ?? stop,
    isStopped: () => isUnparsed || stop !== null,
  };
}
