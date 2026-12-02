/** Whether `locator` matches within `timeoutMs`: a wait that answers instead of throwing. */
export function appearsWithin(locator, timeoutMs) {
  return locator.waitFor({ timeout: timeoutMs }).then(
    () => true,
    () => false
  );
}
