import type { ReactNode } from 'react';
import type { Scene } from '../scene/openScene.js';
import { PerformanceOverlay } from './frameProfile/PerformanceOverlay.js';
import { SceneJobsHierarchy } from './frameProfile/SceneJobsHierarchy.js';
import styles from './TscnCanvas.module.css';

interface StageRootProps {
  className?: string;
  /** The page's scene where a worker draws the view, so the overlay's job panel records its jobs. */
  scene?: Scene;
  children: ReactNode;
}

/** The element a stage of the view fills, with the view's own class, then the host's. */
export function StageRoot({ className, scene, children }: StageRootProps) {
  return (
    <div className={className ? `${styles.root} ${className}` : styles.root}>
      {children}
      {scene ? (
        <SceneJobsHierarchy scene={scene}>
          <PerformanceOverlay />
        </SceneJobsHierarchy>
      ) : (
        <PerformanceOverlay />
      )}
    </div>
  );
}
