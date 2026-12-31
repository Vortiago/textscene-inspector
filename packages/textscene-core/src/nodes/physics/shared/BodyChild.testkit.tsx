import type { ReactNode } from 'react';
import { ParentTypeProvider } from '../../../r3f/parentSpaceScope';

/** Mounts `children` as a collision node whose parent is a body, as the dispatcher does. */
export const BodyChild = ({ children }: { children: ReactNode }) => (
  <ParentTypeProvider value="StaticBody3D">
    <ParentTypeProvider value="CollisionShape3D">{children}</ParentTypeProvider>
  </ParentTypeProvider>
);
