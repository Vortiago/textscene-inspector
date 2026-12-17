import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import type { NodeHandle } from '../../scene/nodeHandle.js';
import { absolutePathOf, liveNodePathOf } from '../../scene/nodePathWalk.js';
import type { Scene } from '../../scene/openScene.js';
import { parentPathOf } from '../../utils/nodePath.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { useOptionalSelection } from '../contexts/SelectionContext.js';

export interface HostSelectionProps {
  /** The node the view outlines, or null for none. Given, a click leaves it to the host. */
  selected?: NodeHandle | null;
  /** The node a click in the 3D or 2D mode picks, or null for a click on nothing. Null hears no click. */
  onSelect?: ((node: NodeHandle | null) => void) | null;
  children?: ReactNode;
}

/** What the picker tells the host of a click. */
export interface HostPick {
  /** The selection path a click picked, or null for a click on nothing. */
  picked(path: string | null): void;
  /** True while the host passes `selected`, so a click changes nothing of the view's own. */
  ownsSelection: boolean;
}

/** Outside a `HostSelection`, no host hears a click and the view owns its selection. */
const NO_HOST: HostPick = { picked: () => {}, ownsSelection: false };
const HostPickContext = createContext<HostPick>(NO_HOST);
HostPickContext.displayName = 'HostPickContext';

export function HostSelection({ selected, onSelect, children }: HostSelectionProps) {
  const scene = useOptionalHierarchy()?.scene;
  // A view with no scene above it has no selection, and draws the empty scene.
  const setSelectedNodePath = useOptionalSelection()?.setSelectedNodePath;
  const ownsSelection = selected !== undefined;
  const selectedPath = liveNodePathOf(selected?.path);

  useLayoutEffect(() => {
    if (ownsSelection) setSelectedNodePath?.(selectedPath);
  }, [ownsSelection, selectedPath, setSelectedNodePath]);

  // A ref, so a host's new `onSelect` each render leaves the picker's handlers and the node tree alone.
  const onSelectRef = useRef(onSelect);
  useLayoutEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  const pick = useMemo<HostPick>(
    () => ({
      picked(path) {
        onSelectRef.current?.(path === null || !scene ? null : nearestHandle(scene, path));
      },
      ownsSelection,
    }),
    [ownsSelection, scene]
  );
  return <HostPickContext.Provider value={pick}>{children}</HostPickContext.Provider>;
}

/**
 * The nearest node the scene holds at or above a live path, such as the closed instance a GLB part is in.
 *
 * @canonical The scene node a picked live path selects
 */
export function nearestHandle(scene: Scene, path: string): NodeHandle | null {
  for (let at: string | null = path; at; at = parentPathOf(at)) {
    const handle = scene.getNodeOrNull(absolutePathOf(at));
    if (handle) return handle;
  }
  return null;
}

export function useHostPick(): HostPick {
  return useContext(HostPickContext);
}

/**
 * The host hears what a view's click picked, and the view's own selection follows unless the host owns it.
 *
 * @canonical The selection a view click picks
 */
export function useSelectPicked(): (path: string | null) => void {
  const host = useHostPick();
  const setSelectedNodePath = useOptionalSelection()?.setSelectedNodePath;
  return useCallback(
    (path: string | null) => {
      host.picked(path);
      if (!host.ownsSelection) setSelectedNodePath?.(path);
    },
    [host, setSelectedNodePath]
  );
}
