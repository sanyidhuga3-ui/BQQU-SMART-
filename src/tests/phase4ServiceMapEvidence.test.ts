import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createInitialSeedState } from '../data/seedData';
import { LocationAdministrationView } from '../components/PlanningHrLocationsReports';
import { EvidenceDetailPanel } from '../components/locations/EvidenceDetailPanel';
import { ServiceMapEvidenceCenter } from '../components/locations/ServiceMapEvidenceCenter';
import {
  enqueueSyncMutation,
  resetSyncEngineForTests,
} from '../lib/syncEngine';
import type {
  DocumentRecord,
  MonitoringRecord,
  OperationalRecord,
  TaskRecord,
} from '../types/bqqu';

const noop = () => {};

describe('Phase 4 — Service Map & Evidence Center', () => {
  afterEach(() => {
    resetSyncEngineForTests();
  });

  it('renders all Phase 4 ServiceMapEvidenceCenter modes (map, layers, monitoring, evidence, offline_sync)', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;

    const mapHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state,
        currentUser: supervisor,
        mode: 'map',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        onNavigate: noop,
      })
    );
    expect(mapHtml).toContain('Service Map &amp; Evidence Center');
    expect(mapHtml).toContain('Coverage Overview');
    expect(mapHtml).toContain('Field Tasks in Scope');
    expect(mapHtml).toContain('Workstream Indicators');
    expect(mapHtml).toContain('Oromia Offline Interactive GIS');

    const layersHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state,
        currentUser: supervisor,
        mode: 'layers',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        onNavigate: noop,
      })
    );
    expect(layersHtml).toContain('Geographic Layers &amp; Spatial Provenance');
    expect(layersHtml).toContain('Approved Spatial &amp; Boundary Layer Controls');
    expect(layersHtml).toContain('Administrative Tier Spatial &amp; Polygon Coverage Matrix');

    const monitoringHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state,
        currentUser: supervisor,
        mode: 'monitoring',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        onNavigate: noop,
      })
    );
    expect(monitoringHtml).toContain('Field Monitoring Workspace');
    expect(monitoringHtml).toContain('Location-Based Field Monitoring Workspace');
    expect(monitoringHtml).toContain('Geo-Tagged Spatial Field Activities');

    const evidenceHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state,
        currentUser: supervisor,
        mode: 'evidence',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        onNavigate: noop,
      })
    );
    expect(evidenceHtml).toContain('Field Evidence &amp; Document Center');
    expect(evidenceHtml).toContain('Evidence &amp; Spatial Verification Register');

    const syncHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state,
        currentUser: supervisor,
        mode: 'offline_sync',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        onNavigate: noop,
      })
    );
    expect(syncHtml).toContain('Offline GIS &amp; Synchronization');
    expect(syncHtml).toContain('Offline GIS Cache &amp; Field Synchronization Controls');
    expect(syncHtml).toContain('Field Observation &amp; Evidence Sync Queue');
  });

  it('distinguishes VERIFIED_GPS vs CENTROID_ESTIMATED coordinate provenance and renders Evidence Detail Panel links', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const sampleTask = state.tasks.find((t) => t.module !== 'M15')!;

    const gpsRec: OperationalRecord = {
      ...state.records[0],
      id: 'rec-gps-provenance-1',
      module: 'M01',
      title: 'Adaa GPS Field Borehole Point',
      locationId: 'loc-wr-adaa',
      coordinateSource: 'VERIFIED_GPS',
      latitude: 8.7512,
      longitude: 38.9781,
      confidentiality: 'PUBLIC_INTERNAL',
    };
    const centroidRec: OperationalRecord = {
      ...state.records[0],
      id: 'rec-centroid-provenance-2',
      module: 'M02',
      title: 'East Shewa Centroid Reference Entry',
      locationId: 'loc-oromia',
      coordinateSource: 'CENTROID_ESTIMATED',
      confidentiality: 'PUBLIC_INTERNAL',
    };
    const linkedDoc: DocumentRecord = {
      ...state.documents[0],
      id: 'doc-gps-linked',
      docCode: 'EVD-GPS-1',
      title: 'Borehole Site Photo Pack',
      module: 'M01',
      locationId: 'loc-wr-adaa',
      linkedRecordId: gpsRec.id,
      confidentiality: 'PUBLIC_INTERNAL',
      attachments: [
        {
          id: 'att-gps-1',
          docId: 'doc-gps-linked',
          fileName: 'borehole_gps.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 20480,
          checksum: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
          confidential: false,
          source: 'UPLOAD',
          addedAt: Date.now(),
          addedByUserId: supervisor.id,
        },
      ],
    };

    const monitoringHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state: {
          ...state,
          records: [gpsRec, centroidRec, ...state.records],
          documents: [linkedDoc, ...state.documents],
        },
        currentUser: supervisor,
        mode: 'monitoring',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
      })
    );
    expect(monitoringHtml).toContain('Adaa GPS Field Borehole Point');
    expect(monitoringHtml).toContain('VERIFIED_GPS');
    expect(monitoringHtml).toContain('CENTROID_ESTIMATED');

    const detailHtml = renderToStaticMarkup(
      React.createElement(EvidenceDetailPanel, {
        item: {
          id: 'doc-doc-gps-linked',
          entityId: linkedDoc.id,
          sourceKind: 'DOCUMENT',
          title: linkedDoc.title,
          code: linkedDoc.docCode,
          fileName: 'borehole_gps.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 20480,
          checksum: linkedDoc.attachments[0].checksum,
          attachmentId: 'att-gps-1',
          module: 'M01',
          locationId: 'loc-wr-adaa',
          locationName: 'Adaa',
          reportingPeriod: '2026-Q4',
          coordinateQuality: 'VERIFIED_GPS',
          latitude: 8.7512,
          longitude: 38.9781,
          status: 'APPROVED',
          verifiedIntegrity: true,
          uploadedAt: Date.now(),
          uploaderName: supervisor.name,
          linkedTask: sampleTask,
          linkedRecord: gpsRec,
          versions: linkedDoc.versions,
          auditTrail: [],
        },
        locationChain: state.locations.filter(
          (l) => l.id === 'loc-oromia' || l.id === 'loc-wr-adaa'
        ),
        onClose: noop,
        onNavigate: noop,
      })
    );
    expect(detailHtml).toContain('Evidence File &amp; Integrity Preview');
    expect(detailHtml).toContain('Verify SHA-256');
    expect(detailHtml).toContain('VERIFIED_GPS');
    expect(detailHtml).toContain(sampleTask.title);
    expect(detailHtml).toContain(gpsRec.referenceCode);
  });

  it('preserves department, activity, reporting-period, and prefillContext filters', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;

    const html = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state,
        currentUser: admin,
        mode: 'map',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        prefillContext: {
          departmentCode: 'D02',
          reportingPeriod: '2026-Q4',
          locationId: 'loc-oromia',
        },
      })
    );
    expect(html).toContain('Filter Service Map and Evidence by Department');
    expect(html).toContain('Filter Service Map and Evidence by Activity');
    expect(html).toContain('Filter Service Map and Evidence by Reporting Period');
  });

  it('strictly excludes M15, CONFIDENTIAL_M15, and CONFIDENTIAL_HR items across all Phase 4 modes and sync queues even for ADMIN and CASE_OFFICER', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;
    const caseOfficer = state.users.find((u) => u.roleCode === 'CASE_OFFICER')!;

    const secretRec: OperationalRecord = {
      ...state.records[0],
      id: 'rec-m15-hidden-map',
      module: 'M15',
      title: 'PROTECTED_M15_SURVIVOR_CASE',
      confidentiality: 'CONFIDENTIAL_M15',
      coordinateSource: 'VERIFIED_GPS',
      latitude: 8.5,
      longitude: 39.1,
    };

    const secretM15Doc: DocumentRecord = {
      ...state.documents[0],
      id: 'doc-m15-hidden',
      docCode: 'SEC-M15',
      title: 'CONFIDENTIAL_M15_INTAKE_NOTE',
      module: 'M15',
      confidentiality: 'CONFIDENTIAL_M15',
    };

    const secretHrDoc: DocumentRecord = {
      ...state.documents[0],
      id: 'doc-hr-hidden',
      docCode: 'SEC-HR',
      title: 'CONFIDENTIAL_HR_DISCIPLINARY_DOSSIER',
      module: 'M14',
      confidentiality: 'CONFIDENTIAL_HR',
    };

    const secretTask: TaskRecord = {
      ...state.tasks[0],
      id: 'tsk-m15-hidden',
      title: 'CONFIDENTIAL_M15_FOLLOWUP_TASK',
      module: 'M15',
    };

    const secretMonitoring: MonitoringRecord = {
      id: 'mon-m15-hidden',
      planId: 'plan-1',
      planLevel: 'QUARTERLY',
      locationId: 'loc-oromia',
      module: 'M15',
      monitoringDate: '2026-10-01',
      reportingPeriod: '2026-Q4',
      plannedQty: 10,
      actualQty: 8,
      unit: 'Cases',
      plannedBudgetEtb: null,
      actualExpenditureEtb: null,
      expenditureLedgerAvailable: false,
      startDate: '2026-10-01',
      dueDate: '2026-10-15',
      fieldObservations: 'SECRET_M15_MONITORING_OBSERVATION',
      bottlenecks: 'None',
      evidenceAttachmentIds: [],
      verificationStatus: 'PENDING_REVIEW',
      monitoredByUserId: caseOfficer.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // Enqueue confidential M15 & HR sync mutations to ensure Offline GIS & Sync strips them
    resetSyncEngineForTests();
    enqueueSyncMutation({
      entityType: 'RECORD',
      operation: 'UPSERT',
      entityId: 'SECRET_M15_SYNC_CASE_ID',
      payload: {
        id: 'SECRET_M15_SYNC_CASE_ID',
        module: 'M15',
        confidentiality: 'CONFIDENTIAL_M15',
      },
      confidential: true,
    });
    enqueueSyncMutation({
      entityType: 'HR',
      operation: 'UPSERT',
      entityId: 'SECRET_HR_DISCIPLINARY_SYNC_ID',
      payload: {
        id: 'SECRET_HR_DISCIPLINARY_SYNC_ID',
        confidentiality: 'CONFIDENTIAL_HR',
      },
      confidential: true,
    });

    const enrichedState = {
      ...state,
      records: [secretRec, ...state.records],
      documents: [secretM15Doc, secretHrDoc, ...state.documents],
      tasks: [secretTask, ...state.tasks],
      monitoringRecords: [secretMonitoring, ...(state.monitoringRecords || [])],
      evidenceAttachments: [
        {
          id: 'ev-m15-secret',
          entityType: 'RECORD' as const,
          entityId: 'rec-m15-hidden-map',
          module: 'M15' as const,
          locationId: 'loc-oromia',
          fileName: 'PRIVATE_GBV_PHOTO.png',
          mimeType: 'image/png',
          sizeBytes: 4096,
          sha256Checksum: 'deadbeef001122334455',
          confidentiality: 'CONFIDENTIAL_M15' as const,
          source: 'UPLOAD' as const,
          versionNumber: 1,
          verifiedIntegrity: true,
          uploadedByUserId: caseOfficer.id,
          uploadedAt: Date.now(),
        },
        ...(state.evidenceAttachments || []),
      ],
    };

    for (const user of [admin, caseOfficer]) {
      for (const mode of ['map', 'layers', 'monitoring', 'evidence', 'offline_sync'] as const) {
        const html = renderToStaticMarkup(
          React.createElement(ServiceMapEvidenceCenter, {
            state: enrichedState,
            currentUser: user,
            mode,
            onChangeMode: noop,
            selectedLocationId: 'loc-oromia',
            onSelectLocation: noop,
          })
        );
        expect(html).not.toContain('PROTECTED_M15_SURVIVOR_CASE');
        expect(html).not.toContain('CONFIDENTIAL_M15_INTAKE_NOTE');
        expect(html).not.toContain('CONFIDENTIAL_HR_DISCIPLINARY_DOSSIER');
        expect(html).not.toContain('CONFIDENTIAL_M15_FOLLOWUP_TASK');
        expect(html).not.toContain('SECRET_M15_MONITORING_OBSERVATION');
        expect(html).not.toContain('PRIVATE_GBV_PHOTO.png');
        expect(html).not.toContain('SECRET_M15_SYNC_CASE_ID');
        expect(html).not.toContain('SECRET_HR_DISCIPLINARY_SYNC_ID');
      }
    }
  });

  it('resolves LocationAdministrationView subTabs for registry, evidence, layers, monitoring, and offline_sync', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;

    const registryHtml = renderToStaticMarkup(
      React.createElement(LocationAdministrationView, {
        state,
        currentUser: admin,
        initialSubTab: 'registry',
        onAddLocation: noop,
        onDeleteLocation: noop,
        onCommitGeoImport: noop,
      })
    );
    expect(registryHtml).toContain('Administrative Units Register');

    const evidenceHtml = renderToStaticMarkup(
      React.createElement(LocationAdministrationView, {
        state,
        currentUser: admin,
        initialSubTab: 'evidence',
        onAddLocation: noop,
        onDeleteLocation: noop,
        onCommitGeoImport: noop,
      })
    );
    expect(evidenceHtml).toContain('Evidence &amp; Spatial Verification Register');

    const layersHtml = renderToStaticMarkup(
      React.createElement(LocationAdministrationView, {
        state,
        currentUser: admin,
        initialSubTab: 'layers',
        onAddLocation: noop,
        onDeleteLocation: noop,
        onCommitGeoImport: noop,
      })
    );
    expect(layersHtml).toContain('Approved Spatial &amp; Boundary Layer Controls');

    const monitoringHtml = renderToStaticMarkup(
      React.createElement(LocationAdministrationView, {
        state,
        currentUser: admin,
        initialSubTab: 'monitoring',
        onAddLocation: noop,
        onDeleteLocation: noop,
        onCommitGeoImport: noop,
      })
    );
    expect(monitoringHtml).toContain('Location-Based Field Monitoring Workspace');

    const offlineSyncHtml = renderToStaticMarkup(
      React.createElement(LocationAdministrationView, {
        state,
        currentUser: admin,
        initialSubTab: 'offline_sync',
        onAddLocation: noop,
        onDeleteLocation: noop,
        onCommitGeoImport: noop,
      })
    );
    expect(offlineSyncHtml).toContain('Offline GIS Cache &amp; Field Synchronization Controls');
  });
});
