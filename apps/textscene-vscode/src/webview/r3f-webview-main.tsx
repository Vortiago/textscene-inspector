/**
 * The R3F webview app `webview.ts` mounts. It renders the host's `loadTscn` text
 * and posts `jumpToNode` when the user double-clicks a scene-tree node. Each panel
 * has its own webview and `<TscnPreviewShell>`, so panels share no state.
 */
import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PENDING_CAPTURE, TscnPreviewShell, type PreviewCaptureState } from '@textscene/previewer';
import { setLogAdapter, type LogAdapter } from '@textscene/utils/logger';
import { openScene, type Scene } from '@textscene/renderer';
import { readViewDevices, sampleSceneJobs } from '@textscene/core/viewRecording';
import { isHostToWebviewMessage, type WebviewToHostMessage } from '../protocol';
import { looseDeclaredPath } from '@textscene/core/resources/resPath';
import { WebviewResourceProvider } from './WebviewResourceProvider';
import { readInitialConfig, resolveInitialViewportMode } from './initialConfig';
import { renderWorkerScript, type RenderWorkerScript } from './renderWorker';

// Read once at module load: `webviewHtml.ts` embeds `window.__TEXTSCENE_CONFIG__`
// in a script tag before this module's entry, so the global is set by now.
// `undefined` ("auto", or no host config) keeps Godot-parity auto-select.
const INITIAL_VIEWPORT_MODE = resolveInitialViewportMode(readInitialConfig());

declare const acquireVsCodeApi: () => {
  postMessage: (message: unknown) => void;
  getState: () => unknown;
  setState: (state: unknown) => void;
};

interface VsCodeApi {
  postMessage: (message: unknown) => void;
  getState: () => unknown;
  setState: (state: unknown) => void;
}

class WebviewLogAdapter implements LogAdapter {
  constructor(private readonly vscode: VsCodeApi) {}
  trace(message: string, ...args: unknown[]): void {
    this.vscode.postMessage({ type: 'log', level: 'trace', message, args } satisfies WebviewToHostMessage);
  }
  debug(message: string, ...args: unknown[]): void {
    this.vscode.postMessage({ type: 'log', level: 'debug', message, args } satisfies WebviewToHostMessage);
  }
  info(message: string, ...args: unknown[]): void {
    this.vscode.postMessage({ type: 'log', level: 'info', message, args } satisfies WebviewToHostMessage);
  }
  warn(message: string, ...args: unknown[]): void {
    this.vscode.postMessage({ type: 'log', level: 'warn', message, args } satisfies WebviewToHostMessage);
  }
  error(message: string, ...args: unknown[]): void {
    this.vscode.postMessage({ type: 'log', level: 'error', message, args } satisfies WebviewToHostMessage);
  }
}

interface WebviewAppProps {
  readonly vscode: VsCodeApi;
  /** The scene the webview opens with, under the default path, until the host names the document's path. */
  readonly firstScene: Scene;
  readonly renderWorker: RenderWorkerScript['start'];
}

function R3FWebviewApp({ vscode, firstScene, renderWorker }: WebviewAppProps) {
  const [{ scene, sceneFile }, setDocument] = useState<{ scene: Scene; sceneFile?: string }>({
    scene: firstScene,
  });
  const [looseFiles] = useState(() => {
    const { provider } = firstScene;
    return {
      resolveDeclaredPath: looseDeclaredPath,
      loadResource: provider.loadResource.bind(provider),
      watch: provider.watch?.bind(provider),
      listDirectory: provider.listDirectory?.bind(provider),
    };
  });
  /** Written only by the `loadTscn` handler, which disposes the scene it replaces. */
  const sceneRef = useRef(firstScene);
  const documentPath = useRef<string | null>(null);
  /** Written only by the `loadTscn` handler, with the scene it opens. */
  const [project, setProject] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  /** Written by the host's `previewVisibility`. Undefined until it posts one, and the shell then shows the preview. */
  const [isVisible, setIsVisible] = useState<boolean>();
  /** The scene text last handed to the shell. Written only by the `loadTscn` handler. */
  const contentRef = useRef<string | null>(null);

  // Child effects run before this component's, so the shell reports its first state
  // before the listener exists. The ref holds the latest, and the host hears it only
  // after `webviewReady`, which resets the host's copy.
  const captureStateRef = useRef<PreviewCaptureState>(PENDING_CAPTURE);
  const isListeningRef = useRef(false);
  /** Capture requests that arrived while pending. Answered and cleared by the next settled state. */
  const heldRequestsRef = useRef<string[]>([]);
  const handleCaptureStateChange = useCallback(
    (state: PreviewCaptureState) => {
      captureStateRef.current = state;
      if (isListeningRef.current) vscode.postMessage(captureStateMessage(state));
      if (state.status === 'pending') return;
      for (const requestId of heldRequestsRef.current.splice(0)) {
        answerCapture(vscode, requestId, state);
      }
    },
    [vscode]
  );

  useLayoutEffect(() => scene.setSource(content), [scene, content]);

  useEffect(() => {
    // A webview console can profile its own scene without exposing the file provider.
    const target = window as Window & {
      textscene?: {
        scene: Pick<Scene, 'jobs' | 'recordJobs' | 'revision'>;
        devices: typeof readViewDevices;
        sampleJobs: (events?: boolean) => ReturnType<typeof sampleSceneJobs>;
      };
    };
    target.textscene = {
      devices: readViewDevices,
      sampleJobs: (events) => sampleSceneJobs(scene, events),
      scene: { jobs: scene.jobs, recordJobs: scene.recordJobs, revision: scene.revision },
    };
    return () => {
      delete target.textscene;
    };
  }, [scene]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const message: unknown = event.data;
      if (!isHostToWebviewMessage(message)) return;
      if (message.type === 'loadTscn') {
        const scenePath = message.scenePath;
        const provider = scenePath && message.hasProjectFile === false ? looseFiles : firstScene.provider;
        const isNewScene = scenePath !== documentPath.current || provider !== sceneRef.current.provider;
        setProject(message.project ?? null);
        if (isNewScene) {
          documentPath.current = scenePath;
          sceneRef.current.dispose();
          sceneRef.current = openScene({
            source: null,
            provider,
            rootScenePath: scenePath ?? undefined,
          });
          setDocument({ scene: sceneRef.current, sceneFile: scenePath ?? undefined });
        }
        // A capture before the shell reports on a new scene or text would show the scene before.
        if (isNewScene || message.content !== contentRef.current) {
          contentRef.current = message.content;
          handleCaptureStateChange(PENDING_CAPTURE);
        }
        setContent(message.content);
      } else if (message.type === 'capturePreview') {
        if (captureStateRef.current.status === 'pending') heldRequestsRef.current.push(message.requestId);
        else answerCapture(vscode, message.requestId, captureStateRef.current);
      } else if (message.type === 'previewVisibility') {
        setIsVisible(message.isVisible);
      } else if (message.type === 'capturePing') {
        vscode.postMessage({ type: 'capturePong', pingId: message.pingId } satisfies WebviewToHostMessage);
      }
    }

    window.addEventListener('message', onMessage);

    // The host replays the scene text on every ready, including a remount with no source.
    vscode.postMessage({ type: 'webviewReady' } satisfies WebviewToHostMessage);
    isListeningRef.current = true;
    vscode.postMessage(captureStateMessage(captureStateRef.current));

    return () => {
      isListeningRef.current = false;
      window.removeEventListener('message', onMessage);
    };
  }, [vscode, firstScene, looseFiles, handleCaptureStateChange]);

  const [panelId] = useState(() => `vscode-${Math.random().toString(36).slice(2, 10)}`);

  const handleNodeReveal = (path: string, nodeName: string) => {
    vscode.postMessage({ type: 'jumpToNode', nodeName, path } satisfies WebviewToHostMessage);
  };

  const handleCopyNodePath = (nodePath: string) => {
    vscode.postMessage({ type: 'copyNodePath', nodePath } satisfies WebviewToHostMessage);
  };

  return (
    <TscnPreviewShell
      panelId={panelId}
      scene={scene}
      sceneFile={sceneFile}
      project={project ?? undefined}
      onNodeReveal={handleNodeReveal}
      onCopyNodePath={handleCopyNodePath}
      initialViewportMode={INITIAL_VIEWPORT_MODE}
      onCaptureStateChange={handleCaptureStateChange}
      isVisible={isVisible}
      renderWorker={renderWorker}
    />
  );
}

function captureStateMessage(state: PreviewCaptureState): WebviewToHostMessage {
  if (state.status === 'ready') return { type: 'previewCaptureReady' };
  if (state.status === 'unavailable') return { type: 'previewCaptureUnavailable', reason: state.reason };
  return { type: 'previewCapturePending' };
}

/**
 * The host posts a request only in the `ready` state, so a request in another state
 * crossed a change on the wire. The webview then names the state it is in.
 */
function answerCapture(vscode: VsCodeApi, requestId: string, state: PreviewCaptureState): void {
  if (state.status === 'ready') {
    void capturedMessage(requestId, state.capture).then((message) => vscode.postMessage(message));
    return;
  }
  const error =
    state.status === 'unavailable' ? state.reason : 'The preview canvas closed before the capture.';
  vscode.postMessage({ type: 'previewCaptureError', requestId, error } satisfies WebviewToHostMessage);
}

async function capturedMessage(
  requestId: string,
  capture: () => Promise<Blob>
): Promise<WebviewToHostMessage> {
  try {
    return { type: 'previewCaptured', requestId, dataUrl: await dataUrlOf(await capture()) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { type: 'previewCaptureError', requestId, error: `The capture failed: ${reason}` };
  }
}

function dataUrlOf(image: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('expected the image to read, got no reason'));
    reader.readAsDataURL(image);
  });
}

/** Asks for the host's script before React mounts, since a worker the first commit starts waits for it. */
function requestRenderWorkerScript(vscode: VsCodeApi): RenderWorkerScript {
  const script = renderWorkerScript();
  window.addEventListener('message', (event: MessageEvent) => {
    const message: unknown = event.data;
    if (isHostToWebviewMessage(message) && message.type === 'renderWorkerScript')
      script.supply(message.script);
  });
  vscode.postMessage({ type: 'renderWorkerScriptRequest' } satisfies WebviewToHostMessage);
  return script;
}

export function mountR3FWebview(): void {
  const root = document.getElementById('r3f-root');
  if (!root) {
    throw new Error('R3F webview HTML is missing #r3f-root container');
  }
  const vscode: VsCodeApi = acquireVsCodeApi();
  setLogAdapter(new WebviewLogAdapter(vscode));
  const { start: renderWorker } = requestRenderWorkerScript(vscode);

  // Make the host fill the viewport so the canvas + sidebar layout
  // works inside the webview's full-bleed body.
  root.style.width = '100vw';
  root.style.height = '100vh';
  root.style.display = 'block';

  // Not in a render, which StrictMode runs twice. Nothing disposes the last scene: it lives with the webview.
  const firstScene = openScene({ source: null, provider: new WebviewResourceProvider(vscode) });
  createRoot(root).render(
    <StrictMode>
      <R3FWebviewApp vscode={vscode} firstScene={firstScene} renderWorker={renderWorker} />
    </StrictMode>
  );
}
