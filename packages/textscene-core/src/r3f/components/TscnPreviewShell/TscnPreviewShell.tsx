/**
 * The composition root of one preview panel: the canvas beside one right
 * Split Dock (ADR-0007), the scene tree over a tabbed detail pane. There is no
 * left rail, since the VS Code webview already sits right of the activity bar.
 * A narrow panel turns the dock into a bottom sheet that shows one half at a time
 * (ADR-0048).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { readPersistedViewport, ViewportModeProvider } from '../ViewportMode/ViewportModeContext.js';
import { isBoolean, usePersistedState } from '../../hooks/usePersistedState.js';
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
import { viewProviders } from '../../viewProviders.js';
import { useSceneLoader } from '../../sceneResourcePipeline.js';
import { CaptureStateReporter } from './CaptureStateReporter.js';
import { PreviewCameraProvider } from './previewCamera.js';
import { HoverReleasesViewFocus, PreviewSelectionProvider } from './previewSelection.js';
import { ExpandedRowsProvider } from './expandedRows.js';
import { useViewSettle } from './viewSettle.js';
import { FrameOnOpen } from './FrameOnOpen.js';
import { PreviewViewProvider } from './previewView.js';
import {
  PreviewViewStatusProvider,
  useHeardSelection,
  useHeardSettle,
  useHeardStatus,
  type HeardStatusStore,
} from './previewViewStatus.js';
import type { ViewSettle } from './viewSettle.js';
import type { CanvasView } from '../../TscnCanvas.js';
import type { TscnPreviewShellProps } from './previewShellProps.js';
import styles from './TscnPreviewShell.module.css';

export type { TscnPreviewShellProps } from './previewShellProps.js';

// A persisted value of an unexpected shape falls back to the hook's default.
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function TscnPreviewShell({
  panelId,
  scene,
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
}: TscnPreviewShellProps) {
  const { sceneGraph, error } = useSyncExternalStore(scene.subscribe, scene.parse);

  const hierarchyValue = useMemo(() => ({ sceneGraph, panelId, scene }), [sceneGraph, panelId, scene]);
  const [viewportError, setViewportError] = useState<Error | null>(null);
  const [view, setView] = useState<CanvasView | null>(null);
  const viewArea = useRef<HTMLElement>(null);
  const heard = useHeardStatus();
  const settle = useViewSettle(scene, view, useHeardSettle(heard));
  // A crashed view reports no more, so its last status would hold the chips and notes up for good.
  useEffect(() => {
    if (viewportError) heard.forget();
  }, [heard, viewportError]);
  const hasScene = sceneGraph !== null;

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

  const withProviders = viewProviders({ hierarchyValue, loader: useSceneLoader(scene), isVisible });

  return withProviders(
    // A host-forced `initialViewportMode` wins over the persisted mode.
    <ViewportModeProvider
      initialMode={initialViewportMode ?? initialViewport.mode}
      initialShow={initialViewport.show}
      initialFrameOnOpen={initialViewport.frameOnOpen}
    >
      <PreviewCameraProvider scene={scene} initialCamera={initialPreviewedCameraPath}>
        <PreviewViewProvider value={view}>
          <PreviewViewStatusProvider value={heard}>
            <ExpandedRowsProvider>
              <PreviewSelectionProvider scene={scene} selected={selected} onSelect={onSelect}>
                <HoverReleasesViewFocus viewArea={viewArea} />
                <FrameOnOpen
                  rootScenePath={scene.rootScenePath}
                  hasScene={hasScene}
                  view={view}
                  heard={heard}
                />
                {/* A host-forced mode turns auto-select off, or the root's claim overrides it. */}
                {initialViewportMode === undefined && <WorkspaceAutoSelect scene={scene} />}
                <PreviewSceneReset sceneGraph={sceneGraph} />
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
                      <PreviewErrorBoundary onViewportErrorChange={setViewportError}>
                        <ViewportArea
                          scene={scene}
                          controlsHelp={view?.controlsHelp ?? null}
                          viewRef={setView}
                          onStatusChange={heard.onStatusChange}
                        />
                      </PreviewErrorBoundary>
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
                            sceneGraph={sceneGraph}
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
  );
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
