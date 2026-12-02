/**
 * Whether `locator` matches within `timeoutMs` (Playwright's default without one), with no throw.
 *
 * @canonical A wait for an element in an E2E scenario that may never come
 */
export function appearsWithin(locator, timeoutMs) {
  return locator.waitFor({ timeout: timeoutMs }).then(
    () => true,
    () => false
  );
}
