import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { warn } from '@textscene/utils/logger';
import type { FrameStats } from './frameStats.js';
import { PERFORMANCE_TESTIDS } from './performanceTestIds.js';
import styles from './PerformancePanel.module.css';

/** @canonical keep the scene and totals visible if an optional Performance section cannot load */
export function lazyPerformanceSection<P extends object>(
  name: string,
  load: () => Promise<ComponentType<P>>
) {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch (error) {
      warn(`[Performance] ${name} unavailable`, error);
      return { default: () => <span role="alert">{name} unavailable</span> };
    }
  });
}

const JobPanel = lazyPerformanceSection('Procedural jobs', () =>
  import('./JobPanel.js').then((m) => m.default)
);
const ResourcePanel = lazyPerformanceSection('Render resources', () =>
  import('./resources/ResourcePanel.js').then((m) => m.ResourcePanel)
);

const loadWindow = () => import('./PerformanceWindow.js');
const WindowTotals = lazyPerformanceSection('Performance totals', () =>
  loadWindow().then((m) => m.WindowTotals)
);
const FrameTables = lazyPerformanceSection('Render steps', () => loadWindow().then((m) => m.FrameTables));

interface PerformancePanelProps {
  stats: FrameStats | null;
  /** Null while the view has not settled. */
  loadMs?: number | null;
  controls?: ReactNode;
}

/** Let the canvas take drags through the totals while the panel fits. */
function scrollIfClipped(content: HTMLDivElement | null) {
  const panel = content?.parentElement;
  if (!panel || !content) return;
  const observer = new ResizeObserver(() => {
    panel.toggleAttribute(
      'data-scrollable',
      panel.scrollHeight > panel.clientHeight || panel.scrollWidth > panel.clientWidth
    );
  });
  // Open tables can grow inside a height cap without resizing the panel or its content box.
  const watchSections = () => {
    observer.disconnect();
    observer.observe(panel);
    observer.observe(content);
    for (const section of content.children) observer.observe(section);
  };
  watchSections();
  const sections = new MutationObserver(watchSections);
  sections.observe(content, { childList: true });
  return () => {
    sections.disconnect();
    observer.disconnect();
  };
}

/** Null `stats` is a profile that has not published its first window, which shows no `controls`. */
export function PerformancePanel({ stats, loadMs = null, controls }: PerformancePanelProps) {
  return (
    <div className={styles.panel} data-testid={PERFORMANCE_TESTIDS.overlay}>
      <div className={styles.content} ref={scrollIfClipped}>
        <Suspense fallback="Measuring…">
          {stats ? <WindowTotals stats={stats} loadMs={loadMs} /> : 'Measuring…'}
        </Suspense>
        <Suspense fallback={null}>
          <JobPanel report={stats?.jobs} />
        </Suspense>
        {stats?.resources && (
          <Suspense fallback={null}>
            <ResourcePanel resources={stats.resources} />
          </Suspense>
        )}
        {stats?.timings && (
          <Suspense fallback={null}>
            <FrameTables steps={stats.timings.steps} />
          </Suspense>
        )}
        {stats && controls}
      </div>
    </div>
  );
}
