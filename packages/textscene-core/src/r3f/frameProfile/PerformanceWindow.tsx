import type { FrameStats, FrameTimings } from './frameStats.js';
import {
  formatCount,
  formatPositionalShadows,
  formatShadowPasses,
  formatShadowDraws,
  formatSceneWork,
  formatBytes,
  formatGpuShare,
  formatPendingMs,
  formatMs,
  PENDING,
} from './formatTimes.js';
import { PERFORMANCE_TESTIDS } from './performanceTestIds.js';
import styles from './PerformancePanel.module.css';

function gpuTotalText({ hasGpuTimer, gpuMs, gpuBusyShare }: FrameTimings): string {
  if (!hasGpuTimer) return 'GPU n/a';
  if (gpuMs === null) return `GPU ${PENDING}`;
  const share = gpuBusyShare === null ? '' : ` (${formatGpuShare(gpuBusyShare)} of frame)`;
  return `GPU ${formatMs(gpuMs)} ms${share}`;
}

export function WindowTotals({ stats, loadMs }: { stats: FrameStats; loadMs: number | null }) {
  const sceneWork = stats.timings && formatSceneWork(stats.timings);
  const shadows = stats.timings && formatPositionalShadows(stats.timings);
  const casters = stats.timings && formatShadowDraws(stats.timings);
  const atlases = stats.timings && formatShadowPasses(stats.timings);
  return (
    <div className={styles.totals}>
      <strong data-testid="performance-fps">{Math.round(stats.fps)} FPS</strong>
      <span data-testid={PERFORMANCE_TESTIDS.frameMs}>{formatMs(stats.frameMs)} ms</span>
      <span data-testid="performance-cpu">CPU {formatMs(stats.cpuMs)} ms</span>
      {stats.timings && <span data-testid="performance-gpu">{gpuTotalText(stats.timings)}</span>}
      {stats.timings && (
        <span data-testid={PERFORMANCE_TESTIDS.sceneRenders}>
          {formatCount(stats.timings.sceneRendersPerFrame)} scene renders
        </span>
      )}
      <span data-testid={PERFORMANCE_TESTIDS.drawCalls}>{formatCount(stats.drawCallsPerFrame)} draws</span>
      <span data-testid="performance-objects">{formatCount(stats.objectsPerFrame)} objects</span>
      <span data-testid="performance-primitives">{formatCount(stats.primitivesPerFrame)} primitives</span>
      <span data-testid={PERFORMANCE_TESTIDS.programs}>{stats.programs} programs</span>
      <span data-testid={PERFORMANCE_TESTIDS.loadMs}>
        Load {loadMs === null ? PENDING : `${formatMs(loadMs)} ms`}
      </span>
      {stats.timings && (
        <>
          <span>{formatCount(stats.timings.uploadsPerFrame)} texture uploads</span>
          <span>{formatCount(stats.timings.uploadedTexelsPerFrame)} texels</span>
          <span>{formatCount(stats.timings.uniformBufferUploadsPerFrame)} uniform buffer uploads</span>
          <span>{formatBytes(stats.timings.uniformBufferBytesPerFrame)} uniform data</span>
          {sceneWork && <span className={styles.work}>{sceneWork}</span>}
          {shadows && <span className={styles.work}>{shadows}</span>}
          {casters && <span className={styles.work}>{casters}</span>}
          {atlases && <span className={styles.work}>{atlases}</span>}
          {(stats.timings.particleStepsPerFrame > 0 || stats.timings.particleReadbacksPerFrame > 0) && (
            <span className={styles.work}>
              {formatCount(stats.timings.particleStepsPerFrame)} GPU particle steps,{' '}
              {formatCount(stats.timings.particleReadbacksPerFrame)} pose readbacks
            </span>
          )}
        </>
      )}
    </div>
  );
}

export function FrameTables({ steps }: { steps: FrameTimings['steps'] }) {
  return (
    <>
      <StepTable steps={steps} />
      <GeometryTable steps={steps} />
    </>
  );
}

function GeometryTable({ steps }: { steps: FrameTimings['steps'] }) {
  return (
    <details className={styles.resources}>
      <summary>Submitted geometry per frame</summary>
      <table
        className={styles.steps}
        aria-label="Submitted geometry by step"
        data-testid={PERFORMANCE_TESTIDS.geometry}
      >
        <thead>
          <tr>
            <th scope="col">Step</th>
            <th scope="col">Triangles</th>
            <th scope="col">Lines</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {steps.map(({ step, trianglesPerFrame, linesPerFrame, pointsPerFrame }) =>
            trianglesPerFrame || linesPerFrame || pointsPerFrame ? (
              <tr key={step}>
                <th scope="row">{step}</th>
                <td>{formatCount(trianglesPerFrame)}</td>
                <td>{formatCount(linesPerFrame)}</td>
                <td>{formatCount(pointsPerFrame)}</td>
              </tr>
            ) : null
          )}
        </tbody>
      </table>
    </details>
  );
}

function StepTable({ steps }: { steps: FrameTimings['steps'] }) {
  return (
    <table
      className={styles.steps}
      aria-label="Time and draws by step"
      data-testid={PERFORMANCE_TESTIDS.steps}
    >
      <thead>
        <tr>
          <th scope="col">Step</th>
          <th scope="col">CPU ms</th>
          <th scope="col">GPU ms</th>
          <th scope="col" title="Draw calls per frame">
            Draws
          </th>
          <th scope="col" title="Runs per frame">
            ×
          </th>
        </tr>
      </thead>
      <tbody>
        {steps.map(({ step, cpuMs, gpuMs, drawCallsPerFrame, runsPerFrame }) => (
          <tr key={step}>
            <th scope="row">{step}</th>
            <td>{formatMs(cpuMs)}</td>
            <td>{formatPendingMs(gpuMs)}</td>
            <td>{formatCount(drawCallsPerFrame)}</td>
            <td>{formatCount(runsPerFrame)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
