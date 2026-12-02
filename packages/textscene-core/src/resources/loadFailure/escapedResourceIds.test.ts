import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import { resourceRef } from '../../godot/variant/resourceRef';
import { findSubResource } from '../SubResourceResolver';
import { sceneFailingReads } from './fileReads';
import { sceneFailureOf } from './sceneFailure';

/** A sub_resource id and the id a reference spells, as Godot 4.6.3 loads them (`loadOracle.mjs`). */
const CASES = [
  { name: 'a backslash in both', heading: 'a\\\\b', ref: 'a\\\\b', failure: null },
  { name: 'a `\\u` in the heading', heading: 'x\\u0041', ref: 'xA', failure: null },
  { name: 'a `\\u` in the reference', heading: 'xA', ref: 'x\\u0041', failure: null },
  { name: 'an escaped quote in both', heading: 'a\\"b', ref: 'a\\"b', failure: null },
  { name: 'an empty id in both', heading: '', ref: '', failure: null },
  {
    name: 'an empty reference to another id',
    heading: 'a',
    ref: '',
    failure: 'Parse Error: Invalid parameter. [Resource file res://case.tscn:6]',
  },
  {
    name: 'ids that decode apart',
    heading: 'a\\\\b',
    ref: 'a\\\\\\\\b',
    failure: 'Parse Error: Invalid parameter. [Resource file res://case.tscn:6]',
  },
];

const sceneWith = (heading: string, ref: string) =>
  `[gd_scene format=3]\n\n[sub_resource type="Gradient" id="${heading}"]\n\n` +
  `[node name="Root" type="Node2D"]\nmetadata/r = SubResource(${ref})\n`;

function failureOf(text: string): string | null {
  const scene = 'res://case.tscn';
  const { parseStop } = sceneFailingReads(scene, new TscnParser().parse(text));
  return sceneFailureOf([], { scene, reads: [], parseStop })?.line ?? null;
}

describe('an escaped resource id, as Godot 4.6.3 loads it', () => {
  it.each(CASES)('$name: $failure', ({ heading, ref, failure }) => {
    expect(failureOf(sceneWith(heading, `"${ref}"`))).toBe(failure);
  });

  // Godot stops at line 7, the end of the file: a string that never closes is the body reader's.
  it('reads no reference whose quote never closes', () => {
    expect(resourceRef('SubResource("a)')).toBeNull();
  });

  it.each(CASES.filter(({ failure }) => failure === null))(
    '$name: resolves to its sub_resource',
    ({ heading, ref }) => {
      const scene = new TscnParser().parse(sceneWith(heading, `"${ref}"`));
      const reference = resourceRef(`SubResource("${ref}")`);
      expect(reference && findSubResource(scene.internalResources, reference.id)).toBe(
        scene.internalResources[0]
      );
    }
  );
});
