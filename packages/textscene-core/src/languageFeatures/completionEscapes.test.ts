import { describe, expect, it } from 'vitest';
import { completionsAt } from './completion';
import { LanguageDocument } from './document';
import { definitionRangeAt } from './navigation';

/** A heading value as the file spells it, and the spelling a completion writes back as Godot writes it. */
const SPELLINGS: readonly (readonly [string, string])[] = [
  ['a\\\\b', 'a\\\\b'],
  ['a\\"b', 'a\\"b'],
  ['a\\nb', 'a\nb'],
  ['\\u0041', 'A'],
];

async function insertedAt(
  lines: readonly string[],
  line: number,
  character: number,
  paths?: readonly string[]
): Promise<string[]> {
  const context = paths ? { listPaths: async () => paths } : undefined;
  const items = await completionsAt(
    new LanguageDocument(lines.join('\n')),
    { line: line - 1, character },
    context
  );
  return items.map((item) => item.insertText ?? item.label);
}

/** Each line the completions at a place give once accepted, the typed text they replace removed. */
async function lineAfterAccepting(
  lines: readonly string[],
  line: number,
  character: number
): Promise<string[]> {
  const items = await completionsAt(new LanguageDocument(lines.join('\n')), { line: line - 1, character });
  const text = lines[line - 1]!;
  return items.map((item) => {
    const start = item.replaces?.start.character ?? character;
    return text.slice(0, start) + (item.insertText ?? item.label) + text.slice(character);
  });
}

describe('a completion of a decoded heading value', () => {
  it.each(SPELLINGS)('writes the id %s back as %s', async (written, inserted) => {
    const use = 'mesh = SubResource("")';
    const lines = [
      '[gd_scene format=3]',
      `[sub_resource type="BoxMesh" id="${written}"]`,
      '[node name="Root" type="MeshInstance3D"]',
      use,
    ];
    expect(await insertedAt(lines, 4, use.indexOf('""') + 1)).toEqual([inserted]);
  });

  it.each(SPELLINGS)('writes the node name %s back as %s in a parent path', async (written, inserted) => {
    const heading = '[node name="Hand" type="Node3D" parent=""]';
    const lines = [
      '[gd_scene format=3]',
      '[node name="Root" type="Node3D"]',
      `[node name="${written}" type="Node3D" parent="."]`,
      heading,
    ];
    expect(await insertedAt(lines, 4, heading.indexOf('parent="') + 'parent="'.length)).toEqual([
      '.',
      inserted,
    ]);
  });

  it.each(SPELLINGS)('links a reference to the id %s to its heading', (written) => {
    const use = `mesh = SubResource("${written}")`;
    const lines = [
      '[gd_scene format=3]',
      `[sub_resource type="BoxMesh" id="${written}"]`,
      '[node name="Root" type="MeshInstance3D"]',
      use,
    ];
    const document = new LanguageDocument(lines.join('\n'));
    const range = definitionRangeAt(document, { line: 3, character: use.indexOf('(') + 2 });
    expect(range?.start.line).toBe(1);
  });

  it.each(SPELLINGS)('links a parent path through the node name %s to its heading', (written) => {
    const lines = [
      '[gd_scene format=3]',
      '[node name="Root" type="Node3D"]',
      `[node name="${written}" type="Node3D" parent="."]`,
      `[node name="Hand" type="Node3D" parent="${written}"]`,
    ];
    const document = new LanguageDocument(lines.join('\n'));
    const range = definitionRangeAt(document, { line: 3, character: lines[3]!.indexOf('parent="') + 9 });
    expect(range?.start.line).toBe(2);
  });

  it.each([
    ['a\\\\', 'a\\\\b'],
    ['a\\"', 'a\\"b'],
    ['\\u0061', 'a\\\\b'],
  ])('completes the escaped prefix %s to the id %s', async (typed, completed) => {
    const use = `mesh = SubResource("${typed}`;
    const lines = [
      '[gd_scene format=3]',
      '[sub_resource type="BoxMesh" id="a\\\\b"]',
      '[sub_resource type="BoxMesh" id="a\\"b"]',
      '[node name="Root" type="MeshInstance3D"]',
      use,
    ];
    expect(await lineAfterAccepting(lines, 5, use.length)).toContain(`mesh = SubResource("${completed}`);
  });
});
