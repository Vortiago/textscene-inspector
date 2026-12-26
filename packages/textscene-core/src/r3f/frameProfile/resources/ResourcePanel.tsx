import { useState } from 'react';
import { formatBytes, formatMs, formatPendingMs } from '../formatTimes.js';
import type { ProgramBuild } from './programBuilds.js';
import type { ResourceStats } from './renderResources.js';
import type { TargetSize } from './targetMemory.js';
import styles from '../PerformancePanel.module.css';

function TargetRow({ target }: { target: TargetSize }) {
  const { name, width, height, layers, samples, colours, depth, bytes } = target;
  const formats = colours.map((colour) => colour.format);
  if (depth) formats.push(depth.format);
  return (
    <tr>
      <th scope="row">
        {name}
        <small>{formats.join(' + ')}</small>
      </th>
      <td>
        {width}×{height}
        {layers > 1 && `×${layers}`}
        {samples > 0 && <small>{samples}× MSAA</small>}
      </td>
      <td>{formatBytes(bytes)}</td>
    </tr>
  );
}

function ProgramRow({ build }: { build: ProgramBuild }) {
  const { id, name, compileMs, linkMs, firstQueryMs, readyByMs } = build;
  return (
    <tr>
      <th scope="row">
        {name} #{id}
      </th>
      <td>{formatMs(compileMs)}</td>
      <td>{formatMs(linkMs)}</td>
      <td>{formatPendingMs(firstQueryMs)}</td>
      <td>{formatPendingMs(readyByMs)}</td>
    </tr>
  );
}

/** The tables can have hundreds of rows. Only build them while the user is looking at them. */
export function ResourcePanel({ resources }: { resources: ResourceStats }) {
  const [isOpen, setOpen] = useState(false);
  const { targets, targetBytes, programBuilds, nodeBuilds } = resources;
  return (
    <details className={styles.resources} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        Targets {targetBytes !== null && '~'}
        {formatBytes(targetBytes)} · {programBuilds.length}{' '}
        {programBuilds.length === 1 ? 'shader build' : 'shader builds'}
      </summary>
      {isOpen && (
        <div className={styles.inventory} role="region" aria-label="Render resources" tabIndex={0}>
          {nodeBuilds.length > 0 && (
            <>
              <p>Node builds since Performance started, including builds that reused a linked program.</p>
              <table aria-label="Node builds">
                <thead>
                  <tr>
                    <th scope="col">Pass</th>
                    <th scope="col">Materials</th>
                    <th scope="col">Builds</th>
                    <th scope="col">CPU ms</th>
                  </tr>
                </thead>
                <tbody>
                  {nodeBuilds.map(({ pass, materials, builds, ms }) => (
                    <tr key={pass}>
                      <th scope="row">{pass}</th>
                      <td>{materials}</td>
                      <td>{builds}</td>
                      <td>{formatMs(ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <p>
            Live resources observed since Performance was enabled. Shared textures count once in the total.
          </p>
          {targets.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th scope="col">Render target</th>
                  <th scope="col">Size</th>
                  <th scope="col">Estimate</th>
                </tr>
              </thead>
              <tbody>
                {targets.map((target, index) => (
                  <TargetRow key={index} target={target} />
                ))}
              </tbody>
            </table>
          )}
          {programBuilds.length > 0 && (
            <>
              <p>
                Compile, link and first result check show CPU time in ms. Ready by includes other work until
                the first observed completion.
              </p>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Program</th>
                    <th scope="col">Compile</th>
                    <th scope="col">Link</th>
                    <th scope="col">Check</th>
                    <th scope="col">Ready by</th>
                  </tr>
                </thead>
                <tbody>
                  {programBuilds.map((build) => (
                    <ProgramRow key={build.id} build={build} />
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </details>
  );
}
