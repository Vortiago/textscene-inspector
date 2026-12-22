/** One export for each way a case reaches one, so one run of `paint.cases.mjs` counts them all. */
export const direct = () => 1;
export const inTableRow = () => 1;
export const inLoopValue = () => 1;
export const fromTable = () => 1;
export const fromSpreadTable = () => 1;
export const throughHelper = () => 1;
export const inBeforeEach = () => 1;
export const asCallback = () => 1;
export const asBody = () => {};
export const throughNamespace = () => 1;
export const throughDynamicImport = () => 1;
export const inFailedCase = () => 1;
export const inConcurrentCases = async () => 1;
export const calledTwice = () => 1;
export const throughCall = () => 1;
export const inSkippedCase = () => 1;
export const neverCalled = () => 1;
export const byAnotherExport = () => 1;
export const callsAnother = () => byAnotherExport();
export class Constructed {}
export class Subclassed {}
export class StaticOnly {
  static #made = 0;
  static make() {
    return ++StaticOnly.#made + this.#made;
  }
}
export class Thrown extends Error {}
export const throwing = () => {
  throw new Thrown();
};
export const wrapped = { type: () => 1 };
export const nestedComponent = { $$typeof: 'memo', type: { $$typeof: 'forward_ref', render: () => 1 } };
export const constant = 3;
export default () => 1;
