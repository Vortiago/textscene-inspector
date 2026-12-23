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

const linesOf = (text) => text.split('\n').map((line) => line.trim());

const REPORT_HEADING = '# Pull request state\n';

/** A report quotes the words of a review, which can hold the text of the line that ends it. */
const END_OF_REPORT_LINE = new RegExp(`^${RegExp.escape(END_OF_REPORT)}\\s*$`, 'm');

const holdsTable = (stateFile) =>
  Object.values(TABLES).some(({ heading }) => linesOf(stateFile).includes(heading));

/** The text of a state file below its report. A file with no report is all written by hand. */
export function handWrittenPart(stateFile) {
  const end = END_OF_REPORT_LINE.exec(stateFile);
  if (end) return stateFile.slice(end.index + end[0].length).trimStart();
  if (!stateFile.startsWith(REPORT_HEADING)) return stateFile;
  // With no line between them, nothing tells the notes of a person from the report that a run writes again.
  if (holdsTable(stateFile)) {
    throw new Error(`expected this line above the first note of the state file: ${END_OF_REPORT}`);
  }
  return '';
}

const emptyTable = ({ heading, columns }) =>
  [heading, '', ...tableLines(Object.values(columns), []), ''].join('\n');

/** The hand-written part with an empty table for each one it lacks. */
export function withEveryTable(handWritten) {
  const lines = linesOf(handWritten);
  const missing = Object.values(TABLES).filter(({ heading }) => !lines.includes(heading));
  return [...(handWritten ? [handWritten] : []), ...missing.map(emptyTable)].join('\n');
}

/** The text of a state file: the report that each run writes again, then the part that no run changes. */
export const stateFile = (report, handWritten) => `${report}\n${END_OF_REPORT}\n\n${handWritten}`;

const upTo = (lines, isEnd) => {
  const end = lines.findIndex(isEnd);
  return end === -1 ? lines : lines.slice(0, end);
};

const isRow = (line) => line.startsWith('|');

/** The lines of the first table below `heading`, and each row after its end, before the next heading. */
function tableBelow(lines, heading) {
  const start = lines.indexOf(heading);
  if (start === -1) return { table: [], strayRows: [] };
  const words = upTo(lines.slice(start + 1), (line) => line.startsWith('## '));
  const top = upTo(words, isRow).length;
  const table = upTo(words.slice(top), (line) => line === '');
  return { table, strayRows: words.slice(top + table.length).filter(isRow) };
}

function readTable(lines, { heading, columns }) {
  const names = Object.keys(columns);
  const titles = Object.values(columns).join(', ');
  const { table, strayRows } = tableBelow(lines, heading);
  const [header = '', divider = '', ...body] = table;
  if (splitRow(header).join(', ') !== titles || !isDivider(divider)) {
    return { rows: [], faults: [`No \`${heading}\` table with the columns ${titles}.`] };
  }
  const rows = [];
  const headings = lines.filter((line) => line === heading).length;
  const faults = [
    ...(headings > 1
      ? [`Expected one \`${heading}\` heading, found ${headings}: put its rows in one table.`]
      : []),
    ...strayRows.map((row) => `A blank line ends the \`${heading}\` table before this row: ${row}`),
  ];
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
  const lines = linesOf(handWritten);
  return {
    family: readTable(lines, TABLES.family),
    findings: readTable(lines, TABLES.findings),
    checks: readTable(lines, TABLES.checks),
  };
}
