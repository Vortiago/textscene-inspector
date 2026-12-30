import type { ReactNode } from 'react';
import { ParentTypeProvider } from '../../../r3f/parentSpaceScope';

/** Mounts `children` as a node of `type` whose parent is a body, as the dispatcher does. */
export const BodyChild = ({ type, children }: { type: string; children: ReactNode }) => (
  <ParentTypeProvider value="StaticBody3D">
    <ParentTypeProvider value={type}>{children}</ParentTypeProvider>
  </ParentTypeProvider>
);
