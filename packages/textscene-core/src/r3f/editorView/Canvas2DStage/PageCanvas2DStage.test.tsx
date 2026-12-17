import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { TscnNode } from '../../../parser/types';

const worldProps = vi.hoisted(() => ({ latest: null as null | Record<string, unknown> }));

// Its frame loop needs a real R3F root.
vi.mock('./Selection2D', () => ({ Selection2D: () => null }));
// The world canvas needs WebGL. The stub keeps its props and the editor parts it is given as children.
vi.mock('../../world2D/World2DCanvas', () => ({
  World2DCanvas: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => {
    worldProps.latest = props;
    return <div data-testid="world">{children}</div>;
  },
}));

import { PageCanvas2DStage } from './PageCanvas2DStage';

const NODES = [{ name: 'Main', type: 'Node2D', properties: {}, children: [] }] as unknown as TscnNode[];

afterEach(() => {
  worldProps.latest = null;
});

describe('PageCanvas2DStage', () => {
  it('draws the scene inside the stage, given its nodes, resources and editable instances', () => {
    render(
      <PageCanvas2DStage
        nodes={NODES}
        internalResources={[]}
        externalResources={[]}
        editableInstances={['Main/Child']}
        scenePath="res://main.tscn"
      />
    );

    expect(screen.getByTestId('canvas-2d-stage').contains(screen.getByTestId('world'))).toBe(true);
    expect(worldProps.latest).toMatchObject({
      nodes: NODES,
      internalResources: [],
      externalResources: [],
      editableInstances: ['Main/Child'],
    });
  });

  it('draws an empty scene with no editable instances', () => {
    render(
      <PageCanvas2DStage
        nodes={[]}
        internalResources={[]}
        externalResources={[]}
        scenePath="res://main.tscn"
      />
    );

    expect(worldProps.latest).toMatchObject({ nodes: [], editableInstances: undefined });
  });
});
