/**
 * VS Code extension for previewing .tscn files with three.js.
 */

import * as vscode from 'vscode';
import { TscnPreviewPanel, type FileChange } from './TscnPreviewPanel';
import { TscnDocumentSymbolProvider } from './TscnDocumentSymbolProvider';
import { TscnDefinitionProvider } from './TscnDefinitionProvider';
import { TscnDocumentLinkProvider } from './TscnDocumentLinkProvider';
import { TscnReferenceProvider } from './TscnReferenceProvider';
import { TscnHoverProvider } from './TscnHoverProvider';
import { COMPLETION_TRIGGER_CHARACTERS } from '@textscene/core/languageFeatures';
import { TscnCompletionItemProvider } from './TscnCompletionItemProvider';
import { TscnCodeActionProvider } from './TscnCodeActionProvider';
import { TscnFoldingRangeProvider } from './TscnFoldingRangeProvider';
import { TscnDocumentHighlightProvider } from './TscnDocumentHighlightProvider';
import { createWorkspaceResRoots, type WorkspaceResRoots } from './resRoots/workspaceResRoots';
import { registerTscnTools } from './tools/registerTscnTools';
import { TscnDiagnostics } from './TscnDiagnostics';
import { initLogger, dispose as disposeLogger } from './logger';
import { copyNodePathAtCursor } from './copyNodePath';
import { isUri } from './uriArgument';
import {
  ANY_PATH_PATTERN,
  PROJECT_FILE_PATTERN,
  RESOURCE_FILES_PATTERN,
  isProjectFile,
  isResourceFile,
} from './watchPatterns';

export function activate(context: vscode.ExtensionContext) {
  initLogger('TextScene Inspector');

  const roots = createWorkspaceResRoots();
  context.subscriptions.push(roots);
  const panels = new Map<string, TscnPreviewPanel>();

  const getOrCreatePanel = (resource: vscode.Uri): TscnPreviewPanel => {
    const key = resource.toString();
    let panel = panels.get(key);

    if (panel) {
      panel.reveal();
      return panel;
    }

    panel = TscnPreviewPanel.create(context.extensionUri, resource, roots);
    panels.set(key, panel);

    panel.onDidDispose(() => {
      panels.delete(key);
    });

    return panel;
  };

  context.subscriptions.push(
    // `resource` is the file a menu hands over: the clicked file for
    // `explorer/context`, the tab's file for `editor/title`. It wins over the
    // focused file, and an explorer click on an unopened scene has no active editor.
    // Only the command palette passes nothing, and then the active editor decides.
    vscode.commands.registerCommand('textscene.openPreviewToSide', (resource?: unknown) => {
      // `isUri`, not truthiness: a keybinding or a task can pass a non-Uri, whose
      // `.fsPath` is `undefined` yet counts as handed a resource, previewing nothing.
      const clicked = isUri(resource) ? resource : undefined;
      const activeEditor = vscode.window.activeTextEditor;
      const target = clicked?.fsPath?.endsWith('.tscn')
        ? clicked
        : !clicked && activeEditor?.document.fileName.endsWith('.tscn')
          ? activeEditor.document.uri
          : undefined;

      if (target) {
        getOrCreatePanel(target);
      } else {
        vscode.window.showInformationMessage('Open a .tscn file to preview it.');
      }
    })
  );

  context.subscriptions.push(vscode.commands.registerCommand('textscene.copyNodePath', copyNodePathAtCursor));

  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider({ language: 'tscn' }, new TscnDocumentSymbolProvider(), {
      label: 'TSCN Scene Hierarchy',
    })
  );

  context.subscriptions.push(
    vscode.languages.registerDefinitionProvider({ language: 'tscn' }, new TscnDefinitionProvider(roots))
  );

  // Turn `res://` references into clickable links that open the target file.
  context.subscriptions.push(
    vscode.languages.registerDocumentLinkProvider({ language: 'tscn' }, new TscnDocumentLinkProvider(roots))
  );

  context.subscriptions.push(...registerLanguageFeatureProviders(roots));

  // External changes to every file a scene can load, and to the project file. Each watcher
  // serves the previews and the linter diagnostics in the Problems panel.
  const resourceWatcher = vscode.workspace.createFileSystemWatcher(RESOURCE_FILES_PATTERN);
  const projectFileWatcher = vscode.workspace.createFileSystemWatcher(PROJECT_FILE_PATTERN);
  // A project names its override file as it likes, so no pattern finds one. The shared roots hear the rest.
  const anyFileWatcher = vscode.workspace.createFileSystemWatcher(ANY_PATH_PATTERN, true, false, true);
  const diagnostics = new TscnDiagnostics(roots, resourceWatcher, projectFileWatcher);

  registerTscnTools(context, {
    openPreview: (uri) => void getOrCreatePanel(uri),
    capturePreview: (uri, signal) => getOrCreatePanel(uri).capture(signal),
    lintComplete: (uri, text) => diagnostics.lintComplete(uri, text),
    rootFor: (uri) => roots.rootOf(uri),
  });

  context.subscriptions.push(resourceWatcher, projectFileWatcher, anyFileWatcher, diagnostics);

  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (document.fileName.endsWith('.tscn')) {
        const panel = panels.get(document.uri.toString());
        if (panel) {
          panel.update(document.uri);
        }
      }
    })
  );

  // The panel whose own main scene changed re-reads it, which catches an external
  // edit (git pull, branch switch) that fires no save event. The content-diff guard
  // in update() drops the in-editor save that onDidSaveTextDocument already
  // handled. Every other panel re-fetches the file as a dependency or sub-scene.
  const handleResourceChange = async (uri: vscode.Uri, change: FileChange = 'changed'): Promise<void> => {
    const changedKey = uri.toString();
    await Promise.all(
      [...panels].map(([panelKey, panel]) => {
        if (panelKey === changedKey) {
          // A deleted main scene cannot be re-read, and update() then raises a false
          // "Failed to load" toast on a branch switch or rename. The panel keeps its
          // last render. Other panels flip the file to its missing placeholder.
          if (change !== 'deleted') {
            panel.update(uri);
          }
          return Promise.resolve();
        }
        return panel.handleDependencyChange(uri, change);
      })
    );
  };

  // `changed` for a created or deleted file too: only a file the preview asked for concerns it.
  const handleOverrideFile = (uri: vscode.Uri) => {
    if (!isResourceFile(uri) && !isProjectFile(uri)) void handleResourceChange(uri, 'changed');
  };

  context.subscriptions.push(
    resourceWatcher.onDidChange(handleResourceChange),
    resourceWatcher.onDidCreate((uri) => handleResourceChange(uri, 'created')),
    resourceWatcher.onDidDelete((uri) => handleResourceChange(uri, 'deleted')),
    projectFileWatcher.onDidChange(handleResourceChange),
    anyFileWatcher.onDidChange(handleOverrideFile),
    roots.onDidInvalidate(({ uri }) => {
      if (isProjectFile(uri)) void handleResourceChange(uri, 'created-or-deleted');
      handleOverrideFile(uri);
    })
  );
}

/**
 * The providers over `@textscene/core/languageFeatures`, the engine the standalone
 * `tscn-lsp` server uses too, so both hosts give the same answers.
 */
function registerLanguageFeatureProviders(roots: WorkspaceResRoots): vscode.Disposable[] {
  return [
    vscode.languages.registerHoverProvider({ language: 'tscn' }, new TscnHoverProvider()),
    vscode.languages.registerReferenceProvider({ language: 'tscn' }, new TscnReferenceProvider(roots)),
    vscode.languages.registerCompletionItemProvider(
      { language: 'tscn' },
      new TscnCompletionItemProvider(roots),
      ...COMPLETION_TRIGGER_CHARACTERS
    ),
    vscode.languages.registerCodeActionsProvider({ language: 'tscn' }, new TscnCodeActionProvider(), {
      providedCodeActionKinds: TscnCodeActionProvider.prototype.providedCodeActionKinds,
    }),
    vscode.languages.registerFoldingRangeProvider({ language: 'tscn' }, new TscnFoldingRangeProvider()),
    vscode.languages.registerDocumentHighlightProvider(
      { language: 'tscn' },
      new TscnDocumentHighlightProvider()
    ),
  ];
}

export function deactivate() {
  disposeLogger();
}
