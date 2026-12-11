import { useEffect, useState } from 'react';
import type { BootSplash, Scene, ViewStatus } from '@textscene/renderer';
import { LOADING_SCREEN_TESTID } from '../TscnPreviewShell/statusTestIds.js';
import styles from './LoadingScreen.module.css';

/** How each stretch mode fits the image to the view (`rendering_server.h:1854-1861`). */
const IMAGE_FIT: Record<BootSplash['stretchMode'], string> = {
  DISABLED: styles.original!,
  KEEP: styles.keep!,
  KEEP_WIDTH: styles.keepWidth!,
  KEEP_HEIGHT: styles.keepHeight!,
  COVER: styles.cover!,
  IGNORE: styles.ignore!,
};

const cssColor = ({ r, g, b, a }: BootSplash['color']) =>
  `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;

/** Covers the view until its scene's first whole frame. `status` is null before the view first reports. */
export function LoadingScreen({ status, scene }: { status: ViewStatus | null; scene: Scene }) {
  if (status && !status.loading) return null;
  // Until the project file loads its splash is unknown, so the screen keeps the viewport's own colour.
  const splash = status?.loading?.splash;
  return (
    <div
      className={styles.loadingScreen}
      style={splash ? { backgroundColor: cssColor(splash.color) } : undefined}
      role="status"
      aria-label="Loading scene"
      data-testid={LOADING_SCREEN_TESTID}
    >
      {splash?.image && <SplashImage splash={splash} path={splash.image} scene={scene} />}
      <span className={styles.progress}>
        {status && progressText(status.pending)}
        <span className={styles.spinner} aria-hidden="true" />
      </span>
    </div>
  );
}

/** The files still loading, or the first frame once none is: it compiles the scene's shaders. */
function progressText({ resources, textures, fonts, modules }: ViewStatus['pending']): string {
  const files = resources + textures + fonts + modules;
  if (files === 0) return 'Drawing the first frame';
  return `Loading ${files} ${files === 1 ? 'file' : 'files'}`;
}

function SplashImage({ splash, path, scene }: { splash: BootSplash; path: string; scene: Scene }) {
  const url = useFileUrl(scene, path);
  if (!url) return null;
  const filter = splash.usesFilter ? '' : ` ${styles.nearest}`;
  return (
    <img
      className={`${styles.image} ${IMAGE_FIT[splash.stretchMode]}${filter}`}
      src={url}
      alt="Boot splash"
    />
  );
}

/** An object URL of the file at `path`, or null while it loads and when the files lack it or fail. */
function useFileUrl(scene: Scene, path: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    let isCurrent = true;
    scene.provider
      .loadResource(path)
      .then((bytes) => {
        if (!isCurrent || !(bytes instanceof ArrayBuffer)) return;
        objectUrl = URL.createObjectURL(new Blob([bytes]));
        setUrl(objectUrl);
      })
      // A splash the files cannot give leaves the colour and the spinner, as a missing one does.
      .catch(() => {});
    return () => {
      isCurrent = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [scene, path]);
  return url;
}
