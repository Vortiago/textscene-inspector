import { describe, expect, it } from 'vitest';
import { modeTable } from './modeTables.mjs';

const SOURCE = { file: 'material_storage.cpp', after: '// Setup Scene compiler' };

/** A file that fills two shader types' actions, the scene's after its comment, as GLES3's does. */
const CPP = [
  '{',
  '\tShaderCompiler::DefaultIdentifierActions actions;',
  '\tactions.renames["TIME"] = "canvas_time";',
  '\tcanvas.compiler.initialize(actions);',
  '}',
  '// Setup Scene compiler',
  '{',
  '\tShaderCompiler::DefaultIdentifierActions actions;',
  '\tactions.renames["TIME"] = "scene_data_block.data.time";',
  '\tif (!GLES3::Config::get_singleton()->force_vertex_shading) {',
  '\t\tactions.render_mode_defines["vertex_lighting"] = "#define USE_VERTEX_LIGHTING\\n";',
  '\t}',
  '\tactions.default_filter = ShaderLanguage::FILTER_LINEAR_MIPMAP;',
  '\tscene.compiler.initialize(actions);',
  '}',
].join('\n');

describe('modeTable', () => {
  it("reads the block after the source's comment, when the file fills several", () => {
    expect(modeTable(CPP, SOURCE).renames).toEqual({ TIME: 'scene_data_block.data.time' });
  });

  it("reads a branch behind an unset setting, at the setting's default", () => {
    expect(modeTable(CPP, SOURCE).render_mode_defines).toEqual({
      vertex_lighting: '#define USE_VERTEX_LIGHTING\n',
    });
  });

  it('keeps DefaultIdentifierActions values for each field the renderer leaves unset', () => {
    expect(modeTable(CPP, SOURCE)).toMatchObject({
      default_filter: 'FILTER_LINEAR_MIPMAP',
      default_repeat: 'REPEAT_DISABLE',
      base_varying_index: 0,
      instance_uniform_index_variable: '',
    });
  });
});
