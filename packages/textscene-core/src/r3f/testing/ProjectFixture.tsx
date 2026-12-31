/** A test wrapper that serves one `project.godot` to the project settings, or none. */
import { useEffect, type ReactNode } from 'react';
import { vi } from 'vitest';
import { FileEventBus } from '../../resources/FileEventBus';
import { ResourceLoader } from '../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import type { ResourceProvider } from '../../resources/ResourceProvider';
import { PROJECT_FILE_PATH } from '../../godot/project/project.js';
import { ProjectSettingsProvider, useProjectSettings } from '../contexts/ProjectSettingsContext';

/** Wraps `children` under a project whose `project.godot` is `project`, or under no project for null. */
export function withProject(project: string | null) {
  const provider: ResourceProvider = {
    async loadResource(path: string) {
      if (path !== PROJECT_FILE_PATH || project === null) throw new Error(`Resource not found: ${path}`);
      return project;
    },
  };
  const loader = new ResourceLoader(new FileEventBus(provider));
  loader.setProvider(provider);
  return function ProjectFixture({ children }: { children: ReactNode }) {
    return (
      <ResourceLoaderProvider loader={loader}>
        <ProjectSettingsProvider>{children}</ProjectSettingsProvider>
      </ResourceLoaderProvider>
    );
  };
}

/**
 * `withProject`'s wrapper for one mount, and the wait until that mount has committed the settings.
 *
 * @canonical A test's wait until the project settings of a mount have landed
 */
export function withSettledProject(project: string | null) {
  const ProjectFixture = withProject(project);
  let hasSettled = false;
  function SettledProbe() {
    const { isSettled } = useProjectSettings();
    useEffect(() => {
      hasSettled = isSettled;
    }, [isSettled]);
    return null;
  }
  return {
    ProjectFixture: ({ children }: { children: ReactNode }) => (
      <ProjectFixture>
        <SettledProbe />
        {children}
      </ProjectFixture>
    ),
    untilSettled: () =>
      vi.waitFor(() => {
        if (!hasSettled) throw new Error('expected the project settings to land, got none');
      }),
  };
}
