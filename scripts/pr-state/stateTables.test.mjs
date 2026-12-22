import { describe, expect, it } from 'vitest';
import { handWrittenPart, stateFile, stateTables, withEveryTable } from './stateTables.mjs';

const REPORT = '# Pull request state\n\n- Head: `55a649fd`\n';

const FAMILY = [
  '## Family',
  '',
  '| Case | Source | Covered by |',
  '| --- | --- | --- |',
  '| LOD of a surface | render_forward_clustered.cpp:866 | `a.test.ts > merges` |',
].join('\n');

describe('handWrittenPart', () => {
  it('gives every word below the report of a state file', () => {
    const notes = `${FAMILY}\n\n## Value check\n\n12 scenes, 0 px over 2/255.\n`;
    const written = stateFile(REPORT, notes);
    expect(written.startsWith(REPORT)).toBe(true);
    expect(handWrittenPart(written)).toBe(notes);
  });

  it('gives the whole of a file written by hand before the first report (edge case)', () => {
    const byHand = `# Notes\n\n${FAMILY}\n`;
    expect(handWrittenPart(byHand)).toBe(byHand);
  });

  it('stops on a file that lost the line above its tables, and names the line', () => {
    const written = `${REPORT}\n## Review findings (0)\n\nNone.\n\n## Value check\n\n${FAMILY}\n`;
    expect(() => handWrittenPart(written)).toThrow(/^expected this line above .*<!-- `pnpm pr:state --out`/);
  });

  it('reads past a report that quotes the line below it (edge case)', () => {
    const [line] = stateFile('', '').split('\n').filter(Boolean);
    const quoted = `${REPORT}\n- a nit: ${line} is matched in a list.\n`;
    expect(handWrittenPart(stateFile(quoted, FAMILY))).toBe(FAMILY);
  });

  it('gives nothing of a file that holds a report alone (edge case)', () => {
    expect(handWrittenPart(REPORT)).toBe('');
  });
});

describe('withEveryTable', () => {
  it('gives the three empty tables for a file with no word', () => {
    const { family, findings, checks } = stateTables(withEveryTable(''));
    expect([family, findings, checks]).toEqual(Array(3).fill({ rows: [], faults: [] }));
  });

  it('adds the tables that are missing below the words of the file', () => {
    const text = withEveryTable(`${FAMILY}\n`);
    expect(text.startsWith(`${FAMILY}\n\n## Review findings\n`)).toBe(true);
    expect(stateTables(text).checks).toEqual({ rows: [], faults: [] });
  });

  it('changes no word of a file that holds the three (edge case)', () => {
    const text = `${withEveryTable(FAMILY)}\n## Value check\n`;
    expect(withEveryTable(text)).toBe(text);
  });
});

describe('stateFile', () => {
  it('leaves the same hand-written part to the next report, however often it is written', () => {
    const first = stateFile(REPORT, FAMILY);
    expect(stateFile(REPORT, handWrittenPart(first))).toBe(first);
  });
});

describe('stateTables', () => {
  it('reads each row by its column, with an escaped pipe', () => {
    const text = [
      '## Checks',
      '',
      '| Kind | Check |',
      '| --- | --- |',
      '| nested \\| render | `a.test.ts > keeps the outer draw` |',
    ].join('\n');
    expect(stateTables(text).checks.rows).toEqual([
      { kind: 'nested | render', check: '`a.test.ts > keeps the outer draw`' },
    ]);
  });

  it('gives a missing table, and one with other columns, as a fault', () => {
    const { family, checks } = stateTables('## Checks\n\n| Kind | Test |\n| --- | --- |\n');
    expect(family.faults).toEqual(['No `## Family` table with the columns Case, Source, Covered by.']);
    expect(checks.faults).toEqual(['No `## Checks` table with the columns Kind, Check.']);
  });

  it('gives a row with a missing, an empty or an extra cell as a fault, and leaves it out', () => {
    const rows = ['| nested render |', '| memory |  |', '| work | `a.test.ts > b` | c |'];
    const { checks } = stateTables(['## Checks', '| Kind | Check |', '| --- | --- |', ...rows].join('\n'));
    expect(checks.rows).toEqual([]);
    expect(checks.faults).toEqual([
      'Expected 2 filled cells under `## Checks`, found 1 with 1 filled: | nested render |',
      'Expected 2 filled cells under `## Checks`, found 2 with 1 filled: | memory |  |',
      'Expected 2 filled cells under `## Checks`, found 3 with 3 filled: | work | `a.test.ts > b` | c |',
    ]);
  });

  it.each([
    ['a row of empty cells', '|  |  |'],
    ['a line with no cell', 'memory: a.test.ts'],
  ])('gives %s as a fault', (_, row) => {
    const { checks } = stateTables(['## Checks', '| Kind | Check |', '| --- | --- |', row].join('\n'));
    expect(checks).toMatchObject({ rows: [], faults: [expect.stringContaining(row)] });
  });

  it('gives a table with no line below its header as a fault, since Markdown draws no such table', () => {
    const { checks } = stateTables('## Checks\n| Kind | Check |\n| memory | `a.test.ts > b` |');
    expect(checks.faults).toEqual(['No `## Checks` table with the columns Kind, Check.']);
  });

  it('leaves out the words around a table (edge case)', () => {
    const { checks } = stateTables(
      '## Checks\n\nOne row each.\n\n| Kind | Check |\n| --- | --- |\n| a | b |\n\nNo more.'
    );
    expect(checks).toEqual({ rows: [{ kind: 'a', check: 'b' }], faults: [] });
  });

  it('gives each row below a blank line as a fault, since Markdown ends the table there', () => {
    const { checks } = stateTables(
      '## Checks\n\n| Kind | Check |\n| --- | --- |\n| a | b |\n\n| c | d |\nNo more.\n\n| e | f |'
    );
    expect(checks.rows).toEqual([{ kind: 'a', check: 'b' }]);
    expect(checks.faults).toEqual([
      'A blank line ends the `## Checks` table before this row: | c | d |',
      'A blank line ends the `## Checks` table before this row: | e | f |',
    ]);
  });

  it('gives a heading that occurs twice as a fault, since only its first table is read', () => {
    const { family } = stateTables(`${FAMILY}\n\n${FAMILY}\n`);
    expect(family.rows).toHaveLength(1);
    expect(family.faults).toEqual(['Expected one `## Family` heading, found 2: put its rows in one table.']);
  });

  it('ends a table at the next heading (edge case)', () => {
    const text = `${FAMILY}\n\n## Value check\n\n| Scene | Max | Mean |\n| --- | --- | --- |\n| a | 1 | 0 |\n`;
    expect(stateTables(text).family.rows).toHaveLength(1);
  });
});
