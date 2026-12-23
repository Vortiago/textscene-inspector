/** A titled list with its count, or "None." so an empty section reads as checked, not as missing. */
export function section(title, entries) {
  const body = entries.length === 0 ? 'None.' : entries.map((entry) => `- ${entry}`).join('\n');
  return `## ${title} (${entries.length})\n\n${body}\n`;
}
