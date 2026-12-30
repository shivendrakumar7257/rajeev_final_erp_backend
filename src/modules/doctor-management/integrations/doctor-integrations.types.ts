/**
 * Typed integration boundaries (Ports) for future ERP modules that do NOT yet exist
 * in this repository. Production defaults are explicitly marked unavailable and return
 * documented dependency errors (never fake success responses or orphan references).
 */

export interface ExternalPatientSummary {
  patientId: string;
  uhid: string;
  fullName: string;
  ageYears?: number | null;
  gender?: string | null;
  organizationId: string;
  medicalHistory?: string | null;
  familyHistory?: string | null;
  surgicalHistory?: string | null;
  allergies?: string[];
  consents?: Array<{ consentId: string; scope: string; grantedAt: string }>;
}

export interface PatientDirectoryPort {
  readonly isAvailable: boolean;
  getPatientById(organizationId: string, patientId: string): Promise<ExternalPatientSummary | null>;
  verifyCareRelationship(
    organizationId: string,
    doctorId: string,
    patientId: string,
  ): Promise<boolean>;
}

export interface ExternalAppointmentSummary {
  appointmentId: string;
  organizationId: string;
  branchId: string;
  doctorId: string;
  patientId: string;
  appointmentDate: string;
  consultationTypeId?: string | null;
  consultationMode: string;
  status: string;
  tokenNumber?: string | null;
  isNewPatient: boolean;
}

export interface AppointmentPort {
  readonly isAvailable: boolean;
  getAppointmentById(
    organizationId: string,
    appointmentId: string,
  ): Promise<ExternalAppointmentSummary | null>;
  listFutureAppointmentsForDoctor(
    organizationId: string,
    doctorId: string,
    options: { branchId?: string; fromDate?: string; toDate?: string },
  ): Promise<ExternalAppointmentSummary[]>;
  countDoctorAppointmentsForDate(
    organizationId: string,
    doctorId: string,
    businessDate: string,
    branchId?: string,
  ): Promise<{
    total: number;
    newPatients: number;
    followUps: number;
    cancelled: number;
    noShow: number;
    checkedIn: number;
  }>;
}

export interface LabReportSummary {
  labReportRefId: string;
  testReference?: string | null;
  testName: string;
  status: string;
  finalizedAt?: string | null;
  reportUrl?: string | null;
}

export interface LabIntegrationPort {
  readonly isAvailable: boolean;
  getReportsForPatient(organizationId: string, patientId: string): Promise<LabReportSummary[]>;
  getReportByRef(organizationId: string, labReportRefId: string): Promise<LabReportSummary | null>;
}

export interface PharmacyIntegrationPort {
  readonly isAvailable: boolean;
  lookupMedicine(
    organizationId: string,
    medicineId: string,
  ): Promise<{ medicineId: string; name: string; formulation?: string; active: boolean } | null>;
}

export interface BillingRevenueSummary {
  currency: string;
  totalBilled: string;
  totalCollected: string;
  totalRefunded: string;
  invoiceCount: number;
  byBranch: Array<{ branchId: string; collected: string; invoiceCount: number }>;
  byDoctor: Array<{ doctorId: string; collected: string; invoiceCount: number }>;
}

export interface BillingIntegrationPort {
  readonly isAvailable: boolean;
  getConsultationRevenue(
    organizationId: string,
    filters: { fromDate: string; toDate: string; branchId?: string; doctorId?: string },
  ): Promise<BillingRevenueSummary>;
}

export interface DoctorIntegrationStatus {
  patientManagement: { available: boolean; owner: 'Patient Management Module' };
  appointmentManagement: { available: boolean; owner: 'Appointment & Receptionist Module' };
  labManagement: { available: boolean; owner: 'Lab Management Module' };
  pharmacyManagement: { available: boolean; owner: 'Pharmacy / Medicine Master Module' };
  billingManagement: { available: boolean; owner: 'Billing & Payment Module' };
}
