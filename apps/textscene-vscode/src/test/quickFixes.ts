import * as vscode from 'vscode';

const ANSWERED = 'The request ran to its end';

/** The quick fixes VS Code answers for a range, as the extension host suites ask for them. */
export async function quickFixesAt(uri: vscode.Uri, range: vscode.Range): Promise<vscode.CodeAction[]> {
  // A provider of '*' answers last, so its action proves that VS Code heard the others.
  const marker = vscode.languages.registerCodeActionsProvider('*', {
    provideCodeActions: () => [new vscode.CodeAction(ANSWERED, vscode.CodeActionKind.QuickFix)],
  });
  try {
    let actions: vscode.CodeAction[] = [];
    // VS Code cancels a request as another provider registers, and answers it without the actions.
    while (!actions.some(({ title }) => title === ANSWERED)) {
      actions = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', uri, range);
    }
    return actions.filter(({ title }) => title !== ANSWERED);
  } finally {
    marker.dispose();
  }
}
