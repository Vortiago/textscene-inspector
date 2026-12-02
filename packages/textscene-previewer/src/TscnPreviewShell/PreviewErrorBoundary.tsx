/**
 * A render error in `<ViewportArea>`, such as a renderer with no WebGL context that R3F rethrows in render, shows a
 * recoverable message. An error inside `<Canvas>`, a separate reconciler root, reaches `NodeDispatcher`'s per-node
 * `<ErrorBoundary>` instead. `resetKeys`, not a `key` remount, clears the error on a new `SceneGraph`, so a reparse
 * keeps the viewport camera state.
 */
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Scene } from '@textscene/renderer';
import { ErrorBoundary } from '@textscene/utils/ErrorBoundary';
import styles from './TscnPreviewShell.module.css';

interface PreviewErrorBoundaryProps {
  scene: Scene;
  children: ReactNode;
  /** Fired with each caught error, and with null when the viewport renders again. */
  onViewportErrorChange?: (error: Error | null) => void;
}

/** The last value that is not null. A text that fails gives no graph, and a remounted view throws on it. */
function useLastNonNull<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}

export function PreviewErrorBoundary({ scene, children, onViewportErrorChange }: PreviewErrorBoundaryProps) {
  const written = useLastNonNull(useSyncExternalStore(scene.subscribe, scene.written));
  // No retry on a text that fails: the remounted view throws on it. A text that parses resets the boundary.
  const isParsed = useSyncExternalStore(scene.subscribe, () => scene.parse().error === null);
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
          {isParsed && (
            <button type="button" onClick={reset}>
              Try again
            </button>
          )}
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
