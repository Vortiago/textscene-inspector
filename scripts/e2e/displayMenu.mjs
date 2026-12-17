/** Opens or closes the toolbar's Display menu. */
export async function toggleDisplayMenu(page) {
  await page.getByTestId('display-menu-button').click();
}

/** Clicks the Display toggle named `label`, with the menu opened for it and closed after. */
export async function flipDisplayToggle(page, label) {
  await toggleDisplayMenu(page);
  await page.getByTestId(`display-toggle-${label}`).click();
  await toggleDisplayMenu(page);
}
