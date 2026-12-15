# Geographic Mapping Specification (`GEOGRAPHIC_MAPPING_SPECIFICATION.md`)

- **Component**: `src/components/OromiaMapView.tsx`
- **Engine**: Locally bundled `leaflet` (`leaflet/dist/leaflet.css` + `OROMIA_GEOJSON_BOUNDARIES`) with a custom offline HTML5 Canvas Coordinate Graticule `L.GridLayer`—zero OpenStreetMap remote tiles, zero Google Maps APIs, zero external CDNs.
- **Controls**: Zoom In, Zoom Out, Fit Oromia, Fullscreen, Offline Search, Reset Filters, Layer Visibility (`Polygons`, `Verified GPS`, `Est. Centroids`, `Cluster`, `Grid`), Module Filter, Reporting Period Filter, CSV Summary Export.
- **Drill-Down**: Clickable Region → Zone → Woreda → Kebele polygons/markers + breadcrumb upward navigation + child unit counts + module breakdown.
- **Hotspot Integrity**: Records with `coordinateSource === 'VERIFIED_GPS'` render in forest green (`#15803D`); records referencing only an administrative unit render at the unit centroid in amber (`#d97706`) explicitly labeled **Estimated Centroid (Admin Unit)**. Spatial grid clustering aggregates dense markers when zoomed out (`zoom < 9`).
- **Confidentiality**: Calls `filterReadableRecords()` before creating hotspots so `CONFIDENTIAL_M15` records are never plotted for unauthorized roles.
