import { ApiError } from '../../../utils/apiError.js';
import type {
  AppointmentPort,
  BillingIntegrationPort,
  DoctorIntegrationStatus,
  LabIntegrationPort,
  PatientDirectoryPort,
  PharmacyIntegrationPort,
} from './doctor-integrations.types.js';

function dependencyUnavailable(moduleName: string, code: string): ApiError {
  return ApiError.serviceUnavailable(
    `${moduleName} is not yet integrated. This operation requires the owning ${moduleName} module.`,
    code,
  );
}

const unconfiguredPatientPort: PatientDirectoryPort = {
  isAvailable: false,
  getPatientById: async () => {
    throw dependencyUnavailable('Patient Management', 'PATIENT_MODULE_UNAVAILABLE');
  },
  verifyCareRelationship: async () => false,
};

const unconfiguredAppointmentPort: AppointmentPort = {
  isAvailable: false,
  getAppointmentById: async () => {
    throw dependencyUnavailable('Appointment Management', 'APPOINTMENT_MODULE_UNAVAILABLE');
  },
  listFutureAppointmentsForDoctor: async () => [],
  countDoctorAppointmentsForDate: async () => ({
    total: 0,
    newPatients: 0,
    followUps: 0,
    cancelled: 0,
    noShow: 0,
    checkedIn: 0,
  }),
};

const unconfiguredLabPort: LabIntegrationPort = {
  isAvailable: false,
  getReportsForPatient: async () => {
    throw dependencyUnavailable('Lab Management', 'LAB_MODULE_UNAVAILABLE');
  },
  getReportByRef: async () => {
    throw dependencyUnavailable('Lab Management', 'LAB_MODULE_UNAVAILABLE');
  },
};

const unconfiguredPharmacyPort: PharmacyIntegrationPort = {
  isAvailable: false,
  lookupMedicine: async () => {
    throw dependencyUnavailable('Pharmacy Management', 'PHARMACY_MODULE_UNAVAILABLE');
  },
};

const unconfiguredBillingPort: BillingIntegrationPort = {
  isAvailable: false,
  getConsultationRevenue: async () => {
    throw dependencyUnavailable('Billing Management', 'BILLING_MODULE_UNAVAILABLE');
  },
};

/**
 * Central registry for optional future ERP module adapters.
 * Production remains safely on unconfigured fail-closed ports until each owning
 * module is implemented. Automated tests may temporarily register isolated test adapters
 * and MUST restore defaults via resetAll() in afterEach/afterAll.
 */
export class DoctorIntegrationRegistry {
  public patient: PatientDirectoryPort = unconfiguredPatientPort;
  public appointment: AppointmentPort = unconfiguredAppointmentPort;
  public lab: LabIntegrationPort = unconfiguredLabPort;
  public pharmacy: PharmacyIntegrationPort = unconfiguredPharmacyPort;
  public billing: BillingIntegrationPort = unconfiguredBillingPort;

  public getStatus(): DoctorIntegrationStatus {
    return {
      patientManagement: {
        available: this.patient.isAvailable,
        owner: 'Patient Management Module',
      },
      appointmentManagement: {
        available: this.appointment.isAvailable,
        owner: 'Appointment & Receptionist Module',
      },
      labManagement: {
        available: this.lab.isAvailable,
        owner: 'Lab Management Module',
      },
      pharmacyManagement: {
        available: this.pharmacy.isAvailable,
        owner: 'Pharmacy / Medicine Master Module',
      },
      billingManagement: {
        available: this.billing.isAvailable,
        owner: 'Billing & Payment Module',
      },
    };
  }

  public resetAll(): void {
    this.patient = unconfiguredPatientPort;
    this.appointment = unconfiguredAppointmentPort;
    this.lab = unconfiguredLabPort;
    this.pharmacy = unconfiguredPharmacyPort;
    this.billing = unconfiguredBillingPort;
  }
}

export const doctorIntegrations = new DoctorIntegrationRegistry();
