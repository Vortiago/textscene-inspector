import { describe, expect, it } from 'vitest';
import { createMockUri, createMockUriForScheme } from './vscodeMocks.testkit';
import { webviewScriptUri } from './panelHtml';

describe('webviewScriptUri', () => {
  it('points at the bundle the extension ships in dist/webview', () => {
    expect(webviewScriptUri(createMockUri('/ext')).path).toBe('/ext/dist/webview/webview.js');
  });

  it('keeps the scheme of the extension uri', () => {
    const remote = createMockUriForScheme('/ext', 'vscode-remote', 'host');

    expect(webviewScriptUri(remote).scheme).toBe('vscode-remote');
  });

  it('joins onto an extension folder that ends in a slash', () => {
    expect(webviewScriptUri(createMockUri('/ext/')).path).toBe('/ext/dist/webview/webview.js');
  });
});
