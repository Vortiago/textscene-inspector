import { useEffect, useState } from 'react';
import type { BootSplash, Scene, ViewStatus } from '@textscene/renderer';
import { LOADING_SCREEN_TESTID, UPDATE_BADGE_TESTID } from '../TscnPreviewShell/statusTestIds.js';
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
  updating,
}: {
  status: ViewStatus | null;
  scene: Scene;
  file?: string;
  updating?: boolean;
}) {
  if (status && !status.loading) {
    // The header already announces pending work to screen readers.
    return updating ? (
      <div className={styles.updateCorner} aria-hidden="true" data-testid={UPDATE_BADGE_TESTID}>
        <span className={styles.updateBadge}>
          Updating preview…
          <span className={styles.activity} />
        </span>
      </div>
    ) : null;
  }
  // Until the project file loads its splash is unknown, so the screen keeps the viewport's own colour.
  const splash = status?.loading?.splash;
  const pending = status ? pendingText(status.pending) : 'Preparing preview';
  const firstFrameHint = status?.isSoftwareRendering
    ? 'Compiling shaders can take longer with software rendering.'
    : 'Compiling shaders can take a while on first load.';
  return (
    <div
      className={styles.loadingScreen}
      style={splash ? splashStyle(splash.color) : undefined}
      data-translucent={splash && splash.color.a < 1 ? true : undefined}
      data-testid={LOADING_SCREEN_TESTID}
    >
      {splash?.image && <SplashImage splash={splash} path={splash.image} scene={scene} />}
      <LoadingIndicator
        file={file}
        stage={pending ?? 'Drawing the first frame'}
        slowHint={pending === null ? firstFrameHint : undefined}
      />
    </div>
  );
}

/** Zero pending files can still leave the entire first draw, including shader compilation. */
function pendingText({ resources, textures, fonts, modules }: ViewStatus['pending']): string | null {
  const files = resources + textures + fonts + modules;
  if (files === 0) return null;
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
