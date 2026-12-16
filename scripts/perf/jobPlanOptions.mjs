import { parseArgs } from 'node:util';

export function jobPlanOptions(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      volume: { type: 'boolean' },
      fields: { type: 'string' },
      pool: { type: 'string' },
      tiles: { type: 'string' },
      size: { type: 'string' },
    },
  });
  const [destination] = positionals;
  const fields = Number(values.pool ?? values.fields ?? 3);
  const size = Number(values.size ?? 1024);
  const pool = values.pool !== undefined;
  if (
    !destination ||
    positionals.length !== 1 ||
    !Number.isSafeInteger(fields) ||
    fields < 1 ||
    fields > (pool ? 4 : 16) ||
    [values.fields, values.pool, values.tiles, values.volume].filter((v) => v !== undefined).length > 1 ||
    (values.tiles !== undefined && !['1', '2'].includes(values.tiles)) ||
    (!pool && values.size !== undefined) ||
    !Number.isSafeInteger(size) ||
    size < 2 ||
    size > 4096
  )
    throw new Error(
      'Usage: node scripts/perf/jobPlan.mjs <new folder> [--fields 1..16 | --volume | --tiles 1..2 | --pool 1..4 [--size 2..4096]]'
    );

  return { destination, fields, size, pool, volume: values.volume, tiles: Number(values.tiles ?? 0) };
}
