import { useSyncExternalStore } from 'react';
import { useSceneTreeSubscription } from '../../currentCamera.js';
import type { NodeHandle } from '../../../scene/nodeHandle.js';
import type { Scene } from '../../../scene/openScene.js';
import { useHeardScriptedNodeCount } from './previewViewStatus.js';
import { useSceneRead } from './sceneRead.js';
import styles from './TscnPreviewShell.module.css';

function scriptsNote(scriptedNodeCount: number): string {
  const holders = scriptedNodeCount === 1 ? '1 node holds' : `${scriptedNodeCount} nodes hold`;
  return `Scripts do not run: ${holders} a script.`;
}

/** A Node3D inside a SubViewport draws through that viewport's camera, so the walk stops at a viewport. */
async function holdsNode3D(node: NodeHandle): Promise<boolean> {
  if ((await node.call('is_class', 'Node3D')) === true) return true;
  if ((await node.call('is_class', 'Viewport')) === true) return false;
  const answers = await Promise.all(node.getChildren().map(holdsNode3D));
  return answers.includes(true);
}

/** 3D content in the root window, and no current Camera3D to draw it (`renderer_viewport.cpp:362`). */
function useLacksCamera3D(scene: Scene): boolean {
  const has3DContent = useSceneRead(scene, holdsNode3D) === true;
  const currentCamera3D = useSyncExternalStore(useSceneTreeSubscription(scene), () =>
    scene.currentCamera3D(null)
  );
  return has3DContent && currentCamera3D === null;
}

/** What the In-game view leaves out of the game's first frame. */
export function GameStartNotes({ scene }: { scene: Scene }) {
  const scriptedNodeCount = useHeardScriptedNodeCount();
  const lacksCamera3D = useLacksCamera3D(scene);
  const notes = [
    ...(scriptedNodeCount > 0 ? [scriptsNote(scriptedNodeCount)] : []),
    ...(lacksCamera3D ? ['No Camera3D is current, so the 3D world does not draw.'] : []),
  ];
  if (notes.length === 0) return null;
  return (
    <ul
      className={styles.gameStartNotes}
      role="status"
      aria-label="In-game notes"
      data-testid="game-start-notes"
    >
      {notes.map((note) => (
        <li key={note} data-testid="game-start-note">
          {note}
        </li>
      ))}
    </ul>
  );
}
