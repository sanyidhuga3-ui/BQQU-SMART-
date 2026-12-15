# Document Management Specification (`DOCUMENT_MANAGEMENT_SPECIFICATION.md`)

Implemented in `src/components/DocumentManagerView.tsx` + `src/lib/offlineStorage.ts` (`bqqu_smart_attachments_v1`):

- **Lifecycle**: `DRAFT` → `SAVED` → `SUBMITTED` → `UNDER_REVIEW` → `APPROVED` → `DISTRIBUTED` ↔ `ARCHIVED` (plus `RETURNED` / `REJECTED` with mandatory reason).
- **Authoring & Versioning**: Create from 8 institutional templates, Edit, Save Current, Save as New Version, Line-by-Line Version Diff, Version History timeline, Copy Body, Paste Clipboard, Duplicate (`cloneDocumentForDuplicate`).
- **Attachments & Capture**: Upload up to 15 files (5 MB max each) stored in IndexedDB outside `BQQU_SMART_STATE`, Camera Photo Capture (`CameraScannerModal`), Detach, Download, AES-GCM-256 encryption for `CONFIDENTIAL_M15` and `CONFIDENTIAL_HR` attachments.
- **QR, Print & Controlled Dispatch**: Local `qrcode` PNG/SVG generation, QR scan filter, Printable institutional sign-off view, `navigator.share` / local `.txt` handoff fallback, JSON export/import, and `DocumentDistributionRecord` local dispatch log filtered by `docConfidentiality`.
