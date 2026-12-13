import { parseArgs } from 'node:util';

function integer(name, text) {
  const value = Number(text);
  if (!text.trim() || !Number.isSafeInteger(value) || value < 0)
    throw new Error(`expected a non-negative integer for --${name}, got ${JSON.stringify(text)}`);
  return value;
}

export function randomOptions(args) {
  const { values } = parseArgs({
    args,
    options: {
      seed: { type: 'string', default: String(Math.floor(Math.random() * 2 ** 31)) },
      count: { type: 'string', default: '1000' },
      functions: { type: 'string', default: '250' },
      'no-reduce': { type: 'boolean' },
      report: { type: 'string' },
    },
  });
  if (values.report === '') throw new Error('expected a file path after --report, got an empty string');
  return {
    seed: integer('seed', values.seed),
    count: integer('count', values.count),
    functions: integer('functions', values.functions),
    skipReduction: values['no-reduce'] ?? false,
    report: values.report,
  };
}
