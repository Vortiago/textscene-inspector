import { describe, expect, it } from 'vitest';
import { completionsAt } from './completion';
import { LanguageDocument } from './document';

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
});
