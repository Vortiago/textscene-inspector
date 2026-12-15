/**
 * Manages the lifecycle of the TSCN preview webview panel. The rest lives beside it:
 * `webviewDispatch` (routing an inbound message), `jumpToNodeDefinition` (editor
 * navigation), `hostLogRelay` (the output channel) and `panelHtml` (the document).
 */

import * as vscode from 'vscode';
import { error as logError, warn } from '@textscene/utils/logger';
import type { HostToWebviewMessage, LoadTscnMessage } from './protocol';
import { VSCodeResourceProvider } from './providers/VSCodeResourceProvider';
import { buildPanelHtml, webviewScriptUri } from './panelHtml';
import { dispatchWebviewMessage, type WebviewMessageHandlers } from './webviewDispatch';
import { jumpToNodeDefinition } from './jumpToNodeDefinition';
import { relayWebviewLog } from './hostLogRelay';
import { writeClipboard } from './writeClipboard';
import { encodeResourceResponse } from './wireCodec';
import { PreviewCaptureQueue, type PreviewCapture } from './previewCaptureQueue';
import type { WorkspaceResRoots } from './resRoots/workspaceResRoots';
import { isProjectFile } from './watchPatterns';

export { dispatchWebviewMessage } from './webviewDispatch';
export type { WebviewMessageHandlers } from './webviewDispatch';

/** What a watcher saw happen to a file. */
export type FileChange = 'changed' | 'created' | 'deleted' | 'created-or-deleted';

// One short window from the first event, even if the writer never stops saving.
const WATCHER_BATCH_MS = 8;

export class TscnPreviewPanel {
  public static readonly viewType = 'tscnPreview';

  private readonly _panel: vscode.WebviewPanel;
  private readonly _extensionUri: vscode.Uri;
  private _disposables: vscode.Disposable[] = [];
  private _currentResource: vscode.Uri;
  /** Last text read off disk, with its `res://` path: both the re-read diff and the ready replay read it. */
  private _previousLoad: LoadTscnMessage | undefined;
  /** A scope change reuses the latest text read, including one still in flight. */
  private _documentText: PromiseLike<string> | undefined;
  /**
   * Written only by `_loadTscnContent`, which takes the next number per read. A save
   * starts two reads (the save event and the watcher), so a read that finishes
   * after a later one must not apply its older text.
   */
  private _latestLoad = 0;
  private _onDidDispose: vscode.EventEmitter<void> = new vscode.EventEmitter<void>();
  public readonly onDidDispose: vscode.Event<void> = this._onDidDispose.event;

  /** Posts wait on this flag: one before the webview's listener is dropped. `webviewReady` sets it. */
  private _webviewReady = false;
  /** Written by `_postRenderWorkerScript`, cleared by `_loadDocument`. */
  private _hasPostedWorkerScript = false;
  /**
   * The visibility last posted to the current document, so a view-state change that leaves it as
   * it was posts nothing. Written by `_postVisibility`, cleared by `webviewReady`.
   */
  private _postedVisibility: boolean | null = null;
  /** Set by `dispose()`. `_webviewReady` stays true after it, so it is not this. */
  private _disposed = false;
  /** Set by a `webviewLoadFailed`, which loads the document once more. Cleared by `webviewReady`. */
  private _hasReloadedDocument = false;

  // The provider records served paths so edits can refresh the resources the webview is using.
  private _resourceProvider: VSCodeResourceProvider | null = null;
  private readonly _changedPaths = new Set<string>();
  private _changeBatch: Promise<void> | undefined;

  private readonly _captures = new PreviewCaptureQueue({
    postRequest: (requestId) => this._postMessageToWebview({ type: 'capturePreview', requestId }),
    postPing: (pingId) => this._postMessageToWebview({ type: 'capturePing', pingId }),
  });

  public static create(
    extensionUri: vscode.Uri,
    resource: vscode.Uri,
    roots: WorkspaceResRoots
  ): TscnPreviewPanel {
    const column = vscode.window.activeTextEditor
      ? vscode.window.activeTextEditor.viewColumn! + 1
      : vscode.ViewColumn.Two;

    const filename = resource.fsPath.split(/[\\/]/).pop();
    const panel = vscode.window.createWebviewPanel(
      TscnPreviewPanel.viewType,
      `Preview: ${filename}`,
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist')],
      }
    );

    return new TscnPreviewPanel(panel, extensionUri, resource, roots);
  }

  public reveal(column?: vscode.ViewColumn): void {
    this._panel.reveal(column);
  }

  public constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    resource: vscode.Uri,
    private readonly _roots: WorkspaceResRoots
  ) {
    this._panel = panel;
    this._extensionUri = extensionUri;
    this._currentResource = resource;

    this._loadDocument();

    this._loadTscnContent(resource);

    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
    this._panel.onDidChangeViewState(() => this._postVisibility(), null, this._disposables);

    const handlers: WebviewMessageHandlers = {
      webviewReady: (_msg) => {
        this._changedPaths.clear();
        this._webviewReady = true;
        this._hasReloadedDocument = false;
        this._postRenderWorkerScript();
        this._captures.webviewLoaded();
        // A remounted tree has rendered nothing yet, so it hears the visibility again.
        this._postedVisibility = null;
        this._postVisibility();
        // A remount posts ready with an empty tree, and the diff swallows a re-read: replay always.
        if (this._previousLoad !== undefined) {
          this._postMessageToWebview(this._previousLoad);
        }
      },
      webviewLoadFailed: (msg) => {
        this._handleFailedLoad(msg.error);
      },
      jumpToNode: (msg) => {
        void jumpToNodeDefinition(this._currentResource, msg.nodeName, msg.path, this._panel.viewColumn);
      },
      copyNodePath: (msg) => {
        void writeClipboard(msg.nodePath);
      },
      loadResource: (msg) => {
        void this._handleLoadResource(msg.path, msg.resourceType, msg.requestId, msg.maxBytes);
      },
      listDirectory: (msg) => {
        void this._handleListDirectory(msg.folder, msg.requestId);
      },
      log: (msg) => {
        relayWebviewLog(msg.level, msg.message, msg.args);
      },
      previewCaptured: (msg) => {
        this._captures.answer(msg.requestId, { dataUrl: msg.dataUrl });
      },
      previewCaptureError: (msg) => {
        this._captures.answer(msg.requestId, { error: msg.error });
      },
      previewCaptureReady: () => {
        this._captures.setState({ kind: 'ready' });
      },
      previewCapturePending: () => {
        this._captures.setState({ kind: 'pending' });
      },
      previewCaptureUnavailable: (msg) => {
        this._captures.setState({ kind: 'unavailable', reason: msg.reason });
      },
      capturePong: (msg) => {
        this._captures.pong(msg.pingId);
      },
    };

    this._panel.webview.onDidReceiveMessage(
      (message: unknown) => {
        dispatchWebviewMessage(message, handlers);
      },
      null,
      this._disposables
    );
  }

  public dispose() {
    if (this._disposed) return;
    // Set first: `_onDidDispose` listeners and a load in flight reach
    // `_postMessageToWebview`, and `WebviewPanel.webview` throws `Webview is
    // disposed`. `_handleLoadResource`'s catch re-posts and throws out of its
    // `void`ed call as an unhandled rejection.
    this._disposed = true;
    this._changedPaths.clear();
    this._captures.close();
    this._onDidDispose.fire();

    this._panel.dispose();

    while (this._disposables.length) {
      const disposable = this._disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }

    this._onDidDispose.dispose();
  }

  public get resource(): vscode.Uri {
    return this._currentResource;
  }

  public update(resource: vscode.Uri) {
    // Only a new document invalidates the cached provider. A same-document refresh
    // keeps it: the webview's cache re-requests no unchanged path, so clearing the
    // served-resources map drops live entries and reopens the relevance gate.
    if (resource.toString() !== this._currentResource.toString()) {
      this._changedPaths.clear();
      this._resourceProvider = null;
    }
    this._currentResource = resource;
    this._panel.title = `Preview: ${resource.fsPath.split(/[\\/]/).pop()}`;
    this._loadTscnContent(resource);
  }

  /**
   * Captures the viewport, or says why it could not. A request waits for the webview to
   * report its capture state, so one made while the canvas mounts gets the image. An abort
   * of `signal` ends the request.
   */
  public capture(signal?: AbortSignal): Promise<PreviewCapture> {
    return this._captures.request(signal);
  }

  /** Lazily creates this panel's `VSCodeResourceProvider`, then reuses it. */
  private _getResourceProvider(): VSCodeResourceProvider | null {
    if (this._resourceProvider) {
      return this._resourceProvider;
    }
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(this._currentResource);
    if (!workspaceFolder) {
      return null;
    }
    this._resourceProvider = new VSCodeResourceProvider(
      this._roots,
      workspaceFolder.uri,
      this._currentResource
    );
    return this._resourceProvider;
  }

  /**
   * Tells the webview to re-fetch a watched dependency that changed on disk, since
   * the unchanged scene text makes `_loadTscnContent` no-op. A path missing from
   * the served-resources map was never requested, so an edit has nothing to invalidate;
   * a created or deleted file still changes the listing of the folders above it.
   * A `project.godot` that moves the `res://` root re-fetches every served path.
   */
  public async handleDependencyChange(fileUri: vscode.Uri, change: FileChange = 'changed'): Promise<void> {
    // A webview that is not ready yet loads everything fresh on mount.
    if (!this._webviewReady) {
      return;
    }
    const provider = this._getResourceProvider();
    if (!provider) {
      return;
    }
    const project = isProjectFile(fileUri);
    if (project) {
      const moved = await provider.hasResRootMoved();
      if (moved) this._reloadUnderMovedRoot(provider);
      await this._loadTscnContent(this._currentResource, this._documentText);
      if (moved) return;
    }
    // A file that appeared or went away edits a folder listing, even one never read as a resource. An edit cannot.
    const resPath =
      provider.getServedResPath(fileUri) ?? (change === 'changed' ? null : await provider.resPathOf(fileUri));
    if (!resPath) return;
    if (change !== 'changed' || project) {
      this.invalidateResource(resPath);
      return;
    }
    this._changedPaths.add(resPath);
    this._changeBatch ??= this._flushChanges();
    return this._changeBatch;
  }

  // Group duplicate watcher events only until we ask the preview to read the latest bytes.
  private async _flushChanges(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, WATCHER_BATCH_MS));
    this._changeBatch = undefined;
    for (const path of this._changedPaths) this.invalidateResource(path);
  }

  /**
   * Drops a provider whose `res://` root moved, and asks the webview to re-fetch every
   * path it served: each `res://` path now names a file under the new root.
   */
  private _reloadUnderMovedRoot(provider: VSCodeResourceProvider): void {
    // `update()` can replace the provider during the walk, and its successor
    // resolves against the current root already.
    if (this._resourceProvider !== provider) {
      return;
    }
    this._resourceProvider = null;
    this._changedPaths.clear();
    for (const resPath of provider.getServedResPaths()) {
      this.invalidateResource(resPath);
    }
  }

  /**
   * Asks the webview to drop its cache for a resource and re-fetch it. A no-op
   * before the handshake, since the webview then loads everything fresh on mount.
   */
  public invalidateResource(resPath: string): void {
    this._changedPaths.delete(resPath);
    if (!this._webviewReady) {
      return;
    }
    this._postMessageToWebview({ type: 'resourceChanged', path: resPath });
  }

  /**
   * Tells a ready webview whether the tab shows. `visible`, not `active`: a panel in an unfocused
   * window still shows. A webview that is not ready hears it on `webviewReady`.
   */
  private _postVisibility(): void {
    // Ready first: a disposed `WebviewPanel` throws on `visible`.
    if (!this._webviewReady || this._disposed) return;
    const isVisible = this._panel.visible;
    if (this._postedVisibility === isVisible) return;
    this._postedVisibility = isVisible;
    this._postMessageToWebview({ type: 'previewVisibility', isVisible });
  }

  /** Sets a new document, which VS Code loads in place of the current one. */
  private _loadDocument(): void {
    this._hasPostedWorkerScript = false;
    this._panel.webview.html = buildPanelHtml(this._panel.webview, this._extensionUri);
  }

  /**
   * VS Code's webview resource loader can end a script's transfer early, and the page
   * then never runs. A new document fetches the script again. A second failure
   * before a `webviewReady` ends every capture with the error, so no reload loops.
   */
  private _handleFailedLoad(error: string): void {
    const reason = `The preview script failed to load: ${error}`;
    if (!this._hasReloadedDocument) {
      this._hasReloadedDocument = true;
      warn(`${reason}. The preview loads again.`);
      this._reloadDocument();
      return;
    }
    logError(reason);
    this._captures.setState({ kind: 'unavailable', reason });
  }

  /** The current document has no listener, so posts and captures wait for the next `webviewReady`. */
  private _reloadDocument(): void {
    this._webviewReady = false;
    this._captures.webviewLoading();
    this._loadDocument();
  }

  private async _loadTscnContent(resource: vscode.Uri, text?: PromiseLike<string>) {
    const load = ++this._latestLoad;
    try {
      this._documentText =
        text ?? vscode.workspace.fs.readFile(resource).then((bytes) => new TextDecoder().decode(bytes));
      const textContent = await this._documentText;
      if (load !== this._latestLoad) {
        return;
      }
      const { scenePath, hasProjectFile, project } =
        (await this._getResourceProvider()?.documentAddress()) ?? {
          scenePath: null,
          hasProjectFile: false,
          project: null,
        };
      if (load !== this._latestLoad) {
        return;
      }
      if (
        this._previousLoad?.content === textContent &&
        this._previousLoad.scenePath === scenePath &&
        this._previousLoad.hasProjectFile === hasProjectFile &&
        this._previousLoad.project === project
      ) {
        return;
      }

      // The host sends the full text: the webview re-parses and React reconciles.
      this._previousLoad = { type: 'loadTscn', content: textContent, scenePath, hasProjectFile, project };

      // A tree without its `message` listener yet gets this text from the
      // `webviewReady` replay.
      if (this._webviewReady) {
        this._postMessageToWebview(this._previousLoad);
      }
    } catch (error) {
      // A later read decides what the preview shows, so its result is the one to report.
      if (load !== this._latestLoad) {
        return;
      }
      this._documentText = undefined;
      vscode.window.showErrorMessage(
        `Failed to load TSCN file: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  private async _handleLoadResource(
    resourcePath: string,
    resourceType: string | undefined,
    requestId: string,
    maxBytes: number | undefined
  ): Promise<void> {
    try {
      const provider = this._getResourceProvider();
      if (!provider) {
        throw new Error('No workspace folder found');
      }

      const content = await provider.loadResource(resourcePath, resourceType, maxBytes);
      if (content === null) {
        this._postMessageToWebview({
          type: 'resourceLoadError',
          requestId,
          error: `File not found: ${resourcePath}`,
          notFound: true,
        });
        return;
      }
      const payload = encodeResourceResponse(content);

      this._postMessageToWebview({
        type: 'resourceLoaded',
        requestId,
        ...payload,
      });
    } catch (error) {
      this._postMessageToWebview({
        type: 'resourceLoadError',
        requestId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  private async _handleListDirectory(folder: string, requestId: string): Promise<void> {
    try {
      const provider = this._getResourceProvider();
      if (!provider) {
        throw new Error('No workspace folder found');
      }
      const entries = await provider.listDirectory(folder);
      this._postMessageToWebview({ type: 'directoryListed', requestId, entries });
    } catch (error) {
      this._postMessageToWebview({
        type: 'resourceLoadError',
        requestId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /** Once per document: a remounted tree keeps the script its page already holds. */
  private _postRenderWorkerScript(): void {
    if (this._hasPostedWorkerScript) return;
    this._hasPostedWorkerScript = true;
    void vscode.workspace.fs.readFile(webviewScriptUri(this._extensionUri)).then(
      // A plain view, not the Node Buffer readFile gives: VS Code's JSON serialiser calls a Buffer's toJSON.
      (script) =>
        this._postMessageToWebview({
          type: 'renderWorkerScript',
          script: new Uint8Array(script.buffer, script.byteOffset, script.byteLength),
        }),
      (error: unknown) => {
        warn(`The render worker cannot start, the preview draws on the page: ${String(error)}`);
        this._postMessageToWebview({ type: 'renderWorkerScript', script: null });
      }
    );
  }

  private _postMessageToWebview(message: HostToWebviewMessage): void {
    if (this._disposed) return;
    this._panel.webview.postMessage(message);
  }
}
