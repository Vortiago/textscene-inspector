import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** @typedef {{ name: string, gz: number, budget: number }} Measure */

/**
 * Adds to the record at $BUNDLE_SIZES_FILE, which the size comment reads. A local run sets none.
 *
 * @canonical Record a bundle's gzipped size and budget for the size comment
 * @param {Measure} measure
 */
export function recordMeasure({ name, gz, budget }) {
  const path = process.env.BUNDLE_SIZES_FILE;
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  const record = existsSync(path) ? readFileSync(path, 'utf8') : '';
  writeFileSync(path, withMeasure(record, name, gz, budget));
}

/** The record text with `name` measured at `gz` bytes under `budget`. An empty record is a new one. */
export function withMeasure(record, name, gz, budget) {
  const { sizes = {}, budgets = {} } = record ? JSON.parse(record) : {};
  return JSON.stringify({ sizes: { ...sizes, [name]: gz }, budgets: { ...budgets, [name]: budget } });
}
