export type SupportedLanguage = 'en' | 'om' | 'am';

export const LANGUAGE_META: Record<
  SupportedLanguage,
  { code: SupportedLanguage; nativeName: string; shortLabel: string; dir: 'ltr' }
> = {
  en: { code: 'en', nativeName: 'English', shortLabel: 'EN', dir: 'ltr' },
  om: { code: 'om', nativeName: 'Afaan Oromoo', shortLabel: 'OM', dir: 'ltr' },
  am: { code: 'am', nativeName: 'አማርኛ (Amharic)', shortLabel: 'AM', dir: 'ltr' },
};

export interface InstitutionalTranslationCatalog {
  'app.name': string;
  'app.tagline': string;
  'app.skipToContent': string;
  'nav.primarySectionsAria': string;
  'nav.dest.home': string;
  'nav.dest.activities': string;
  'nav.dest.planningReports': string;
  'nav.dest.approvals': string;
  'nav.dest.performance': string;
  'nav.mobile.home': string;
  'nav.mobile.activities': string;
  'nav.mobile.planningReports': string;
  'nav.mobile.approvals': string;
  'nav.mobile.performance': string;
  'nav.adminEntry': string;
  'nav.restrictedAdmin': string;
  'nav.systemStorage': string;
  'nav.documents': string;
  'nav.search': string;
  'nav.alerts': string;
  'nav.lockSession': string;
  'nav.roleMatrix': string;
  'nav.navigationHeader': string;
  'nav.contextTabs.modules': string;
  'nav.contextTabs.tasks': string;
  'nav.contextTabs.agtools': string;
  'nav.contextTabs.reports': string;
  'nav.contextTabs.planning': string;
  'nav.contextTabs.documents': string;
  'nav.contextTabs.dashboard': string;
  'nav.contextTabs.m14': string;
  'nav.contextTabs.gis': string;

  'a11y.languageLabel': string;
  'a11y.textSizeStandard': string;
  'a11y.textSizeLarge': string;
  'a11y.contrastStandard': string;
  'a11y.contrastHigh': string;
  'a11y.displaySettings': string;

  'area.FA-01': string;
  'area.FA-02': string;
  'area.FA-03': string;
  'area.FA-04': string;
  'area.FA-05': string;
  'area.FA-06': string;

  'profile.PROFILE_A_FIELD_EXPERT': string;
  'profile.PROFILE_B_TEAM_MANAGER': string;
  'profile.PROFILE_C_DEPT_LEADERSHIP': string;
  'profile.PROFILE_D_SYSTEM_ADMIN': string;

  'home.title': string;
  'home.operatorLabel': string;
  'home.jurisdictionLabel': string;
  'home.periodLabel': string;
  'home.allPeriods': string;
  'home.analyticsBtn': string;
  'home.quickActions': string;
  'home.contextDepartment': string;
  'home.contextActivity': string;
  'home.allDepartments': string;
  'home.allActivities': string;
  'home.journeyTitle': string;
  'home.journeySubtitle': string;
  'home.deptDirectoryTitle': string;
  'home.deptDirectorySubtitle': string;
  'home.serviceDiscoveryTitle': string;
  'home.personalPriorityTitle': string;
  'home.viewAllDepartments': string;
  'home.showLessDepartments': string;
  'home.searchDepartments': string;
  'home.openCommandCenter': string;
  'home.portalSubtitle': string;
  'home.recentActivities': string;
  'nav.dest.department': string;

  'periodTier.ANNUAL': string;
  'periodTier.QUARTERLY': string;
  'periodTier.MONTHLY': string;
  'periodTier.WEEKLY': string;

  'common.loading': string;
  'common.emptyTitle': string;
  'common.errorTitle': string;
  'common.retry': string;
  'common.dismiss': string;
  'common.save': string;
  'common.submit': string;
  'common.cancel': string;
  'common.confirm': string;
  'common.previous': string;
  'common.next': string;
  'common.pageOf': string;
  'common.showingRows': string;
  'common.rowsPerPage': string;
  'common.unresolvedTermNote': string;
  'common.offlineBanner': string;
  'common.onlineBanner': string;

  'reporting.eyebrow': string;
  'reporting.title': string;
  'reporting.subtitle': string;
  'reporting.btn.new10Step': string;
  'reporting.btn.o4Reports': string;
  'reporting.tab.dashboard': string;
  'reporting.tab.register': string;
  'reporting.tab.wizard': string;
  'reporting.tab.periods': string;
  'reporting.tab.templates': string;
  'reporting.tab.o4_workspace': string;
  'reporting.tab.o4_builder': string;
  'reporting.tab.analytics_8': string;

  'docs.eyebrow': string;
  'docs.title': string;
  'docs.subtitle': string;
  'docs.btn.manageTable': string;
  'docs.btn.importJson': string;
  'docs.tab.register': string;
  'docs.tab.editor': string;
  'docs.tab.preview': string;
  'docs.tab.diff': string;
  'docs.tab.distributions': string;

  'tables.eyebrow': string;
  'tables.title': string;
  'tables.subtitle': string;
  'tables.btn.createNew': string;
  'tables.badge.adminOnly': string;
  'tables.metric.registered': string;
  'tables.metric.selected': string;
  'tables.metric.migrations': string;
  'tables.metric.integrity': string;
  'tables.tab.records': string;
  'tables.tab.structure': string;
  'tables.tab.config': string;
  'tables.tab.history': string;
  'tables.history.title': string;
  'tables.history.emptyTitle': string;
  'tables.history.emptyDesc': string;

  'activities.eyebrow': string;
  'activities.title': string;
  'activities.subtitle': string;
  'activities.parentsHeading': string;
  'activities.standaloneHeading': string;
  'activities.btn.open': string;
  'activities.btn.new': string;
  'activities.btn.parentWorkspace': string;
  'activities.btn.exportCsv': string;
  'activities.btn.manageTable': string;

  'gov.config.eyebrow': string;
  'gov.config.title': string;
  'gov.config.subtitle': string;
  'gov.config.tab.settings': string;
  'gov.config.tab.hierarchy': string;
  'gov.config.tab.calendar': string;
  'gov.config.tab.policy': string;
  'gov.config.tab.baseline': string;
  'gov.notifications.eyebrow': string;
  'gov.notifications.title': string;
  'gov.notifications.subtitle': string;
  'gov.search.eyebrow': string;
  'gov.search.title': string;
  'gov.search.subtitle': string;
  'gov.profile.eyebrow': string;
  'gov.profile.title': string;
  'gov.profile.subtitle': string;
  'gov.users.eyebrow': string;
  'gov.users.title': string;
  'gov.users.subtitle': string;
  'gov.audit.eyebrow': string;
  'gov.audit.title': string;
  'gov.audit.subtitle': string;
  'gov.storage.eyebrow': string;
  'gov.storage.title': string;
  'gov.storage.subtitle': string;
}

export const TRANSLATION_CATALOG: Record<SupportedLanguage, InstitutionalTranslationCatalog> = {
  en: {
    'app.name': 'BQQU Smart',
    'app.tagline': 'Unified Institutional Workspace',
    'app.skipToContent': 'Skip to main workspace content',
    'nav.primarySectionsAria': 'Primary sections',
    'nav.dest.home': 'Home',
    'nav.dest.activities': 'My Activities',
    'nav.dest.planningReports': 'Planning & Reports',
    'nav.dest.approvals': 'Approvals',
    'nav.dest.performance': 'Performance',
    'nav.mobile.home': 'Home',
    'nav.mobile.activities': 'Activities',
    'nav.mobile.planningReports': 'Plan & Rpt',
    'nav.mobile.approvals': 'Approvals',
    'nav.mobile.performance': 'Perform.',
    'nav.adminEntry': 'Admin',
    'nav.restrictedAdmin': 'Restricted Administration',
    'nav.systemStorage': 'System & Offline Storage',
    'nav.documents': 'Documents',
    'nav.search': 'Global search',
    'nav.alerts': 'Alerts and notices',
    'nav.lockSession': 'Lock workspace session',
    'nav.roleMatrix': 'Role Matrix & Credentials →',
    'nav.navigationHeader': 'Navigation',
    'nav.contextTabs.modules': 'Modules M01–M15',
    'nav.contextTabs.tasks': 'Work Tasks Queue',
    'nav.contextTabs.agtools': 'Ag Utilities',
    'nav.contextTabs.reports': 'Standardized & O4 Reports',
    'nav.contextTabs.planning': 'Planning & Budgeting',
    'nav.contextTabs.documents': 'Document Control',
    'nav.contextTabs.dashboard': 'Analytics Dashboard',
    'nav.contextTabs.m14': 'M14 · M&E Indicators',
    'nav.contextTabs.gis': 'Oromia GIS Map',

    'a11y.languageLabel': 'Language',
    'a11y.textSizeStandard': 'Standard Text',
    'a11y.textSizeLarge': 'Large Text',
    'a11y.contrastStandard': 'Standard Contrast',
    'a11y.contrastHigh': 'High Contrast',
    'a11y.displaySettings': 'Display & Accessibility',

    'area.FA-01': 'Agricultural Development',
    'area.FA-02': 'Planning & Budgeting',
    'area.FA-03': 'Implementation Monitoring',
    'area.FA-04': 'Reporting & Evaluation',
    'area.FA-05': 'Approval & Governance',
    'area.FA-06': 'Administration & Analytics',

    'profile.PROFILE_A_FIELD_EXPERT': 'Field Expert Workspace',
    'profile.PROFILE_B_TEAM_MANAGER': 'Team / Section Manager Workspace',
    'profile.PROFILE_C_DEPT_LEADERSHIP': 'Department Leadership & Specialist Oversight',
    'profile.PROFILE_D_SYSTEM_ADMIN': 'System Administrator Command View',

    'home.title': 'Institutional Agricultural Operations Home',
    'home.operatorLabel': 'Operator',
    'home.jurisdictionLabel': 'Jurisdiction',
    'home.periodLabel': 'Period',
    'home.allPeriods': 'All Periods',
    'home.analyticsBtn': 'Institutional Analytics',
    'home.quickActions': 'Quick Actions',
    'home.contextDepartment': 'Active Department (D01–D18)',
    'home.contextActivity': 'Canonical Activity Context',
    'home.allDepartments': 'All Authorized Departments',
    'home.allActivities': 'All Approved Activities',
    'home.journeyTitle': 'End-to-End Institutional Flow',
    'home.journeySubtitle': 'Approved Activity → Plan → Assignment → Implementation → Evidence → Reporting → Review → Performance',
    'home.deptDirectoryTitle': 'Department Directory (D01–D18)',
    'home.deptDirectorySubtitle': 'Open an authorized Department Command Center to track plans, budget utilization, work queue, and M&E progress.',
    'home.serviceDiscoveryTitle': 'Service Discovery & Workspaces',
    'home.personalPriorityTitle': 'Personal Priority Panel',
    'home.viewAllDepartments': 'Show all 18',
    'home.showLessDepartments': 'Compact grid',
    'home.searchDepartments': 'Filter departments (D01–D18)...',
    'home.openCommandCenter': 'Open Command Center',
    'home.portalSubtitle': 'Together for effective planning, field implementation, and sustainable rural development across Oromia.',
    'home.recentActivities': 'Recent Activities & Notices',
    'nav.dest.department': 'Department Command Center',

    'periodTier.ANNUAL': 'Annual',
    'periodTier.QUARTERLY': 'Quarterly',
    'periodTier.MONTHLY': 'Monthly',
    'periodTier.WEEKLY': 'Weekly',

    'common.loading': 'Loading authorized institutional records…',
    'common.emptyTitle': 'No records available',
    'common.errorTitle': 'Unable to Complete Operation',
    'common.retry': 'Retry',
    'common.dismiss': 'Dismiss',
    'common.save': 'Save',
    'common.submit': 'Submit',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.previous': 'Previous',
    'common.next': 'Next',
    'common.pageOf': 'Page {{page}} of {{totalPages}}',
    'common.showingRows': 'Showing {{start}}–{{end}} of {{total}} rows',
    'common.rowsPerPage': 'Rows',
    'common.unresolvedTermNote': 'Source institutional label preserved verbatim (untranslated/unresolved term)',
    'common.offlineBanner': 'Offline Ready · Saved locally on device',
    'common.onlineBanner': 'Online · Synchronized workspace',

    'reporting.eyebrow': 'BQQU Smart · Institutional Reporting',
    'reporting.title': 'Institutional Reporting Management & O4 Framework',
    'reporting.subtitle': 'Reporting Dashboard · Register · 10-Step Wizard · Reporting Periods · Library (A–F) · Configurable O4 Templates · Live 8-Category Analytics',
    'reporting.btn.new10Step': 'New Report (10-Step)',
    'reporting.btn.o4Reports': 'O4 Reports ({{count}})',
    'reporting.tab.dashboard': 'Reporting Dashboard',
    'reporting.tab.register': 'Report Register',
    'reporting.tab.wizard': '10-Step Report Wizard',
    'reporting.tab.periods': 'Reporting Periods',
    'reporting.tab.templates': 'Template Library A–F',
    'reporting.tab.o4_workspace': 'O4 Report Generator',
    'reporting.tab.o4_builder': 'O4 Template Builder',
    'reporting.tab.analytics_8': 'Live 8-Category Tables',

    'docs.eyebrow': 'DOCUMENT REPOSITORY & DOSSIERS',
    'docs.title': 'Document Control & Official Dossiers',
    'docs.subtitle': 'Offline authoring, version history, line diff, encrypted attachments, QR integrity & controlled local dispatch.',
    'docs.btn.manageTable': 'Manage Documents Table',
    'docs.btn.importJson': 'Import JSON',
    'docs.tab.register': 'Register',
    'docs.tab.editor': 'New',
    'docs.tab.preview': 'Preview',
    'docs.tab.diff': 'Versions',
    'docs.tab.distributions': 'Dispatch Log',

    'tables.eyebrow': 'FA-06 · UNIVERSAL TABLE & SCHEMA MANAGEMENT',
    'tables.title': 'Table Management Centre',
    'tables.subtitle': 'Inspect database schemas, create custom offline tables, add or rename columns cleanly, edit records through metadata-driven forms, and verify or roll back schema migrations.',
    'tables.btn.createNew': 'Create New Table',
    'tables.badge.adminOnly': 'Schema DDL: Admin Only',
    'tables.metric.registered': 'Registered Tables',
    'tables.metric.selected': 'Selected Table',
    'tables.metric.migrations': 'Schema Migrations',
    'tables.metric.integrity': 'SQLite Integrity',
    'tables.tab.records': 'Data Records',
    'tables.tab.structure': 'Structure & Columns',
    'tables.tab.config': 'Table Config & Rename',
    'tables.tab.history': 'Schema History & Rollback',
    'tables.history.title': 'Schema Migration History & Safe Rollback',
    'tables.history.emptyTitle': 'No custom schema migrations recorded yet',
    'tables.history.emptyDesc': 'Core tables operate under baseline consolidated schema v10; every create/alter/rename action logs a verifiable migration snapshot here.',

    'activities.eyebrow': 'CONSOLIDATED MODULES · PM1–PM3 & SPECIALISTS',
    'activities.title': 'Operational Activities & Parent Modules Control Panel',
    'activities.subtitle': 'Operational modules consolidated into 3 domain Parent Modules (M01–M03, M05–M07, M08–M09) plus standalone specialists scoped to {{role}}. Every original module remains independently accessible.',
    'activities.parentsHeading': 'Consolidated Operational Parent Modules ({{count}})',
    'activities.standaloneHeading': 'Standalone Operational & Governance Modules ({{count}})',
    'activities.btn.open': 'Open',
    'activities.btn.new': 'New',
    'activities.btn.parentWorkspace': 'Parent Workspace',
    'activities.btn.exportCsv': 'Export CSV',
    'activities.btn.manageTable': 'Manage Records Table',

    'gov.config.eyebrow': 'Phase 3 · Institutional Governance',
    'gov.config.title': 'Institutional Configuration Centre',
    'gov.config.subtitle': 'Manage bureau identity, versioned configuration snapshots, 18 official departments, EFY calendar fixtures, workflow policy v0.4 draft, and unresolved baseline registers.',
    'gov.config.tab.settings': 'Settings & Version History',
    'gov.config.tab.hierarchy': '18 Departments & Org Hierarchy',
    'gov.config.tab.calendar': 'EFY Calendar & Fiscal Fixtures',
    'gov.config.tab.policy': 'Workflow Policy v0.4 & Decisions (11)',
    'gov.config.tab.baseline': 'Unresolved Baseline Validation',
    'gov.notifications.eyebrow': 'Notifications & Triage',
    'gov.notifications.title': 'Institutional Alerts & Notifications',
    'gov.notifications.subtitle': 'Role-scoped operational escalations, low-stock alerts, and workflow reminders.',
    'gov.search.eyebrow': 'Offline Discovery',
    'gov.search.title': 'Global Offline Search',
    'gov.search.subtitle': 'Permission-scoped search across operational records, modules, tables, M&E KPIs, documents, Oromia locations, tasks, plans, and reports.',
    'gov.profile.eyebrow': 'RBAC Session Context',
    'gov.profile.title': 'Operator Profile & Role Verification Switcher',
    'gov.profile.subtitle': 'Inspect current session clearance, geographic assignment, and institutional 7-role permission boundaries.',
    'gov.users.eyebrow': 'Access Governance',
    'gov.users.title': 'User, Organizational Scope & Role Administration',
    'gov.users.subtitle': 'Provision and edit institutional operator accounts, manage effective-dated role grants across 5 scope dimensions, and reconcile all 8 proposed BPR roles locally offline.',
    'gov.audit.eyebrow': 'Compliance Ledger',
    'gov.audit.title': 'Institutional Audit Trail ({{count}})',
    'gov.audit.subtitle': 'Immutable local event ledger with automatic redaction for confidential entries outside your role clearance.',
    'gov.storage.eyebrow': 'Offline Persistence & Vault',
    'gov.storage.title': 'Offline Persistence, Storage Health & Backup/Restore',
    'gov.storage.subtitle': 'Inspect local SQLite database, BQQU_SMART_STATE atomic snapshots, Android native vault storage, AES-GCM keys, and signed backup packages.',
  },
  om: {
    'app.name': 'BQQU Smart',
    'app.tagline': 'Waltajjii Hojii Dhaabbataa Tokkome',
    'app.skipToContent': 'Gara qabiyyee hojii ijoo darbi',
    'nav.primarySectionsAria': 'Kutaalee ijoo',
    'nav.dest.home': 'Mana',
    'nav.dest.activities': 'Hojiiwwan Koo',
    'nav.dest.planningReports': 'Karoora fi Gabaasa',
    'nav.dest.approvals': 'Mirkaneessa',
    'nav.dest.performance': 'Raawwii',
    'nav.mobile.home': 'Mana',
    'nav.mobile.activities': 'Hojiiwwan',
    'nav.mobile.planningReports': 'Karoora',
    'nav.mobile.approvals': 'Mirkaneessa',
    'nav.mobile.performance': 'Raawwii',
    'nav.adminEntry': 'Bulchiinsa',
    'nav.restrictedAdmin': 'Bulchiinsa Daangeffame',
    'nav.systemStorage': 'Sirnaa fi Kuusaa Offline',
    'nav.documents': 'Sanadoota',
    'nav.search': 'Barbaacha waliigalaa',
    'nav.alerts': 'Beeksisawwanii fi ofeeggannoo',
    'nav.lockSession': 'Turtii hojii cufi',
    'nav.roleMatrix': 'Gahee Hojii fi Ragaa Eenyummaa →',
    'nav.navigationHeader': 'Imala Sirnaa',
    'nav.contextTabs.modules': 'Mojuuloota M01–M15',
    'nav.contextTabs.tasks': 'Tarree Hojiiwwanii',
    'nav.contextTabs.agtools': 'Meeshaalee Qonnaa',
    'nav.contextTabs.reports': 'Gabaasa Idilee fi O4',
    'nav.contextTabs.planning': 'Karoora fi Baajata',
    'nav.contextTabs.documents': 'To’annoo Sanadaa',
    'nav.contextTabs.dashboard': 'Daashboordii Xiinxalaa',
    'nav.contextTabs.m14': 'M14 · Agarsiistota M&E',
    'nav.contextTabs.gis': 'Kaartaa GIS Oromiyaa',

    'a11y.languageLabel': 'Afaan',
    'a11y.textSizeStandard': 'Barreeffama Idilee',
    'a11y.textSizeLarge': 'Barreeffama Guddaa',
    'a11y.contrastStandard': 'Ifa Idilee',
    'a11y.contrastHigh': 'Ifa Cimaa',
    'a11y.displaySettings': 'Mul’annaa fi Dhaqqabummaa',

    'area.FA-01': 'Misooma Qonnaa',
    'area.FA-02': 'Karoora fi Baajata',
    'area.FA-03': 'Hordoffii Raawwii',
    'area.FA-04': 'Gabaasa fi Madaallii',
    'area.FA-05': 'Mirkaneessaa fi Bulchiinsa',
    'area.FA-06': 'Bulchiinsaa fi Xiinxala',

    'profile.PROFILE_A_FIELD_EXPERT': 'Waltajjii Ogeessa Dirree',
    'profile.PROFILE_B_TEAM_MANAGER': 'Waltajjii Hogganaa Garee / Kutaa',
    'profile.PROFILE_C_DEPT_LEADERSHIP': 'Hooggansa Kutaa fi Hordoffii Addaa',
    'profile.PROFILE_D_SYSTEM_ADMIN': 'Waltajjii Ajajaa Bulchaa Sirnaa',

    'home.title': 'Mana Hojiiwwan Qonnaa Dhaabbataa',
    'home.operatorLabel': 'Hojjetaa',
    'home.jurisdictionLabel': 'Daangaa Hojii',
    'home.periodLabel': 'Yeroo Gabaasaa',
    'home.allPeriods': 'Yeroo Hunda',
    'home.analyticsBtn': 'Xiinxala Dhaabbataa',
    'home.quickActions': 'Tarkaanfii Ariifataa',
    'home.contextDepartment': 'Kutaa Hojii (D01–D18)',
    'home.contextActivity': 'Haala Hojii Mirkanaa’ee',
    'home.allDepartments': 'Kutaalee Hojii Hayyamaman Hunda',
    'home.allActivities': 'Hojiiwwan Mirkanaa’an Hunda',
    'home.journeyTitle': 'Adeemsa Hojii Dhaabbataa Guutuu',
    'home.journeySubtitle': 'Hojii Mirkanaa’e → Karoora → Ramaddii → Raawwii → Ragaa → Gabaasa → Gamaaggama → Raawwii Waliigalaa',
    'home.deptDirectoryTitle': 'Kutaalee Hojii Dhaabbataa (D01–D18)',
    'home.deptDirectorySubtitle': 'Karoora, baajata, tarree hojii fi agarsiistota M&E hordofuuf wiirtuu ajajaa kutaa hojii bani.',
    'home.serviceDiscoveryTitle': 'Tajaajilootaa fi Waltajjiiwwan Hojii',
    'home.personalPriorityTitle': 'Paanaalii Dursaa Dhuunfaa',
    'home.viewAllDepartments': '18an hunda agarsiisi',
    'home.showLessDepartments': 'Gabaabbinaan agarsiisi',
    'home.searchDepartments': 'Kutaalee hojii barbaadi (D01–D18)...',
    'home.openCommandCenter': 'Wiirtuu Kutaa Hojii Bani',
    'home.portalSubtitle': 'Karoora bu’a qabeessa, raawwii dirree fi misooma itti fufiinsa qabuuf Oromiyaa keessatti waliin hojjenna.',
    'home.recentActivities': 'Hojiiwwan Dhiyoo fi Beeksisoota',
    'nav.dest.department': 'Wiirtuu Kutaa Hojii',

    'periodTier.ANNUAL': 'Waggaa',
    'periodTier.QUARTERLY': 'Kurmaanaa',
    'periodTier.MONTHLY': 'Ji’aa',
    'periodTier.WEEKLY': 'Torbanii',

    'common.loading': 'Ragaalee hayyamaman fe’aa jira…',
    'common.emptyTitle': 'Ragaan hin argamne',
    'common.errorTitle': 'Rakkoon hojii irratti uumameera',
    'common.retry': 'Irra deebi’i yaali',
    'common.dismiss': 'Haqi',
    'common.save': 'Olkaa’i',
    'common.submit': 'Ergi',
    'common.cancel': 'Haqi',
    'common.confirm': 'Mirkaneessi',
    'common.previous': 'Kan duraa',
    'common.next': 'Kan itti aanu',
    'common.pageOf': 'Fuula {{page}} / {{totalPages}}',
    'common.showingRows': 'Toora {{start}}–{{end}} ({{total}} keessaa)',
    'common.rowsPerPage': 'Toora',
    'common.unresolvedTermNote': 'Jechi madda dhaabbataa osoo hin jijjiiramin akkuma jirutti eegameera',
    'common.offlineBanner': 'Offline Qophii · Meeshaa irratti olkaa’ameera',
    'common.onlineBanner': 'Online · Sirna waliin wal-simeera',

    'reporting.eyebrow': 'BQQU Smart · Gabaasa Dhaabbataa',
    'reporting.title': 'Bulchiinsa Gabaasa Dhaabbataa fi Caasaa O4',
    'reporting.subtitle': 'Daashboordii Gabaasaa · Galmee · Adeemsa Tarkaanfii 10 · Yeroo Gabaasaa · Unkaa A–F · Qopheessa O4 · Xiinxala Ramaddii 8',
    'reporting.btn.new10Step': 'Gabaasa Haaraa (Tarkaanfii 10)',
    'reporting.btn.o4Reports': 'Gabaasawwan O4 ({{count}})',
    'reporting.tab.dashboard': 'Daashboordii Gabaasaa',
    'reporting.tab.register': 'Galmee Gabaasaa',
    'reporting.tab.wizard': 'Gabaasa Tarkaanfii 10',
    'reporting.tab.periods': 'Yeroo Gabaasaa',
    'reporting.tab.templates': 'Unkaa Gabaasaa A–F',
    'reporting.tab.o4_workspace': 'Qopheessa Gabaasa O4',
    'reporting.tab.o4_builder': 'Ijaarsa Unkaa O4',
    'reporting.tab.analytics_8': 'Gabatee Xiinxalaa 8',

    'docs.eyebrow': 'KUUSAA SANADAA FI DOOSIIWWANII',
    'docs.title': 'To’annoo Sanadaa fi Doosiiwwan Dhaabbataa',
    'docs.subtitle': 'Qopheessaa offline, seenaa fooyya’insaa, garaagarummaa sararaa, maxxantoota iccitii, mirkaneessa QR fi erginsa too’atamaa.',
    'docs.btn.manageTable': 'Gabatee Sanadootaa Bulchi',
    'docs.btn.importJson': 'JSON Galchi',
    'docs.tab.register': 'Galmee',
    'docs.tab.editor': 'Haaraa',
    'docs.tab.preview': 'Mul’isa',
    'docs.tab.diff': 'Gosawwan',
    'docs.tab.distributions': 'Galmee Erginsaa',

    'tables.eyebrow': 'FA-06 · BULCHIINSA GABATEE WALIIGALAA FI ISKIIMAA',
    'tables.title': 'Wiirtuu Bulchiinsa Gabatee',
    'tables.subtitle': 'Caasaa kuusdeetaa qoradhu, gabatee offline haaraa uumi, tarjaalee dabali ykn maqaa jijjiiri, galmeewwan gulaali, akkasumas jijjiirama iskiimaa duubatti deebisi.',
    'tables.btn.createNew': 'Gabatee Haaraa Uumi',
    'tables.badge.adminOnly': 'Jijjiirama Iskiimaa: Bulchaa Qofa',
    'tables.metric.registered': 'Gabateewwan Galmaa’an',
    'tables.metric.selected': 'Gabatee Filatame',
    'tables.metric.migrations': 'Jijjiirama Iskiimaa',
    'tables.metric.integrity': 'Qulqullina SQLite',
    'tables.tab.records': 'Galmeewwan Deetaa',
    'tables.tab.structure': 'Caasaa fi Tarjaalee',
    'tables.tab.config': 'Qindaa’ina & Maqaa Jijjiiri',
    'tables.tab.history': 'Seenaa Iskiimaa & Duubatti Deebisa',
    'tables.history.title': 'Seenaa Jijjiirama Iskiimaa fi Duubatti Deebisa Nageenya Qabu',
    'tables.history.emptyTitle': 'Jijjiiramni iskiimaa dabalataa hin galmaa’in jira',
    'tables.history.emptyDesc': 'Gabateewwan ijoon iskiimaa bu’uuraa v10 jalatti hojjetu; tarkaanfiin uumuu/jijjiiruu hundi asitti ni galmaa’a.',

    'activities.eyebrow': 'MOJUULOOTA WALITTI QABAMAN · PM1–PM3 FI ADDAA',
    'activities.title': 'To’annoo Hojiiwwan Raawwii fi Mojuuloota Haadhoo',
    'activities.subtitle': 'Mojuuloonni hojii gara Mojuuloota Haadhoo 3 (M01–M03, M05–M07, M08–M09) fi kan addaatti kan qindaa’an yoo ta’u, tokkoon tokkoon mojuula duraanii of danda’ee ni banama ({{role}}).',
    'activities.parentsHeading': 'Mojuuloota Haadhoo Hojii Walitti Qabaman ({{count}})',
    'activities.standaloneHeading': 'Mojuuloota Hojii fi Bulchiinsaa Kophaa ({{count}})',
    'activities.btn.open': 'Bani',
    'activities.btn.new': 'Haaraa',
    'activities.btn.parentWorkspace': 'Waltajjii Haadhoo',
    'activities.btn.exportCsv': 'CSV Baasi',
    'activities.btn.manageTable': 'Gabatee Galmee Bulchi',

    'gov.config.eyebrow': 'Boqonnaa 3 · Bulchiinsa Dhaabbataa',
    'gov.config.title': 'Wiirtuu Qindaa’ina Dhaabbataa',
    'gov.config.subtitle': 'Eenyummaa biiroo, seenaa qindaa’inaa, kutaalee hojii 18, kalaandara EFY, imaammata hojii v0.4 fi galmeewwan murtii bulchi.',
    'gov.config.tab.settings': 'Qindaa’inaa fi Seenaa Gosawwanii',
    'gov.config.tab.hierarchy': 'Kutaalee Hojii 18 fi Caasaa',
    'gov.config.tab.calendar': 'Kalaandara EFY fi Yeroo Baajataa',
    'gov.config.tab.policy': 'Imaammata Hojii v0.4 & Murtiiwwan (11)',
    'gov.config.tab.baseline': 'Mirkaneessa Bu’uura Hin Xumuramin',
    'gov.notifications.eyebrow': 'Beeksisawwanii fi Qulqulleessa',
    'gov.notifications.title': 'Beeksisawwanii fi Ofeeggannoo Dhaabbataa',
    'gov.notifications.subtitle': 'Yaadachiisawwan hojii, hir’ina kuusaa fi tarkaanfii mirkaneessaa gahee hojii irratti hundaa’e.',
    'gov.search.eyebrow': 'Barbaacha Offline',
    'gov.search.title': 'Barbaacha Waliigalaa Offline',
    'gov.search.subtitle': 'Barbaacha hayyama gahee irratti hundaa’e galmeewwan, mojuuloota, gabatee, KPI, sanadoota, bakkaalee Oromiyaa fi gabaasawwan keessatti.',
    'gov.profile.eyebrow': 'Haala Eenyummaa RBAC',
    'gov.profile.title': 'Eenyummaa Hojjetaa fi Jijjiiraa Mirkaneessa Gahee',
    'gov.profile.subtitle': 'Sadarkaa hayyamaa, ramaddii naannoo fi daangaa gahee hojii 7 mirkaneessi.',
    'gov.users.eyebrow': 'Bulchiinsa Hayyamaa',
    'gov.users.title': 'Bulchiinsa Fayyadamtootaa, Daangaa fi Gahee Hojii',
    'gov.users.subtitle': 'Fayyadamtoota dhaabbataa uumi fi gulaali, hayyama gahee yeroo qabuu fi daangaa 5 bulchi, akkasumas gaheewwan BPR 8 offline wal-simsiisi.',
    'gov.audit.eyebrow': 'Galmee Seenaa Qulqullinaa',
    'gov.audit.title': 'Galmee Oditii Dhaabbataa ({{count}})',
    'gov.audit.subtitle': 'Galmee seenaa hojii hin jijjiiramne kan odeeffannoo iccitii daangaa gahee alaa ofumaan dhoksu.',
    'gov.storage.eyebrow': 'Kuusaa Offline fi Nageenya',
    'gov.storage.title': 'Kuusaa Offline, Fayyaa Kuusaa fi Backup/Restore',
    'gov.storage.subtitle': 'Kuusdeetaa SQLite, snapshot BQQU_SMART_STATE, kuusaa Android, furtuu AES-GCM fi paakeejii backup mirkanaa’e sakatta’i.',
  },
  am: {
    'app.name': 'BQQU Smart',
    'app.tagline': 'የተዋሃደ ተቋማዊ የስራ መድረክ',
    'app.skipToContent': 'ወደ ዋናው የስራ ይዘት እለፍ',
    'nav.primarySectionsAria': 'ዋና ክፍሎች',
    'nav.dest.home': 'መነሻ',
    'nav.dest.activities': 'የእኔ ተግባራት',
    'nav.dest.planningReports': 'ዕቅድ እና ሪፖርት',
    'nav.dest.approvals': 'ማጽደቂያዎች',
    'nav.dest.performance': 'አፈጻጸም',
    'nav.mobile.home': 'መነሻ',
    'nav.mobile.activities': 'ተግባራት',
    'nav.mobile.planningReports': 'ዕቅድ/ሪፖርት',
    'nav.mobile.approvals': 'ማጽደቂያ',
    'nav.mobile.performance': 'አፈጻጸም',
    'nav.adminEntry': 'አስተዳደር',
    'nav.restrictedAdmin': 'የተገደበ አስተዳደር',
    'nav.systemStorage': 'ስርዓት እና ከመስመር ውጭ ማከማቻ',
    'nav.documents': 'ሰነዶች',
    'nav.search': 'አጠቃላይ ፍለጋ',
    'nav.alerts': 'ማሳወቂያዎች እና ማስጠንቀቂያዎች',
    'nav.lockSession': 'ክፍለ-ጊዜን ቆልፍ',
    'nav.roleMatrix': 'የሚና ማትሪክስ እና መለያ →',
    'nav.navigationHeader': 'አሰሳ',
    'nav.contextTabs.modules': 'ሞጁሎች M01–M15',
    'nav.contextTabs.tasks': 'የስራ ተግባራት ወረፋ',
    'nav.contextTabs.agtools': 'የግብርና መሳሪያዎች',
    'nav.contextTabs.reports': 'መደበኛ እና O4 ሪፖርቶች',
    'nav.contextTabs.planning': 'ዕቅድ እና በጀት',
    'nav.contextTabs.documents': 'የሰነድ ቁጥጥር',
    'nav.contextTabs.dashboard': 'የትንታኔ ዳሽቦርድ',
    'nav.contextTabs.m14': 'M14 · የክትትል እና ግምገማ አመልካቾች',
    'nav.contextTabs.gis': 'የኦሮሚያ GIS ካርታ',

    'a11y.languageLabel': 'ቋንቋ',
    'a11y.textSizeStandard': 'መደበኛ ጽሑፍ',
    'a11y.textSizeLarge': 'ትልቅ ጽሑፍ',
    'a11y.contrastStandard': 'መደበኛ ንጽጽር',
    'a11y.contrastHigh': 'ከፍተኛ ንጽጽር',
    'a11y.displaySettings': 'ዕይታ እና ተደራሽነት',

    'area.FA-01': 'የግብርና ልማት',
    'area.FA-02': 'ዕቅድ እና በጀት',
    'area.FA-03': 'የአፈጻጸም ክትትል',
    'area.FA-04': 'ሪፖርት እና ግምገማ',
    'area.FA-05': 'ማጽደቅ እና አስተዳደር',
    'area.FA-06': 'አስተዳደር እና ትንታኔ',

    'profile.PROFILE_A_FIELD_EXPERT': 'የመስክ ባለሙያ የስራ መድረክ',
    'profile.PROFILE_B_TEAM_MANAGER': 'የቡድን / ክፍል ኃላፊ የስራ መድረክ',
    'profile.PROFILE_C_DEPT_LEADERSHIP': 'የመምሪያ አመራር እና ልዩ ቁጥጥር',
    'profile.PROFILE_D_SYSTEM_ADMIN': 'የስርዓት አስተዳዳሪ የቁጥጥር ገጽ',

    'home.title': 'ተቋማዊ የግብርና ስራዎች መነሻ',
    'home.operatorLabel': 'ባለሙያ',
    'home.jurisdictionLabel': 'የስራ ክልል',
    'home.periodLabel': 'የሪፖርት ጊዜ',
    'home.allPeriods': 'ሁሉም ጊዜያት',
    'home.analyticsBtn': 'ተቋማዊ ትንታኔ',
    'home.quickActions': 'ፈጣን ተግባራት',
    'home.contextDepartment': 'ንቁ ክፍል (D01–D18)',
    'home.contextActivity': 'የተረጋገጠ ተግባር አውድ',
    'home.allDepartments': 'ሁሉም የተፈቀዱ ክፍሎች',
    'home.allActivities': 'ሁሉም የጸደቁ ተግባራት',
    'home.journeyTitle': 'ከጫፍ እስከ ጫፍ ተቋማዊ የስራ ሂደት',
    'home.journeySubtitle': 'የጸደቀ ተግባር → ዕቅድ → ምደባ → ትግበራ → ማስረጃ → ሪፖርት → ግምገማ → አፈጻጸም',
    'home.deptDirectoryTitle': 'የመምሪያዎች ማውጫ (D01–D18)',
    'home.deptDirectorySubtitle': 'ዕቅዶችን፣ የበጀት አፈጻጸምን፣ ተግባራትን እና M&E አመልካቾችን ለመከታተል የመምሪያ ማዕከል ይክፈቱ።',
    'home.serviceDiscoveryTitle': 'የአገልግሎት ማውጫ እና የስራ ገጾች',
    'home.personalPriorityTitle': 'የግል ቅድሚያ ሰሌዳ',
    'home.viewAllDepartments': 'ሁሉንም 18 አሳይ',
    'home.showLessDepartments': 'በአጭሩ አሳይ',
    'home.searchDepartments': 'መምሪያዎችን ፈልግ (D01–D18)...',
    'home.openCommandCenter': 'የመምሪያ ማዕከል ክፈት',
    'home.portalSubtitle': 'ውጤታማ ዕቅድ፣ የመስክ ትግበራ እና ዘላቂ የገጠር ልማት በኦሮሚያ ለማረጋገጥ በጋራ እንሰራለን።',
    'home.recentActivities': 'የቅርብ ጊዜ እንቅስቃሴዎች እና ማሳሰቢያዎች',
    'nav.dest.department': 'የመምሪያ መቆጣጠሪያ ማዕከል',

    'periodTier.ANNUAL': 'ዓመታዊ',
    'periodTier.QUARTERLY': 'ሩብ ዓመት',
    'periodTier.MONTHLY': 'ወርሃዊ',
    'periodTier.WEEKLY': 'ሳምንታዊ',

    'common.loading': 'የተፈቀዱ ተቋማዊ መዝገቦችን በመጫን ላይ…',
    'common.emptyTitle': 'ምንም መዝገብ አልተገኘም',
    'common.errorTitle': 'ተግባሩን ማጠናቀቅ አልተቻለም',
    'common.retry': 'እንደገና ሞክር',
    'common.dismiss': 'ዝጋ',
    'common.save': 'አስቀምጥ',
    'common.submit': 'አስገባ',
    'common.cancel': 'ሰርዝ',
    'common.confirm': 'አረጋግጥ',
    'common.previous': 'ቀዳሚ',
    'common.next': 'ቀጣይ',
    'common.pageOf': 'ገጽ {{page}} ከ {{totalPages}}',
    'common.showingRows': 'ከ {{total}} መስመሮች {{start}}–{{end}} እየታየ ነው',
    'common.rowsPerPage': 'መስመሮች',
    'common.unresolvedTermNote': 'የምንጭ ተቋማዊ ስያሜ ሳይለወጥ ተጠብቋል',
    'common.offlineBanner': 'ከመስመር ውጭ ዝግጁ · በመሳሪያው ላይ ተቀምጧል',
    'common.onlineBanner': 'በመስመር ላይ · የተመሳሰለ የስራ መድረክ',

    'reporting.eyebrow': 'BQQU Smart · ተቋማዊ ሪፖርት',
    'reporting.title': 'ተቋማዊ የሪፖርት አስተዳደር እና የO4 ማዕቀፍ',
    'reporting.subtitle': 'የሪፖርት ዳሽቦርድ · መዝገብ · ባለ 10-ደረጃ ዊዛርድ · የሪፖርት ጊዜያት · አብነቶች A–F · የO4 አዘጋጅ · 8-ምድብ ትንታኔ',
    'reporting.btn.new10Step': 'አዲስ ሪፖርት (10-ደረጃ)',
    'reporting.btn.o4Reports': 'የO4 ሪፖርቶች ({{count}})',
    'reporting.tab.dashboard': 'የሪፖርት ዳሽቦርድ',
    'reporting.tab.register': 'የሪፖርት መዝገብ',
    'reporting.tab.wizard': 'ባለ 10-ደረጃ ዊዛርድ',
    'reporting.tab.periods': 'የሪፖርት ጊዜያት',
    'reporting.tab.templates': 'የአብነት ቤተ-መጽሐፍት A–F',
    'reporting.tab.o4_workspace': 'የO4 ሪፖርት ማመንጫ',
    'reporting.tab.o4_builder': 'የO4 አብነት ገንቢ',
    'reporting.tab.analytics_8': 'ባለ 8-ምድብ ሰንጠረዦች',

    'docs.eyebrow': 'የሰነድ ማከማቻ እና ዶሴዎች',
    'docs.title': 'የሰነድ ቁጥጥር እና ኦፊሴላዊ ዶሴዎች',
    'docs.subtitle': 'ከመስመር ውጭ ዝግጅት፣ የስሪት ታሪክ፣ የመስመር ልዩነት፣ የተመሰጠሩ አባሪዎች፣ የQR ታማኝነት እና ቁጥጥር የሚደረግበት ስርጭት።',
    'docs.btn.manageTable': 'የሰነዶች ሰንጠረዥ አስተዳድር',
    'docs.btn.importJson': 'JSON አስመጣ',
    'docs.tab.register': 'መዝገብ',
    'docs.tab.editor': 'አዲስ',
    'docs.tab.preview': 'ቅድመ-ዕይታ',
    'docs.tab.diff': 'ስሪቶች',
    'docs.tab.distributions': 'የስርጭት መዝገብ',

    'tables.eyebrow': 'FA-06 · ሁለንተናዊ የሰንጠረዥ እና ስኪማ አስተዳደር',
    'tables.title': 'የሰንጠረዥ አስተዳደር ማዕከል',
    'tables.subtitle': 'የዳታቤዝ ስኪማዎችን ይመርምሩ፣ ብጁ ከመስመር ውጭ ሰንጠረዦችን ይፍጠሩ፣ አምዶችን ያክሉ ወይም ይሰይሙ፣ መዝገቦችን ያርትዑ እና የስኪማ ለውጦችን ይመልሱ።',
    'tables.btn.createNew': 'አዲስ ሰንጠረዥ ፍጠር',
    'tables.badge.adminOnly': 'የስኪማ DDL: አስተዳዳሪ ብቻ',
    'tables.metric.registered': 'የተመዘገቡ ሰንጠረዦች',
    'tables.metric.selected': 'የተመረጠ ሰንጠረዥ',
    'tables.metric.migrations': 'የስኪማ ለውጦች',
    'tables.metric.integrity': 'የSQLite ታማኝነት',
    'tables.tab.records': 'የውሂብ መዝገቦች',
    'tables.tab.structure': 'መዋቅር እና አምዶች',
    'tables.tab.config': 'ቅንብር እና እንደገና መሰየም',
    'tables.tab.history': 'የስኪማ ታሪክ እና መመለስ',
    'tables.history.title': 'የስኪማ ለውጥ ታሪክ እና ደህንነቱ የተጠበቀ መመለስ',
    'tables.history.emptyTitle': 'እስካሁን ምንም ብጁ የስኪማ ለውጦች አልተመዘገቡም',
    'tables.history.emptyDesc': 'ዋና ሰንጠረዦች በተዋሃደ መሠረታዊ ስኪማ v10 ይሰራሉ፤ እያንዳንዱ መፍጠር/ማስተካከል/መሰየም ተግባር እዚህ ይመዘገባል።',

    'activities.eyebrow': 'የተዋሃዱ ሞጁሎች · PM1–PM3 እና ልዩ ክፍሎች',
    'activities.title': 'የተግባራት እና የወላጅ ሞጁሎች የቁጥጥር ፓነል',
    'activities.subtitle': 'የአፈጻጸም ሞጁሎች ወደ 3 ወላጅ ሞጁሎች (M01–M03, M05–M07, M08–M09) እና ልዩ ክፍሎች ተዋህደዋል ({{role}})። እያንዳንዱ ቀዳሚ ሞጁል በራሱ ይከፈታል።',
    'activities.parentsHeading': 'የተዋሃዱ የአፈጻጸም ወላጅ ሞጁሎች ({{count}})',
    'activities.standaloneHeading': 'ራሳቸውን የቻሉ የአፈጻጸም እና አስተዳደር ሞጁሎች ({{count}})',
    'activities.btn.open': 'ክፈት',
    'activities.btn.new': 'አዲስ',
    'activities.btn.parentWorkspace': 'የወላጅ የስራ ገጽ',
    'activities.btn.exportCsv': 'CSV ላክ',
    'activities.btn.manageTable': 'የመዝገቦች ሰንጠረዥ አስተዳድር',

    'gov.config.eyebrow': 'ምዕራፍ 3 · ተቋማዊ አስተዳደር',
    'gov.config.title': 'ተቋማዊ የማዋቀሪያ ማዕከል',
    'gov.config.subtitle': 'የቢሮ መለያ፣ የስሪት ማዋቀሪያ ቅጂዎች፣ 18 ኦፊሴላዊ ክፍሎች፣ የEFY ቀን መቁጠሪያ፣ የስራ ሂደት ፖሊሲ v0.4 እና የውሳኔ መዝገቦችን ያስተዳድሩ።',
    'gov.config.tab.settings': 'ቅንብሮች እና የስሪት ታሪክ',
    'gov.config.tab.hierarchy': '18 ክፍሎች እና ተቋማዊ መዋቅር',
    'gov.config.tab.calendar': 'የEFY ቀን መቁጠሪያ እና በጀት',
    'gov.config.tab.policy': 'የስራ ሂደት ፖሊሲ v0.4 እና ውሳኔዎች (11)',
    'gov.config.tab.baseline': 'ያልተጠናቀቁ መሠረታዊ ማረጋገጫዎች',
    'gov.notifications.eyebrow': 'ማሳወቂያዎች እና ማጣሪያ',
    'gov.notifications.title': 'ተቋማዊ ማንቂያዎች እና ማሳወቂያዎች',
    'gov.notifications.subtitle': 'በሚና ላይ የተመሰረቱ የስራ ማሳሰቢያዎች፣ የአቅርቦት እጥረት ማንቂያዎች እና የማጽደቂያ ማስታወሻዎች።',
    'gov.search.eyebrow': 'ከመስመር ውጭ ፍለጋ',
    'gov.search.title': 'አጠቃላይ ከመስመር ውጭ ፍለጋ',
    'gov.search.subtitle': 'በተፈቀደ ሚና መሠረት በመዝገቦች፣ ሞጁሎች፣ ሰንጠረዦች፣ M&E አመልካቾች፣ ሰነዶች፣ የኦሮሚያ አካባቢዎች፣ ተግባራት፣ ዕቅዶች እና ሪፖርቶች ውስጥ ይፈልጉ።',
    'gov.profile.eyebrow': 'የRBAC ክፍለ-ጊዜ አውድ',
    'gov.profile.title': 'የባለሙያ መገለጫ እና የሚና ማረጋገጫ መቀየሪያ',
    'gov.profile.subtitle': 'የአሁኑን የፍቃድ ደረጃ፣ የቦታ ምደባ እና የ7ቱን ተቋማዊ ሚናዎች የፈቃድ ገደብ ይመርምሩ።',
    'gov.users.eyebrow': 'የፍቃድ አስተዳደር',
    'gov.users.title': 'የተጠቃሚ፣ የተቋማዊ ወሰን እና የሚና አስተዳደር',
    'gov.users.subtitle': 'የተጠቃሚ መለያዎችን ይፍጠሩ እና ያርትዑ፣ በ5 የወሰን መለኪያዎች የሚና ፍቃዶችን ያስተዳድሩ እና 8ቱን የታቀዱ የBPR ሚናዎች ከመስመር ውጭ ያስማሙ።',
    'gov.audit.eyebrow': 'የታማኝነት መዝገብ',
    'gov.audit.title': 'ተቋማዊ የኦዲት መዝገብ ({{count}})',
    'gov.audit.subtitle': 'ከሚናዎ ፍቃድ ውጭ ያሉ ሚስጥራዊ መረጃዎችን በራስ-ሰር የሚሸፍን የማይለወጥ የአካባቢ የኦዲት መዝገብ።',
    'gov.storage.eyebrow': 'ከመስመር ውጭ ማከማቻ እና ካዝና',
    'gov.storage.title': 'ከመስመር ውጭ ማከማቻ፣ የማከማቻ ጤና እና ምትኬ/መመለስ',
    'gov.storage.subtitle': 'የአካባቢ SQLite ዳታቤዝ፣ የBQQU_SMART_STATE ቅጂዎች፣ የAndroid ማከማቻ፣ AES-GCM ቁልፎች እና የተፈረሙ የምትኬ ጥቅሎችን ይመርምሩ።',
  },
};

export function translateKey(
  language: SupportedLanguage,
  key: keyof InstitutionalTranslationCatalog,
  vars?: Record<string, string | number>
): string {
  const dict = TRANSLATION_CATALOG[language] || TRANSLATION_CATALOG.en;
  let text = dict[key] || TRANSLATION_CATALOG.en[key] || key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
    }
  }
  return text;
}

/**
 * Governance Rule: Never invent official translations for unresolved institutional
 * terminology. When an English or Afaan Oromoo authoritative label is missing/unresolved,
 * return the exact verbatim source string with an honest transparency flag.
 */
export function formatInstitutionalTerm(params: {
  language: SupportedLanguage;
  oromoLabel?: string | null;
  englishLabel?: string | null;
  amharicLabel?: string | null;
  unresolved?: boolean;
}): { label: string; isUnresolvedFallback: boolean } {
  const cleanOm = params.oromoLabel?.trim();
  const cleanEn = params.englishLabel?.trim();
  const cleanAm = params.amharicLabel?.trim();

  if (params.language === 'om') {
    if (cleanOm) return { label: cleanOm, isUnresolvedFallback: Boolean(params.unresolved) };
    if (cleanEn) return { label: cleanEn, isUnresolvedFallback: true };
  }
  if (params.language === 'am') {
    if (cleanAm) return { label: cleanAm, isUnresolvedFallback: Boolean(params.unresolved) };
    if (cleanEn) return { label: cleanEn, isUnresolvedFallback: true };
    if (cleanOm) return { label: cleanOm, isUnresolvedFallback: true };
  }
  if (cleanEn) return { label: cleanEn, isUnresolvedFallback: Boolean(params.unresolved) };
  if (cleanOm) return { label: cleanOm, isUnresolvedFallback: Boolean(params.unresolved) };
  return { label: cleanAm || '—', isUnresolvedFallback: true };
}
