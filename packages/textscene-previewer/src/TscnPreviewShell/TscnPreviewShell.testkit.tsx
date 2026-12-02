import { DEFAULT_ROOT_SCENE_PATH } from '#core/scene/openScene';
import type { ResourceProvider } from '#core/resources/ResourceProvider';
import { useOpenedScene } from '#core/r3f/testing/useOpenedScene';
import { TscnPreviewShell } from './TscnPreviewShell';
import type { TscnPreviewShellProps } from './previewShellProps';
// The view binds the Live scene tree as it loads. A test with no view binds it here.
import '#core/r3f/sceneLiveTree';

interface TextShellProps extends Omit<TscnPreviewShellProps, 'scene'> {
  content: string;
  rootScenePath?: string;
  /** Without it, a loader above the shell serves the files, or none does. */
  provider?: ResourceProvider;
}

/** The shell over a scene that opens from `content` and follows it, as an app opens its own. */
export function TextShell({
  content,
  rootScenePath = DEFAULT_ROOT_SCENE_PATH,
  provider,
  ...props
}: TextShellProps) {
  return <TscnPreviewShell scene={useOpenedScene(content, rootScenePath, provider)} {...props} />;
}
