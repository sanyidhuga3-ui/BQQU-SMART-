import type {
  CentralAppState,
  ModuleCode,
  OperationalRecord,
} from '../types/bqqu';
import type {
  FormFieldCondition,
  FormFieldConfig,
  FormSchemaDefinition,
  FormSectionConfig,
  FormValidationResult,
  TableDefinition,
} from '../types/tableAndForm';
import { computeM04StockBalances, validateOperationalRecord } from './validation';
import { APPROVED_DEPARTMENTS_18 } from '../data/approvedBaseline/referenceRegisters';

const STANDARD_PERIOD_OPTIONS = [
  { value: '2026-Q4', label: '2026-Q4 (Current Quarter)' },
  { value: '2026-Q3', label: '2026-Q3' },
  { value: '2026-Q2', label: '2026-Q2' },
  { value: '2026-Q1', label: '2026-Q1' },
  { value: '2026-ANNUAL', label: 'EFY 2018 / 2026 Annual' },
  { value: '2027-Q1', label: '2027-Q1' },
];

const DEPARTMENT_OPTIONS = APPROVED_DEPARTMENTS_18.map((d) => ({
  value: d.code,
  label: `${d.code} · ${d.name}`,
}));

const COMMON_RECORD_SECTIONS: FormSectionConfig[] = [
  {
    id: 'core',
    title: 'Core Identity & Geography',
    description: 'Reference metadata, Oromia administrative unit, GPS coordinates, and reporting period.',
    columns: 2,
  },
  {
    id: 'module_specific',
    title: 'Module Operational Data',
    description: 'Domain-specific measurements, quantities, and standardized institutional fields.',
    columns: 2,
  },
  {
    id: 'notes',
    title: 'Summary & Remarks',
    columns: 1,
  },
];

const COMMON_RECORD_CORE_FIELDS: FormFieldConfig[] = [
  {
    name: 'title',
    label: 'Record Title / Activity Subject',
    type: 'text',
    required: true,
    minLength: 3,
    maxLength: 180,
    placeholder: 'e.g., Farmer Household / Scheme / Stock Entry',
    section: 'core',
    colSpan: 2,
  },
  {
    name: 'referenceCode',
    label: 'Reference Code',
    type: 'text',
    monospace: true,
    placeholder: 'Auto-generated if left blank (e.g. M01-ADAA-2026-019)',
    section: 'core',
  },
  {
    name: 'reportingPeriod',
    label: 'Reporting Period',
    type: 'select',
    required: true,
    defaultValue: '2026-Q4',
    options: STANDARD_PERIOD_OPTIONS,
    section: 'core',
  },
  {
    name: 'departmentId',
    label: 'Responsible Directorate / Department',
    type: 'select',
    options: [{ value: '', label: '— Default Module Directorate —' }, ...DEPARTMENT_OPTIONS],
    section: 'core',
  },
  {
    name: 'quantity',
    label: 'Primary Quantity',
    type: 'decimal',
    min: 0,
    defaultValue: 1,
    section: 'core',
  },
  {
    name: 'unit',
    label: 'Measurement Unit',
    type: 'text',
    required: true,
    defaultValue: 'records',
    placeholder: 'e.g. ha, kg, schemes, households',
    section: 'core',
  },
  {
    name: 'locationId',
    label: 'Administrative Location (Region → Zone → Woreda → Kebele)',
    type: 'cascading_location',
    required: true,
    defaultValue: 'loc-oromia',
    section: 'core',
    colSpan: 2,
  },
  {
    name: 'gpsCapture',
    label: 'GPS Coordinates & Accuracy',
    type: 'gps',
    section: 'core',
    colSpan: 2,
    helperText: 'Capture device GPS or enter decimal latitude/longitude (Oromia range: 3.4°N–10.6°N, 34.0°E–43.0°E).',
  },
];

const COMMON_RECORD_NOTES_FIELDS: FormFieldConfig[] = [
  {
    name: 'summary',
    label: 'Operational Summary / Technical Notes',
    type: 'textarea',
    required: true,
    minLength: 5,
    maxLength: 2000,
    placeholder: 'Summarize scope, field observations, verification evidence, and outcome.',
    section: 'notes',
    colSpan: 2,
  },
];

function buildOperationalSchema(
  moduleCode: ModuleCode,
  title: string,
  subtitle: string,
  parentModule: string | undefined,
  subModule: string | undefined,
  routeKey: FormSchemaDefinition['routeKey'],
  defaultUnit: string,
  moduleFields: FormFieldConfig[],
  templates: FormSchemaDefinition['templates'] = [],
  confidentiality: FormSchemaDefinition['confidentiality'] = 'PUBLIC_INTERNAL'
): FormSchemaDefinition {
  const coreFields = COMMON_RECORD_CORE_FIELDS.map((f) =>
    f.name === 'unit' ? { ...f, defaultValue: defaultUnit } : f
  );
  return {
    id: `form-${moduleCode.toLowerCase()}`,
    title,
    subtitle,
    applicationArea: confidentiality === 'CONFIDENTIAL_M15' ? 'FA-05 · Approval & Governance' : 'FA-01 · Agricultural Development',
    parentModule,
    subModule,
    moduleCode,
    routeKey,
    subsection: `${moduleCode} Operational Intake`,
    entityType: 'OPERATIONAL_RECORD',
    tableName: 'implementation_records',
    confidentiality,
    supportsDraft: true,
    supportsSubmit: true,
    submitLabel: `Submit ${moduleCode} Record`,
    draftLabel: 'Save Draft',
    sections: COMMON_RECORD_SECTIONS,
    fields: [...coreFields, ...moduleFields, ...COMMON_RECORD_NOTES_FIELDS],
    templates,
  };
}

export const FORM_REGISTRY: FormSchemaDefinition[] = [
  // ======================== M01 - M15 OPERATIONAL MODULES ========================
  buildOperationalSchema(
    'M01',
    'M01 · Farmer Registration & Agricultural Land Cadastre',
    'Register smallholder farmer households, demographic counts, and verified plot parcels.',
    'PM1 · Farmer, Extension & Agricultural Capacity Development',
    '1.1 · M01 Farmer Registry & Cadastre',
    'm01',
    'ha',
    [
      { name: 'farmerId', label: 'Farmer / Household ID', type: 'text', required: true, monospace: true, placeholder: 'FRM-ES-AD-0105', section: 'module_specific' },
      { name: 'farmerPhone', label: 'Mobile Phone (+2519...)', type: 'text', pattern: '^(\\+251|0)?9\\d{8}$', patternMessage: 'Use Ethiopian mobile format +2519XXXXXXXX or 09XXXXXXXX', placeholder: '+251911223344', section: 'module_specific' },
      { name: 'householdSize', label: 'Household Size', type: 'number', min: 1, max: 35, defaultValue: 4, section: 'module_specific' },
      { name: 'householdRelation', label: 'Respondent Role', type: 'select', defaultValue: 'Head of Household', options: [{ value: 'Head of Household', label: 'Head of Household' }, { value: 'Spouse', label: 'Spouse' }, { value: 'Adult Family Member', label: 'Adult Family Member' }], section: 'module_specific' },
      { name: 'plotCode', label: 'Primary Plot Code', type: 'text', monospace: true, placeholder: 'PLT-DNK-105A', section: 'module_specific' },
      { name: 'landSizeHa', label: 'Total Land Size (ha)', type: 'decimal', min: 0, max: 500, defaultValue: 1.5, unitSuffix: 'ha', section: 'module_specific' },
      { name: 'plotCount', label: 'Number of Plots', type: 'number', min: 0, max: 50, defaultValue: 1, section: 'module_specific' },
      { name: 'primaryCrop', label: 'Primary Crop', type: 'text', placeholder: 'Teff (Quncho), Bread Wheat, Maize', section: 'module_specific' },
    ],
    [
      {
        id: 'tpl-m01-teff',
        label: 'Smallholder Teff Household',
        description: 'Pre-fills standard Oromia teff farm profile (2.0 ha, 2 plots).',
        values: { unit: 'ha', quantity: 2.0, landSizeHa: 2.0, plotCount: 2, householdSize: 5, primaryCrop: 'Teff (Quncho)', householdRelation: 'Head of Household' },
      },
      {
        id: 'tpl-m01-wheat',
        label: 'Cluster Wheat Farmer',
        description: 'Pre-fills mechanized cluster wheat parcel (3.5 ha, 3 plots).',
        values: { unit: 'ha', quantity: 3.5, landSizeHa: 3.5, plotCount: 3, householdSize: 6, primaryCrop: 'Bread Wheat (Kakaba)', householdRelation: 'Head of Household' },
      },
    ]
  ),

  buildOperationalSchema(
    'M02',
    'M02 · Agricultural Extension & GIS Field Visit',
    'Log farm visits, crop growth stages, pest/disease scouting severity, and agronomy advisories.',
    'PM1 · Farmer, Extension & Agricultural Capacity Development',
    '1.2 · M02 Extension & GIS Visits',
    'm02',
    'ha inspected',
    [
      { name: 'linkedFarmerRecordId', label: 'Linked M01 Farmer Record', type: 'related_record', relatedEntityKey: 'FARMERS_M01', section: 'module_specific' },
      { name: 'scheduledDate', label: 'Visit Date', type: 'date', required: true, section: 'module_specific' },
      { name: 'cropStage', label: 'Crop Phenology Stage', type: 'text', placeholder: 'Tillering / Booting / Grain Filling', section: 'module_specific' },
      { name: 'scoutingSeverity', label: 'Pest / Disease Severity', type: 'select', defaultValue: 'LOW', options: [{ value: 'NONE', label: 'NONE — Healthy' }, { value: 'LOW', label: 'LOW — Minor Spots' }, { value: 'MODERATE', label: 'MODERATE — Treatment Needed' }, { value: 'HIGH', label: 'HIGH — Outbreak Alert' }], section: 'module_specific' },
      { name: 'advisoryNote', label: 'Extension Advisory Given', type: 'textarea', section: 'module_specific', colSpan: 2 },
      { name: 'followUpAction', label: 'Follow-Up Action & Target Date', type: 'text', section: 'module_specific', colSpan: 2 },
    ],
    [
      {
        id: 'tpl-m02-rust',
        label: 'Wheat Rust Scouting',
        description: 'Standard booting-stage wheat rust field inspection template.',
        values: { unit: 'ha inspected', quantity: 12, cropStage: 'Booting / Heading', scoutingSeverity: 'MODERATE', advisoryNote: 'Scout plot perimeter every 5 days and apply recommended fungicide if pustules expand.' },
      },
    ]
  ),

  buildOperationalSchema(
    'M03',
    'M03 · Farmer Training, FTC Demonstration & Adoption',
    'Capture FTC sessions, sex/youth disaggregated participants, and technology adoption rates.',
    'PM1 · Farmer, Extension & Agricultural Capacity Development',
    '1.3 · M03 Training & Adoption',
    'm03',
    'participants',
    [
      { name: 'trainingTopic', label: 'Training Topic / Curriculum', type: 'text', required: true, placeholder: 'Row Planting & NPSB Micro-dosing', section: 'module_specific' },
      { name: 'participantCategory', label: 'Participant Group', type: 'select', defaultValue: 'FARMER', options: [{ value: 'FARMER', label: 'Farmers' }, { value: 'DA_STAFF', label: 'DA / Extension Staff' }, { value: 'YOUTH_COOP', label: 'Youth Cooperative' }, { value: 'WUA_MEMBER', label: 'WUA Members' }], section: 'module_specific' },
      { name: 'femaleParticipants', label: 'Female Participants', type: 'number', min: 0, defaultValue: 20, section: 'module_specific' },
      { name: 'maleParticipants', label: 'Male Participants', type: 'number', min: 0, defaultValue: 25, section: 'module_specific' },
      { name: 'youthParticipants', label: 'Youth Participants (Subset)', type: 'number', min: 0, defaultValue: 18, section: 'module_specific' },
      { name: 'adoptionRatePct', label: 'Verified Adoption Rate (%)', type: 'percentage', min: 0, max: 100, defaultValue: 75, section: 'module_specific' },
      { name: 'demonstrationConducted', label: 'Practical FTC Demonstration Conducted', type: 'checkbox', defaultValue: true, section: 'module_specific' },
      { name: 'participantIds', label: 'Deduplicated Participant IDs (comma-separated)', type: 'string_list', placeholder: 'FRM-0101, FRM-0102', section: 'module_specific', colSpan: 2 },
      { name: 'followUpOutcome', label: 'Training Adoption Outcome', type: 'text', section: 'module_specific', colSpan: 2 },
    ]
  ),

  buildOperationalSchema(
    'M04',
    'M04 · Agricultural Input Stock Ledger',
    'Record seed, fertilizer, and agrochemical receipts, issues, transfers, and adjustments with stock balance safety.',
    undefined,
    undefined,
    'm04',
    'kg',
    [
      { name: 'movementType', label: 'Movement Type', type: 'select', required: true, defaultValue: 'RECEIPT', options: [{ value: 'RECEIPT', label: 'RECEIPT (Inbound)' }, { value: 'ISSUE', label: 'ISSUE (Outbound)' }, { value: 'TRANSFER', label: 'TRANSFER (Inter-Store)' }, { value: 'RETURN', label: 'RETURN (To Store)' }, { value: 'ADJUSTMENT', label: 'ADJUSTMENT (Reconcile)' }], section: 'module_specific' },
      { name: 'itemSku', label: 'Item SKU', type: 'text', required: true, monospace: true, placeholder: 'FERT-NPSB-50KG', section: 'module_specific' },
      { name: 'itemName', label: 'Input Item Name', type: 'text', required: true, placeholder: 'NPSB Blended Fertilizer 50kg', section: 'module_specific' },
      { name: 'warehouse', label: 'Source / Primary Warehouse', type: 'text', required: true, defaultValue: 'Adama Central Store', section: 'module_specific' },
      { name: 'targetWarehouse', label: 'Destination Warehouse (for Transfers)', type: 'text', visibleWhen: { field: 'movementType', equals: 'TRANSFER' }, section: 'module_specific' },
      { name: 'lotNumber', label: 'Batch / Lot Number', type: 'text', monospace: true, defaultValue: 'LOT-2026-A1', section: 'module_specific' },
      { name: 'expiryDate', label: 'Expiry Date', type: 'date', section: 'module_specific' },
      { name: 'unitCostEtb', label: 'Unit Cost (ETB)', type: 'currency', min: 0, defaultValue: 0, unitSuffix: 'ETB', section: 'module_specific' },
      { name: 'issuedTo', label: 'Issued To / Cooperative / Farmer', type: 'text', visibleWhen: { field: 'movementType', in: ['ISSUE', 'RETURN'] }, section: 'module_specific' },
    ],
    [
      {
        id: 'tpl-m04-npsb',
        label: 'NPSB Fertilizer Receipt',
        description: 'Pre-fills NPSB blended fertilizer store receipt template.',
        values: { movementType: 'RECEIPT', itemSku: 'FERT-NPSB-50KG', itemName: 'NPSB Blended Fertilizer', unit: 'kg', quantity: 5000, unitCostEtb: 82 },
      },
    ]
  ),

  buildOperationalSchema(
    'M05',
    'M05 · Irrigation Scheme Design, Infrastructure & Water Gates',
    'Document small-scale irrigation command areas, canal lengths, flow rates, and intake gate calibration.',
    'PM2 · Irrigation Infrastructure, Construction & WUA Governance',
    '2.1 · M05 Irrigation Design & Gates',
    'm05',
    'ha command',
    [
      { name: 'schemeCode', label: 'Irrigation Scheme Code', type: 'text', required: true, monospace: true, placeholder: 'IRR-ES-042', section: 'module_specific' },
      { name: 'gateId', label: 'Intake / Division Gate ID', type: 'text', monospace: true, placeholder: 'GATE-MAIN-01', section: 'module_specific' },
      { name: 'commandAreaHa', label: 'Design Command Area (ha)', type: 'decimal', min: 0, defaultValue: 120, unitSuffix: 'ha', section: 'module_specific' },
      { name: 'canalKm', label: 'Main & Secondary Canal Length (km)', type: 'decimal', min: 0, defaultValue: 4.5, unitSuffix: 'km', section: 'module_specific' },
      { name: 'flowRateLs', label: 'Measured Flow Rate (L/s)', type: 'decimal', min: 0, defaultValue: 185, unitSuffix: 'L/s', section: 'module_specific' },
      { name: 'gateCalibrated', label: 'Discharge Gate Calibrated & Verified', type: 'checkbox', defaultValue: true, section: 'module_specific' },
      { name: 'designInspectionNote', label: 'Hydraulic & Structural Note', type: 'textarea', section: 'module_specific', colSpan: 2 },
    ]
  ),

  buildOperationalSchema(
    'M06',
    'M06 · Irrigation Construction, Milestones & Payment Certificates',
    'Track civil works milestones, certified IPCs, contractor references, and approved vs. actual expenditure.',
    'PM2 · Irrigation Infrastructure, Construction & WUA Governance',
    '2.2 · M06 Construction & Payments',
    'm06',
    '% completion',
    [
      { name: 'projectCode', label: 'Construction Project Code', type: 'text', required: true, monospace: true, placeholder: 'PRJ-IRR-2026-06', section: 'module_specific' },
      { name: 'contractorRef', label: 'Contractor Name / License', type: 'text', required: true, section: 'module_specific' },
      { name: 'milestoneName', label: 'Current Work Milestone', type: 'text', required: true, placeholder: 'Diversion Weir & Lining Concrete Pour', section: 'module_specific' },
      { name: 'completionPct', label: 'Physical Completion (%)', type: 'percentage', min: 0, max: 100, defaultValue: 50, section: 'module_specific' },
      { name: 'ipcNumber', label: 'IPC Certificate Number', type: 'text', monospace: true, placeholder: 'IPC-2026-02', section: 'module_specific' },
      { name: 'approvedBudgetEtb', label: 'Approved Contract Budget (ETB)', type: 'currency', min: 0, defaultValue: 0, section: 'module_specific' },
      { name: 'certifiedAmountEtb', label: 'Certified Payment Amount (ETB)', type: 'currency', min: 0, defaultValue: 0, section: 'module_specific' },
      { name: 'actualExpenditureEtb', label: 'Cumulative Actual Expenditure (ETB)', type: 'currency', min: 0, defaultValue: 0, section: 'module_specific' },
      { name: 'retainagePct', label: 'Retention / Retainage (%)', type: 'percentage', min: 0, max: 30, defaultValue: 5, section: 'module_specific' },
    ]
  ),

  buildOperationalSchema(
    'M07',
    'M07 · Water Users Association (WUA) & Scheme O&M Governance',
    'Register WUA membership, fee collection recovery, maintenance campaigns, and dispute status.',
    'PM2 · Irrigation Infrastructure, Construction & WUA Governance',
    '2.3 · M07 WUA & O&M Governance',
    'm07',
    'members',
    [
      { name: 'wuaName', label: 'Water Users Association Name', type: 'text', required: true, placeholder: 'Denkaka Irrigation WUA', section: 'module_specific' },
      { name: 'linkedSchemeRecordId', label: 'Linked M05 Irrigation Scheme', type: 'related_record', relatedEntityKey: 'SCHEMES_M05', section: 'module_specific' },
      { name: 'memberCount', label: 'Active WUA Members', type: 'number', min: 1, defaultValue: 120, section: 'module_specific' },
      { name: 'feeCollectionEtb', label: 'O&M Fees Collected (ETB)', type: 'currency', min: 0, defaultValue: 0, section: 'module_specific' },
      { name: 'feeRecoveryRatePct', label: 'Fee Recovery Rate (%)', type: 'percentage', min: 0, max: 100, defaultValue: 85, section: 'module_specific' },
      { name: 'omInspectionStatus', label: 'O&M Readiness Status', type: 'select', defaultValue: 'SATISFACTORY', options: [{ value: 'SATISFACTORY', label: 'Satisfactory' }, { value: 'NEEDS_MAINTENANCE', label: 'Needs Maintenance' }, { value: 'CRITICAL', label: 'Critical Repair Required' }], section: 'module_specific' },
      { name: 'canalMaintainedKm', label: 'Canal Desilted / Maintained (km)', type: 'decimal', min: 0, defaultValue: 2.5, section: 'module_specific' },
    ]
  ),

  buildOperationalSchema(
    'M08',
    'M08 · Soil Conservation, Terracing & Watershed Management',
    'Track treated micro-watershed hectares, bund/terrace lengths, check dams, and community labor.',
    'PM3 · Watershed Conservation, Terracing & Forestry Development',
    '3.1 · M08 Watershed & Terracing',
    'm08',
    'ha treated',
    [
      { name: 'watershedName', label: 'Micro-Watershed Name', type: 'text', required: true, section: 'module_specific' },
      { name: 'watershedAreaHa', label: 'Treated Area (ha)', type: 'decimal', min: 0, defaultValue: 45, section: 'module_specific' },
      { name: 'terraceBundKm', label: 'Soil / Stone Bund & Terrace Length (km)', type: 'decimal', min: 0, defaultValue: 18, section: 'module_specific' },
      { name: 'checkDamsCount', label: 'Check Dams Constructed (count)', type: 'number', min: 0, defaultValue: 12, section: 'module_specific' },
      { name: 'laborDays', label: 'Community Labor Person-Days', type: 'number', min: 0, defaultValue: 450, section: 'module_specific' },
      { name: 'erosionRiskLevel', label: 'Baseline Erosion Risk', type: 'select', defaultValue: 'MODERATE', options: [{ value: 'LOW', label: 'LOW' }, { value: 'MODERATE', label: 'MODERATE' }, { value: 'HIGH', label: 'HIGH' }], section: 'module_specific' },
    ]
  ),

  buildOperationalSchema(
    'M09',
    'M09 · Agroforestry, Seedlings & Nursery Production',
    'Record nursery seedling production, tree species planted, and survival monitoring rates.',
    'PM3 · Watershed Conservation, Terracing & Forestry Development',
    '3.2 · M09 Forestry & Nurseries',
    'm09',
    'seedlings',
    [
      { name: 'nurseryName', label: 'Nursery Site Name', type: 'text', required: true, section: 'module_specific' },
      { name: 'treeSpecies', label: 'Tree / Shrub Species', type: 'text', required: true, placeholder: 'Grevillea, Cordia africana, Acacia, Avocado', section: 'module_specific' },
      { name: 'seedlingsProduced', label: 'Seedlings Produced', type: 'number', min: 0, defaultValue: 25000, section: 'module_specific' },
      { name: 'seedlingsPlanted', label: 'Seedlings Planted', type: 'number', min: 0, defaultValue: 22000, section: 'module_specific' },
      { name: 'survivalRatePct', label: 'Verified Survival Rate (%)', type: 'percentage', min: 0, max: 100, defaultValue: 82, section: 'module_specific' },
      { name: 'rehabAreaHa', label: 'Afforested / Rehab Area (ha)', type: 'decimal', min: 0, defaultValue: 14, section: 'module_specific' },
    ]
  ),

  buildOperationalSchema(
    'M10',
    'M10 · Crop Harvest & Cooperative Aggregation',
    'Log harvested tonnage/quintals, moisture grade, and cooperative collection centers.',
    undefined,
    undefined,
    'm10',
    'quintals',
    [
      { name: 'commodityName', label: 'Commodity / Crop Name', type: 'text', required: true, placeholder: 'Bread Wheat / White Teff / Washed Coffee', section: 'module_specific' },
      { name: 'varietyName', label: 'Improved Variety Name', type: 'text', placeholder: 'Quncho / Kakaba / 74110', section: 'module_specific' },
      { name: 'harvestQtyQt', label: 'Harvested Quantity (Quintals)', type: 'decimal', min: 0, defaultValue: 120, section: 'module_specific' },
      { name: 'yieldQtPerHa', label: 'Measured Yield (qt/ha)', type: 'decimal', min: 0, defaultValue: 38, section: 'module_specific' },
      { name: 'moisturePct', label: 'Grain Moisture (%)', type: 'percentage', min: 5, max: 40, defaultValue: 12.5, section: 'module_specific' },
      { name: 'qualityGrade', label: 'Quality Grade', type: 'select', defaultValue: 'GRADE_1', options: [{ value: 'GRADE_1', label: 'Grade 1 (Export / Certified)' }, { value: 'GRADE_2', label: 'Grade 2 (Standard)' }, { value: 'GRADE_3', label: 'Grade 3 (Local)' }], section: 'module_specific' },
      { name: 'aggregationCenter', label: 'Aggregation Union / Cooperative Center', type: 'text', section: 'module_specific' },
    ]
  ),

  buildOperationalSchema(
    'M11',
    'M11 · Value Chain Batch & Offline QR Traceability',
    'Generate QR-verified origin batches linking farmer/coop source, processing stage, and lot volume.',
    undefined,
    undefined,
    'm11',
    'kg lot',
    [
      { name: 'batchCode', label: 'Traceability Batch Code', type: 'text', required: true, monospace: true, placeholder: 'BCH-ORM-2026-1101', section: 'module_specific' },
      { name: 'commodityName', label: 'Traceable Commodity', type: 'text', required: true, placeholder: 'Specialty Washed Coffee', section: 'module_specific' },
      { name: 'originCoop', label: 'Origin Primary Cooperative', type: 'text', required: true, section: 'module_specific' },
      { name: 'destinationBuyer', label: 'Destination Union / Buyer / Export Port', type: 'text', section: 'module_specific' },
      { name: 'processingStage', label: 'Value-Chain Stage', type: 'select', defaultValue: 'CLEANED_BAGGED', options: [{ value: 'HARVESTED', label: 'Harvested' }, { value: 'WASHED_MILLED', label: 'Washed / Milled' }, { value: 'CLEANED_BAGGED', label: 'Cleaned & Bagged' }, { value: 'DISPATCHED', label: 'Dispatched' }], section: 'module_specific' },
      { name: 'qrPayload', label: 'Verified QR Payload (auto-generated if blank)', type: 'text', monospace: true, section: 'module_specific', colSpan: 2 },
    ]
  ),

  buildOperationalSchema(
    'M12',
    'M12 · Livestock Census, Health & AI Breeding',
    'Record herd headcounts, vaccination campaigns, AI inseminations, and livestock disease alerts.',
    undefined,
    undefined,
    'm12',
    'head',
    [
      { name: 'species', label: 'Livestock Species', type: 'select', required: true, defaultValue: 'Cattle', options: [{ value: 'Cattle', label: 'Cattle' }, { value: 'Sheep / Goats', label: 'Sheep / Goats' }, { value: 'Poultry', label: 'Poultry' }, { value: 'Camels', label: 'Camels' }, { value: 'Equines', label: 'Equines' }, { value: 'Beehives', label: 'Beehives (Colonies)' }], section: 'module_specific' },
      { name: 'herdCount', label: 'Herd / Animal Headcount', type: 'number', min: 1, defaultValue: 250, section: 'module_specific' },
      { name: 'vaccinatedCount', label: 'Animals Vaccinated', type: 'number', min: 0, defaultValue: 240, section: 'module_specific' },
      { name: 'vaccineType', label: 'Vaccine / Clinical Intervention', type: 'text', placeholder: 'FMD / LSD / Anthrax / AI Semen', section: 'module_specific' },
      { name: 'aiServicesCount', label: 'AI Breeding Services', type: 'number', min: 0, defaultValue: 0, section: 'module_specific' },
      { name: 'diseaseOutbreakSuspected', label: 'Suspected Notifiable Outbreak', type: 'checkbox', defaultValue: false, section: 'module_specific' },
    ]
  ),

  buildOperationalSchema(
    'M13',
    'M13 · Food Security & PSNP Safety Net',
    'Track eligible PSNP households, public-works / direct support transfers, and food security status.',
    undefined,
    undefined,
    'm13',
    'households',
    [
      { name: 'psnpBeneficiaryCount', label: 'Total PSNP Beneficiaries', type: 'number', min: 1, defaultValue: 80, section: 'module_specific' },
      { name: 'psnpFemaleHeaded', label: 'Female-Headed Households', type: 'number', min: 0, defaultValue: 32, section: 'module_specific' },
      { name: 'transferType', label: 'Transfer Modality', type: 'select', defaultValue: 'CASH_AND_GRAIN', options: [{ value: 'CASH', label: 'Cash Transfer' }, { value: 'GRAIN', label: 'Grain / Food Basket' }, { value: 'CASH_AND_GRAIN', label: 'Mixed Cash & Grain' }], section: 'module_specific' },
      { name: 'foodGapMonths', label: 'Measured Food Gap (Months)', type: 'number', min: 0, max: 12, defaultValue: 3, section: 'module_specific' },
      { name: 'transferDisbursedEtb', label: 'Total Cash Disbursed (ETB)', type: 'currency', min: 0, defaultValue: 0, section: 'module_specific' },
      { name: 'publicWorkCompletedPct', label: 'Public Work Fulfillment (%)', type: 'percentage', min: 0, max: 100, defaultValue: 90, section: 'module_specific' },
    ]
  ),

  buildOperationalSchema(
    'M15',
    'M15 · Confidential Grievance Redress & Safeguard Intake',
    'Restricted AES-256 encrypted intake for safeguard complaints, land disputes, and GBV/SEAH cases.',
    undefined,
    undefined,
    'm15',
    'case',
    [
      { name: 'caseNumber', label: 'Sealed Case Number', type: 'text', required: true, monospace: true, placeholder: 'M15-CASE-2026-009', section: 'module_specific' },
      { name: 'complainantRef', label: 'Complainant Reference (Sealed in Vault)', type: 'text', required: true, confidential: true, allowedRoles: ['CASE_OFFICER', 'ADMIN'], placeholder: 'Anonymized or verified complainant ID', section: 'module_specific' },
      { name: 'grievanceCategory', label: 'Grievance Category', type: 'select', required: true, defaultValue: 'LAND_RIGHT_OF_WAY', options: [{ value: 'LAND_RIGHT_OF_WAY', label: 'Land / Canal Right-of-Way' }, { value: 'INPUT_ALLOCATION', label: 'Input Allocation Dispute' }, { value: 'SAFEGUARD_COMPLIANCE', label: 'Environmental & Social Safeguard' }, { value: 'PSNP_TARGETING', label: 'PSNP Targeting Appeal' }], section: 'module_specific' },
      { name: 'severityLevel', label: 'Severity Level', type: 'select', required: true, defaultValue: 'HIGH', options: [{ value: 'LOW', label: 'LOW' }, { value: 'MEDIUM', label: 'MEDIUM' }, { value: 'HIGH', label: 'HIGH' }, { value: 'CRITICAL', label: 'CRITICAL' }], section: 'module_specific' },
      { name: 'caseOfficerUserId', label: 'Assigned Safeguard Case Officer', type: 'related_record', relatedEntityKey: 'USERS', section: 'module_specific' },
      { name: 'resolutionDueDate', label: 'Target Resolution Due Date', type: 'date', section: 'module_specific' },
      { name: 'sealedDetails', label: 'Confidential Case Dossier Details (Encrypted at Rest)', type: 'textarea', confidential: true, allowedRoles: ['CASE_OFFICER', 'ADMIN'], section: 'module_specific', colSpan: 2 },
    ],
    [],
    'CONFIDENTIAL_M15'
  ),

  // ======================== M14 & IMPLEMENTATION MONITORING ========================
  {
    id: 'form-m14-indicator',
    title: 'M14 · Monitoring & Evaluation KPI Definition & Entry',
    subtitle: 'Define formula-driven KPI targets, baseline vs. actual values, and lock formulas once verified.',
    applicationArea: 'FA-03 · Implementation Monitoring',
    moduleCode: 'M14',
    routeKey: 'm14',
    subsection: 'M14 KPI Registry & Formula Intake',
    entityType: 'INDICATOR_RECORD',
    tableName: 'indicators',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    submitLabel: 'Save & Submit Indicator',
    draftLabel: 'Save Draft KPI',
    sections: [
      { id: 'meta', title: 'Indicator Metadata & Module Scope', columns: 2 },
      { id: 'formula', title: 'Safe Formula & Baseline / Target Values', columns: 2 },
    ],
    fields: [
      { name: 'code', label: 'Indicator Code', type: 'text', required: true, monospace: true, placeholder: 'KPI-IRR-04', section: 'meta' },
      { name: 'name', label: 'Indicator Title', type: 'text', required: true, placeholder: 'Share of command area actively irrigated', section: 'meta' },
      { name: 'module', label: 'Target Operational Module', type: 'select', required: true, defaultValue: 'M05', options: ['M01','M02','M03','M04','M05','M06','M07','M08','M09','M10','M11','M12','M13','M14'].map((m) => ({ value: m, label: m })), section: 'meta' },
      { name: 'reportingPeriod', label: 'Reporting Period', type: 'select', required: true, defaultValue: '2026-Q4', options: STANDARD_PERIOD_OPTIONS, section: 'meta' },
      { name: 'locationId', label: 'Geographic Scope', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'meta', colSpan: 2 },
      { name: 'formula', label: 'Safe Formula Expression', type: 'text', required: true, monospace: true, defaultValue: '(actual / target) * 100', helperText: 'Allowed variables: actual, target, baseline, previousActual, planned, achieved', section: 'formula', colSpan: 2 },
      { name: 'baseline', label: 'Baseline Value (leave blank if unavailable)', type: 'decimal', section: 'formula' },
      { name: 'target', label: 'Target Value', type: 'decimal', required: true, min: 0, section: 'formula' },
      { name: 'actual', label: 'Measured Actual (leave blank if unmeasured)', type: 'decimal', min: 0, section: 'formula' },
      { name: 'previousActual', label: 'Previous Period Actual (optional)', type: 'decimal', min: 0, section: 'formula' },
      { name: 'unit', label: 'KPI Unit', type: 'text', required: true, defaultValue: '%', section: 'formula' },
      { name: 'evidenceRef', label: 'Verification Evidence Reference', type: 'text', placeholder: 'e.g., M14-FIELD-AUDIT-2026-Q4', section: 'formula' },
    ],
  },

  // ======================== PLANNING MANAGEMENT (FIVE TIERS + MONITORING + BUDGET + CA) ========================
  {
    id: 'form-strategic-plan',
    title: 'Strategic Plan (5-Year Regional Horizon)',
    subtitle: 'Define institutional 5-year vision, mission, goals, and Ethiopian Fiscal Year bounds.',
    applicationArea: 'FA-02 · Planning & Budgeting',
    routeKey: 'planning',
    subsection: 'Strategic Plan Form',
    entityType: 'STRATEGIC_PLAN',
    tableName: 'plans',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Strategic Horizon & Objectives', columns: 2 }],
    fields: [
      { name: 'planCode', label: 'Strategic Plan Code', type: 'text', monospace: true, placeholder: 'STR-OBOA-2026-2030', section: 'main' },
      { name: 'department', label: 'Lead Directorate', type: 'select', options: DEPARTMENT_OPTIONS, defaultValue: 'DEPT-01', section: 'main' },
      { name: 'title', label: 'Strategic Plan Title', type: 'text', required: true, minLength: 4, section: 'main', colSpan: 2 },
      { name: 'startYear', label: 'Start Year / EFY', type: 'number', required: true, min: 2015, max: 2040, defaultValue: 2026, section: 'main' },
      { name: 'endYear', label: 'End Year / EFY', type: 'number', required: true, min: 2015, max: 2045, defaultValue: 2030, section: 'main' },
      { name: 'priority', label: 'Priority', type: 'select', defaultValue: 'HIGH', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
      { name: 'vision', label: 'Strategic Vision Statement', type: 'textarea', required: true, section: 'main', colSpan: 2 },
      { name: 'mission', label: 'Institutional Mission', type: 'textarea', section: 'main', colSpan: 2 },
      { name: 'mandateAlignment', label: 'Regional Mandate Alignment', type: 'text', placeholder: 'Oromia Agricultural Transformation Charter', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-annual-plan',
    title: 'Annual Operational Plan (EFY)',
    subtitle: 'Cascade from Strategic Plan into annual budget ceiling and approved department targets.',
    applicationArea: 'FA-02 · Planning & Budgeting',
    routeKey: 'planning',
    subsection: 'Annual Plan Form',
    entityType: 'ANNUAL_PLAN',
    tableName: 'plans',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Annual Plan Configuration', columns: 2 }],
    fields: [
      { name: 'planCode', label: 'Annual Plan Code', type: 'text', monospace: true, placeholder: 'ANN-2026-01', section: 'main' },
      { name: 'strategicPlanId', label: 'Parent Strategic Plan', type: 'related_record', relatedEntityKey: 'STRATEGIC_PLANS', required: true, section: 'main' },
      { name: 'fiscalYearLabel', label: 'Gregorian Fiscal Year', type: 'text', required: true, defaultValue: '2026', section: 'main' },
      { name: 'ethiopianFiscalYear', label: 'Ethiopian Fiscal Year (EFY)', type: 'text', required: true, defaultValue: 'EFY 2018/2019', section: 'main' },
      { name: 'title', label: 'Annual Plan Title', type: 'text', required: true, section: 'main', colSpan: 2 },
      { name: 'department', label: 'Lead Directorate', type: 'select', required: true, options: DEPARTMENT_OPTIONS, defaultValue: 'DEPT-01', section: 'main' },
      { name: 'priority', label: 'Priority', type: 'select', defaultValue: 'HIGH', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'annualTargetTotal', label: 'Annual Physical Target', type: 'decimal', min: 0, defaultValue: 5000, section: 'main' },
      { name: 'targetUnit', label: 'Target Unit', type: 'text', required: true, defaultValue: 'ha', section: 'main' },
      { name: 'totalBudgetEtb', label: 'Approved Annual Budget (ETB)', type: 'currency', required: true, min: 0, defaultValue: 2500000, section: 'main' },
      { name: 'budgetSource', label: 'Budget Source', type: 'select', defaultValue: 'REGIONAL_TREASURY', options: [{ value: 'REGIONAL_TREASURY', label: 'Regional Treasury' }, { value: 'FEDERAL_GRANT', label: 'Federal Block Grant' }, { value: 'DONOR_PARTNER', label: 'Development Partner' }], section: 'main' },
      { name: 'startDate', label: 'Fiscal Start Date', type: 'date', required: true, defaultValue: '2026-01-01', section: 'main' },
      { name: 'endDate', label: 'Fiscal End Date', type: 'date', required: true, defaultValue: '2026-12-31', section: 'main' },
      { name: 'locationId', label: 'Administrative Scope', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-quarterly-plan',
    title: 'Quarterly Plan Distribution (Q1–Q4)',
    subtitle: 'Allocate annual targets into Q1–Q4 with optional Equal-Split 25% calculation.',
    applicationArea: 'FA-02 · Planning & Budgeting',
    routeKey: 'planning',
    subsection: 'Quarterly Plan Form',
    entityType: 'QUARTERLY_PLAN',
    tableName: 'plans',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Quarterly Breakdown', columns: 2 }],
    fields: [
      { name: 'planCode', label: 'Quarterly Plan Code', type: 'text', monospace: true, placeholder: 'QTR-2026-Q4', section: 'main' },
      { name: 'annualPlanId', label: 'Parent Annual Plan', type: 'related_record', relatedEntityKey: 'ANNUAL_PLANS', required: true, section: 'main' },
      { name: 'quarter', label: 'Quarter Window', type: 'select', required: true, defaultValue: 'Q4', options: ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => ({ value: q, label: q })), section: 'main' },
      { name: 'allocationMethod', label: 'Allocation Method', type: 'select', defaultValue: 'EQUAL_SPLIT', options: [{ value: 'EQUAL_SPLIT', label: 'Equal Split (25%)' }, { value: 'MANUAL', label: 'Manual Distribution' }], section: 'main' },
      { name: 'title', label: 'Quarterly Plan Title', type: 'text', required: true, section: 'main', colSpan: 2 },
      { name: 'department', label: 'Lead Directorate', type: 'select', options: DEPARTMENT_OPTIONS, defaultValue: 'DEPT-01', section: 'main' },
      { name: 'priority', label: 'Priority', type: 'select', defaultValue: 'MEDIUM', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'quarterlyTarget', label: 'Quarterly Target', type: 'decimal', required: true, min: 0, defaultValue: 1250, section: 'main' },
      { name: 'targetUnit', label: 'Target Unit', type: 'text', required: true, defaultValue: 'ha', section: 'main' },
      { name: 'allocatedBudgetEtb', label: 'Quarterly Budget (ETB)', type: 'currency', required: true, min: 0, defaultValue: 625000, section: 'main' },
      { name: 'startDate', label: 'Quarter Start Date', type: 'date', defaultValue: '2026-10-01', section: 'main' },
      { name: 'endDate', label: 'Quarter End Date', type: 'date', defaultValue: '2026-12-31', section: 'main' },
      { name: 'carryForwardNote', label: 'Carry-Forward / Seasonal Note', type: 'text', section: 'main', colSpan: 2 },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-monthly-plan',
    title: 'Monthly Workplan & Implementation Target',
    subtitle: 'Break down quarterly priorities into monthly physical milestones and responsible units.',
    applicationArea: 'FA-02 · Planning & Budgeting',
    routeKey: 'planning',
    subsection: 'Monthly Plan Form',
    entityType: 'MONTHLY_PLAN',
    tableName: 'plans',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Monthly Horizon', columns: 2 }],
    fields: [
      { name: 'planCode', label: 'Monthly Plan Code', type: 'text', monospace: true, placeholder: 'MON-2026-11', section: 'main' },
      { name: 'quarterlyPlanId', label: 'Parent Quarterly Plan', type: 'related_record', relatedEntityKey: 'QUARTERLY_PLANS', required: true, section: 'main' },
      { name: 'monthLabel', label: 'Month Label (e.g., 2026-11)', type: 'text', required: true, defaultValue: '2026-11', section: 'main' },
      { name: 'ethiopianMonthLabel', label: 'Ethiopian Month Label', type: 'text', defaultValue: 'Sadaasa 2019', section: 'main' },
      { name: 'title', label: 'Monthly Workplan Title', type: 'text', required: true, section: 'main', colSpan: 2 },
      { name: 'monthlyTarget', label: 'Monthly Physical Target', type: 'decimal', min: 0, defaultValue: 400, section: 'main' },
      { name: 'targetUnit', label: 'Target Unit', type: 'text', required: true, defaultValue: 'ha', section: 'main' },
      { name: 'allocatedBudgetEtb', label: 'Monthly Budget (ETB)', type: 'currency', min: 0, defaultValue: 200000, section: 'main' },
      { name: 'responsibleUnit', label: 'Executing Unit / Team', type: 'text', required: true, defaultValue: 'Zone Field Unit', section: 'main' },
      { name: 'startDate', label: 'Month Start Date', type: 'date', section: 'main' },
      { name: 'endDate', label: 'Month End Date', type: 'date', section: 'main' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-weekly-plan',
    title: 'Weekly / Daily Field Workplan',
    subtitle: 'Schedule weekly/daily extension & engineering operational targets.',
    applicationArea: 'FA-02 · Planning & Budgeting',
    routeKey: 'planning',
    subsection: 'Weekly Plan Form',
    entityType: 'WEEKLY_PLAN',
    tableName: 'plans',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Weekly Schedule', columns: 2 }],
    fields: [
      { name: 'planCode', label: 'Weekly Plan Code', type: 'text', monospace: true, placeholder: 'WK-2026-W46', section: 'main' },
      { name: 'monthlyPlanId', label: 'Parent Monthly Plan', type: 'related_record', relatedEntityKey: 'MONTHLY_PLANS', required: true, section: 'main' },
      { name: 'title', label: 'Weekly Workplan Title', type: 'text', required: true, section: 'main', colSpan: 2 },
      { name: 'weekStartDate', label: 'Week Start Date', type: 'date', required: true, section: 'main' },
      { name: 'weekEndDate', label: 'Week End Date', type: 'date', required: true, section: 'main' },
      { name: 'weeklyTarget', label: 'Weekly Physical Target', type: 'decimal', min: 0, defaultValue: 100, section: 'main' },
      { name: 'targetUnit', label: 'Target Unit', type: 'text', required: true, defaultValue: 'ha', section: 'main' },
      { name: 'responsibleOfficerId', label: 'Responsible Officer', type: 'related_record', relatedEntityKey: 'USERS', required: true, section: 'main' },
      { name: 'priority', label: 'Priority', type: 'select', defaultValue: 'MEDIUM', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-planned-activity',
    title: 'Planned Activity & Deliverable Allocation',
    subtitle: 'Assign physical targets, unit measures, baselines, and allocated ETB budgets.',
    applicationArea: 'FA-02 · Planning & Budgeting',
    routeKey: 'planning',
    subsection: 'Planned Activity Form',
    entityType: 'PLANNED_ACTIVITY',
    tableName: 'planned_activities',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Activity Target & Resource Line', columns: 2 }],
    fields: [
      { name: 'activityCode', label: 'Activity Code', type: 'text', monospace: true, placeholder: 'ACT-M05-01', section: 'main' },
      { name: 'planId', label: 'Parent Plan ID', type: 'related_record', relatedEntityKey: 'ANNUAL_PLANS', section: 'main' },
      { name: 'title', label: 'Planned Activity Name', type: 'text', required: true, section: 'main', colSpan: 2 },
      { name: 'module', label: 'Operational Module', type: 'select', required: true, defaultValue: 'M01', options: ['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12', 'M13', 'M14'].map((m) => ({ value: m, label: m })), section: 'main' },
      { name: 'planLevel', label: 'Target Tier', type: 'select', defaultValue: 'QUARTERLY', options: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY', 'DEPARTMENTAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'department', label: 'Lead Directorate', type: 'select', options: DEPARTMENT_OPTIONS, defaultValue: 'DEPT-01', section: 'main' },
      { name: 'responsibleOfficerId', label: 'Responsible Officer', type: 'related_record', relatedEntityKey: 'USERS', section: 'main' },
      { name: 'plannedTarget', label: 'Planned Target', type: 'decimal', required: true, min: 0, defaultValue: 100, section: 'main' },
      { name: 'actualAchieved', label: 'Actual Achieved (leave blank if unmeasured)', type: 'decimal', min: 0, section: 'main' },
      { name: 'unit', label: 'Measurement Unit', type: 'text', required: true, defaultValue: 'ha', section: 'main' },
      { name: 'estimatedBudgetEtb', label: 'Estimated Budget (ETB)', type: 'currency', min: 0, defaultValue: 50000, section: 'main' },
      { name: 'actualExpenditureEtb', label: 'Actual Expenditure (ETB)', type: 'currency', min: 0, section: 'main' },
      { name: 'expenditureLedgerAvailable', label: 'Expenditure Ledger Verified', type: 'checkbox', defaultValue: false, section: 'main' },
      { name: 'startDate', label: 'Start Date', type: 'date', section: 'main' },
      { name: 'endDate', label: 'End Date', type: 'date', section: 'main' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
      { name: 'description', label: 'Activity Description', type: 'textarea', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-monitoring-record',
    title: 'Implementation Progress Monitoring Observation',
    subtitle: 'Log physical vs. financial execution milestones and variance notes.',
    applicationArea: 'FA-03 · Implementation Monitoring',
    routeKey: 'planning',
    subsection: 'Monitoring Observation Form',
    entityType: 'MONITORING_RECORD',
    tableName: 'monitoring_observations',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Observation Metrics', columns: 2 }],
    fields: [
      { name: 'planId', label: 'Monitored Annual Plan', type: 'related_record', relatedEntityKey: 'ANNUAL_PLANS', required: true, section: 'main' },
      { name: 'planLevel', label: 'Plan Tier', type: 'select', defaultValue: 'QUARTERLY', options: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY', 'DEPARTMENTAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'module', label: 'Module', type: 'select', required: true, defaultValue: 'M05', options: ['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12', 'M13', 'M14'].map((m) => ({ value: m, label: m })), section: 'main' },
      { name: 'reportingPeriod', label: 'Reporting Period', type: 'select', required: true, defaultValue: '2026-Q4', options: STANDARD_PERIOD_OPTIONS, section: 'main' },
      { name: 'monitoringDate', label: 'Monitoring Date', type: 'date', required: true, section: 'main' },
      { name: 'unit', label: 'Physical Unit', type: 'text', required: true, defaultValue: 'ha', section: 'main' },
      { name: 'plannedQty', label: 'Planned Quantity', type: 'decimal', min: 0, section: 'main' },
      { name: 'actualQty', label: 'Actual Quantity', type: 'decimal', min: 0, section: 'main' },
      { name: 'plannedBudgetEtb', label: 'Planned Budget (ETB)', type: 'currency', min: 0, section: 'main' },
      { name: 'actualExpenditureEtb', label: 'Actual Expenditure (ETB)', type: 'currency', min: 0, section: 'main' },
      { name: 'expenditureLedgerAvailable', label: 'Financial Ledger Available (Honesty Flag)', type: 'checkbox', defaultValue: false, section: 'main' },
      { name: 'startDate', label: 'Checkpoint Start Date', type: 'date', section: 'main' },
      { name: 'dueDate', label: 'Checkpoint Due Date', type: 'date', section: 'main' },
      { name: 'locationId', label: 'Observation Location', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
      { name: 'fieldObservations', label: 'Field Verification Observations', type: 'textarea', required: true, section: 'main', colSpan: 2 },
      { name: 'bottlenecks', label: 'Identified Bottlenecks / Risks', type: 'textarea', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-budget-allocation',
    title: 'Budget Allocation & Treasury Line',
    subtitle: 'Register government treasury or donor budget lines with commitment & expenditure ledger honesty.',
    applicationArea: 'FA-02 · Planning & Budgeting',
    routeKey: 'planning',
    subsection: 'Budget Line Allocation Form',
    entityType: 'BUDGET_ALLOCATION',
    tableName: 'budget_allocations',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Treasury Line Details', columns: 2 }],
    fields: [
      { name: 'budgetCode', label: 'Budget Account Code', type: 'text', required: true, monospace: true, placeholder: 'BDG-6212-01', section: 'main' },
      { name: 'planId', label: 'Linked Annual Plan', type: 'related_record', relatedEntityKey: 'ANNUAL_PLANS', required: true, section: 'main' },
      { name: 'planLevel', label: 'Plan Tier', type: 'select', defaultValue: 'ANNUAL', options: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY', 'DEPARTMENTAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'department', label: 'Department', type: 'select', required: true, options: DEPARTMENT_OPTIONS, defaultValue: 'DEPT-01', section: 'main' },
      { name: 'budgetCategory', label: 'Budget Category', type: 'select', required: true, defaultValue: 'CAPITAL', options: ['CAPITAL', 'RECURRENT', 'EXTENSION_INPUTS', 'INFRASTRUCTURE', 'OPERATIONS', 'TRAINING'].map((c) => ({ value: c, label: c })), section: 'main' },
      { name: 'fundingSource', label: 'Funding Source', type: 'select', defaultValue: 'REGIONAL_TREASURY', options: [{ value: 'REGIONAL_TREASURY', label: 'Regional Treasury' }, { value: 'FEDERAL_GRANT', label: 'Federal Block Grant' }, { value: 'DONOR_PARTNER', label: 'Development Partner' }], section: 'main' },
      { name: 'fiscalYearLabel', label: 'Fiscal Year', type: 'text', required: true, defaultValue: '2026', section: 'main' },
      { name: 'ethiopianFiscalYear', label: 'Ethiopian Fiscal Year', type: 'text', defaultValue: 'EFY 2018/2019', section: 'main' },
      { name: 'allocatedAmountEtb', label: 'Allocated Amount (ETB)', type: 'currency', required: true, min: 0, defaultValue: 100000, section: 'main' },
      { name: 'committedAmountEtb', label: 'Committed Amount (ETB)', type: 'currency', min: 0, section: 'main' },
      { name: 'actualExpenditureEtb', label: 'Actual Expenditure (ETB)', type: 'currency', min: 0, section: 'main' },
      { name: 'expenditureRecorded', label: 'Expenditure Ledger Recorded', type: 'checkbox', defaultValue: false, section: 'main' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
      { name: 'notes', label: 'Budget Notes & Ledger Reference', type: 'textarea', section: 'main', colSpan: 2 },
    ],
  },

  {
    id: 'form-corrective-action',
    title: 'Corrective Action & Remediation Plan',
    subtitle: 'Track variance remediation actions, assigned owners, and verification due dates.',
    applicationArea: 'FA-03 · Implementation Monitoring',
    routeKey: 'planning',
    subsection: 'Corrective Action Form',
    entityType: 'CORRECTIVE_ACTION',
    tableName: 'corrective_actions',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'main', title: 'Corrective Action Details', columns: 2 }],
    fields: [
      { name: 'actionCode', label: 'Action Code', type: 'text', monospace: true, placeholder: 'CA-2026-001', section: 'main' },
      { name: 'linkedEntityType', label: 'Linked Entity Type', type: 'select', required: true, defaultValue: 'PLAN', options: ['PLAN', 'MONITORING', 'INDICATOR', 'REPORT', 'O4_REPORT'].map((t) => ({ value: t, label: t })), section: 'main' },
      { name: 'linkedEntityId', label: 'Linked Plan / Record ID', type: 'text', required: true, placeholder: 'ann-01', section: 'main' },
      { name: 'department', label: 'Department', type: 'select', options: DEPARTMENT_OPTIONS, defaultValue: 'DEPT-01', section: 'main' },
      { name: 'title', label: 'Issue / Variance Title', type: 'text', required: true, section: 'main', colSpan: 2 },
      { name: 'priority', label: 'Priority', type: 'select', defaultValue: 'HIGH', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((s) => ({ value: s, label: s })), section: 'main' },
      { name: 'targetResolutionDate', label: 'Target Resolution Date', type: 'date', required: true, section: 'main' },
      { name: 'responsibleOfficerId', label: 'Responsible Action Owner', type: 'related_record', relatedEntityKey: 'USERS', required: true, section: 'main' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
      { name: 'issueDescription', label: 'Issue / Variance Description', type: 'textarea', required: true, section: 'main', colSpan: 2 },
      { name: 'rootCause', label: 'Root Cause Analysis', type: 'textarea', required: true, section: 'main', colSpan: 2 },
      { name: 'correctiveActionPlan', label: 'Remediation Action Plan', type: 'textarea', required: true, section: 'main', colSpan: 2 },
    ],
  },

  // ======================== TASKS QUEUE ========================
  {
    id: 'form-task',
    title: 'Field Task Assignment & Work Queue',
    subtitle: 'Schedule daily/weekly/monthly/quarterly assignments linked to M01–M15 modules and assignee officers.',
    applicationArea: 'FA-03 · Implementation Monitoring',
    routeKey: 'tasks',
    subsection: 'Task Creation Form',
    entityType: 'TASK_RECORD',
    tableName: 'assignments',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    submitLabel: 'Assign Task',
    sections: [{ id: 'main', title: 'Task Parameters', columns: 2 }],
    fields: [
      { name: 'title', label: 'Task Title', type: 'text', required: true, minLength: 3, section: 'main', colSpan: 2 },
      { name: 'module', label: 'Module', type: 'select', required: true, defaultValue: 'M02', options: ['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12', 'M13', 'M14'].map((m) => ({ value: m, label: m })), section: 'main' },
      { name: 'horizon', label: 'Planning Horizon', type: 'select', defaultValue: 'WEEKLY', options: ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL'].map((h) => ({ value: h, label: h })), section: 'main' },
      { name: 'priority', label: 'Priority', type: 'select', defaultValue: 'MEDIUM', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => ({ value: p, label: p })), section: 'main' },
      { name: 'dueDate', label: 'Due Date', type: 'date', required: true, section: 'main' },
      { name: 'assigneeUserId', label: 'Assigned Staff Member', type: 'related_record', relatedEntityKey: 'USERS', required: true, section: 'main' },
      { name: 'parentPlanId', label: 'Parent Annual Plan (optional)', type: 'related_record', relatedEntityKey: 'ANNUAL_PLANS', section: 'main' },
      { name: 'activityCategory', label: 'Activity Category', type: 'text', placeholder: 'e.g., Field Verification, Crop Calendar', section: 'main' },
      { name: 'completionPct', label: 'Completion (%)', type: 'percentage', min: 0, max: 100, defaultValue: 0, section: 'main' },
      { name: 'locationId', label: 'Target Location', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'main', colSpan: 2 },
      { name: 'description', label: 'Task Instructions & Deliverable', type: 'textarea', required: true, section: 'main', colSpan: 2 },
    ],
  },

  // ======================== HR STAFFING VAULT ========================
  {
    id: 'form-hr-staff',
    title: 'HR Staffing Vault & Duty Station Registry',
    subtitle: 'Manage employee credentials, pay grades, contract status, and confidential PII.',
    applicationArea: 'FA-06 · Administration & Analytics',
    routeKey: 'hr',
    subsection: 'HR Staff Registration Form',
    entityType: 'HR_STAFF_RECORD',
    tableName: 'hr_staff',
    confidentiality: 'CONFIDENTIAL_HR',
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: 'Save Staff Record',
    requiredRoles: ['HR_MANAGER', 'ADMIN'],
    sections: [
      { id: 'identity', title: 'Staff Identity & Role', columns: 2 },
      { id: 'confidential', title: 'Confidential Compensation & Contact PII', columns: 2 },
    ],
    fields: [
      { name: 'staffId', label: 'Employee / Staff ID', type: 'text', required: true, monospace: true, placeholder: 'EMP-ORM-0412', section: 'identity' },
      { name: 'fullName', label: 'Full Name', type: 'text', required: true, minLength: 3, section: 'identity' },
      { name: 'jobTitle', label: 'Job Title / Position', type: 'text', required: true, section: 'identity' },
      { name: 'department', label: 'Assigned Department', type: 'select', required: true, options: DEPARTMENT_OPTIONS, defaultValue: 'DEPT-01', section: 'identity' },
      { name: 'employmentStatus', label: 'Employment Status', type: 'select', defaultValue: 'ACTIVE', options: ['ACTIVE','ON_LEAVE','SECONDED','SUSPENDED','RETIRED'].map((s) => ({ value: s, label: s })), section: 'identity' },
      { name: 'locationId', label: 'Duty Station Location', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'identity', colSpan: 2 },
      { name: 'grade', label: 'Civil Service Pay Grade', type: 'text', confidential: true, allowedRoles: ['HR_MANAGER', 'ADMIN'], placeholder: 'Grade XIII', section: 'confidential' },
      { name: 'phone', label: 'Private Phone Number', type: 'text', confidential: true, allowedRoles: ['HR_MANAGER', 'ADMIN'], section: 'confidential' },
      { name: 'monthlySalaryEtb', label: 'Gross Monthly Salary (ETB)', type: 'currency', min: 0, confidential: true, allowedRoles: ['HR_MANAGER', 'ADMIN'], section: 'confidential' },
      { name: 'emergencyContact', label: 'Emergency Contact', type: 'text', confidential: true, allowedRoles: ['HR_MANAGER', 'ADMIN'], section: 'confidential' },
    ],
  },

  // ======================== LOCATIONS & GEO ADMIN ========================
  {
    id: 'form-location-unit',
    title: 'Oromia Administrative Location Unit',
    subtitle: 'Register or update Region, Zone, Special Zone, Woreda, Town Admin, or Kebele records.',
    applicationArea: 'FA-06 · Administration & Analytics',
    routeKey: 'locations',
    subsection: 'Location Unit Registration',
    entityType: 'LOCATION_UNIT',
    tableName: 'locations',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: 'Save Administrative Unit',
    requiredRoles: ['SUPERVISOR', 'ADMIN'],
    sections: [{ id: 'geo', title: 'Hierarchy & Geospatial Metadata', columns: 2 }],
    fields: [
      { name: 'name', label: 'Official English Name', type: 'text', required: true, section: 'geo' },
      { name: 'afaanOromoName', label: 'Afaan Oromo Official Name', type: 'text', required: true, section: 'geo' },
      { name: 'level', label: 'Administrative Level', type: 'select', required: true, defaultValue: 'WOREDA', options: ['REGION','ZONE','WOREDA','KEBELE'].map((l) => ({ value: l, label: l })), section: 'geo' },
      { name: 'administrativeType', label: 'Classification Type', type: 'select', defaultValue: 'RURAL_WOREDA', options: ['REGION','ZONE','SPECIAL_ZONE','RURAL_WOREDA','TOWN_ADMINISTRATION','SPECIAL_WOREDA','RURAL_KEBELE','URBAN_KEBELE'].map((t) => ({ value: t, label: t })), section: 'geo' },
      { name: 'code', label: 'Internal Code', type: 'text', required: true, monospace: true, section: 'geo' },
      { name: 'officialCode', label: 'Official P-Code (e.g. ET040801)', type: 'text', monospace: true, section: 'geo' },
      { name: 'parentId', label: 'Parent Location Unit', type: 'related_record', relatedEntityKey: 'LOCATIONS', required: true, section: 'geo', colSpan: 2 },
      { name: 'gpsCapture', label: 'Centroid Coordinates (Lat / Lng)', type: 'gps', section: 'geo', colSpan: 2 },
      { name: 'active', label: 'Active in Hierarchy', type: 'checkbox', defaultValue: true, section: 'geo' },
    ],
  },

  // ======================== CONTROLLED DOCUMENTS ========================
  {
    id: 'form-document',
    title: 'Controlled Institutional Document & Memo',
    subtitle: 'Author versioned technical memos, IPC approvals, guidelines, or sealed M15 briefs.',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    routeKey: 'documents',
    subsection: 'Document Authoring Form',
    entityType: 'DOCUMENT_RECORD',
    tableName: 'documents',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'doc', title: 'Document Control & Content', columns: 2 }],
    fields: [
      { name: 'docNumber', label: 'Document Control Number', type: 'text', required: true, monospace: true, placeholder: 'DOC-BQQU-2026-019', section: 'doc' },
      { name: 'title', label: 'Document Title', type: 'text', required: true, minLength: 4, section: 'doc' },
      { name: 'docType', label: 'Document Type', type: 'select', defaultValue: 'TECHNICAL_MEMO', options: ['TECHNICAL_MEMO','IPC_PAYMENT_CERT','FIELD_GUIDELINE','DIRECTIVE','SAFEGUARD_BRIEF'].map((t) => ({ value: t, label: t })), section: 'doc' },
      { name: 'module', label: 'Related Module', type: 'select', defaultValue: 'M06', options: ['M01','M02','M03','M04','M05','M06','M07','M08','M09','M10','M11','M12','M13','M14','M15'].map((m) => ({ value: m, label: m })), section: 'doc' },
      { name: 'confidentiality', label: 'Confidentiality Tier', type: 'select', defaultValue: 'PUBLIC_INTERNAL', options: [{ value: 'PUBLIC_INTERNAL', label: 'PUBLIC_INTERNAL' }, { value: 'CONFIDENTIAL_HR', label: 'CONFIDENTIAL_HR' }, { value: 'CONFIDENTIAL_M15', label: 'CONFIDENTIAL_M15' }], section: 'doc' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'doc', colSpan: 2 },
      { name: 'body', label: 'Document Body / Official Text', type: 'textarea', required: true, minLength: 10, section: 'doc', colSpan: 2 },
    ],
  },

  // ======================== REPORTING WORKSPACE ========================
  {
    id: 'form-reporting-period',
    title: 'Fiscal & Reporting Period Configuration',
    subtitle: 'Configure open/locked Ethiopian Fiscal Year reporting windows and grace periods.',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    routeKey: 'reports',
    subsection: 'Reporting Period Form',
    entityType: 'REPORTING_PERIOD',
    tableName: 'fiscal_periods',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: false,
    supportsSubmit: true,
    requiredRoles: ['SUPERVISOR', 'ADMIN'],
    sections: [{ id: 'period', title: 'Period Window', columns: 2 }],
    fields: [
      { name: 'code', label: 'Period Code', type: 'text', required: true, monospace: true, placeholder: '2026-Q4', section: 'period' },
      { name: 'label', label: 'Display Label', type: 'text', required: true, placeholder: 'EFY 2018 Quarter 4', section: 'period' },
      { name: 'periodType', label: 'Period Granularity', type: 'select', defaultValue: 'QUARTERLY', options: ['WEEKLY','MONTHLY','QUARTERLY','ANNUAL'].map((p) => ({ value: p, label: p })), section: 'period' },
      { name: 'status', label: 'Submission Window Status', type: 'select', defaultValue: 'OPEN', options: ['OPEN','GRACE_PERIOD','CLOSED','LOCKED'].map((s) => ({ value: s, label: s })), section: 'period' },
      { name: 'startDate', label: 'Start Date', type: 'date', required: true, section: 'period' },
      { name: 'endDate', label: 'End Date', type: 'date', required: true, section: 'period' },
      { name: 'submissionDeadline', label: 'Submission Deadline', type: 'date', required: true, section: 'period' },
    ],
  },

  {
    id: 'form-report',
    title: 'Institutional Report Authoring Wizard',
    subtitle: 'Create verified institutional progress reports linked to periods and approved templates.',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    routeKey: 'reports',
    subsection: 'Institutional Report Form',
    entityType: 'REPORT',
    tableName: 'reports',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'rep', title: 'Report Header & Scope', columns: 2 }],
    fields: [
      { name: 'title', label: 'Report Title', type: 'text', required: true, section: 'rep', colSpan: 2 },
      { name: 'reportingPeriod', label: 'Reporting Period', type: 'select', required: true, defaultValue: '2026-Q4', options: STANDARD_PERIOD_OPTIONS, section: 'rep' },
      { name: 'templateId', label: 'Report Template', type: 'related_record', relatedEntityKey: 'REPORT_TEMPLATES', section: 'rep' },
      { name: 'moduleScope', label: 'Module Scope', type: 'select', defaultValue: 'ALL', options: ['ALL','M01','M02','M03','M04','M05','M06','M07','M08','M09','M10','M11','M12','M13','M14'].map((m) => ({ value: m, label: m })), section: 'rep' },
      { name: 'locationId', label: 'Administrative Scope', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'rep', colSpan: 2 },
      { name: 'executiveSummary', label: 'Executive Summary', type: 'textarea', required: true, section: 'rep', colSpan: 2 },
    ],
  },

  {
    id: 'form-standardized-report',
    title: 'Standardized Oromia BoA Workbook Instance',
    subtitle: 'Initialize official Unkaa (Sheet A), CHU (Sheet B), Budget (Sheet C), or Consolidated Part I–V reports.',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    routeKey: 'reports',
    subsection: 'Standardized Report Form',
    entityType: 'STANDARDIZED_REPORT',
    tableName: 'standardized_reports',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'std', title: 'Workbook Metadata', columns: 2 }],
    fields: [
      { name: 'title', label: 'Workbook Instance Title', type: 'text', required: true, section: 'std', colSpan: 2 },
      { name: 'reportType', label: 'Official Sheet Type', type: 'select', required: true, defaultValue: 'A_AG_LAND', options: [{ value: 'A_AG_LAND', label: 'Sheet A — Agricultural & Land (Unkaa)' }, { value: 'B_CHU_EMPLOYMENT', label: 'Sheet B — Rural Employment (CHU)' }, { value: 'C_BUDGET_EXPENDITURE', label: 'Sheet C — Budget & Expenditure' }, { value: 'D_CONSOLIDATED', label: 'Consolidated Report (Part I–V)' }], section: 'std' },
      { name: 'reportingPeriod', label: 'Reporting Period', type: 'select', required: true, defaultValue: '2026-Q4', options: STANDARD_PERIOD_OPTIONS, section: 'std' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'std', colSpan: 2 },
    ],
  },

  {
    id: 'form-o4-report',
    title: 'O4 Dynamic Institutional Report',
    subtitle: 'Create dynamic narrative and numeric reporting instances based on published O4 templates.',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    routeKey: 'reports',
    subsection: 'O4 Dynamic Report Form',
    entityType: 'O4_REPORT',
    tableName: 'o4_reports',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: true,
    supportsSubmit: true,
    sections: [{ id: 'o4', title: 'O4 Submission Context', columns: 2 }],
    fields: [
      { name: 'title', label: 'O4 Report Title', type: 'text', required: true, section: 'o4', colSpan: 2 },
      { name: 'templateId', label: 'O4 Template', type: 'related_record', relatedEntityKey: 'O4_TEMPLATES', required: true, section: 'o4' },
      { name: 'reportingPeriod', label: 'Reporting Period', type: 'select', required: true, defaultValue: '2026-Q4', options: STANDARD_PERIOD_OPTIONS, section: 'o4' },
      { name: 'locationId', label: 'Jurisdiction', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'o4', colSpan: 2 },
      { name: 'narrative', label: 'Institutional Narrative', type: 'textarea', required: true, section: 'o4', colSpan: 2 },
    ],
  },

  // ======================== GOVERNANCE, USERS, CONFIG, DELEGATIONS ========================
  {
    id: 'form-user-account',
    title: 'User Account & Institutional Role Provisioning',
    subtitle: 'Provision staff accounts, assign RBAC roles, department scope, and geographic boundaries.',
    applicationArea: 'FA-06 · Administration & Analytics',
    routeKey: 'users',
    subsection: 'User Account Form',
    entityType: 'USER_ACCOUNT',
    tableName: 'users',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: 'Save User Account',
    requiredRoles: ['ADMIN'],
    sections: [{ id: 'usr', title: 'Identity & Authorization Scope', columns: 2 }],
    fields: [
      { name: 'name', label: 'Full Name', type: 'text', required: true, minLength: 3, section: 'usr' },
      { name: 'email', label: 'Institutional Email', type: 'text', required: true, pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$', patternMessage: 'Enter a valid email address', section: 'usr' },
      { name: 'roleCode', label: 'Authoritative Role', type: 'select', required: true, defaultValue: 'EXTENSION_OFFICER', options: ['EXTENSION_OFFICER','SUPERVISOR','STOREKEEPER','ENGINEER','CASE_OFFICER','HR_MANAGER','ADMIN'].map((r) => ({ value: r, label: r })), section: 'usr' },
      { name: 'scopeType', label: 'Enforcement Scope Tier', type: 'select', defaultValue: 'GEOGRAPHIC', options: ['INSTITUTION','DEPARTMENT','ORG_UNIT','GEOGRAPHIC','ASSIGNMENT'].map((s) => ({ value: s, label: s })), section: 'usr' },
      { name: 'departmentId', label: 'Assigned Department', type: 'select', options: [{ value: '', label: '— None —' }, ...DEPARTMENT_OPTIONS], section: 'usr' },
      { name: 'assignedLocationId', label: 'Assigned Geographic Boundary', type: 'cascading_location', required: true, defaultValue: 'loc-oromia', section: 'usr', colSpan: 2 },
      { name: 'active', label: 'Account Active', type: 'checkbox', defaultValue: true, section: 'usr' },
    ],
  },

  {
    id: 'form-organization-config',
    title: 'Institutional Configuration & Fiscal Settings',
    subtitle: 'Configure bureau title, EFY window, security enforcement, and stock threshold controls.',
    applicationArea: 'FA-06 · Administration & Analytics',
    routeKey: 'configuration',
    subsection: 'Institutional Configuration Form',
    entityType: 'ORGANIZATION_CONFIG',
    tableName: 'organization_config',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: 'Publish Configuration Version',
    requiredRoles: ['ADMIN'],
    sections: [{ id: 'cfg', title: 'Institutional Controls', columns: 2 }],
    fields: [
      { name: 'organizationName', label: 'Bureau / Institution Name', type: 'text', required: true, section: 'cfg', colSpan: 2 },
      { name: 'activeFiscalYear', label: 'Active Fiscal Year', type: 'text', required: true, defaultValue: 'EFY 2018 (2025/26)', section: 'cfg' },
      { name: 'activeReportingPeriod', label: 'Active Reporting Period', type: 'select', required: true, defaultValue: '2026-Q4', options: STANDARD_PERIOD_OPTIONS, section: 'cfg' },
      { name: 'lowStockThreshold', label: 'M04 Low Stock Alert Threshold', type: 'number', required: true, min: 1, defaultValue: 200, section: 'cfg' },
      { name: 'enforceStrictLocationScope', label: 'Enforce Strict Geographic Jurisdiction', type: 'checkbox', defaultValue: true, section: 'cfg' },
    ],
  },

  {
    id: 'form-workflow-delegation',
    title: 'Workflow Authority Delegation',
    subtitle: 'Temporarily delegate review/approval authority across authorized staff with date bounds.',
    applicationArea: 'FA-06 · Administration & Analytics',
    routeKey: 'configuration',
    subsection: 'Workflow Delegation Form',
    entityType: 'WORKFLOW_DELEGATION',
    tableName: 'workflow_delegations',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: 'Grant Delegation',
    requiredRoles: ['ADMIN', 'SUPERVISOR'],
    sections: [{ id: 'del', title: 'Delegation Mandate', columns: 2 }],
    fields: [
      { name: 'fromUserId', label: 'Delegating Authority (From)', type: 'related_record', relatedEntityKey: 'USERS', required: true, section: 'del' },
      { name: 'toUserId', label: 'Delegate Recipient (To)', type: 'related_record', relatedEntityKey: 'USERS', required: true, section: 'del' },
      { name: 'scopeModule', label: 'Scope (ALL or Module)', type: 'select', defaultValue: 'ALL', options: ['ALL','M01','M02','M03','M04','M05','M06','M07','M08','M09','M10','M11','M12','M13','M14'].map((m) => ({ value: m, label: m })), section: 'del' },
      { name: 'startDate', label: 'Effective Start Date', type: 'date', required: true, section: 'del' },
      { name: 'endDate', label: 'Expiry Date', type: 'date', required: true, section: 'del' },
      { name: 'reason', label: 'Justification / Official Memo Ref', type: 'text', required: true, section: 'del', colSpan: 2 },
    ],
  },

  // ======================== AG UTILITIES ========================
  {
    id: 'form-crop-calendar',
    title: 'Crop Calendar Schedule Entry',
    subtitle: 'Create offline Meher / Belg / Bona sowing, weeding, and harvest windows per zone.',
    applicationArea: 'FA-01 · Agricultural Development',
    routeKey: 'agtools',
    subsection: 'Crop Calendar Entry Form',
    entityType: 'CROP_CALENDAR_PLAN',
    tableName: 'crop_calendar_plans',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: 'Save Crop Calendar Window',
    sections: [{ id: 'cal', title: 'Seasonal Agronomic Schedule', columns: 2 }],
    fields: [
      { name: 'crop', label: 'Crop & Recommended Variety', type: 'text', required: true, placeholder: 'Teff (Quncho)', section: 'cal' },
      { name: 'season', label: 'Growing Season', type: 'select', required: true, defaultValue: 'MEHER', options: ['MEHER','BELG','BONA'].map((s) => ({ value: s, label: s })), section: 'cal' },
      { name: 'zoneId', label: 'Target Oromia Zone', type: 'cascading_location', required: true, defaultValue: 'loc-zn-east-shewa', section: 'cal', colSpan: 2 },
      { name: 'sowingWindow', label: 'Sowing Window', type: 'text', required: true, placeholder: 'July 05 – July 25', section: 'cal' },
      { name: 'weedingWindow', label: 'Weeding Window', type: 'text', required: true, placeholder: 'Aug 10 – Sep 05', section: 'cal' },
      { name: 'harvestWindow', label: 'Harvest Window', type: 'text', required: true, placeholder: 'Nov 10 – Dec 15', section: 'cal' },
      { name: 'notes', label: 'Agronomy & Input Notes', type: 'textarea', section: 'cal', colSpan: 2 },
    ],
  },

  {
    id: 'form-weather-cache',
    title: 'Local Weather Observation Cache Entry',
    subtitle: 'Update offline meteorological cache for field advisory guidance.',
    applicationArea: 'FA-01 · Agricultural Development',
    routeKey: 'agtools',
    subsection: 'Weather Cache Entry Form',
    entityType: 'WEATHER_CACHE_ENTRY',
    tableName: 'weather_cache',
    confidentiality: 'PUBLIC_INTERNAL',
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: 'Save Weather Cache',
    sections: [{ id: 'wx', title: 'Local Meteorological Observation', columns: 2 }],
    fields: [
      { name: 'locationName', label: 'Station / Zone Name', type: 'text', required: true, section: 'wx' },
      { name: 'season', label: 'Season', type: 'select', required: true, defaultValue: 'MEHER', options: ['MEHER','BELG','BONA'].map((s) => ({ value: s, label: s })), section: 'wx' },
      { name: 'locationId', label: 'Administrative Location', type: 'cascading_location', required: true, defaultValue: 'loc-zn-east-shewa', section: 'wx', colSpan: 2 },
      { name: 'temperatureC', label: 'Mean Temperature (°C)', type: 'decimal', required: true, min: -5, max: 50, defaultValue: 22.5, unitSuffix: '°C', section: 'wx' },
      { name: 'rainfallMm7d', label: '7-Day Rainfall (mm)', type: 'decimal', required: true, min: 0, max: 600, defaultValue: 25, unitSuffix: 'mm', section: 'wx' },
      { name: 'humidityPct', label: 'Relative Humidity (%)', type: 'percentage', required: true, min: 5, max: 100, defaultValue: 65, section: 'wx' },
      { name: 'advisory', label: 'Field Weather Advisory', type: 'textarea', required: true, section: 'wx', colSpan: 2 },
    ],
  },
];

export function getAllFormSchemas(): FormSchemaDefinition[] {
  return FORM_REGISTRY;
}

export function getFormSchema(schemaId: string): FormSchemaDefinition | undefined {
  const normalized = schemaId === 'form-m14-kpi' ? 'form-m14-indicator' : schemaId;
  return FORM_REGISTRY.find((s) => s.id === normalized);
}

export function getFormSchemaByModule(moduleCode: ModuleCode): FormSchemaDefinition | undefined {
  if (moduleCode === 'M14') return getFormSchema('form-m14-indicator');
  return FORM_REGISTRY.find((s) => s.moduleCode === moduleCode);
}

export function evaluateFieldCondition(
  condition: FormFieldCondition | undefined,
  values: Record<string, unknown>
): boolean {
  if (!condition) return true;
  const current = values[condition.field];
  if (condition.equals !== undefined) return current === condition.equals;
  if (condition.notEquals !== undefined) return current !== condition.notEquals;
  if (condition.in !== undefined) return condition.in.includes(current as string | number | boolean);
  if (condition.truthy) return Boolean(current);
  return true;
}

export function buildInitialFormValues(
  schema: FormSchemaDefinition,
  seedOverrides?: Record<string, unknown>
): Record<string, unknown> {
  const initial: Record<string, unknown> = {};
  for (const field of schema.fields) {
    if (field.defaultValue !== undefined) {
      initial[field.name] = field.defaultValue;
    } else if (field.type === 'checkbox') {
      initial[field.name] = false;
    } else if (
      field.type === 'number' ||
      field.type === 'decimal' ||
      field.type === 'currency' ||
      field.type === 'percentage'
    ) {
      initial[field.name] = '';
    } else if (field.type === 'string_list' || field.type === 'multiselect') {
      initial[field.name] = [];
    } else {
      initial[field.name] = '';
    }
  }
  if (seedOverrides) {
    for (const [k, v] of Object.entries(seedOverrides)) {
      if (v !== undefined) initial[k] = v;
    }
  }
  return initial;
}

/**
 * Generates an automated FormSchemaDefinition directly from any TableDefinition
 * so custom or system tables always get full metadata-driven Create/Edit forms.
 */
export function buildFormSchemaFromTableDefinition(
  table: TableDefinition
): FormSchemaDefinition {
  const existing = table.formSchemaId ? getFormSchema(table.formSchemaId) : undefined;
  if (existing && !table.isSystem && table.columns.length === existing.fields.length) {
    return existing;
  }

  const fields: FormFieldConfig[] = table.columns
    .filter((c) => c.visible !== false && c.columnName !== 'id' && c.columnName !== 'created_at' && c.columnName !== 'updated_at')
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((col): FormFieldConfig => {
      let type: FormFieldConfig['type'] = 'text';
      if (col.columnName === 'location_id' || col.columnName === 'locationId') {
        type = 'cascading_location';
      } else if (col.dataType === 'INTEGER') {
        type = 'number';
      } else if (col.dataType === 'REAL') {
        type = 'decimal';
      } else if (col.dataType === 'CURRENCY_ETB') {
        type = 'currency';
      } else if (col.dataType === 'PERCENTAGE') {
        type = 'percentage';
      } else if (col.dataType === 'BOOLEAN') {
        type = 'checkbox';
      } else if (col.dataType === 'DATE') {
        type = 'date';
      } else if (col.dataType === 'DATETIME') {
        type = 'datetime';
      } else if (col.dataType === 'SELECT' && col.options && col.options.length > 0) {
        type = 'select';
      } else if (col.dataType === 'JSON') {
        type = 'textarea';
      }

      return {
        name: col.columnName,
        label: col.displayName,
        type,
        required: !col.nullable && !col.isPrimaryKey,
        defaultValue: col.defaultValue ?? undefined,
        options: col.options?.map((o) => ({ value: o, label: o })),
        min: col.min,
        max: col.max,
        maxLength: col.maxLength,
        pattern: col.validationRegex,
        readOnly: col.isPrimaryKey || col.isSystem,
        section: 'table_fields',
        colSpan: type === 'textarea' || type === 'cascading_location' ? 2 : 1,
      };
    });

  return {
    id: `form-table-${table.tableName}`,
    title: `${table.displayName} Record`,
    subtitle: table.description,
    applicationArea: table.applicationArea,
    routeKey: 'tables',
    subsection: `Table: ${table.tableName}`,
    entityType: table.entityType,
    tableName: table.tableName,
    confidentiality: table.confidentiality,
    supportsDraft: false,
    supportsSubmit: true,
    submitLabel: `Save ${table.displayName} Record`,
    sections: [
      {
        id: 'table_fields',
        title: `${table.displayName} Fields`,
        description: `Automated schema-driven form for ${table.tableName} (${fields.length} editable fields).`,
        columns: 2,
      },
    ],
    fields,
  };
}

/**
 * Three-level Validation Engine:
 *   Level 1 — Field-level type, requiredness, length, min/max, regex validation
 *   Level 2 — Cross-field & domain logic validation
 *   Level 3 — Application state / uniqueness / stock balance & integrity rules
 */
export function validateFormValues(
  schema: FormSchemaDefinition,
  values: Record<string, unknown>,
  state?: CentralAppState,
  mode: 'DRAFT' | 'SUBMIT' = 'SUBMIT',
  editingId?: string
): FormValidationResult {
  const fieldErrors: Record<string, string> = {};
  const errors: string[] = [];
  const warnings: string[] = [];

  // Level 1: Field rules
  for (const field of schema.fields) {
    if (!evaluateFieldCondition(field.visibleWhen, values)) continue;
    if (field.readOnly) continue;

    const raw = values[field.name];
    const str = raw === null || raw === undefined ? '' : String(raw).trim();
    const isRequired = field.required && (mode === 'SUBMIT' || field.name === 'title' || field.name === 'locationId');

    if (isRequired) {
      const empty =
        raw === null ||
        raw === undefined ||
        (typeof raw === 'string' && str.length === 0) ||
        (Array.isArray(raw) && raw.length === 0);
      if (empty) {
        const msg = `${field.label} is required.`;
        fieldErrors[field.name] = msg;
        errors.push(msg);
        continue;
      }
    }

    if (str.length === 0) continue;

    if (field.minLength !== undefined && str.length < field.minLength && mode === 'SUBMIT') {
      const msg = `${field.label} must be at least ${field.minLength} characters.`;
      fieldErrors[field.name] = msg;
      errors.push(msg);
    }
    if (field.maxLength !== undefined && str.length > field.maxLength) {
      const msg = `${field.label} cannot exceed ${field.maxLength} characters.`;
      fieldErrors[field.name] = msg;
      errors.push(msg);
    }
    if (
      field.type === 'number' ||
      field.type === 'decimal' ||
      field.type === 'currency' ||
      field.type === 'percentage'
    ) {
      const num = Number(raw);
      if (Number.isNaN(num)) {
        const msg = `${field.label} must be a valid number.`;
        fieldErrors[field.name] = msg;
        errors.push(msg);
      } else {
        if (field.min !== undefined && num < field.min) {
          const msg = `${field.label} cannot be less than ${field.min}.`;
          fieldErrors[field.name] = msg;
          errors.push(msg);
        }
        if (field.max !== undefined && num > field.max) {
          const msg = `${field.label} cannot exceed ${field.max}.`;
          fieldErrors[field.name] = msg;
          errors.push(msg);
        }
      }
    }
    if (field.pattern) {
      try {
        const re = new RegExp(field.pattern);
        if (!re.test(str)) {
          const msg = field.patternMessage || `${field.label} format is invalid.`;
          if (field.name === 'farmerPhone') {
            warnings.push(msg);
          } else {
            fieldErrors[field.name] = msg;
            errors.push(msg);
          }
        }
      } catch {
        // Ignore invalid static regex definition
      }
    }
  }

  // Level 2: Cross-field & domain logic
  if (schema.entityType === 'STRATEGIC_PLAN') {
    const s = Number(values.startYear || values.horizonStartYear || 0);
    const e = Number(values.endYear || values.horizonEndYear || 0);
    if (s && e && e < s) {
      fieldErrors.endYear = 'End Year must be greater than or equal to Start Year.';
      errors.push(fieldErrors.endYear);
    }
  }
  if (
    schema.entityType === 'ANNUAL_PLAN' ||
    schema.entityType === 'QUARTERLY_PLAN' ||
    schema.entityType === 'MONTHLY_PLAN' ||
    schema.entityType === 'WEEKLY_PLAN' ||
    schema.entityType === 'PLANNED_ACTIVITY' ||
    schema.entityType === 'REPORTING_PERIOD' ||
    schema.entityType === 'WORKFLOW_DELEGATION'
  ) {
    const start = String(values.startDate || values.weekStartDate || '');
    const end = String(values.endDate || values.weekEndDate || '');
    if (start && end && end < start) {
      const targetKey = values.weekEndDate ? 'weekEndDate' : 'endDate';
      fieldErrors[targetKey] = 'End Date cannot precede Start Date.';
      errors.push(fieldErrors[targetKey]);
    }
    if (schema.entityType === 'REPORTING_PERIOD') {
      const subDead = String(values.submissionDeadline || '');
      const appDead = String(values.approvalDeadline || '');
      if (start && subDead && subDead < start) {
        fieldErrors.submissionDeadline = 'Submission deadline cannot precede period start date.';
        errors.push(fieldErrors.submissionDeadline);
      }
      if (subDead && appDead && appDead < subDead) {
        fieldErrors.approvalDeadline = 'Approval deadline cannot precede submission deadline.';
        errors.push(fieldErrors.approvalDeadline);
      }
    }
  }
  if (schema.entityType === 'WORKFLOW_DELEGATION') {
    if (values.fromUserId && values.toUserId && values.fromUserId === values.toUserId) {
      fieldErrors.toUserId = 'Delegate recipient must be different from the delegating authority.';
      errors.push(fieldErrors.toUserId);
    }
  }
  if (schema.entityType === 'PLANNED_ACTIVITY') {
    const target = Number(values.plannedTarget ?? values.targetQuantity ?? 0);
    const achieved = Number(values.actualAchieved ?? values.achievedQuantity ?? 0);
    if (target > 0 && achieved > target * 2) {
      warnings.push('Achieved quantity exceeds 200% of planned target; please double-check figures.');
    }
  }
  if (schema.moduleCode === 'M06') {
    const budget = Number(values.approvedBudgetEtb || 0);
    const actual = Number(values.actualExpenditureEtb || 0);
    if (budget > 0 && actual > budget) {
      warnings.push('Actual expenditure exceeds approved contract budget.');
    }
  }

  // Level 3: Application state / operational domain validation
  if (schema.entityType === 'OPERATIONAL_RECORD' && schema.moduleCode && state) {
    const candidate: OperationalRecord = {
      id: editingId || '__draft__',
      module: schema.moduleCode,
      referenceCode: String(values.referenceCode || `${schema.moduleCode}-DRAFT`),
      title: String(values.title || ''),
      summary: String(values.summary || ''),
      status: mode === 'DRAFT' ? 'DRAFT' : 'SUBMITTED',
      confidentiality: schema.confidentiality,
      locationId: String(values.locationId || 'loc-oromia'),
      latitude: typeof values.latitude === 'number' ? values.latitude : undefined,
      longitude: typeof values.longitude === 'number' ? values.longitude : undefined,
      gpsAccuracyM: typeof values.gpsAccuracyM === 'number' ? values.gpsAccuracyM : undefined,
      coordinateSource:
        typeof values.latitude === 'number' && typeof values.longitude === 'number'
          ? 'VERIFIED_GPS'
          : 'CENTROID_ESTIMATED',
      quantity: Number(values.quantity || 0),
      unit: String(values.unit || 'units'),
      reportingPeriod: String(values.reportingPeriod || '2026-Q4'),
      organizationUnitId: state.config.organizationUnitId,
      createdByUserId: state.currentUserId || 'usr-admin-01',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...(values as Partial<OperationalRecord>),
    };

    const outcome = validateOperationalRecord(
      candidate,
      state.records,
      state.config.minimumStockThreshold
    );
    for (const err of outcome.errors) {
      if (!errors.includes(err)) errors.push(err);
    }
    for (const warn of outcome.warnings) {
      if (!warnings.includes(warn)) warnings.push(warn);
    }

    if (schema.moduleCode === 'M04' && (values.movementType === 'ISSUE' || values.movementType === 'TRANSFER')) {
      const balances = computeM04StockBalances(
        state.records.filter((r) => r.id !== editingId),
        state.config.minimumStockThreshold
      );
      const sku = String(values.itemSku || '').trim().toLowerCase();
      const wh = String(values.warehouse || '').trim().toLowerCase();
      if (sku && wh && balances.length === 0) {
        fieldErrors.itemSku = fieldErrors.itemSku || 'No available stock balance found in warehouse.';
      }
    }
  }

  return {
    valid: errors.length === 0,
    fieldErrors,
    errors,
    warnings,
  };
}
