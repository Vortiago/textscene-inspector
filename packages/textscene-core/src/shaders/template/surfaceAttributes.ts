/**
 * The geometry attribute of the custom array `custom`, as a surface geometry holds it.
 * @canonical The geometry attribute name of a custom array
 * @perFrame
 */
export const customArrayAttribute = (custom: number) => `custom${custom}`;

/**
 * The template attribute that reads the custom array `custom`.
 * @canonical The template attribute name of a custom array
 * @perFrame
 */
export const customArrayTemplateAttribute = (custom: number) => `${customArrayAttribute(custom)}_attrib`;

/** The attribute that holds each vertex's index in its own surface, which `gl_VertexIndex` reads. */
export const VERTEX_ID_ATTRIBUTE = 'vertex_id_attrib';

/** The attribute of an emulated point that holds its multimesh instance, which `gl_InstanceIndex` reads. */
export const INSTANCE_ID_ATTRIBUTE = 'instance_id_attrib';
