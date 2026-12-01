/**
 * A render error in `<ViewportArea>`, such as a renderer with no WebGL context that R3F rethrows in render, shows a
 * recoverable message. An error inside `<Canvas>`, a separate reconciler root, reaches `NodeDispatcher`'s per-node
 * `<ErrorBoundary>` instead. `resetKeys`, not a `key` remount, clears the error on a new `SceneGraph`, so a reparse
 * keeps the viewport camera state.
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import type { Scene } from '../../../scene/openScene.js';
import { ErrorBoundary } from '../ErrorBoundary.js';
import styles from './TscnPreviewShell.module.css';

interface PreviewErrorBoundaryProps {
  scene: Scene;
  children: ReactNode;
  /** Fired with each caught error, and with null when the viewport renders again. */
  onViewportErrorChange?: (error: Error | null) => void;
}

export function PreviewErrorBoundary({ scene, children, onViewportErrorChange }: PreviewErrorBoundaryProps) {
  const written = useSyncExternalStore(scene.subscribe, scene.written);
  return (
    <ErrorBoundary
      resetKeys={[written]}
      onError={(error) => onViewportErrorChange?.(error)}
      onReset={() => onViewportErrorChange?.(null)}
      fallback={(error, reset) => (
        <div className={styles.viewportCrashed} role="alert">
          <p>
            <strong>The viewport crashed while rendering this scene.</strong>
          </p>
          <p className={styles.viewportCrashedDetail}>{error.message}</p>
          <button type="button" onClick={reset}>
            Try again
          </button>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
