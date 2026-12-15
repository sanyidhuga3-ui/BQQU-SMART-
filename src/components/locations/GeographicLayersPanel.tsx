import React, { useMemo } from 'react';
import {
  CheckCircle2,
  Compass,
  Layers,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import { OROMIA_DATA_PROVENANCE } from '../../data/oromiaData';
import { validateLocationHierarchy } from '../../lib/oromiaGeoValidator';
import type {
  CentralAppState,
  LocationLevel,
  OperationalRecord,
} from '../../types/bqqu';
import type { OromiaMapLayerConfig } from '../OromiaMapView';
import {
  Button,
  Card,
  DataTableContainer,
  MetricCard,
  SectionHeader,
  StatusBadge,
} from '../ui';

export interface GeographicLayersPanelProps {
  state: CentralAppState;
  safeRecords: OperationalRecord[];
  selectedLocationId: string;
  layerConfig: OromiaMapLayerConfig;
  onChangeLayerConfig: (next: OromiaMapLayerConfig) => void;
  onOpenMapWithLayers: () => void;
  onOpenLocationRegister?: () => void;
}

const ADMIN_LEVELS: LocationLevel[] = ['REGION', 'ZONE', 'WOREDA', 'KEBELE'];

export const GeographicLayersPanel: React.FC<GeographicLayersPanelProps> = ({
  state,
  safeRecords,
  selectedLocationId,
  layerConfig,
  onChangeLayerConfig,
  onOpenMapWithLayers,
  onOpenLocationRegister,
}) => {
  const geoReport = useMemo(
    () => validateLocationHierarchy(state.locations, state.geoJsonBoundaries),
    [state.locations, state.geoJsonBoundaries]
  );

  const selectedUnit = useMemo(
    () => state.locations.find((l) => l.id === selectedLocationId),
    [state.locations, selectedLocationId]
  );

  const boundaryQualityBreakdown = useMemo(() => {
    const counts = {
      OFFICIAL_POLYGON: 0,
      SIMPLIFIED_POLYGON: 0,
      CONTESTED_NO_POLYGON: 0,
      NONE: 0,
    };
    for (const f of state.geoJsonBoundaries.features) {
      const q = f.properties.boundaryQuality || 'SIMPLIFIED_POLYGON';
      if (q in counts) {
        counts[q as keyof typeof counts] += 1;
      } else {
        counts.NONE += 1;
      }
    }
    return counts;
  }, [state.geoJsonBoundaries]);

  const levelProvenanceStats = useMemo(() => {
    return ADMIN_LEVELS.map((level) => {
      const units = state.locations.filter((l) => l.level === level);
      const verifiedPCode = units.filter((l) => l.verificationStatus === 'VERIFIED').length;
      const gpsCoords = units.filter((l) => l.coordinateQuality === 'VERIFIED_GPS').length;
      const centroidCoords = units.filter(
        (l) => !l.coordinateQuality || l.coordinateQuality === 'CENTROID_ESTIMATED'
      ).length;
      const missingOrPending = units.filter(
        (l) => l.coordinateQuality === 'MISSING' || l.coordinateQuality === 'PENDING_SURVEY'
      ).length;
      const polygons = state.geoJsonBoundaries.features.filter(
        (f) => f.properties.level === level
      ).length;
      return {
        level,
        total: units.length,
        verifiedPCode,
        gpsCoords,
        centroidCoords,
        missingOrPending,
        polygons,
      };
    });
  }, [state.locations, state.geoJsonBoundaries]);

  const recordCoords = useMemo(() => {
    let gps = 0;
    let centroid = 0;
    for (const r of safeRecords) {
      if (
        typeof r.latitude === 'number' &&
        typeof r.longitude === 'number' &&
        r.coordinateSource === 'VERIFIED_GPS'
      ) {
        gps += 1;
      } else {
        centroid += 1;
      }
    }
    return { gps, centroid };
  }, [safeRecords]);

  const toggleLayer = (key: keyof OromiaMapLayerConfig) => {
    onChangeLayerConfig({
      ...layerConfig,
      [key]: !layerConfig[key],
    });
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Boundary Polygons Cached"
          value={state.geoJsonBoundaries.features.length}
          detail={`Version ${state.geoJsonBoundaries.version || state.config.geoDatasetVersion}`}
          tone="navy"
        />
        <MetricCard
          label="Official vs Simplified Polygons"
          value={`${boundaryQualityBreakdown.OFFICIAL_POLYGON} / ${boundaryQualityBreakdown.SIMPLIFIED_POLYGON}`}
          detail={`${boundaryQualityBreakdown.CONTESTED_NO_POLYGON} contested omitted`}
          tone="green"
        />
        <MetricCard
          label="Verified GPS Field Points"
          value={recordCoords.gps}
          detail={`${recordCoords.centroid} mapped via admin centroid`}
          tone="green"
        />
        <MetricCard
          label="Geo Validation Health"
          value={geoReport.isValid ? 'PASS' : `${geoReport.issues.length} Issues`}
          detail={`${geoReport.verifiedUnits}/${geoReport.totalUnits} units verified`}
          tone={geoReport.isValid ? 'green' : 'warning'}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7 space-y-4">
          <SectionHeader
            title="Approved Spatial & Boundary Layer Controls"
            subtitle={`Synchronized directly with OromiaMapView · Active Scope: ${selectedUnit?.name || 'Oromia Regional State'}`}
            actions={
              <Button
                variant="primary"
                size="sm"
                icon={<Compass className="h-3.5 w-3.5" />}
                onClick={onOpenMapWithLayers}
              >
                Apply &amp; View Map
              </Button>
            }
          />

          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {[
              {
                key: 'showBoundaries' as const,
                title: 'Administrative Boundaries (GeoJSON Polygons)',
                detail: `${state.geoJsonBoundaries.features.length} cached polygon features (${boundaryQualityBreakdown.OFFICIAL_POLYGON} official, ${boundaryQualityBreakdown.SIMPLIFIED_POLYGON} simplified reference envelopes).`,
                badge: layerConfig.showBoundaries ? 'VISIBLE' : 'HIDDEN',
              },
              {
                key: 'showVerifiedGps' as const,
                title: 'Verified Field GPS Observations',
                detail: `${recordCoords.gps} records captured with device GPS coordinates (distinct emerald markers).`,
                badge: layerConfig.showVerifiedGps ? 'VISIBLE' : 'HIDDEN',
              },
              {
                key: 'showEstimatedCentroids' as const,
                title: 'Estimated Administrative Centroids',
                detail: `${recordCoords.centroid} records plotted at official Woreda/Zone centroid because field GPS was not captured.`,
                badge: layerConfig.showEstimatedCentroids ? 'VISIBLE' : 'HIDDEN',
              },
              {
                key: 'showAdminPoints' as const,
                title: 'Administrative Unit Anchors (Region / Zone / Woreda / Kebele)',
                detail: `${state.locations.length} authoritative hierarchy nodes with official OPDB P-codes where verified.`,
                badge: layerConfig.showAdminPoints ? 'VISIBLE' : 'HIDDEN',
              },
              {
                key: 'clusterMarkers' as const,
                title: 'Density Clustering for Multi-Record Hotspots',
                detail: 'Groups overlapping field observations by administrative jurisdiction at regional zoom levels.',
                badge: layerConfig.clusterMarkers ? 'ENABLED' : 'RAW POINTS',
              },
              {
                key: 'showGrid' as const,
                title: 'Offline Vector Latitude / Longitude Graticule',
                detail: 'Renders WGS84 coordinate reference grid without requiring external map tiles.',
                badge: layerConfig.showGrid ? 'VISIBLE' : 'HIDDEN',
              },
            ].map((item) => {
              const enabled = layerConfig[item.key];
              return (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start justify-between gap-4 px-4 py-3 hover:bg-slate-50/70"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => toggleLayer(item.key)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0F2942] focus:ring-[#0F2942]"
                    />
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-[#0F2942]">{item.title}</div>
                      <div className="text-[11px] text-slate-600">{item.detail}</div>
                    </div>
                  </div>
                  <StatusBadge
                    status={enabled ? 'VERIFIED' : 'PENDING_REVIEW'}
                    label={item.badge}
                    size="sm"
                  />
                </label>
              );
            })}
          </div>
        </Card>

        <Card className="lg:col-span-5 space-y-4">
          <SectionHeader
            title="Boundary & Coordinate Provenance Rules"
            subtitle="Authoritative governance constraints preserved across offline and online basemaps"
            actions={
              onOpenLocationRegister ? (
                <Button variant="outline" size="sm" onClick={onOpenLocationRegister}>
                  Open Register
                </Button>
              ) : undefined
            }
          />
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
                <MapPin className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                Verified GPS vs Estimated Centroid Separation
              </div>
              <p className="text-[11px] text-slate-600">
                Records lacking device GPS coordinates are never fabricated as field GPS. They remain labeled{' '}
                <span className="font-mono font-semibold text-amber-800">CENTROID_ESTIMATED</span> across map popups, evidence panels, and exports.
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
                <Layers className="h-3.5 w-3.5 text-[#0F2942]" aria-hidden="true" />
                Approved Dataset Vintage &amp; Sources
              </div>
              <div className="divide-y divide-slate-200 pt-1">
                {OROMIA_DATA_PROVENANCE.slice(0, 3).map((src) => (
                  <div key={src.id} className="py-1.5">
                    <div className="font-medium text-[#0F2942]">{src.datasetName}</div>
                    <div className="text-[11px] text-slate-500">
                      {src.sourceOrganization} · {src.administrativeReferenceDate} · {src.license}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {geoReport.contestedUnits > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-950 flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
                <div>
                  <strong>{geoReport.contestedUnits}</strong> contested boundary unit(s) exclude simplified polygon fills until reconciled in the Location Register.
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      <DataTableContainer
        title="Administrative Tier Spatial & Polygon Coverage Matrix"
        subtitle="Real counts derived from active BQQU_SMART_STATE locations and GeoJSON boundaries"
      >
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Administrative Level</th>
              <th className="px-3 py-2.5 text-right font-semibold">Total Units</th>
              <th className="px-3 py-2.5 text-right font-semibold">OPDB Verified</th>
              <th className="px-3 py-2.5 text-right font-semibold">Verified GPS</th>
              <th className="px-3 py-2.5 text-right font-semibold">Est. Centroid</th>
              <th className="px-3 py-2.5 text-right font-semibold">Pending / Missing</th>
              <th className="px-4 py-2.5 text-right font-semibold">Polygon Features</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {levelProvenanceStats.map((row) => (
              <tr key={row.level} className="hover:bg-slate-50/70">
                <td className="px-4 py-2.5 font-mono font-semibold text-[#0F2942]">{row.level}</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.total}</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    {row.verifiedPCode}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.gpsCoords}</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-800">
                  {row.centroidCoords}
                </td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                  {row.missingOrPending}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                  {row.polygons}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>
    </div>
  );
};
