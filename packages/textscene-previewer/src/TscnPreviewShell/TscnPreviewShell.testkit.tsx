import { useOpened } from '@textscene/dev-kit/useOpened';
import { openScene, type ResourceProvider, type Scene } from '@textscene/renderer';
import { TscnPreviewShell } from './TscnPreviewShell';
import type { TscnPreviewShellProps } from './previewShellProps';

/** The files of a scene that names no provider: none. */
const NO_FILES: ResourceProvider = { loadResource: async () => null };

interface TextShellProps extends Omit<TscnPreviewShellProps, 'scene'> {
  content: string;
  rootScenePath?: string;
  provider?: ResourceProvider;
}

/** A scene that opens once per provider and root path, follows `content`, and ends with the component. */
function useOpenedScene(content: string, provider: ResourceProvider, rootScenePath?: string): Scene {
  const open = () =>
    openScene({ source: content, provider, ...(rootScenePath === undefined ? {} : { rootScenePath }) });
  return useOpened(open, content, [provider, rootScenePath]);
}

/** The shell over a scene that opens from `content` and follows it, as an app opens its own. */
export function TextShell({ content, rootScenePath, provider = NO_FILES, ...props }: TextShellProps) {
  return <TscnPreviewShell scene={useOpenedScene(content, provider, rootScenePath)} {...props} />;
}
