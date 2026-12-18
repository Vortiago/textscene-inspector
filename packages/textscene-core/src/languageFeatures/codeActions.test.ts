import { describe, expect, it } from 'vitest';
import { codeActions } from './codeActions';
import { LanguageDocument } from './document';
import { SCENE } from './fixtures.testkit';

/** Every fix in the file: a range over all of its lines. */
function allFixes(text: string) {
  const document = new LanguageDocument(text);
  const lastLine = document.lines.length - 1;
  return codeActions(document, {
    start: { line: 0, character: 0 },
    end: { line: lastLine, character: document.lines[lastLine]?.length ?? 0 },
  });
}

function titles(text: string): string[] {
  return allFixes(text).map((action) => action.title);
}

describe('codeActions', () => {
  it('renames a deprecated property spelling to the engine name', () => {
    const text = ['[node name="S" type="AnimatedSprite2D"]', 'frames = ExtResource("1")'].join('\n');
    const action = allFixes(text)[0]!;
    expect(action.title).toBe("Rename deprecated 'frames' to 'sprite_frames'");
    expect(action.edit).toEqual([
      {
        range: { start: { line: 1, character: 0 }, end: { line: 1, character: 6 } },
        newText: 'sprite_frames',
      },
    ]);
  });

  it('repairs a key above an empty key, which reads its heading again', () => {
    const text = [
      '[node name="M" type="MeshInstance3D"]',
      'mash = ExtResource("1")',
      '= 1',
      'visible = true',
    ];
    expect(titles(text.join('\n'))).toEqual(["Change 'mash' to 'mesh'"]);
  });

  it('repairs a heading that an empty key reads again once', () => {
    const text = ['[node name="M" type="MeshInstnce3D"]', '= 1', 'visible = true'];
    expect(titles(text.join('\n'))).toEqual(["Change 'MeshInstnce3D' to 'MeshInstance3D'"]);
  });

  it('repairs a property key to its nearest catalogued spelling', () => {
    const text = ['[node name="M" type="MeshInstance3D"]', 'mash = ExtResource("1")'].join('\n');
    expect(titles(text)).toEqual(["Change 'mash' to 'mesh'"]);
  });

  it('repairs a key that follows the heading on its line, not the heading', () => {
    const text = '[node name="M" type="MeshInstance3D"] mash = ExtResource("1")';
    const start = text.indexOf('mash');
    expect(allFixes(text)[0]!.edit).toEqual([
      {
        range: { start: { line: 0, character: start }, end: { line: 0, character: start + 4 } },
        newText: 'mesh',
      },
    ]);
  });

  it('repairs a key that follows a heading over several lines, on its last line', () => {
    const text = ['[node name="M"', 'type="MeshInstance3D"] mash = ExtResource("1")'].join('\n');
    const start = 'type="MeshInstance3D"] '.length;
    expect(allFixes(text)[0]!.edit).toEqual([
      {
        range: { start: { line: 1, character: start }, end: { line: 1, character: start + 4 } },
        newText: 'mesh',
      },
    ]);
  });

  it('repairs a node type that no class matches', () => {
    const text = '[node name="M" type="MeshInstnce3D"]';
    expect(titles(text)).toEqual(["Change 'MeshInstnce3D' to 'MeshInstance3D'"]);
  });

  it('offers nothing for a scene whose names are all catalogued', () => {
    expect(allFixes(SCENE)).toEqual([]);
  });

  it('narrows to the sections a range overlaps', () => {
    const text = [
      '[node name="A" type="MeshInstnce3D"]',
      '',
      '[node name="B" type="MeshInstance3D"]',
      'mash = null',
    ].join('\n');
    const actions = codeActions(new LanguageDocument(text), {
      start: { line: 2, character: 0 },
      end: { line: 3, character: 10 },
    });
    expect(actions.map((action) => action.title)).toEqual(["Change 'mash' to 'mesh'"]);
  });

  it('leaves an unknown key alone on a node with a script, which may export it', () => {
    const text = ['[node name="P" type="MeshInstance3D"]', 'script = ExtResource("1")', 'mass = 2.0'].join(
      '\n'
    );
    expect(titles(text)).toEqual([]);
  });

  it('still renames a deprecated key on a node with a script', () => {
    const text = [
      '[node name="S" type="AnimatedSprite2D"]',
      'script = ExtResource("1")',
      'frames = null',
    ].join('\n');
    expect(titles(text)).toEqual(["Rename deprecated 'frames' to 'sprite_frames'"]);
  });

  it('fixes only the property lines the range covers', () => {
    const text = ['[node name="M" type="MeshInstance3D"]', 'mash = null', 'lod_biaz = 1.0'].join('\n');
    const actions = codeActions(new LanguageDocument(text), {
      start: { line: 1, character: 0 },
      end: { line: 1, character: 4 },
    });
    expect(actions.map((action) => action.title)).toEqual(["Change 'mash' to 'mesh'"]);
  });

  it('fixes a heading type only when the range covers the heading line', () => {
    const text = ['[node name="M" type="MeshInstnce3D"]', 'visible = true'].join('\n');
    const actions = codeActions(new LanguageDocument(text), {
      start: { line: 1, character: 0 },
      end: { line: 1, character: 4 },
    });
    expect(actions).toEqual([]);
  });
});
