import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Compass,
  Download,
  Filter,
  Layers,
  Maximize2,
  Minimize2,
  Navigation,
  RotateCcw,
  Satellite,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  GeoJSONFeatureCollection,
  LocationAdminClassification,
  LocationUnit,
  ModuleCode,
  OperationalRecord,
  UserAccount,
} from '../types/bqqu';
import {
  DEFAULT_OROMIA_REGION_ID,
  createInitialHierarchyFilter,
  doesRecordMatchHierarchyResult,
  evaluateOromiaHierarchyFilter,
  formatAdminClassificationLabel,
  resolveHierarchySelectionFromLocationId,
  selectVisibleAdminUnitsForMap,
  type HierarchyFilterState,
} from '../lib/oromiaHierarchyFilter';
import { filterReadableRecords, getRoleProfile } from '../lib/permissions';
import { MODULE_METADATA, escapeHtml, toCsvString, triggerFileDownload } from '../lib/validation';
import { GoogleSatelliteMapView, type LiveGpsFix } from './GoogleSatelliteMapView';

type BasemapMode = 'satellite' | 'hybrid' | 'offline';

export interface OromiaMapLayerConfig {
  showBoundaries: boolean;
  showVerifiedGps: boolean;
  showEstimatedCentroids: boolean;
  showAdminPoints: boolean;
  showGrid: boolean;
  clusterMarkers: boolean;
}

interface OromiaMapViewProps {
  locations: LocationUnit[];
  geoJsonBoundaries: GeoJSONFeatureCollection;
  records: OperationalRecord[];
  currentUser: UserAccount;
  selectedLocationId?: string;
  onSelectLocation?: (locationId: string) => void;
  heightClass?: string;
  compact?: boolean;
  layerConfig?: Partial<OromiaMapLayerConfig>;
  onLayerConfigChange?: (next: OromiaMapLayerConfig) => void;
  externalModuleFilter?: string;
  externalPeriodFilter?: string;
}

interface MapHotspotPoint {
  id: string;
  title: string;
  module: ModuleCode;
  locationId: string;
  locationName: string;
  lat: number;
  lng: number;
  coordinateSource: 'VERIFIED_GPS' | 'CENTROID_ESTIMATED';
  status: string;
  reportingPeriod: string;
}

export const OromiaMapView: React.FC<OromiaMapViewProps> = ({
  locations,
  geoJsonBoundaries,
  records,
  currentUser,
  selectedLocationId,
  onSelectLocation,
  heightClass = 'h-[460px]',
  compact = false,
  layerConfig,
  onLayerConfigChange,
  externalModuleFilter,
  externalPeriodFilter,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const geoLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const gridLayerRef = useRef<L.GridLayer | null>(null);

  const googleMapsApiKey = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const canUseGoogleImagery = Boolean(googleMapsApiKey);

  const locMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const [hierarchyFilter, setHierarchyFilter] = useState<HierarchyFilterState>(() =>
    createInitialHierarchyFilter(selectedLocationId, locations)
  );
  const hierarchyFilterRef = useRef(hierarchyFilter);
  hierarchyFilterRef.current = hierarchyFilter;
  const hierarchyResult = useMemo(
    () => evaluateOromiaHierarchyFilter(locations, hierarchyFilter),
    [locations, hierarchyFilter]
  );
  const activeLocId = hierarchyResult.activeAnchorId;
  const selectedUnit = locMap.get(activeLocId) || locMap.get(DEFAULT_OROMIA_REGION_ID) || locations[0];

  const [searchQuery, setSearchQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState<string>(externalModuleFilter || 'ALL');
  const [periodFilter, setPeriodFilter] = useState<string>(externalPeriodFilter || 'ALL');
  const [showBoundaries, setShowBoundaries] = useState(layerConfig?.showBoundaries ?? true);
  const [showVerifiedGps, setShowVerifiedGps] = useState(layerConfig?.showVerifiedGps ?? true);
  const [showEstimatedCentroids, setShowEstimatedCentroids] = useState(
    layerConfig?.showEstimatedCentroids ?? true
  );
  const [showAdminPoints, setShowAdminPoints] = useState(layerConfig?.showAdminPoints ?? true);
  const [showGrid, setShowGrid] = useState(layerConfig?.showGrid ?? true);
  const [clusterMarkers, setClusterMarkers] = useState(layerConfig?.clusterMarkers ?? true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!layerConfig) return;
    if (layerConfig.showBoundaries !== undefined) setShowBoundaries(layerConfig.showBoundaries);
    if (layerConfig.showVerifiedGps !== undefined) setShowVerifiedGps(layerConfig.showVerifiedGps);
    if (layerConfig.showEstimatedCentroids !== undefined)
      setShowEstimatedCentroids(layerConfig.showEstimatedCentroids);
    if (layerConfig.showAdminPoints !== undefined) setShowAdminPoints(layerConfig.showAdminPoints);
    if (layerConfig.showGrid !== undefined) setShowGrid(layerConfig.showGrid);
    if (layerConfig.clusterMarkers !== undefined) setClusterMarkers(layerConfig.clusterMarkers);
  }, [layerConfig]);

  useEffect(() => {
    if (externalModuleFilter !== undefined) setModuleFilter(externalModuleFilter);
  }, [externalModuleFilter]);

  useEffect(() => {
    if (externalPeriodFilter !== undefined) setPeriodFilter(externalPeriodFilter);
  }, [externalPeriodFilter]);

  const updateLayerFlag = <K extends keyof OromiaMapLayerConfig>(key: K, value: boolean) => {
    const next: OromiaMapLayerConfig = {
      showBoundaries,
      showVerifiedGps,
      showEstimatedCentroids,
      showAdminPoints,
      showGrid,
      clusterMarkers,
      [key]: value,
    };
    setShowBoundaries(next.showBoundaries);
    setShowVerifiedGps(next.showVerifiedGps);
    setShowEstimatedCentroids(next.showEstimatedCentroids);
    setShowAdminPoints(next.showAdminPoints);
    setShowGrid(next.showGrid);
    setClusterMarkers(next.clusterMarkers);
    onLayerConfigChange?.(next);
  };
  const [basemapMode, setBasemapMode] = useState<BasemapMode>(() => {
    const isBrowserOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    return canUseGoogleImagery && isBrowserOnline ? 'satellite' : 'offline';
  });
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>(
    () => hierarchyResult.suggestedCamera
  );
  const [zoomLevel, setZoomLevel] = useState(() => hierarchyResult.suggestedCamera.zoom);
  const [mapReady, setMapReady] = useState(false);
  const [liveGpsActive, setLiveGpsActive] = useState(false);
  const [liveGpsFix, setLiveGpsFix] = useState<LiveGpsFix | null>(null);
  const [liveGpsError, setLiveGpsError] = useState<string | null>(null);

  const applyCamera = useCallback((camera: { lat: number; lng: number; zoom: number }) => {
    setMapCenter({ lat: camera.lat, lng: camera.lng });
    setZoomLevel(camera.zoom);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setView([camera.lat, camera.lng], camera.zoom, { animate: true });
    }
  }, []);

  const updateHierarchyFilter = useCallback(
    (
      updater: (prev: HierarchyFilterState) => HierarchyFilterState,
      options?: { notifyParent?: boolean; focusCamera?: boolean }
    ) => {
      const next = updater(hierarchyFilterRef.current);
      setHierarchyFilter(next);
      const evaluated = evaluateOromiaHierarchyFilter(locations, next);
      if (options?.focusCamera !== false) {
        applyCamera(evaluated.suggestedCamera);
      }
      if (options?.notifyParent !== false) {
        onSelectLocation?.(evaluated.activeAnchorId);
      }
    },
    [locations, applyCamera, onSelectLocation]
  );

  useEffect(() => {
    if (!selectedLocationId) return;
    const resolved = resolveHierarchySelectionFromLocationId(selectedLocationId, locMap);
    const prev = hierarchyFilterRef.current;
    if (
      prev.regionId === resolved.regionId &&
      prev.zoneId === resolved.zoneId &&
      prev.woredaId === resolved.woredaId &&
      prev.kebeleId === resolved.kebeleId
    ) {
      return;
    }
    const next: HierarchyFilterState = {
      ...prev,
      regionId: resolved.regionId,
      zoneId: resolved.zoneId,
      woredaId: resolved.woredaId,
      kebeleId: resolved.kebeleId,
    };
    setHierarchyFilter(next);
    const evaluated = evaluateOromiaHierarchyFilter(locations, next);
    applyCamera(evaluated.suggestedCamera);
  }, [selectedLocationId, locMap, locations, applyCamera]);

  // Opt-in real-time GPS tracking (requires explicit user toggle)
  useEffect(() => {
    if (!liveGpsActive) {
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLiveGpsError('Geolocation is unavailable on this device.');
      setLiveGpsActive(false);
      return;
    }
    setLiveGpsError(null);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nextFix: LiveGpsFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
        };
        setLiveGpsFix(nextFix);
      },
      (err) => {
        setLiveGpsError(err.message || 'Unable to acquire GPS fix.');
        setLiveGpsActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [liveGpsActive]);

  // Breadcrumb path up hierarchy
  const breadcrumb = useMemo(() => {
    const chain: LocationUnit[] = [];
    let cur: LocationUnit | undefined = selectedUnit;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? locMap.get(cur.parentId) : undefined;
    }
    return chain;
  }, [selectedUnit, locMap]);

  const childUnits = useMemo(
    () =>
      locations
        .filter((l) => l.parentId === selectedUnit?.id)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [locations, selectedUnit]
  );

  // Strictly redact confidential M15 & HR records from GIS map overlays and CSV summaries
  const authorizedRecords = useMemo(
    () =>
      filterReadableRecords(currentUser, records, locations, true).filter(
        (r) => r.module !== 'M15' && r.confidentiality !== 'CONFIDENTIAL_M15' && r.confidentiality !== 'CONFIDENTIAL_HR'
      ),
    [currentUser, records, locations]
  );

  const availablePeriods = useMemo(
    () => Array.from(new Set(authorizedRecords.map((r) => r.reportingPeriod))).sort(),
    [authorizedRecords]
  );

  const descendantIds = hierarchyResult.descendantIds;

  const filteredRecords = useMemo(() => {
    return authorizedRecords.filter((r) => {
      if (!doesRecordMatchHierarchyResult(r, hierarchyResult)) return false;
      if (moduleFilter !== 'ALL' && r.module !== moduleFilter) return false;
      if (periodFilter !== 'ALL' && r.reportingPeriod !== periodFilter) return false;
      return true;
    });
  }, [authorizedRecords, hierarchyResult, moduleFilter, periodFilter]);

  const visibleAdminUnits = useMemo(
    () =>
      selectVisibleAdminUnitsForMap({
        locations,
        showAdminPoints,
        selectedUnit,
        zoomLevel,
        hierarchyResult,
        isolateFiltered: hierarchyFilter.isolateFiltered,
      }),
    [locations, showAdminPoints, selectedUnit, zoomLevel, hierarchyResult, hierarchyFilter.isolateFiltered]
  );

  const hotspots = useMemo<MapHotspotPoint[]>(() => {
    const pts: MapHotspotPoint[] = [];
    for (const r of filteredRecords) {
      const unit = locMap.get(r.locationId);
      const hasExactGps =
        typeof r.latitude === 'number' &&
        typeof r.longitude === 'number' &&
        r.coordinateSource === 'VERIFIED_GPS';
      const lat = hasExactGps ? r.latitude! : unit?.latitude;
      const lng = hasExactGps ? r.longitude! : unit?.longitude;
      if (typeof lat !== 'number' || typeof lng !== 'number') continue;

      const source: 'VERIFIED_GPS' | 'CENTROID_ESTIMATED' = hasExactGps
        ? 'VERIFIED_GPS'
        : 'CENTROID_ESTIMATED';

      if (source === 'VERIFIED_GPS' && !showVerifiedGps) continue;
      if (source === 'CENTROID_ESTIMATED' && !showEstimatedCentroids) continue;

      pts.push({
        id: r.id,
        title: r.title,
        module: r.module,
        locationId: r.locationId,
        locationName: unit?.name || r.locationId,
        lat,
        lng,
        coordinateSource: source,
        status: r.status,
        reportingPeriod: r.reportingPeriod,
      });
    }
    return pts;
  }, [filteredRecords, locMap, showVerifiedGps, showEstimatedCentroids]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return locations
      .filter(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          (l.afaanOromoName || '').toLowerCase().includes(q) ||
          (l.officialCode || l.code).toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [locations, searchQuery]);

  // Initialize Leaflet Offline Map when Offline Vector basemap is active
  useEffect(() => {
    if (basemapMode !== 'offline') return;
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [mapCenter.lat, mapCenter.lng],
      zoom: zoomLevel,
      minZoom: 5,
      maxZoom: 14,
      zoomControl: false,
      attributionControl: false,
    });

    // Offline Coordinate Graticule Layer (no external HTTP tiles)
    const OfflineGraticuleLayer = L.GridLayer.extend({
      createTile: function (coords: L.Coords) {
        const tile = document.createElement('canvas');
        const size = this.getTileSize();
        tile.width = size.x;
        tile.height = size.y;
        const ctx = tile.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(0, 0, size.x, size.y);
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 1;
          ctx.strokeRect(0, 0, size.x, size.y);
          ctx.fillStyle = '#94a3b8';
          ctx.font = '10px monospace';
          ctx.fillText(`z${coords.z} · ${coords.x},${coords.y}`, 6, 14);
        }
        return tile;
      },
    });

    const graticule = new (OfflineGraticuleLayer as unknown as new () => L.GridLayer)();
    graticule.addTo(map);
    gridLayerRef.current = graticule;

    const geoGroup = L.layerGroup().addTo(map);
    const markerGroup = L.layerGroup().addTo(map);
    geoLayerRef.current = geoGroup;
    markerLayerRef.current = markerGroup;

    map.on('zoomend', () => {
      const c = map.getCenter();
      setMapCenter({ lat: c.lat, lng: c.lng });
      setZoomLevel(map.getZoom());
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      setMapCenter({ lat: c.lat, lng: c.lng });
    });

    mapInstanceRef.current = map;
    setMapReady(true);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      geoLayerRef.current = null;
      markerLayerRef.current = null;
      gridLayerRef.current = null;
    };
  }, [basemapMode]);

  // Toggle offline coordinate grid visibility
  useEffect(() => {
    const map = mapInstanceRef.current;
    const grid = gridLayerRef.current;
    if (!map || !grid || basemapMode !== 'offline') return;
    if (showGrid && !map.hasLayer(grid)) grid.addTo(map);
    if (!showGrid && map.hasLayer(grid)) map.removeLayer(grid);
  }, [showGrid, basemapMode]);

  // Render GeoJSON boundaries + Admin nodes + Hotspots
  useEffect(() => {
    const map = mapInstanceRef.current;
    const geoGroup = geoLayerRef.current;
    const markerGroup = markerLayerRef.current;
    if (!map || !geoGroup || !markerGroup) return;

    geoGroup.clearLayers();
    markerGroup.clearLayers();

    if (showBoundaries && geoJsonBoundaries.features.length > 0) {
      const geoLayer = L.geoJSON(geoJsonBoundaries as unknown as GeoJSON.GeoJsonObject, {
        style: (feature) => {
          const fid = String(feature?.properties?.id || '');
          const level = feature?.properties?.level;
          const isSelected = fid === selectedUnit?.id || fid === selectedUnit?.zoneId;
          const isMatchingZone = !hierarchyResult.isFiltered || hierarchyResult.matchingZoneIds.has(fid);
          if (level === 'REGION') {
            return {
              color: '#0F2942',
              weight: 2,
              dashArray: '6 4',
              fillColor: '#e2e8f0',
              fillOpacity: hierarchyResult.isFiltered && hierarchyFilter.isolateFiltered ? 0.04 : 0.16,
            };
          }
          if (hierarchyResult.isFiltered && hierarchyFilter.isolateFiltered && !isMatchingZone && !isSelected) {
            return {
              color: '#94a3b8',
              weight: 0.7,
              opacity: 0.25,
              fillColor: '#cbd5e1',
              fillOpacity: 0.02,
            };
          }
          const highlight = hierarchyResult.isFiltered && isMatchingZone;
          return {
            color: isSelected || highlight ? '#15803D' : '#1e3a5f',
            weight: isSelected || highlight ? 2.5 : 1.2,
            fillColor: isSelected || highlight ? '#22c55e' : '#3b82f6',
            fillOpacity: isSelected ? 0.26 : highlight ? 0.2 : 0.08,
          };
        },
        onEachFeature: (feature, layer) => {
          const fid = feature?.properties?.id;
          const fname = feature?.properties?.name || 'Oromia Unit';
          const fcode = feature?.properties?.officialCode || feature?.properties?.code || '';
          const bQuality = String(feature?.properties?.boundaryQuality || 'SIMPLIFIED_POLYGON');
          const bLabel =
            bQuality === 'OFFICIAL_POLYGON' ? 'Official Survey Boundary' : 'Illustrative Boundary Envelope (Simplified)';
          const recCount = authorizedRecords.filter(
            (r) => r.zoneId === fid || r.locationId === fid || r.regionId === fid
          ).length;

          layer.bindTooltip(
            `<div style="font-size:11px;"><strong>${escapeHtml(fname)}</strong><br/>Code: ${escapeHtml(fcode)} · Records: ${escapeHtml(recCount)}<br/><span style="color:#64748b;">${escapeHtml(bLabel)}</span></div>`,
            { sticky: true }
          );
          layer.on('click', () => {
            if (fid) {
              const resolved = resolveHierarchySelectionFromLocationId(String(fid), locMap);
              updateHierarchyFilter((prev) => ({
                ...prev,
                regionId: resolved.regionId,
                zoneId: resolved.zoneId,
                woredaId: resolved.woredaId,
                kebeleId: resolved.kebeleId,
              }));
            }
          });
        },
      });
      geoLayer.addTo(geoGroup);
    }

    // Administrative Unit Centroid Nodes (synchronized dynamically with active hierarchy filters)
    if (showAdminPoints) {
      for (const u of visibleAdminUnits) {
        const isSel = u.id === selectedUnit?.id;
        const marker = L.circleMarker([u.latitude!, u.longitude!], {
          radius: isSel ? 8 : u.level === 'ZONE' ? 5.5 : 4.5,
          color: isSel ? '#0F2942' : '#475569',
          weight: isSel ? 2.5 : 1,
          fillColor:
            u.verificationStatus === 'UNVERIFIED'
              ? '#f59e0b'
              : u.level === 'ZONE'
                ? '#0F2942'
                : '#64748b',
          fillOpacity: 0.82,
        });
        marker.bindPopup(
          `<div style="font-size:12px;line-height:1.4;">
            <strong>${escapeHtml(u.name)}</strong><br/>
            <span>Level: ${escapeHtml(u.level)} (${escapeHtml(u.administrativeType || 'ADMIN')})</span><br/>
            <span>Code: ${escapeHtml(u.officialCode || u.code)}</span><br/>
            <span>Status: ${escapeHtml(u.verificationStatus || 'VERIFIED')}</span>
          </div>`
        );
        marker.on('click', () => {
          const resolved = resolveHierarchySelectionFromLocationId(u.id, locMap);
          updateHierarchyFilter((prev) => ({
            ...prev,
            regionId: resolved.regionId,
            zoneId: resolved.zoneId,
            woredaId: resolved.woredaId,
            kebeleId: resolved.kebeleId,
          }));
        });
        marker.addTo(markerGroup);
      }
    }

    // Operational Record Hotspots with Spatial Grid Clustering
    if (clusterMarkers && zoomLevel < 9 && hotspots.length > 0) {
      const cellSize = zoomLevel <= 6 ? 0.55 : 0.25;
      const buckets = new Map<string, MapHotspotPoint[]>();
      for (const h of hotspots) {
        const key = `${Math.round(h.lat / cellSize)}::${Math.round(h.lng / cellSize)}`;
        const arr = buckets.get(key) || [];
        arr.push(h);
        buckets.set(key, arr);
      }

      buckets.forEach((items) => {
        const avgLat = items.reduce((s, x) => s + x.lat, 0) / items.length;
        const avgLng = items.reduce((s, x) => s + x.lng, 0) / items.length;
        if (items.length === 1) {
          const pt = items[0];
          const isGps = pt.coordinateSource === 'VERIFIED_GPS';
          const m = L.circleMarker([pt.lat, pt.lng], {
            radius: 7,
            color: '#ffffff',
            weight: 2,
            fillColor: isGps ? '#15803D' : '#d97706',
            fillOpacity: 0.95,
          });
          m.bindPopup(
            `<div style="font-size:12px;line-height:1.4;">
              <strong>${escapeHtml(pt.title)}</strong><br/>
              <span>${escapeHtml(pt.module)} — ${escapeHtml(MODULE_METADATA[pt.module].shortName)}</span><br/>
              <span>Location: ${escapeHtml(pt.locationName)}</span><br/>
              <span>Position: <b>${isGps ? 'Verified Field GPS' : 'Estimated Centroid (Admin Unit)'}</b></span><br/>
              <span>Status: ${escapeHtml(pt.status)} · Period: ${escapeHtml(pt.reportingPeriod)}</span>
            </div>`
          );
          m.addTo(markerGroup);
        } else {
          const hasOnlyGps = items.every((i) => i.coordinateSource === 'VERIFIED_GPS');
          const breakdown = items.reduce<Record<string, number>>((acc, i) => {
            acc[i.module] = (acc[i.module] || 0) + 1;
            return acc;
          }, {});
          const breakdownText = Object.entries(breakdown)
            .map(([mod, cnt]) => `${mod}: ${cnt}`)
            .join(', ');
          const icon = L.divIcon({
            className: 'bqqu-cluster-icon',
            html: `<div style="background:${hasOnlyGps ? '#15803D' : '#0F2942'};color:#fff;border:2px solid #fff;border-radius:9999px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;box-shadow:0 2px 6px rgba(0,0,0,0.25);">${escapeHtml(items.length)}</div>`,
            iconSize: [28, 28],
          });
          const m = L.marker([avgLat, avgLng], { icon });
          m.bindPopup(
            `<div style="font-size:12px;line-height:1.45;">
              <strong>Cluster (${escapeHtml(items.length)} operational records)</strong><br/>
              <span>Breakdown: ${escapeHtml(breakdownText)}</span><br/>
              <span style="color:#64748b;">Zoom in to inspect individual GPS vs Estimated Centroid markers.</span>
            </div>`
          );
          m.addTo(markerGroup);
        }
      });
    } else {
      for (const pt of hotspots) {
        const isGps = pt.coordinateSource === 'VERIFIED_GPS';
        const m = L.circleMarker([pt.lat, pt.lng], {
          radius: 7,
          color: '#ffffff',
          weight: 2,
          fillColor: isGps ? '#15803D' : '#d97706',
          fillOpacity: 0.95,
        });
        m.bindPopup(
          `<div style="font-size:12px;line-height:1.4;">
            <strong>${escapeHtml(pt.title)}</strong><br/>
            <span>${escapeHtml(pt.module)} — ${escapeHtml(MODULE_METADATA[pt.module].shortName)}</span><br/>
            <span>Location: ${escapeHtml(pt.locationName)}</span><br/>
            <span>Position: <b>${isGps ? 'Verified Field GPS' : 'Estimated Centroid (Admin Unit)'}</b></span><br/>
            <span>Status: ${escapeHtml(pt.status)} · Period: ${escapeHtml(pt.reportingPeriod)}</span>
          </div>`
        );
        m.addTo(markerGroup);
      }
    }
  }, [
    geoJsonBoundaries,
    visibleAdminUnits,
    selectedUnit,
    hierarchyResult,
    hierarchyFilter.isolateFiltered,
    hotspots,
    authorizedRecords,
    showBoundaries,
    showAdminPoints,
    clusterMarkers,
    zoomLevel,
    basemapMode,
    liveGpsFix,
    locMap,
    updateHierarchyFilter,
  ]);

  const handleSelectUnit = (loc: LocationUnit) => {
    const resolved = resolveHierarchySelectionFromLocationId(loc.id, locMap);
    updateHierarchyFilter((prev) => ({
      ...prev,
      regionId: resolved.regionId,
      zoneId: resolved.zoneId,
      woredaId: resolved.woredaId,
      kebeleId: resolved.kebeleId,
    }));
  };

  const handleFitOromia = () => {
    updateHierarchyFilter((prev) => ({
      ...prev,
      regionId: DEFAULT_OROMIA_REGION_ID,
      zoneId: 'ALL',
      woredaId: 'ALL',
      kebeleId: 'ALL',
    }));
  };

  const handleClearHierarchyFilters = () => {
    updateHierarchyFilter(() => createInitialHierarchyFilter(DEFAULT_OROMIA_REGION_ID, locations));
  };

  const handleZoomIn = () => {
    if (basemapMode === 'offline') {
      mapInstanceRef.current?.zoomIn();
    } else {
      setZoomLevel((z) => Math.min(20, z + 1));
    }
  };

  const handleZoomOut = () => {
    if (basemapMode === 'offline') {
      mapInstanceRef.current?.zoomOut();
    } else {
      setZoomLevel((z) => Math.max(5, z - 1));
    }
  };

  const handleResetFilters = () => {
    setModuleFilter('ALL');
    setPeriodFilter('ALL');
    setSearchQuery('');
    setShowBoundaries(true);
    setShowVerifiedGps(true);
    setShowEstimatedCentroids(true);
    setShowAdminPoints(true);
    setClusterMarkers(true);
    handleClearHierarchyFilters();
  };

  const handleExportGeoSummary = () => {
    const headers = [
      'Unit ID',
      'Official Code',
      'Name',
      'Level',
      'Classification',
      'Verification',
      'Latitude',
      'Longitude',
      'Coordinate Quality',
      'Authorized Records',
    ];
    const rows = locations.map((l) => {
      const count = authorizedRecords.filter(
        (r) => r.locationId === l.id || r.zoneId === l.id || r.woredaId === l.id || r.regionId === l.id
      ).length;
      return [
        l.id,
        l.officialCode || l.code,
        l.name,
        l.level,
        l.administrativeType || l.level,
        l.verificationStatus || 'VERIFIED',
        l.latitude ?? '',
        l.longitude ?? '',
        l.coordinateQuality || 'MISSING',
        count,
      ];
    });
    triggerFileDownload(
      `bqqu-oromia-geo-summary-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsvString(headers, rows),
      'text/csv;charset=utf-8'
    );
  };

  const moduleBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of filteredRecords) {
      counts[r.module] = (counts[r.module] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [filteredRecords]);

  const canExport = getRoleProfile(currentUser.roleCode).canExportData;

  return (
    <div
      className={`bqqu-offline-map rounded-xl border border-slate-200 bg-white ${
        isFullscreen ? 'fixed inset-3 z-50 flex flex-col overflow-hidden shadow-2xl' : 'relative isolate'
      }`}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Compass className="h-4 w-4 text-[#0F2942]" />
          <span className="text-sm font-semibold text-[#0F2942]">
            {basemapMode === 'offline' ? 'Oromia Offline Interactive GIS' : 'Oromia Google Satellite & Offline GIS'}
          </span>
          <span className="text-xs text-slate-500">
            ·{' '}
            {basemapMode === 'satellite'
              ? 'Real-Time Google Satellite'
              : basemapMode === 'hybrid'
                ? 'Real-Time Google Hybrid'
                : mapReady
                  ? 'Offline Vector + Local GeoJSON Ready'
                  : 'Initializing...'}{' '}
            · Boundaries {geoJsonBoundaries.version || '2025.12'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Basemap Switcher */}
          <div className="inline-flex overflow-hidden rounded border border-slate-300 bg-white">
            <button
              type="button"
              onClick={() => setBasemapMode('satellite')}
              title="Real-time Google Satellite Imagery"
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium ${
                basemapMode === 'satellite'
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Satellite className="h-3 w-3" /> Satellite
            </button>
            <button
              type="button"
              onClick={() => setBasemapMode('hybrid')}
              title="Real-time Google Satellite + Labels"
              className={`border-l border-slate-300 px-2 py-1 text-xs font-medium ${
                basemapMode === 'hybrid'
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Hybrid
            </button>
            <button
              type="button"
              onClick={() => setBasemapMode('offline')}
              title="100% Offline Vector Grid + Local GeoJSON"
              className={`inline-flex items-center gap-1 border-l border-slate-300 px-2 py-1 text-xs font-medium ${
                basemapMode === 'offline'
                  ? 'bg-[#15803D] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Layers className="h-3 w-3" /> Offline Vector
            </button>
          </div>

          <button
            type="button"
            onClick={() => setLiveGpsActive((v) => !v)}
            title={liveGpsActive ? 'Stop live GPS tracking' : 'Track my live GPS position'}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium whitespace-nowrap ${
              liveGpsActive
                ? 'border-sky-600 bg-sky-600 text-white hover:bg-sky-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Navigation className="h-3 w-3" /> {liveGpsActive ? 'GPS Live' : 'My GPS'}
          </button>

          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom in"
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom out"
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitOromia}
            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            Fit Oromia
          </button>
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
          {canExport && (
            <button
              type="button"
              onClick={handleExportGeoSummary}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <Download className="h-3 w-3" /> Export CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsFullscreen((v) => !v);
              setTimeout(() => mapInstanceRef.current?.invalidateSize(), 150);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Filter & Search Bar (search stays accessible in compact Home mini-map) */}
      <div className="relative z-20 flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 text-xs">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            aria-label="Search Oromia Zone, Woreda, Kebele or P-Code"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Zone, Woreda, Kebele or P-Code..."
            className="w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none"
          />
          {searchMatches.length > 0 && (
            <div className="absolute left-0 top-full z-30 mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg">
              {searchMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    handleSelectUnit(m);
                    setSearchQuery('');
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-slate-50"
                >
                  <span className="font-medium text-slate-800">{m.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {m.level} · {m.officialCode || m.code}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {!compact && (
          <>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
            >
              <option value="ALL">All Authorized Modules</option>
              {Object.values(MODULE_METADATA)
                .filter((m) => m.code !== 'M15' || getRoleProfile(currentUser.roleCode).canAccessM15Confidential)
                .map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.code}: {m.shortName}
                  </option>
                ))}
            </select>

            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
            >
              <option value="ALL">All Periods</option>
              {availablePeriods.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-3 pl-1 text-[11px] text-slate-700">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBoundaries}
                  onChange={(e) => updateLayerFlag('showBoundaries', e.target.checked)}
                />
                Polygons
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showVerifiedGps}
                  onChange={(e) => updateLayerFlag('showVerifiedGps', e.target.checked)}
                />
                Verified GPS
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showEstimatedCentroids}
                  onChange={(e) => updateLayerFlag('showEstimatedCentroids', e.target.checked)}
                />
                Est. Centroids
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={clusterMarkers}
                  onChange={(e) => updateLayerFlag('clusterMarkers', e.target.checked)}
                />
                Cluster
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => updateLayerFlag('showGrid', e.target.checked)}
                />
                Grid
              </label>
            </div>
          </>
        )}
      </div>

      {/* Dynamic Oromia Regional State Hierarchical Filter Bar */}
      <div className="relative z-10 border-b border-slate-200 bg-slate-50/60 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-[#0F2942] whitespace-nowrap">
            <Filter className="h-3.5 w-3.5 text-[#15803D]" /> Oromia Hierarchy:
          </span>

          <select
            aria-label="Filter by Oromia Region"
            value={hierarchyFilter.regionId}
            onChange={(e) =>
              updateHierarchyFilter((prev) => ({
                ...prev,
                regionId: e.target.value || DEFAULT_OROMIA_REGION_ID,
                zoneId: 'ALL',
                woredaId: 'ALL',
                kebeleId: 'ALL',
              }))
            }
            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
          >
            {hierarchyResult.regionOptions.length === 0 ? (
              <option value={DEFAULT_OROMIA_REGION_ID}>Oromia Regional State (ET04)</option>
            ) : (
              hierarchyResult.regionOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.officialCode || r.code})
                </option>
              ))
            )}
          </select>

          <select
            aria-label="Filter by Oromia Zone"
            value={hierarchyFilter.zoneId}
            onChange={(e) => {
              const nextZone = e.target.value;
              updateHierarchyFilter((prev) => ({
                ...prev,
                zoneId: nextZone,
                woredaId: 'ALL',
                kebeleId: 'ALL',
              }));
            }}
            className="max-w-[210px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
          >
            <option value="ALL">All Zones ({hierarchyResult.zoneOptions.length})</option>
            {hierarchyResult.zoneOptions.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
                {z.administrativeType === 'SPECIAL_ZONE' ? ' (Special)' : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Oromia Woreda"
            value={hierarchyFilter.woredaId}
            onChange={(e) => {
              const nextWoreda = e.target.value;
              if (nextWoreda === 'ALL') {
                updateHierarchyFilter((prev) => ({
                  ...prev,
                  woredaId: 'ALL',
                  kebeleId: 'ALL',
                }));
              } else {
                const resolved = resolveHierarchySelectionFromLocationId(nextWoreda, locMap);
                updateHierarchyFilter((prev) => ({
                  ...prev,
                  regionId: resolved.regionId,
                  zoneId: resolved.zoneId,
                  woredaId: resolved.woredaId,
                  kebeleId: 'ALL',
                }));
              }
            }}
            className="max-w-[220px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
          >
            <option value="ALL">All Woredas ({hierarchyResult.woredaOptions.length})</option>
            {hierarchyResult.woredaOptions.map((w) => {
              const parentZone = w.zoneId ? locMap.get(w.zoneId)?.name : undefined;
              return (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {hierarchyFilter.zoneId === 'ALL' && parentZone ? ` (${parentZone})` : ''}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Filter by Oromia Kebele"
            value={hierarchyFilter.kebeleId}
            onChange={(e) => {
              const nextKebele = e.target.value;
              if (nextKebele === 'ALL') {
                updateHierarchyFilter((prev) => ({
                  ...prev,
                  kebeleId: 'ALL',
                }));
              } else {
                const resolved = resolveHierarchySelectionFromLocationId(nextKebele, locMap);
                updateHierarchyFilter((prev) => ({
                  ...prev,
                  regionId: resolved.regionId,
                  zoneId: resolved.zoneId,
                  woredaId: resolved.woredaId,
                  kebeleId: resolved.kebeleId,
                }));
              }
            }}
            disabled={hierarchyResult.kebeleOptions.length === 0}
            className="max-w-[210px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="ALL">
              {hierarchyResult.kebeleOptions.length > 0
                ? `All Kebeles (${hierarchyResult.kebeleOptions.length})`
                : 'No Kebeles in Scope'}
            </option>
            {hierarchyResult.kebeleOptions.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>

          {!compact && (
            <>
              <select
                aria-label="Filter by Administrative Classification"
                value={hierarchyFilter.adminType}
                onChange={(e) =>
                  updateHierarchyFilter((prev) => ({
                    ...prev,
                    adminType: e.target.value as 'ALL' | LocationAdminClassification,
                  }))
                }
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value="ALL">All Classifications</option>
                {hierarchyResult.adminTypeOptions.map((t) => (
                  <option key={t} value={t}>
                    {formatAdminClassificationLabel(t)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Verification Status"
                value={hierarchyFilter.verificationStatus}
                onChange={(e) =>
                  updateHierarchyFilter((prev) => ({
                    ...prev,
                    verificationStatus: e.target.value as HierarchyFilterState['verificationStatus'],
                  }))
                }
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value="ALL">All Verification</option>
                <option value="VERIFIED">Verified (OPDB)</option>
                <option value="UNVERIFIED">Pending Verification</option>
                <option value="CONTESTED">Contested</option>
              </select>

              <select
                aria-label="Filter by Rural or Urban Scope"
                value={hierarchyFilter.ruralUrban}
                onChange={(e) =>
                  updateHierarchyFilter((prev) => ({
                    ...prev,
                    ruralUrban: e.target.value as HierarchyFilterState['ruralUrban'],
                  }))
                }
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value="ALL">Rural &amp; Urban</option>
                <option value="RURAL">Rural</option>
                <option value="URBAN">Urban</option>
                <option value="MIXED">Mixed</option>
              </select>

              <label className="inline-flex cursor-pointer items-center gap-1 pl-1 text-[11px] font-medium text-slate-700 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={hierarchyFilter.isolateFiltered}
                  onChange={(e) =>
                    updateHierarchyFilter(
                      (prev) => ({ ...prev, isolateFiltered: e.target.checked }),
                      { notifyParent: false, focusCamera: false }
                    )
                  }
                />
                Isolate on Map
              </label>
            </>
          )}

          <div className="ml-auto flex items-center gap-2 text-[11px] text-slate-600">
            <span className="font-medium text-[#0F2942] whitespace-nowrap">
              {hierarchyResult.matchingUnits.length} units · {hotspots.length} hotspots
            </span>
            {hierarchyResult.isFiltered && (
              <button
                type="button"
                onClick={handleClearHierarchyFilters}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <X className="h-3 w-3" /> Clear Scope
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Split: Map Viewport (Google Satellite/Hybrid or Offline Leaflet) + Drill-Down Inspector */}
      <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-3' : 'lg:grid-cols-12'} ${isFullscreen ? 'min-h-0 flex-1 overflow-hidden' : ''}`}>
        <div className={`flex min-w-0 flex-col ${compact ? 'lg:col-span-2' : 'lg:col-span-8'} ${isFullscreen ? 'min-h-0' : ''}`}>
          <div className={`relative isolate w-full overflow-hidden bg-slate-50 ${isFullscreen ? 'min-h-[320px] flex-1' : heightClass}`}>
            {basemapMode === 'offline' ? (
              <div ref={mapContainerRef} className="h-full w-full" />
            ) : (
              <GoogleSatelliteMapView
                apiKey={googleMapsApiKey}
                mapType={basemapMode}
                center={mapCenter}
                zoom={zoomLevel}
                onCameraChange={(nextCenter, nextZoom) => {
                  setMapCenter(nextCenter);
                  setZoomLevel(nextZoom);
                }}
                locations={locations}
                visibleAdminUnits={visibleAdminUnits}
                geoJsonBoundaries={geoJsonBoundaries}
                selectedUnit={selectedUnit}
                descendantIds={descendantIds}
                matchingZoneIds={hierarchyResult.matchingZoneIds}
                isHierarchyFiltered={hierarchyResult.isFiltered}
                isolateFiltered={hierarchyFilter.isolateFiltered}
                authorizedRecordsCountByUnit={{}}
                hotspots={hotspots}
                showBoundaries={showBoundaries}
                showAdminPoints={showAdminPoints}
                clusterMarkers={clusterMarkers}
                liveGpsFix={liveGpsFix}
                onSelectLocation={(fid) => {
                  const resolved = resolveHierarchySelectionFromLocationId(fid, locMap);
                  updateHierarchyFilter((prev) => ({
                    ...prev,
                    regionId: resolved.regionId,
                    zoneId: resolved.zoneId,
                    woredaId: resolved.woredaId,
                    kebeleId: resolved.kebeleId,
                  }));
                }}
                onFallbackToOffline={() => setBasemapMode('offline')}
              />
            )}
          </div>

          {/* Docked Map Legend */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-slate-200 bg-slate-50/90 px-3 py-2 text-[11px] text-slate-700">
            <div className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942]">
              {basemapMode === 'offline' ? (
                <Layers className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Satellite className="h-3.5 w-3.5 shrink-0 text-sky-700" />
              )}
              <span>
                {basemapMode === 'satellite'
                  ? 'Legend (Google Real-Time Satellite)'
                  : basemapMode === 'hybrid'
                    ? 'Legend (Google Satellite + Labels)'
                    : 'Legend (100% Offline)'}
              </span>
              {liveGpsFix && (
                <span className="ml-1 font-mono text-[10px] font-normal text-sky-700">
                  · Live GPS: {liveGpsFix.lat.toFixed(4)}, {liveGpsFix.lng.toFixed(4)}
                </span>
              )}
              {liveGpsError && (
                <span className="ml-1 text-[10px] font-normal text-amber-700">· {liveGpsError}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#15803D]" /> Verified Field GPS
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#d97706]" /> Est. Admin Centroid
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#0F2942]" /> Zone / Cluster
              </span>
              {liveGpsFix && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" /> Live GPS
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Drill-Down Panel */}
        <div className={`border-t border-slate-200 bg-slate-50/70 p-4 lg:border-l lg:border-t-0 ${compact ? 'lg:col-span-1' : 'lg:col-span-4'} overflow-y-auto ${isFullscreen ? 'max-h-[45vh] lg:max-h-none' : 'max-h-[520px]'}`}>
          {/* Hierarchy Breadcrumb */}
          <div className="mb-3 flex flex-wrap items-center gap-1 text-xs">
            {breadcrumb.map((b, idx) => (
              <React.Fragment key={b.id}>
                {idx > 0 && <span className="text-slate-400">/</span>}
                <button
                  type="button"
                  onClick={() => handleSelectUnit(b)}
                  className={`font-medium hover:underline ${
                    b.id === selectedUnit?.id ? 'text-[#0F2942] font-semibold' : 'text-slate-600'
                  }`}
                >
                  {b.name}
                </button>
              </React.Fragment>
            ))}
          </div>

          {selectedUnit && (
            <div className="space-y-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">
                  {selectedUnit.level} · {selectedUnit.administrativeType || 'ADMIN'} ·{' '}
                  <span className="font-mono">{selectedUnit.officialCode || selectedUnit.code}</span>
                </div>
                <div className="mt-0.5 text-base font-bold text-[#0F2942]">{selectedUnit.name}</div>
                {selectedUnit.afaanOromoName && (
                  <div className="text-xs text-slate-600">Afaan Oromo: {selectedUnit.afaanOromoName}</div>
                )}

                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2.5 text-center">
                  <div>
                    <div className="text-[11px] text-slate-500">Children</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {childUnits.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Records</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-emerald-700">
                      {filteredRecords.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Hotspots</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-[#0F2942]">
                      {hotspots.length}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] text-slate-600 space-y-0.5">
                  <div>
                    Verification:{' '}
                    <span className="font-semibold text-slate-800">
                      {selectedUnit.verificationStatus || 'VERIFIED'}
                    </span>
                  </div>
                  <div>
                    Coordinates:{' '}
                    <span className="font-mono">
                      {selectedUnit.latitude?.toFixed(3) ?? '—'}, {selectedUnit.longitude?.toFixed(3) ?? '—'}
                    </span>{' '}
                    ({selectedUnit.coordinateQuality || 'MISSING'})
                  </div>
                  <div>
                    Polygon Source:{' '}
                    <span className="font-medium text-slate-700">
                      {geoJsonBoundaries.features.find((f) => f.properties?.id === selectedUnit.id)?.properties
                        ?.boundaryQuality === 'OFFICIAL_POLYGON'
                        ? 'Official Survey Boundary'
                        : 'Simplified Illustrative Envelope'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Module Breakdown */}
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="mb-2 text-xs font-semibold text-[#0F2942]">
                  Authorized Operational Coverage
                </div>
                {moduleBreakdown.length === 0 ? (
                  <div className="text-xs text-slate-500">No authorized records in this boundary & filter.</div>
                ) : (
                  <div className="space-y-1.5">
                    {moduleBreakdown.slice(0, 6).map(([mod, cnt]) => (
                      <div key={mod} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">
                          {mod} · {MODULE_METADATA[mod as ModuleCode]?.shortName}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">{cnt}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Filtered Hierarchy Matches (when attribute filter active) */}
              {hierarchyResult.hasAttributeFilter && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
                  <div className="mb-2 text-xs font-semibold text-[#0F2942]">
                    Filtered Hierarchy Matches ({hierarchyResult.matchingUnits.length})
                  </div>
                  {hierarchyResult.matchingUnits.length === 0 ? (
                    <div className="text-xs text-slate-500">
                      No administrative units match the active hierarchy filters.
                    </div>
                  ) : (
                    <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                      {hierarchyResult.matchingUnits.slice(0, 60).map((m) => (
                        <button
                          key={`match-${m.id}`}
                          type="button"
                          onClick={() => handleSelectUnit(m)}
                          className="flex w-full items-center justify-between rounded bg-white px-2 py-1.5 text-left text-xs hover:bg-slate-100"
                        >
                          <span className="truncate font-medium text-slate-800">{m.name}</span>
                          <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500">
                            {m.level} · {m.officialCode || m.code}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Child Drill-down List */}
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="mb-2 text-xs font-semibold text-[#0F2942]">
                  Sub-Units ({childUnits.length})
                </div>
                {childUnits.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    Leaf unit reached (or sub-units awaiting official import).
                  </div>
                ) : (
                  <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                    {childUnits.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectUnit(c)}
                        className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-slate-100"
                      >
                        <span className="font-medium text-slate-800 truncate">{c.name}</span>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0 ml-2">
                          {c.officialCode || c.code}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
