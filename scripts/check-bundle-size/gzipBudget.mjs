import { formatKb } from './paths.mjs';

/**
 * Prints a gzipped size against its budget, and whether it fits.
 *
 * @param {string} title
 * @param {{ gz: number, raw?: number }} size the gzipped size, and the raw size when one file holds it
 * @param {number} budget the gzipped bytes the bundle may reach (budgets.mjs)
 * @param {boolean} enforce whether an over-budget size is an error or a warning
 * @returns {boolean} whether the size is over the budget
 */
export function reportGzipBudget(title, { gz, raw }, budget, enforce) {
  console.log(`\n=== ${title} ===`);
  if (raw !== undefined) console.log(`Raw:              ${formatKb(raw)}  (${raw} B)`);
  console.log(`Gzipped:          ${formatKb(gz)}  (${gz} B)`);
  console.log(`Budget:           ${formatKb(budget)}  (${budget} B)`);

  const overBudget = gz - budget;
  if (overBudget <= 0) {
    console.log(`[bundle-size] PASS: ${formatKb(-overBudget)} headroom under budget.`);
    return false;
  }
  const msg = `[bundle-size] FAIL: ${formatKb(overBudget)} OVER the budget (gzipped ${gz} > ${budget}).`;
  if (enforce) console.error(msg);
  else console.warn(`[bundle-size] WARN: ${msg} (informational; pass --enforce to fail)`);
  return true;
}
