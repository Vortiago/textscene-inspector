/**
 * The composition root of one preview panel: the canvas beside one right
 * Split Dock (ADR-0007), the scene tree over a tabbed detail pane. There is no
 * left rail, since the VS Code webview already sits right of the activity bar.
 * A narrow panel turns the dock into a bottom sheet that shows one half at a time
 * (ADR-0048).
 */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { readPersistedViewport, ViewportModeProvider } from '../ViewportMode/ViewportModeContext.js';
import { isBoolean, usePersistedState } from '@textscene/utils/usePersistedState';
import { ViewportToolbar } from '../ViewportToolbar/ViewportToolbar.js';
import { Splitter } from '../Splitter/Splitter.js';
import { ViewportArea } from './ViewportArea.js';
import { PreviewErrorBoundary } from './PreviewErrorBoundary.js';
import { EscapeDeselect } from './EscapeDeselect.js';
import { PreviewSceneReset } from './PreviewSceneReset.js';
import { WorkspaceAutoSelect } from './WorkspaceAutoSelect.js';
import { SceneStats } from './SceneStats.js';
import { SceneLoadStatus } from './SceneLoadStatus.js';
import { TextureWorkStatus } from './TextureWorkStatus.js';
import { SoftwareRenderingStatus } from './SoftwareRenderingStatus.js';
import {
  CollapsedDock,
  isNarrowPane,
  isSheetShare,
  MasterDetailHandle,
  NarrowPaneSwitcher,
  SheetHandle,
} from './DockChrome.js';
import { HelpLink } from './HelpLink.js';
import { AnimationTabWatcher } from './AnimationTabWatcher.js';
import { DetailTabs, type DetailTab } from './DetailTabs.js';
import { SceneTreePane } from './SceneTreePane.js';
import { AnimationTransportProvider } from '@textscene/core/animationTransport';
import { CaptureStateReporter } from './CaptureStateReporter.js';
import { PreviewCameraProvider } from './previewCamera.js';
import { HoverReleasesViewFocus, PreviewSelectionProvider } from './previewSelection.js';
import { ExpandedRowsProvider } from './expandedRows.js';
import { useViewSettle } from './viewSettle.js';
import { useViewSettingsPending } from './viewSettingsPending.js';
import { SceneOpening } from '../SceneOpening/SceneOpening.js';
import { LoadingScreen } from '../LoadingScreen/LoadingScreen.js';
import { PreviewViewProvider } from './previewView.js';
import {
  PreviewViewStatusProvider,
  useHeardSelection,
  useHeardSettle,
  useHeardStatus,
  type HeardStatusStore,
} from './previewViewStatus.js';
import type { ViewSettle } from './viewSettle.js';
import { configureJobWorkers, type CanvasView, type Scene } from '@textscene/renderer';
import type { TscnPreviewShellProps } from './previewShellProps.js';
import { useResourceRows } from '../MissingResourcesPanel/resourceRows.js';
import styles from './TscnPreviewShell.module.css';
import { warn } from '@textscene/utils/logger';

export type { TscnPreviewShellProps } from './previewShellProps.js';

// A persisted value of an unexpected shape falls back to the hook's default.
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function recordOnOpen(): boolean {
  try {
    const raw = window.sessionStorage.getItem('tsi.recordJobs');
    if (raw === null) return false;
    const parsed: unknown = JSON.parse(raw);
    return isBoolean(parsed) && parsed;
  } catch {
    return false;
  }
}

function useJobRecording(scene: Scene): boolean {
  const [enabled] = useState(recordOnOpen);
  const [prepared, setPrepared] = useState<Scene | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    try {
      const width = window.sessionStorage.getItem('tsi.jobWidth');
      if (width === '1' || width === '2' || width === '4') configureJobWorkers(Number(width) as 1 | 2 | 4);
    } catch {
      // A locked or unavailable setting must not prevent opening the scene.
    }
    let live = true;
    scene
      .recordJobs()
      .catch((error) => warn('[Performance] Job recording unavailable', error))
      .finally(() => {
        if (live) setPrepared(scene);
      });
    return () => {
      live = false;
    };
  }, [scene, enabled]);
  return !enabled || prepared === scene;
}

export function TscnPreviewShell({
  panelId,
  scene,
  sceneFile,
  project,
  onNodeReveal,
  onOpenSubScene,
  toolbar,
  onResourceUpload,
  onResourceRemove,
  initialViewportMode,
  initialPreviewedCameraPath,
  onCaptureStateChange,
  isVisible,
  onCopyNodePath,
  selected,
  onSelect,
  renderWorker,
}: TscnPreviewShellProps) {
  const { sceneGraph, error } = useSyncExternalStore(scene.subscribe, scene.parse);
  const hasScene = sceneGraph !== null;
  const ready = useJobRecording(scene);
  const canMountView = useCanMountView(scene, error === null) && ready;
  const resourceRows = useResourceRows(scene);
  const [viewportError, setViewportError] = useState<Error | null>(null);
  const [view, setView] = useState<CanvasView | null>(null);
  const viewArea = useRef<HTMLElement>(null);
  const heard = useHeardStatus();
  const settle = useViewSettle(scene, view, useHeardSettle(heard));
  // A crashed view reports no more, so its last status would hold the chips and notes up for good.
  useEffect(() => {
    if (viewportError) heard.forget();
  }, [heard, viewportError]);

  // `treeShare` is the tree's fraction of the dock height (0..1). The dock
  // layout persists across sessions, a VS Code webview being a browser too.
  const [dockWidth, setDockWidth] = usePersistedState('tsi.dockWidth', 320, isFiniteNumber);
  const [dockCollapsed, setDockCollapsed] = usePersistedState('tsi.dockCollapsed', false, isBoolean);
  const [treeShare, setTreeShare] = usePersistedState('tsi.treeShare', 0.46, isFiniteNumber);
  // The narrow layout's own geometry: the sheet's share of the column, and the half it shows.
  const [sheetShare, setSheetShare] = usePersistedState('tsi.sheetShare', 0.45, isSheetShare);
  const [narrowPane, setNarrowPane] = usePersistedState('tsi.narrowPane', 'tree', isNarrowPane);
  const [activeTab, setActiveTab] = useState<DetailTab>('inspector');
  const collapseDock = () => setDockCollapsed(true);

  // ADR-0012: the Animation tab exists only while an AnimationPlayer is selected.
  // A selected player focuses the tab.
  const [animationTabVisible, setAnimationTabVisible] = useState(false);
  useEffect(() => {
    if (animationTabVisible) setActiveTab('animation');
    else setActiveTab((tab) => (tab === 'animation' ? 'inspector' : tab));
  }, [animationTabVisible]);

  // Read once to seed the provider, which holds the live value. Only the
  // toolbar's click handlers write back, so a programmatic mode change never
  // persists.
  const [initialViewport] = useState(readPersistedViewport);

  return (
    // The Animation tab drives the view's players through this transport, past the entry.
    <AnimationTransportProvider>
      {/* A host-forced `initialViewportMode` wins over the persisted mode. */}
      <ViewportModeProvider
        initialMode={initialViewportMode ?? initialViewport.mode}
        initialShow={initialViewport.show}
        initialQuality={initialViewport.quality}
        initialFrameOnOpen={initialViewport.frameOnOpen}
      >
        <PreviewCameraProvider scene={scene} initialCamera={initialPreviewedCameraPath}>
          <PreviewViewProvider value={view}>
            <PreviewViewStatusProvider value={heard}>
              <ExpandedRowsProvider>
                <PreviewSelectionProvider scene={scene} selected={selected} onSelect={onSelect}>
                  <HoverReleasesViewFocus viewArea={viewArea} />
                  <SceneOpening
                    rootScenePath={scene.rootScenePath}
                    project={project ?? null}
                    hasScene={hasScene}
                    view={view}
                    viewArea={viewArea}
                    fitOnOpen2D={initialViewport.fitOnOpen2D}
                    heard={heard}
                  />
                  {/* A host-forced mode turns auto-select off, or the root's claim overrides it. */}
                  {initialViewportMode === undefined && <WorkspaceAutoSelect scene={scene} />}
                  <PreviewSceneReset scene={scene} />
                  <AnimationTabWatcher onVisibleChange={setAnimationTabVisible} />
                  <CaptureStateReporter
                    onCaptureStateChange={onCaptureStateChange}
                    view={view}
                    settle={settle}
                    hasScene={hasScene}
                    viewportError={viewportError}
                  />
                  <EscapeDeselect />
                  <div className={styles.shell} data-panel-id={panelId}>
                    <header className={styles.topBar}>
                      <span className={styles.brand}>TextScene Inspector</span>
                      {toolbar && <div className={styles.topToolbar}>{toolbar}</div>}
                      <div className={styles.topSpacer} />
                      <StatusChips
                        heard={heard}
                        settle={settle}
                        hasScene={hasScene}
                        viewportError={viewportError}
                      />
                      <SceneStats scene={scene} />
                      <HelpLink />
                    </header>
                    {error && (
                      <div className={styles.errorBanner} role="alert">
                        <strong>Parse error:</strong> {error}
                      </div>
                    )}
                    <div className={styles.columns}>
                      {/* The view takes all width left of the dock, in every mode. */}
                      <main className={styles.center} aria-label="Viewport" ref={viewArea}>
                        {/* Over the viewport, not the header: .viewportToolbarOverlay says why. */}
                        <div className={styles.viewportToolbarOverlay} data-testid="viewport-toolbar-overlay">
                          <ViewportToolbar view={view} scene={scene} hasScene={hasScene} />
                        </div>
                        <PreviewErrorBoundary scene={scene} onViewportErrorChange={setViewportError}>
                          {canMountView && (
                            <ViewportArea
                              scene={scene}
                              visible={isVisible}
                              controlsHelp={view?.controlsHelp ?? null}
                              viewRef={setView}
                              onStatusChange={heard.onStatusChange}
                              renderWorker={renderWorker}
                            />
                          )}
                        </PreviewErrorBoundary>
                        {hasScene && !viewportError && (
                          <HeardLoadingScreen
                            heard={heard}
                            scene={scene}
                            file={sceneFile}
                            settle={settle}
                            hasParseError={error !== null}
                          />
                        )}
                      </main>

                      {dockCollapsed ? (
                        <CollapsedDock onExpand={() => setDockCollapsed(false)} />
                      ) : (
                        <>
                          <Splitter
                            width={dockWidth}
                            setWidth={setDockWidth}
                            invert
                            label="Resize the side panel"
                            className={styles.wideOnly}
                          />
                          <section
                            className={styles.dock}
                            style={
                              {
                                '--tsi-dock-basis': `${dockWidth}px`,
                                '--tsi-sheet-basis': `${sheetShare * 100}%`,
                              } as CSSProperties
                            }
                            aria-label="Scene and Inspector"
                            data-narrow-pane={narrowPane}
                          >
                            <SheetHandle value={sheetShare} setValue={setSheetShare} />
                            <NarrowPaneSwitcher
                              pane={narrowPane}
                              setPane={setNarrowPane}
                              onCollapse={collapseDock}
                            />
                            <SceneTreePane
                              scene={scene}
                              hasScene={hasScene}
                              error={error}
                              treeShare={treeShare}
                              onCollapse={collapseDock}
                              onNodeReveal={onNodeReveal}
                              onOpenSubScene={onOpenSubScene}
                            />

                            <MasterDetailHandle value={treeShare} setValue={setTreeShare} />

                            <DetailTabs
                              scene={scene}
                              activeTab={activeTab}
                              setActiveTab={setActiveTab}
                              animationTabVisible={animationTabVisible}
                              treeShare={treeShare}
                              resourceRows={resourceRows}
                              onResourceUpload={onResourceUpload}
                              onResourceRemove={onResourceRemove}
                              onCopyNodePath={onCopyNodePath}
                            />
                          </section>
                        </>
                      )}
                    </div>
                  </div>
                </PreviewSelectionProvider>
              </ExpandedRowsProvider>
            </PreviewViewStatusProvider>
          </PreviewViewProvider>
        </PreviewCameraProvider>
      </ViewportModeProvider>
    </AnimationTransportProvider>
  );
}

// The view throws on a first text that fails to parse, and keeps its camera through a later one.
function useCanMountView(scene: Scene, isParsed: boolean): boolean {
  const [mountedScene, setMountedScene] = useState<Scene | null>(null);
  if (isParsed && mountedScene !== scene) setMountedScene(scene);
  return isParsed || mountedScene === scene;
}

/** Its own component, so a heard report renders the screen alone. */
function HeardLoadingScreen({
  heard,
  scene,
  file,
  settle,
  hasParseError,
}: {
  heard: HeardStatusStore;
  scene: Scene;
  file?: string;
  settle: ViewSettle;
  hasParseError: boolean;
}) {
  const status = useHeardSelection(heard, (report) => report);
  const isSettingPending = useViewSettingsPending(settle);
  const isEditPending = settle.status === 'pending' && !!settle.updating;
  const updating = (isEditPending || isSettingPending) && !hasParseError;
  return <LoadingScreen status={status} scene={scene} file={file} updating={updating} />;
}

/** Its own component, so a change of the heard counts renders the chips alone. */
function StatusChips({
  heard,
  settle,
  hasScene,
  viewportError,
}: {
  heard: HeardStatusStore;
  settle: ViewSettle;
  hasScene: boolean;
  viewportError: Error | null;
}) {
  const pendingTextures = useHeardSelection(heard, (status) => status?.pending.textures ?? 0);
  const isSoftwareRendering = useHeardSelection(heard, (status) => status?.isSoftwareRendering ?? false);
  return (
    <>
      <SceneLoadStatus
        settle={settle}
        hasScene={hasScene}
        viewportError={viewportError}
        pendingTextures={pendingTextures}
      />
      <TextureWorkStatus pendingTextures={pendingTextures} />
      <SoftwareRenderingStatus isSoftwareRendering={isSoftwareRendering} />
    </>
  );
}
