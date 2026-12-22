import type { TscnNode } from '../../../parser/types';

/** @canonical A skeleton step on the live tree or its pose projection */
export function isSkeleton3D(step: { node: TscnNode } | null | undefined): boolean {
  return step?.node.type === 'Skeleton3D';
}
