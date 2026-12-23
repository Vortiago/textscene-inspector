import { registerPropertyFacts } from '../../../godot/classdb/propertyDescriptor.js';

registerPropertyFacts('NavigationPolygon', {
  polygons: { setter: { cite: 'navigation_polygon.cpp:98' } },
  outlines: { setter: { cite: 'navigation_polygon.cpp:121' } },
  border_size: { setter: { cite: 'navigation_polygon.cpp:428' } },
  sample_partition_type: { setter: { cite: 'navigation_polygon.cpp:437' } },
  parsed_geometry_type: { setter: { cite: 'navigation_polygon.cpp:446' } },
  source_geometry_mode: { setter: { cite: 'navigation_polygon.cpp:482' } },
  agent_radius: { setter: { cite: 'navigation_polygon.cpp:500' } },
});
