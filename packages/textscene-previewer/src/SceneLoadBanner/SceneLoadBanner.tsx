import type { Scene } from '@textscene/renderer';
import { useSceneSnapshot } from '@textscene/utils/sceneRead';
import { failureChainText } from '../MissingResourcesPanel/failureText.js';
import styles from './SceneLoadBanner.module.css';

/** The failure through which the game refuses the scene (resource_format_text.cpp:647-650). */
export function SceneLoadBanner({ scene }: { scene: Scene }) {
  const failure = useSceneSnapshot(scene, (current) => current.sceneFailure(), null);
  if (!failure) return null;
  const { line, chain, cause } = failure;
  return (
    <div className={styles.banner} role="alert" data-testid="scene-load-banner">
      <div className={styles.title}>The game would fail to load this scene</div>
      <code className={styles.line}>{line}</code>
      <div className={styles.chain}>{failureChainText([scene.rootScenePath, ...chain], cause)}</div>
    </div>
  );
}
