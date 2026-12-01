import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import { sceneFailingReads } from './fileReads';
import { sceneFailureOf } from './sceneFailure';

/** A sub_resource id and the id a reference spells, as Godot 4.6.3 loads them (`loadOracle.mjs`). */
const CASES = [
  { name: 'a backslash in both', heading: 'a\\\\b', ref: 'a\\\\b', failure: null },
  { name: 'a `\\u` in the heading', heading: 'x\\u0041', ref: 'xA', failure: null },
  { name: 'a `\\u` in the reference', heading: 'xA', ref: 'x\\u0041', failure: null },
  {
    name: 'ids that decode apart',
    heading: 'a\\\\b',
    ref: 'a\\\\\\\\b',
    failure: 'Parse Error: Invalid parameter. [Resource file res://case.tscn:6]',
  },
];

function failureOf(text: string): string | null {
  const scene = 'res://case.tscn';
  const { parseStop } = sceneFailingReads(scene, new TscnParser().parse(text));
  return sceneFailureOf([], { scene, reads: [], parseStop })?.line ?? null;
}

describe('an escaped resource id, as Godot 4.6.3 loads it', () => {
  it.each(CASES)('$name: $failure', ({ heading, ref, failure }) => {
    const text =
      `[gd_scene format=3]\n\n[sub_resource type="Gradient" id="${heading}"]\n\n` +
      `[node name="Root" type="Node2D"]\nmetadata/r = SubResource("${ref}")\n`;
    expect(failureOf(text)).toBe(failure);
  });
});
