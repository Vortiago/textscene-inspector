import { describe, expect, it } from 'vitest';
import { fileFindings } from './fileFindings.mjs';

const BASE =
  "import { paintScene } from './paint';\nexport function draw(scene) {\n  return paintScene(scene);\n}\n";
const HEAD = '// `paintScene` draws it.\nexport function draw(scene) {\n  return render(scene);\n}\n';

function rulesOf(bases, head = HEAD) {
  return fileFindings('file.ts', head, bases).map(({ line, rule }) => ({ line, rule }));
}

describe('fileFindings', () => {
  it('fails a name that every base held and the head lost', () => {
    expect(rulesOf([BASE, BASE])).toEqual([{ line: 1, rule: 'stale-name' }]);
  });

  it('passes a name one base never held, as that base already read the comment as it stands', () => {
    expect(rulesOf([BASE, HEAD])).toEqual([]);
  });

  it('checks the @param names of a file with no base, such as a new one', () => {
    const head = '/** @param gone - a parameter */\nexport function draw(scene) {}\n';
    expect(rulesOf([], head)).toEqual([{ line: 1, rule: 'stale-param' }]);
  });
});
