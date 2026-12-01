import { useCallback, useMemo, useRef, useState } from 'react';
import type { Scene } from '../../../scene/openScene.js';
import type { SceneFile } from '../../../scene/sceneFiles.js';
import { useSceneFiles } from '../../hooks/useSceneFiles.js';
import { withKey, withoutKey } from '../../../utils/keySet.js';

/** The rows of the Resources tab, which the shell keeps while the tab is closed. */
export interface ResourceRows {
  /** The scene's files whose state is `missing`, by path. */
  missingFiles: readonly SceneFile[];
  /** Files that loaded after the scene gave them as missing. */
  uploadedPaths: ReadonlySet<string>;
  removeUploaded: (path: string) => void;
}

export function useResourceRows(scene: Scene): ResourceRows {
  const files = useSceneFiles(scene);
  const missingFiles = useMissingRows(files);
  const [uploadedPaths, removeUploaded] = useUploadedPaths(files, missingFiles);
  return useMemo(
    () => ({ missingFiles, uploadedPaths, removeUploaded }),
    [missingFiles, uploadedPaths, removeUploaded]
  );
}

/** The count of missing rows the Resources tab lists, for a badge that agrees with the tab. */
export function useMissingRowCount(scene: Scene | undefined): number {
  return useMissingRows(useSceneFiles(scene)).length;
}

/** The missing files, each kept as it last failed while it loads again, so no row blinks out on a reload. */
function useMissingRows(files: readonly SceneFile[]): readonly SceneFile[] {
  const lastMissing = useRef<ReadonlyMap<string, SceneFile>>(new Map());
  return useMemo(() => {
    const rows = files.flatMap((file) => {
      if (file.state === 'missing') return [file];
      const last = file.state === 'loading' ? lastMissing.current.get(file.path) : undefined;
      return last ? [last] : [];
    });
    lastMissing.current = new Map(rows.map((row) => [row.path, row]));
    return rows;
  }, [files]);
}

/** Each file that failed first and then loaded, kept across scenes until removed, and the removal. */
function useUploadedPaths(
  files: readonly SceneFile[],
  missingFiles: readonly SceneFile[]
): [ReadonlySet<string>, (path: string) => void] {
  // In the render, not an effect: the missing row and its uploaded row change in one commit.
  const uploaded = useRef<ReadonlySet<string>>(new Set());
  const seenFailingItself = useRef<ReadonlySet<string>>(new Set());
  const [removals, setRemovals] = useState(0);
  const uploadedPaths = useMemo(() => {
    const arrived = files.filter(
      (file) => file.state === 'loaded' && seenFailingItself.current.has(file.path)
    );
    seenFailingItself.current = new Set(missingFiles.filter(failsItself).map((file) => file.path));
    uploaded.current = arrived.reduce((next, { path }) => withKey(next, path), uploaded.current);
    return uploaded.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `removals` is the trigger, not an input.
  }, [files, missingFiles, removals]);
  const removeUploaded = useCallback((path: string) => {
    uploaded.current = withoutKey(uploaded.current, path);
    setRemovals((count) => count + 1);
  }, []);
  return [uploadedPaths, removeUploaded];
}

/** The file an upload replaces: a file that fails through another loads once that one arrives. */
function failsItself({ path, reason }: SceneFile): boolean {
  return reason?.chain.at(-1) === path;
}
