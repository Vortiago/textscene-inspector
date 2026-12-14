import { useEffect, useState } from 'react';
import type { BootSplash, Scene, ViewStatus } from '@textscene/renderer';
import { LOADING_SCREEN_TESTID } from '../TscnPreviewShell/statusTestIds.js';
import { LoadingIndicator } from './LoadingIndicator.js';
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

function splashStyle({ r, g, b, a }: BootSplash['color']) {
  const backgroundColor = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
  // WCAG relative luminance: above 0.179 black text has better contrast than white.
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const light = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) > 0.179;
  return { backgroundColor, color: light ? 'black' : 'white' };
}

/** Covers the view until its scene's first whole frame. `status` is null before the view first reports. */
export function LoadingScreen({
  status,
  scene,
  file,
}: {
  status: ViewStatus | null;
  scene: Scene;
  file?: string;
}) {
  if (status && !status.loading) return null;
  // Until the project file loads its splash is unknown, so the screen keeps the viewport's own colour.
  const splash = status?.loading?.splash;
  return (
    <div
      className={styles.loadingScreen}
      style={splash ? splashStyle(splash.color) : undefined}
      data-translucent={splash && splash.color.a < 1 ? true : undefined}
      data-testid={LOADING_SCREEN_TESTID}
    >
      {splash?.image && <SplashImage splash={splash} path={splash.image} scene={scene} />}
      <LoadingIndicator file={file} stage={status ? progressText(status.pending) : 'Preparing preview'} />
    </div>
  );
}

/** The files still loading, or the first frame once none is: it compiles the scene's shaders. */
function progressText({ resources, textures, fonts, modules }: ViewStatus['pending']): string {
  const files = resources + textures + fonts + modules;
  if (files === 0) return 'Drawing the first frame';
  if (files === textures) return `Preparing ${textures} ${textures === 1 ? 'texture' : 'textures'}`;
  if (files === fonts) return `Loading ${fonts} ${fonts === 1 ? 'font' : 'fonts'}`;
  return `Loading ${files} ${files === 1 ? 'file' : 'files'}`;
}

function SplashImage({ splash, path, scene }: { splash: BootSplash; path: string; scene: Scene }) {
  const url = useFileUrl(scene, path);
  if (!url) return null;
  const filter = splash.usesFilter ? '' : ` ${styles.nearest}`;
  return (
    <img
      key={url}
      className={`${styles.image} ${IMAGE_FIT[splash.stretchMode]}${filter}`}
      src={url}
      alt="Boot splash"
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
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
      // A failed read leaves the colour and loading indicator, just like a missing image.
      .catch(() => {});
    return () => {
      isCurrent = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [scene, path]);
  return url;
}
