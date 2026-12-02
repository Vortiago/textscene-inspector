import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import { sceneFailingReads } from './fileReads';
import { sceneFailureOf } from './sceneFailure';

const HEADER = '[gd_scene format=3]\n';
const EXT = '[ext_resource type="Texture2D" path="res://a.png" id="1"]';
const ROOT = '[node name="Root" type="Node"]';
const CHILD = '[node name="K" type="Node" parent="."]\n';
const SUB = '[sub_resource type="Resource" id="r"]\n';
const CONNECTION = '[connection signal="ready" from="." to="K" method="m"]\n';

/** Characters `String.prototype.trim` drops and `get_token` refuses, each byte of them above 32. */
const SPACES = { nbsp: ' ', ideographic: '　', bom: '﻿' };

/** A file error as the scene failure banner prints it, `@` for its line. */
const stop = (message: string) => `res://case.tscn:@ - Parse Error: ${message}`;
const nodeStop = 'Parse Error: Parse error. [Resource file res://case.tscn:@]';
const EXPECTED_ERROR_TOKEN = stop("Expected value, got 'ERROR'.");

/** Each place a line of one such character sits, and where Godot stops, measured by `loadOracle.mjs`. */
const BLANK_PLACES: { place: string; scene: (s: string) => string; godot: string | null }[] = [
  {
    place: 'after the header',
    scene: (s) => `${HEADER}${s}\n${ROOT}\n`,
    godot: stop('Unexpected end of file.').replace('@', '2'),
  },
  {
    place: 'after an [ext_resource]',
    scene: (s) => `${HEADER}${EXT}\n${s}\n${ROOT}\n`,
    godot: stop("Expected '['.").replace('@', '3'),
  },
  {
    place: 'after a [connection]',
    scene: (s) => `${HEADER}${ROOT}\n${CHILD}${CONNECTION}${s}\n[node name="L" type="Node" parent="."]\n`,
    godot: stop("Expected '['.").replace('@', '5'),
  },
  {
    place: 'after an [editable]',
    scene: (s) => `${HEADER}${ROOT}\n[editable path="K"]\n${s}\n${CHILD}`,
    godot: stop("Expected '['.").replace('@', '4'),
  },
  {
    place: 'after the `]` of an [ext_resource]',
    scene: (s) => `${HEADER}${EXT}${s}\n${ROOT}\n`,
    godot: stop("Expected '['.").replace('@', '2'),
  },
  {
    place: 'as the value a [sub_resource] key awaits',
    scene: (s) => `${HEADER}${SUB}a =\n${s}\n${ROOT}\n`,
    godot: EXPECTED_ERROR_TOKEN.replace('@', '4'),
  },
  {
    place: 'as the value a [node] key awaits',
    scene: (s) => `${HEADER}${ROOT}\na =\n${s}\n${CHILD}`,
    godot: nodeStop.replace('@', '4'),
  },
  {
    place: 'after `=` on its line',
    scene: (s) => `${HEADER}${ROOT}\na =${s}\n1\n${CHILD}`,
    godot: nodeStop.replace('@', '3'),
  },
  { place: 'after the `]` of a [node]', scene: (s) => `${HEADER}${ROOT}${s}\na = 1\n${CHILD}`, godot: null },
  { place: 'between two keys', scene: (s) => `${HEADER}${ROOT}\na = 1\n${s}\nb = 2\n${CHILD}`, godot: null },
];

/** Each token a value cannot start with, and Godot's message for it after `=`, its name quoted twice. */
const FIRST_TOKENS: { token: string; godot: string | null }[] = [
  { token: '&b', godot: EXPECTED_ERROR_TOKEN },
  { token: '@', godot: EXPECTED_ERROR_TOKEN },
  { token: '^', godot: EXPECTED_ERROR_TOKEN },
  { token: '$', godot: EXPECTED_ERROR_TOKEN },
  { token: '`', godot: EXPECTED_ERROR_TOKEN },
  { token: ')', godot: stop("Expected value, got '')''.") },
  { token: '}', godot: stop("Expected value, got ''}''.") },
  { token: ']', godot: stop("Expected value, got '']''.") },
  { token: ',', godot: stop("Expected value, got '',''.") },
  { token: ':', godot: stop("Expected value, got '':''.") },
  // An invalid colour prints an error and reads as a colour.
  { token: '#', godot: null },
];

function stopOf(text: string): string | null {
  const scene = 'res://case.tscn';
  const { parseStop } = sceneFailingReads(scene, new TscnParser().parse(text));
  return sceneFailureOf([], { scene, reads: [], parseStop })?.line ?? null;
}

describe('a line JavaScript calls blank, as Godot 4.6.3 reads it', () => {
  const cases = BLANK_PLACES.flatMap(({ place, scene, godot }) =>
    Object.entries(SPACES).map(([name, space]) => ({ name, place, scene: scene(space), godot }))
  );

  it.each(cases)('$name $place stops as Godot does', ({ scene, godot }) => {
    expect(stopOf(scene)).toBe(godot);
  });
});

describe('the token after `=`, as Godot 4.6.3 reads it', () => {
  it.each(FIRST_TOKENS)('$token on the next line stops as Godot does', ({ token, godot }) => {
    expect(stopOf(`${HEADER}${SUB}a =\n${token} = 1\n\n${ROOT}\n`)).toBe(godot?.replace('@', '4') ?? null);
  });

  it.each(FIRST_TOKENS)('$token on its line stops as Godot does', ({ token, godot }) => {
    expect(stopOf(`${HEADER}${SUB}a = ${token}\n\n${ROOT}\n`)).toBe(godot?.replace('@', '3') ?? null);
  });
});

// The line above holds a heading at the `=` column, so a read from the wrong line stops the load.
const VALUE_THEN_HEADING = [
  `${HEADER}[node name="Root" type="Node2D"]\nposition = Vector2(1, 2) [node name="B" type="Node2D" parent="."]\n`,
  `${HEADER}${SUB}abcdefghijklmnop = 1 ${ROOT}\n`,
];

describe('the token after `=` before a heading on its line, as Godot 4.6.3 loads it', () => {
  it.each(VALUE_THEN_HEADING)('reads the token on its own line in %j', (scene) => {
    expect(stopOf(scene)).toBeNull();
  });
});
