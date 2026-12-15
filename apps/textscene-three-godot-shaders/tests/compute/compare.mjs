/**
 * Compares a compute run with Godot's recorded answer: the verdict, then each resource's bytes,
 * in order or as a multiset where invocation order decides the order Godot writes.
 */
import { createHash } from 'node:crypto';

/**
 * @typedef {{ kind: string, message?: string }} Verdict
 * @typedef {{ hex: string } | { byteLength: number, sha256: string }} RecordedOutput
 * @typedef {{ hash: string, verdict: Verdict, outputs: Record<string, RecordedOutput> }} Answer
 * @typedef {{ verdict: Verdict, outputs: Record<string, string> }} Run
 * @typedef {{ kind: string, resource?: string, offset?: number, expected?: unknown, found?: unknown }} Mismatch
 * @typedef {{ name: string, matches: boolean, mismatch?: Mismatch }} Comparison
 */

const WORD_BYTES = 4;

const wordsOf = (hex) => Array.from(new Uint32Array(new Uint8Array(Buffer.from(hex, 'hex')).buffer));

/** The first word where `found` differs from `expected`, or nothing. Both have the same length. */
function orderedMismatch(resource, expected, found) {
  const index = expected.findIndex((word, at) => word !== found[at]);
  if (index === -1) return undefined;
  return {
    kind: 'bytes',
    resource,
    offset: index * WORD_BYTES,
    expected: expected[index],
    found: found[index],
  };
}

/** Duplicates count: a repeated word cannot stand in for a missing one. */
function multisetMismatch(resource, expected, found) {
  const sorted = (words) => [...words].sort((a, b) => a - b);
  const [want, got] = [sorted(expected), sorted(found)];
  const index = want.findIndex((word, at) => word !== got[at]);
  if (index === -1) return undefined;
  return { kind: 'multiset', resource, expected: want[index], found: got[index] };
}

/** A float's bits as an integer that orders the way the floats do, so a difference counts ULPs. */
function orderedBits(word) {
  return word & 0x80000000 ? -(word & 0x7fffffff) : word;
}

const floatOf = (word) => new Float32Array(new Uint32Array([word]).buffer)[0];

/** A device's maths may differ by `ulps` units in the last place or by `absolute`; NaN matches only NaN. */
function floatsMismatch(resource, expected, found, { ulps = 0, absolute = 0 }) {
  const index = expected.findIndex((word, at) => {
    const [want, got] = [floatOf(word), floatOf(found[at])];
    if (Number.isNaN(want) || Number.isNaN(got)) return Number.isNaN(want) !== Number.isNaN(got);
    if (Math.abs(want - got) <= absolute) return false;
    return Math.abs(orderedBits(word) - orderedBits(found[at])) > ulps;
  });
  if (index === -1) return undefined;
  const [want, got] = [floatOf(expected[index]), floatOf(found[index])];
  return { kind: 'floats', resource, offset: index * WORD_BYTES, expected: want, found: got };
}

/**
 * A device may round a channel's tie, its decode or a half float either way: each channel within `steps`.
 * Channels are `bytes` wide, and a half float of one sign orders as its bits do.
 */
function channelsMismatch(resource, expected, found, { steps, bytes = 1 }) {
  const channelsOf = (buffer) =>
    bytes === 2 ? new Uint16Array(new Uint8Array(buffer).buffer) : new Uint8Array(buffer);
  const [want, got] = [channelsOf(expected), channelsOf(found)];
  const index = want.findIndex((channel, at) => Math.abs(channel - got[at]) > steps);
  if (index === -1) return undefined;
  return { kind: 'channels', resource, offset: index * bytes, expected: want[index], found: got[index] };
}

/** @returns {Mismatch | undefined} */
function outputMismatch(resource, recorded, hex, order) {
  if (hex === undefined) return { kind: 'missing output', resource };
  const byteLength = 'hex' in recorded ? recorded.hex.length / 2 : recorded.byteLength;
  if (hex.length / 2 !== byteLength)
    return { kind: 'length', resource, expected: byteLength, found: hex.length / 2 };
  if (!('hex' in recorded)) {
    const found = createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');
    return found === recorded.sha256
      ? undefined
      : { kind: 'hash', resource, expected: recorded.sha256, found };
  }
  if (typeof order === 'object' && 'steps' in order)
    return channelsMismatch(resource, Buffer.from(recorded.hex, 'hex'), Buffer.from(hex, 'hex'), order);
  if (typeof order === 'object') return floatsMismatch(resource, wordsOf(recorded.hex), wordsOf(hex), order);
  const compare = order === 'multiset' ? multisetMismatch : orderedMismatch;
  return compare(resource, wordsOf(recorded.hex), wordsOf(hex));
}

/**
 * Godot's answer against one run of `spec`.
 * @param {{ name: string, compare?: Record<string, 'exact' | 'multiset' | { ulps?: number, absolute?: number } | { steps: number, bytes?: 1 | 2 }> }} spec
 * @param {Answer} answer
 * @param {Run} run
 * @returns {Comparison}
 */
export function compareCase(spec, answer, run) {
  const verdictDiffers = answer.verdict.kind !== run.verdict.kind;
  if (verdictDiffers) {
    const mismatch = { kind: 'verdict', expected: answer.verdict.kind, found: run.verdict.kind };
    return { name: spec.name, matches: false, mismatch };
  }
  for (const [resource, recorded] of Object.entries(answer.outputs)) {
    const mismatch = outputMismatch(resource, recorded, run.outputs[resource], spec.compare?.[resource]);
    if (mismatch) return { name: spec.name, matches: false, mismatch };
  }
  return { name: spec.name, matches: true };
}

/**
 * Every case compared, none left out: a case with no answer or a stale one is a mismatch.
 * @param {readonly { name: string }[]} cases
 * @param {{ cases: Record<string, Answer> }} answers
 * @param {(spec: any) => Run} run
 * @param {(spec: any) => string} hashOf the hash of a case's inputs, as the record keeps it
 * @returns {Comparison[]}
 */
export function compareCases(cases, answers, run, hashOf) {
  return cases.map((spec) => {
    const answer = answers.cases[spec.name];
    if (!answer) return { name: spec.name, matches: false, mismatch: { kind: 'missing answer' } };
    if (answer.hash !== hashOf(spec))
      return { name: spec.name, matches: false, mismatch: { kind: 'stale answer' } };
    return compareCase(spec, answer, run(spec));
  });
}
