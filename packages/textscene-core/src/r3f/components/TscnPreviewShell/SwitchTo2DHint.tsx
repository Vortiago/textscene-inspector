import type { NodeHandle } from '../../../scene/nodeHandle.js';
import type { Scene } from '../../../scene/openScene.js';
import { useViewportMode } from '../ViewportMode/ViewportModeContext.js';
import { holdsClassOutsideViewport, useSceneRead } from '../../sceneRead.js';
import styles from './TscnPreviewShell.module.css';

/** CanvasItem content renders only in the 2D workspace, so the 3D one shows a hint. */
export function SwitchTo2DHint({ scene }: { scene: Scene }) {
  const { setMode } = useViewportMode();
  const has2DContent = useSceneRead(scene, holdsCanvasItem) === true;
  if (!has2DContent) return null;
  return (
    <button
      type="button"
      className={styles.viewportHint}
      onClick={() => setMode('2D')}
      title="This scene contains 2D content — switch to the 2D view"
    >
      Has 2D&nbsp;content — switch to 2D
    </button>
  );
}

// A viewport's Controls show only on a surface (ADR-0033).
const holdsCanvasItem = (root: NodeHandle) => holdsClassOutsideViewport(root, 'CanvasItem');
