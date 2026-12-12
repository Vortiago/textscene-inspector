import { useCallback, useLayoutEffect, useSyncExternalStore } from 'react';
import { usePendingLoads, useResourceLoader } from '../resources/ResourceLoaderContext.js';
import { hasUnsettledFile } from '../resources/useLoadedFiles.js';
import { usePendingWhile } from '../resources/usePendingWhile.js';
import { liveFilesOf } from './liveFiles.js';

export function LiveFilesHost(): null {
  const loader = useResourceLoader();
  const live = liveFilesOf(loader);
  const pending = usePendingLoads();
  const subscribe = useCallback(
    (notify: () => void) => live.subscribeFiles(notify, pending),
    [live, pending]
  );
  // Renders again whenever the files may have changed, so the pending work below reads them anew.
  const version = useSyncExternalStore(subscribe, live.filesVersion, live.filesVersion);
  usePendingWhile(loader !== null && hasUnsettledFile(live.files(pending)));
  useLayoutEffect(() => live.committed(pending, version), [live, pending, version]);
  return null;
}
