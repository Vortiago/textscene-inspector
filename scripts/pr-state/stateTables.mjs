import { isDivider, splitRow, tableLines } from '../compare-docs/markdownTable.mjs';

const TABLES = {
  family: { heading: '## Family', columns: { case: 'Case', source: 'Source', coveredBy: 'Covered by' } },
  findings: {
    heading: '## Review findings',
    columns: { ref: 'Comment', finding: 'Finding', kind: 'Kind', outcome: 'Outcome', proof: 'Proof' },
  },
  checks: { heading: '## Checks', columns: { kind: 'Kind', check: 'Check' } },
};

const END_OF_REPORT =
  '<!-- `pnpm pr:state --out` writes the text above this line again on each run, and keeps the text below it. -->';

const EMPTY_TABLES = Object.values(TABLES)
  .map(({ heading, columns }) => [heading, '', ...tableLines(Object.values(columns), []), ''].join('\n'))
  .join('\n');

/** The text of a state file below its report. A file with no report is all written by hand. */
export function handWrittenPart(stateFile = EMPTY_TABLES) {
  const end = stateFile.indexOf(END_OF_REPORT);
  return end === -1 ? stateFile : stateFile.slice(end + END_OF_REPORT.length).trimStart();
}

/** The text of a state file: the report that each run writes again, then the part that no run changes. */
export const stateFile = (report, handWritten) => `${report}\n${END_OF_REPORT}\n\n${handWritten}`;

/** The table rows below `heading`, up to the next heading of its level. */
function rowsBelow(lines, heading) {
  const start = lines.indexOf(heading);
  if (start === -1) return [];
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  return lines
    .slice(start + 1, length === -1 ? undefined : start + 1 + length)
    .filter((line) => line.startsWith('|') && !isDivider(line));
}

function readTable(lines, { heading, columns }) {
  const names = Object.keys(columns);
  const titles = Object.values(columns).join(', ');
  const [header, ...body] = rowsBelow(lines, heading);
  if (!header || splitRow(header).join(', ') !== titles) {
    return { rows: [], faults: [`No \`${heading}\` table with the columns ${titles}.`] };
  }
  const rows = [];
  const faults = [];
  for (const row of body) {
    const cells = splitRow(row);
    const filled = cells.filter(Boolean).length;
    if (cells.length === names.length && filled === names.length) {
      rows.push(Object.fromEntries(names.map((name, index) => [name, cells[index]])));
    } else {
      faults.push(
        `Expected ${names.length} filled cells under \`${heading}\`, found ${cells.length} with ${filled} filled: ${row}`
      );
    }
  }
  return { rows, faults };
}

/**
 * The three tables of a state file. A table or a row that does not read is a fault, never an empty answer.
 *
 * @param {string} handWritten
 */
export function stateTables(handWritten) {
  const lines = handWritten.split('\n').map((line) => line.trim());
  return {
    family: readTable(lines, TABLES.family),
    findings: readTable(lines, TABLES.findings),
    checks: readTable(lines, TABLES.checks),
  };
}
