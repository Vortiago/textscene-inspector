export function anyCase(text: string): string {
  // A VS Code glob is case-sensitive, and it reads a class inside a brace too (`vscode:glob.ts`).
  return text.replace(/[a-z]/gi, (letter) => `[${letter.toLowerCase()}${letter.toUpperCase()}]`);
}
