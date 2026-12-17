export async function toggleMenu(page) {
  await page.getByTestId('display-menu-button').click();
}

/** Flips one Display toggle by label, with the menu shut before and after. */
export async function flip(page, label) {
  await toggleMenu(page);
  await page.getByTestId(`display-toggle-${label}`).click();
  await toggleMenu(page);
}
