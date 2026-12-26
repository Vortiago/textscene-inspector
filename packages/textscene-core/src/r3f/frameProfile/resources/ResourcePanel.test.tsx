import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ResourcePanel } from './ResourcePanel';
import { targetMemory } from './targetMemory';

const PROGRAM = { id: 17, name: 'Water', compileMs: 1.25, linkMs: 4.5, firstQueryMs: null, readyByMs: null };

function resources(width: number) {
  const target = new THREE.WebGLRenderTarget(width, 128, { type: THREE.FloatType, depthBuffer: false });
  target.texture.name = 'Back buffer';
  return {
    ...targetMemory([target], 4),
    programBuilds: [PROGRAM],
    nodeBuilds: [{ pass: 'colour', materials: 3, builds: 5, ms: 42.75 }],
  };
}

describe('ResourcePanel', () => {
  it('builds the tables only when expanded and keeps them open across new windows', async () => {
    const { rerender } = render(<ResourcePanel resources={resources(512)} />);
    const summary = screen.getByText('Targets ~1.0 MiB · 1 shader build');
    expect(screen.queryByText('Back buffer')).toBeNull();
    fireEvent.click(summary);
    await screen.findByRole('region', { name: 'Render resources' });

    expect(screen.getByText('Back buffer')).not.toBeNull();
    expect(screen.getByText('RGBA32F')).not.toBeNull();
    expect(screen.getByText('512×128')).not.toBeNull();
    rerender(<ResourcePanel resources={resources(128)} />);
    expect(screen.getByText('128×128')).not.toBeNull();
    expect(screen.getByText('256.0 KiB')).not.toBeNull();
  });

  it('shows node builds separately from the live program count', async () => {
    const { rerender } = render(<ResourcePanel resources={resources(128)} />);
    fireEvent.click(screen.getByText(/1 shader build/));
    const row = await screen.findByRole('row', { name: /colour/ });
    expect([...row.querySelectorAll('th, td')].map((cell) => cell.textContent)).toEqual([
      'colour',
      '3',
      '5',
      '42.75',
    ]);
    rerender(<ResourcePanel resources={{ ...resources(128), nodeBuilds: [] }} />);
    expect(screen.queryByRole('table', { name: 'Node builds' })).toBeNull();
  });

  it('shows the build and leaves pending timings distinct from zero', async () => {
    render(<ResourcePanel resources={resources(128)} />);
    fireEvent.click(screen.getByText(/1 shader build/));

    const row = await screen.findByRole('row', { name: /Water #17/ });
    expect([...row.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual([
      '1.25',
      '4.50',
      '–',
      '–',
    ]);
  });

  it('does not show a partial sum when a format is unknown', () => {
    render(<ResourcePanel resources={{ ...resources(128), targetBytes: null }} />);

    expect(screen.getByText('Targets unknown · 1 shader build')).not.toBeNull();
  });
});
