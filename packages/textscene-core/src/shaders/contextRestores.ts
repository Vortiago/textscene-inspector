import { perObject } from '@textscene/utils/perObject';

/** How often the context of `gl` was restored: a restore keeps `gl` and drops every object it held. */
export const restoresOf = perObject((gl: WebGL2RenderingContext) => {
  const restores = { count: 0 };
  gl.canvas.addEventListener('webglcontextrestored', () => (restores.count += 1));
  return restores;
});

type GlDeletion = 'deleteBuffer' | 'deleteFramebuffer' | 'deleteQuery' | 'deleteTexture';

/**
 * Deletes `object` when called, unless a restore came first: a restored context refuses a lost one's objects.
 * @canonical Delete a WebGL object that may outlive a context restore
 * @notPerFrame an object's deletion is made once
 */
export function deletionOf<K extends GlDeletion>(
  gl: WebGL2RenderingContext,
  method: K,
  object: Parameters<WebGL2RenderingContext[K]>[0]
): () => void {
  const madeIn = restoresOf(gl).count;
  return () => {
    if (restoresOf(gl).count === madeIn) gl[method](object as never);
  };
}
