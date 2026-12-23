import { registerPropertyFacts } from '../../../godot/classdb/propertyDescriptor.js';

registerPropertyFacts('NavigationMesh', {
  sample_partition_type: { setter: { cite: 'navigation_mesh.cpp:76' } },
  geometry_parsed_geometry_type: { setter: { cite: 'navigation_mesh.cpp:85' } },
  geometry_source_geometry_mode: { setter: { cite: 'navigation_mesh.cpp:121' } },
  cell_size: { setter: { cite: 'navigation_mesh.cpp:139', min: { at: 0, exclusive: true } } },
  cell_height: { setter: { cite: 'navigation_mesh.cpp:148', min: { at: 0, exclusive: true } } },
  border_size: { setter: { cite: 'navigation_mesh.cpp:157' } },
  agent_height: { setter: { cite: 'navigation_mesh.cpp:166' } },
  agent_radius: { setter: { cite: 'navigation_mesh.cpp:175' } },
  agent_max_climb: { setter: { cite: 'navigation_mesh.cpp:184' } },
  agent_max_slope: { setter: { cite: 'navigation_mesh.cpp:193', min: { at: 0 }, max: { at: 90 } } },
  region_min_size: { setter: { cite: 'navigation_mesh.cpp:202' } },
  region_merge_size: { setter: { cite: 'navigation_mesh.cpp:211' } },
  edge_max_length: { setter: { cite: 'navigation_mesh.cpp:220' } },
  edge_max_error: { setter: { cite: 'navigation_mesh.cpp:229', min: { at: 0 } } },
  vertices_per_polygon: { setter: { cite: 'navigation_mesh.cpp:238' } },
  detail_sample_distance: { setter: { cite: 'navigation_mesh.cpp:247' } },
  detail_sample_max_error: { setter: { cite: 'navigation_mesh.cpp:256' } },
});
