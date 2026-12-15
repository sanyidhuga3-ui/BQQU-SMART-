/// <reference types="google.maps" />
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, Compass, Layers, Satellite } from 'lucide-react';
import type {
  GeoJSONFeatureCollection,
  LocationUnit,
  ModuleCode,
} from '../types/bqqu';
import { MODULE_METADATA } from '../lib/validation';

export interface SatelliteHotspotPoint {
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

export interface LiveGpsFix {
  lat: number;
  lng: number;
  accuracy?: number;
  timestamp: number;
}

interface GoogleSatelliteMapViewProps {
  apiKey: string;
  mapType: 'satellite' | 'hybrid';
  center: { lat: number; lng: number };
  zoom: number;
  onCameraChange: (center: { lat: number; lng: number }, zoom: number) => void;
  locations: LocationUnit[];
  visibleAdminUnits?: LocationUnit[];
  geoJsonBoundaries: GeoJSONFeatureCollection;
  selectedUnit?: LocationUnit;
  descendantIds: Set<string>;
  matchingZoneIds?: Set<string>;
  isHierarchyFiltered?: boolean;
  isolateFiltered?: boolean;
  authorizedRecordsCountByUnit: Record<string, number>;
  hotspots: SatelliteHotspotPoint[];
  showBoundaries: boolean;
  showAdminPoints: boolean;
  clusterMarkers: boolean;
  liveGpsFix: LiveGpsFix | null;
  onSelectLocation?: (locationId: string) => void;
  onFallbackToOffline: () => void;
}

type InfoTarget =
  | { kind: 'hotspot'; point: SatelliteHotspotPoint }
  | { kind: 'cluster'; items: SatelliteHotspotPoint[]; lat: number; lng: number }
  | { kind: 'admin'; unit: LocationUnit }
  | { kind: 'live_gps'; fix: LiveGpsFix };

const OromiaGeoJsonDataLayer: React.FC<{
  geoJsonBoundaries: GeoJSONFeatureCollection;
  showBoundaries: boolean;
  selectedUnit?: LocationUnit;
  matchingZoneIds?: Set<string>;
  isHierarchyFiltered?: boolean;
  isolateFiltered?: boolean;
  onSelectLocation?: (locationId: string) => void;
}> = ({
  geoJsonBoundaries,
  showBoundaries,
  selectedUnit,
  matchingZoneIds,
  isHierarchyFiltered,
  isolateFiltered,
  onSelectLocation,
}) => {
  const map = useMap();
  const dataLayerRef = useRef<google.maps.Data | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  onSelectRef.current = onSelectLocation;

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Data) return;

    const dataLayer = new google.maps.Data();
    dataLayerRef.current = dataLayer;

    const clickListener = dataLayer.addListener('click', (event: google.maps.Data.MouseEvent) => {
      const fid = event.feature?.getProperty('id');
      if (typeof fid === 'string' && fid) {
        onSelectRef.current?.(fid);
      }
    });

    if (showBoundaries && geoJsonBoundaries.features.length > 0) {
      try {
        dataLayer.addGeoJson(geoJsonBoundaries as unknown as object);
      } catch {
        // Ignore invalid GeoJSON envelope silently while keeping imagery operational
      }
      dataLayer.setMap(map);
    } else {
      dataLayer.setMap(null);
    }

    return () => {
      clickListener.remove();
      dataLayer.setMap(null);
      dataLayerRef.current = null;
    };
  }, [map, geoJsonBoundaries, showBoundaries]);

  useEffect(() => {
    const dataLayer = dataLayerRef.current;
    if (!dataLayer) return;

    dataLayer.setStyle((feature: google.maps.Data.Feature) => {
      const fid = String(feature.getProperty('id') || '');
      const level = feature.getProperty('level');
      const isSelected = fid === selectedUnit?.id || fid === selectedUnit?.zoneId;
      const isMatchingZone = !isHierarchyFiltered || Boolean(matchingZoneIds?.has(fid));

      if (level === 'REGION') {
        return {
          strokeColor: '#FFFFFF',
          strokeOpacity: isHierarchyFiltered && isolateFiltered ? 0.65 : 0.9,
          strokeWeight: 2,
          fillColor: '#0F2942',
          fillOpacity: isHierarchyFiltered && isolateFiltered ? 0.02 : 0.06,
          clickable: true,
        };
      }

      if (isHierarchyFiltered && isolateFiltered && !isMatchingZone && !isSelected) {
        return {
          strokeColor: '#94A3B8',
          strokeOpacity: 0.2,
          strokeWeight: 0.8,
          fillColor: '#0F2942',
          fillOpacity: 0.01,
          clickable: true,
        };
      }

      const highlightMatch = isHierarchyFiltered && isMatchingZone;
      return {
        strokeColor: isSelected || highlightMatch ? '#4ADE80' : '#38BDF8',
        strokeOpacity: isSelected || highlightMatch ? 1 : 0.85,
        strokeWeight: isSelected || highlightMatch ? 3 : 1.5,
        fillColor: isSelected || highlightMatch ? '#22C55E' : '#0EA5E9',
        fillOpacity: isSelected ? 0.26 : highlightMatch ? 0.2 : 0.08,
        clickable: true,
      };
    });
  }, [selectedUnit, showBoundaries, geoJsonBoundaries, matchingZoneIds, isHierarchyFiltered, isolateFiltered]);

  return null;
};

const SatelliteMapInner: React.FC<
  Omit<GoogleSatelliteMapViewProps, 'apiKey'>
> = ({
  mapType,
  center,
  zoom,
  onCameraChange,
  locations,
  visibleAdminUnits: visibleAdminUnitsOverride,
  geoJsonBoundaries,
  selectedUnit,
  descendantIds,
  matchingZoneIds,
  isHierarchyFiltered,
  isolateFiltered,
  hotspots,
  showBoundaries,
  showAdminPoints,
  clusterMarkers,
  liveGpsFix,
  onSelectLocation,
  onFallbackToOffline,
}) => {
  const loadingStatus = useApiLoadingStatus();
  const [activeTarget, setActiveTarget] = useState<InfoTarget | null>(null);
  const onCameraChangeRef = useRef(onCameraChange);
  onCameraChangeRef.current = onCameraChange;

  const visibleAdminUnits = useMemo(() => {
    if (!showAdminPoints) return [];
    if (visibleAdminUnitsOverride) return visibleAdminUnitsOverride;
    return locations.filter((l) => {
      if (typeof l.latitude !== 'number' || typeof l.longitude !== 'number') return false;
      if (l.level === 'ZONE') return true;
      if (l.level === 'WOREDA') {
        if (selectedUnit?.level === 'ZONE' && l.parentId === selectedUnit.id) return true;
        if (
          (selectedUnit?.level === 'WOREDA' || selectedUnit?.level === 'KEBELE') &&
          l.id === (selectedUnit.woredaId || selectedUnit.id)
        ) {
          return true;
        }
        return zoom >= 8 && descendantIds.has(l.id);
      }
      if (l.level === 'KEBELE') {
        if (selectedUnit?.level === 'WOREDA' && l.parentId === selectedUnit.id) return true;
        if (selectedUnit?.level === 'KEBELE' && l.parentId === selectedUnit.parentId) return true;
        return zoom >= 10 && descendantIds.has(l.id);
      }
      return false;
    });
  }, [locations, visibleAdminUnitsOverride, showAdminPoints, selectedUnit, zoom, descendantIds]);

  const clusteredHotspots = useMemo(() => {
    if (!(clusterMarkers && zoom < 9 && hotspots.length > 0)) {
      return hotspots.map((pt) => ({
        kind: 'single' as const,
        key: `hs-${pt.id}`,
        point: pt,
      }));
    }

    const cellSize = zoom <= 6 ? 0.55 : 0.25;
    const buckets: Record<string, SatelliteHotspotPoint[]> = {};
    for (const h of hotspots) {
      const bucketKey = `${Math.round(h.lat / cellSize)}::${Math.round(h.lng / cellSize)}`;
      if (!buckets[bucketKey]) buckets[bucketKey] = [];
      buckets[bucketKey].push(h);
    }

    return Object.entries(buckets).map(([bucketKey, items]) => {
      if (items.length === 1) {
        return {
          kind: 'single' as const,
          key: `hs-${items[0].id}`,
          point: items[0],
        };
      }
      const lat = items.reduce((sum, x) => sum + x.lat, 0) / items.length;
      const lng = items.reduce((sum, x) => sum + x.lng, 0) / items.length;
      return {
        kind: 'cluster' as const,
        key: `cl-${bucketKey}`,
        items,
        lat,
        lng,
      };
    });
  }, [clusterMarkers, zoom, hotspots]);

  const handleOpenInfo = useCallback((target: InfoTarget) => {
    setActiveTarget(target);
  }, []);

  if (loadingStatus === APILoadingStatus.FAILED || loadingStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-slate-900/95 p-6 text-center text-white">
        <AlertTriangle className="h-8 w-8 text-amber-400" />
        <div className="max-w-md space-y-1">
          <div className="text-sm font-semibold">Live Google Satellite Imagery Unavailable</div>
          <p className="text-xs text-slate-300">
            Check internet connectivity, API key referrer permissions, or Maps Platform quota. Offline Oromia
            Vector GIS remains 100% operational.
          </p>
        </div>
        <button
          type="button"
          onClick={onFallbackToOffline}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Layers className="h-3.5 w-3.5" /> Switch to Offline Vector GIS
        </button>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        mapTypeId={mapType}
        center={center}
        zoom={zoom}
        minZoom={5}
        maxZoom={20}
        gestureHandling="greedy"
        disableDefaultUI
        scaleControl
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
        onCameraChanged={(ev) => {
          onCameraChangeRef.current(ev.detail.center, ev.detail.zoom);
        }}
      >
        <OromiaGeoJsonDataLayer
          geoJsonBoundaries={geoJsonBoundaries}
          showBoundaries={showBoundaries}
          selectedUnit={selectedUnit}
          matchingZoneIds={matchingZoneIds}
          isHierarchyFiltered={isHierarchyFiltered}
          isolateFiltered={isolateFiltered}
          onSelectLocation={onSelectLocation}
        />

        {/* Administrative Zone / Woreda / Kebele Nodes */}
        {visibleAdminUnits.map((u) => {
          const isSel = u.id === selectedUnit?.id;
          const sizePx = isSel ? 15 : u.level === 'ZONE' ? 11 : 8;
          const bg =
            u.verificationStatus === 'UNVERIFIED'
              ? '#f59e0b'
              : u.level === 'ZONE'
                ? '#0F2942'
                : '#475569';
          return (
            <AdvancedMarker
              key={`admin-${u.id}`}
              position={{ lat: u.latitude!, lng: u.longitude! }}
              title={u.name}
              onClick={() => {
                onSelectLocation?.(u.id);
                handleOpenInfo({ kind: 'admin', unit: u });
              }}
            >
              <div
                style={{
                  width: sizePx,
                  height: sizePx,
                  background: bg,
                  border: `${isSel ? 2.5 : 1.5}px solid #ffffff`,
                  borderRadius: '9999px',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                  cursor: 'pointer',
                }}
              />
            </AdvancedMarker>
          );
        })}

        {/* Operational Record Hotspots & Spatial Clusters */}
        {clusteredHotspots.map((entry) => {
          if (entry.kind === 'cluster') {
            const hasOnlyGps = entry.items.every((i) => i.coordinateSource === 'VERIFIED_GPS');
            return (
              <AdvancedMarker
                key={entry.key}
                position={{ lat: entry.lat, lng: entry.lng }}
                title={`Cluster (${entry.items.length} records)`}
                onClick={() =>
                  handleOpenInfo({ kind: 'cluster', items: entry.items, lat: entry.lat, lng: entry.lng })
                }
              >
                <div
                  style={{
                    background: hasOnlyGps ? '#15803D' : '#0F2942',
                    color: '#ffffff',
                    border: '2px solid #ffffff',
                    borderRadius: '9999px',
                    width: 28,
                    height: 28,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: 11,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.4)',
                    cursor: 'pointer',
                  }}
                >
                  {entry.items.length}
                </div>
              </AdvancedMarker>
            );
          }

          const pt = entry.point;
          const isGps = pt.coordinateSource === 'VERIFIED_GPS';
          return (
            <AdvancedMarker
              key={entry.key}
              position={{ lat: pt.lat, lng: pt.lng }}
              title={pt.title}
              onClick={() => handleOpenInfo({ kind: 'hotspot', point: pt })}
            >
              <div
                style={{
                  width: 14,
                  height: 14,
                  background: isGps ? '#15803D' : '#d97706',
                  border: '2px solid #ffffff',
                  borderRadius: '9999px',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
                  cursor: 'pointer',
                }}
              />
            </AdvancedMarker>
          );
        })}

        {/* Opt-In Live GPS Device Position Marker */}
        {liveGpsFix && (
          <AdvancedMarker
            position={{ lat: liveGpsFix.lat, lng: liveGpsFix.lng }}
            title="Live Field GPS Position"
            onClick={() => handleOpenInfo({ kind: 'live_gps', fix: liveGpsFix })}
          >
            <div className="relative flex h-5 w-5 items-center justify-center">
              <span className="absolute inline-flex h-5 w-5 animate-ping rounded-full bg-sky-400 opacity-75" />
              <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-500 shadow" />
            </div>
          </AdvancedMarker>
        )}

        {/* Active InfoWindow */}
        {activeTarget && (
          <InfoWindow
            position={
              activeTarget.kind === 'hotspot'
                ? { lat: activeTarget.point.lat, lng: activeTarget.point.lng }
                : activeTarget.kind === 'cluster'
                  ? { lat: activeTarget.lat, lng: activeTarget.lng }
                  : activeTarget.kind === 'admin'
                    ? { lat: activeTarget.unit.latitude!, lng: activeTarget.unit.longitude! }
                    : { lat: activeTarget.fix.lat, lng: activeTarget.fix.lng }
            }
            pixelOffset={[0, -14]}
            maxWidth={280}
            onCloseClick={() => setActiveTarget(null)}
          >
            <div className="space-y-1 text-xs text-slate-800">
              {activeTarget.kind === 'hotspot' && (
                <>
                  <div className="font-bold text-[#0F2942]">{activeTarget.point.title}</div>
                  <div>
                    {activeTarget.point.module} — {MODULE_METADATA[activeTarget.point.module].shortName}
                  </div>
                  <div>Location: {activeTarget.point.locationName}</div>
                  <div>
                    Position:{' '}
                    <b>
                      {activeTarget.point.coordinateSource === 'VERIFIED_GPS'
                        ? 'Verified Field GPS'
                        : 'Estimated Centroid (Admin Unit)'}
                    </b>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Status: {activeTarget.point.status} · Period: {activeTarget.point.reportingPeriod}
                  </div>
                </>
              )}
              {activeTarget.kind === 'cluster' && (
                <>
                  <div className="font-bold text-[#0F2942]">
                    Cluster ({activeTarget.items.length} operational records)
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Zoom in past level 9 to inspect individual field GPS vs centroid markers.
                  </div>
                </>
              )}
              {activeTarget.kind === 'admin' && (
                <>
                  <div className="font-bold text-[#0F2942]">{activeTarget.unit.name}</div>
                  <div>
                    Level: {activeTarget.unit.level} ({activeTarget.unit.administrativeType || 'ADMIN'})
                  </div>
                  <div>Code: {activeTarget.unit.officialCode || activeTarget.unit.code}</div>
                  <div>Status: {activeTarget.unit.verificationStatus || 'VERIFIED'}</div>
                </>
              )}
              {activeTarget.kind === 'live_gps' && (
                <>
                  <div className="font-bold text-[#0F2942]">Live Device GPS Fix</div>
                  <div className="font-mono text-[11px]">
                    {activeTarget.fix.lat.toFixed(5)}, {activeTarget.fix.lng.toFixed(5)}
                  </div>
                  {typeof activeTarget.fix.accuracy === 'number' && (
                    <div className="text-[11px] text-slate-600">
                      Accuracy: ±{Math.round(activeTarget.fix.accuracy)} m
                    </div>
                  )}
                </>
              )}
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {/* Non-intrusive loading status indicator */}
      {loadingStatus === APILoadingStatus.LOADING && (
        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-1.5 rounded-md bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-white shadow">
          <Satellite className="h-3.5 w-3.5 animate-pulse text-sky-300" />
          Loading Google Satellite Imagery…
        </div>
      )}
    </div>
  );
};

export const GoogleSatelliteMapView: React.FC<GoogleSatelliteMapViewProps> = ({
  apiKey,
  onFallbackToOffline,
  ...rest
}) => {
  if (!apiKey) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-slate-900/95 p-6 text-center text-white">
        <Compass className="h-8 w-8 text-sky-400" />
        <div className="max-w-md space-y-1">
          <div className="text-sm font-semibold">Google Satellite API Key Not Configured</div>
          <p className="text-xs text-slate-300">
            Configure <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span> to stream live Google
            satellite imagery, or switch to the 100% offline Oromia Vector GIS basemap.
          </p>
        </div>
        <button
          type="button"
          onClick={onFallbackToOffline}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Layers className="h-3.5 w-3.5" /> Use Offline Vector GIS
        </button>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={['marker']} language="en" region="ET">
      <SatelliteMapInner {...rest} onFallbackToOffline={onFallbackToOffline} />
    </APIProvider>
  );
};
