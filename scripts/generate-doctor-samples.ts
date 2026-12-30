import fsp from 'node:fs/promises';
import path from 'node:path';
import { generatePrescriptionPdf } from '../src/modules/doctor-management/prescriptions/prescription.pdf.js';

async function main() {
  const outDir = path.resolve('docs/samples/doctor-management');
  await fsp.mkdir(outDir, { recursive: true });

  const singlePageDraft = await generatePrescriptionPdf({
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    organizationAddress: 'Synthetic Sample Address, Ranchi, Jharkhand',
    branchName: 'Sample Main Branch',
    branchAddress: 'Sample Clinic Road, Ranchi',
    branchPhone: '+910000000000',
    branchEmail: 'sample@clinic.invalid',
    doctorName: 'Dr. Synthetic Sample',
    doctorQualifications: 'BHMS, MD (Hom)',
    doctorRegistration: 'SAMPLE-COUNCIL / REG-0001',
    patientName: 'Synthetic Patient A',
    patientUhid: 'UHID-SYN-00001',
    patientAge: '36y',
    patientGender: 'FEMALE',
    prescriptionNumber: 'RX-2027-000001',
    prescriptionDate: '2027-01-04',
    diagnosis: 'Sample synthetic assessment (non-real)',
    items: [
      {
        medicineNameSnapshot: 'Synthetic Remedy Alpha',
        formulation: 'Globules (40 No.)',
        potency: '30C',
        dosage: '4 pills',
        dosageUnit: 'oral',
        frequency: 'TDS',
        duration: '14 days',
        timing: 'Before meals',
        foodInstructions: 'Avoid strong coffee',
        specialInstructions: 'Sample consultation fee reference: ₹1,000',
      },
      {
        medicineNameSnapshot: 'Synthetic Remedy Beta',
        formulation: 'Mother Tincture',
        potency: 'Q',
        dosage: '10 drops',
        dosageUnit: 'in half cup water',
        frequency: 'BD',
        duration: '14 days',
        timing: 'After meals',
      },
    ],
    generalAdvice: 'Maintain regular sleep and hydration.',
    dietAdvice: 'Balanced home-cooked meals.',
    followUpDate: '2027-01-18',
    status: 'DRAFT',
    verificationCode: 'RX-2027-000001-SYNTHETIC-DRAFT',
    isSample: true,
  });
  await fsp.writeFile(path.join(outDir, 'sample-prescription-draft.pdf'), singlePageDraft);

  const multiPageSigned = await generatePrescriptionPdf({
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    organizationAddress: 'Synthetic Sample Address, Ranchi, Jharkhand',
    branchName: 'Sample Main Branch',
    branchAddress: 'Sample Clinic Road, Ranchi',
    branchPhone: '+910000000000',
    branchEmail: 'sample@clinic.invalid',
    doctorName: 'Dr. Synthetic Sample',
    doctorQualifications: 'BHMS, MD (Hom)',
    doctorRegistration: 'SAMPLE-COUNCIL / REG-0001',
    patientName: 'Synthetic Patient B',
    patientUhid: 'UHID-SYN-00002',
    patientAge: '48y',
    patientGender: 'MALE',
    prescriptionNumber: 'RX-2027-000002',
    prescriptionDate: '2027-01-04',
    diagnosis: 'Multi-page layout verification (synthetic data only)',
    items: Array.from({ length: 26 }, (_, i) => ({
      medicineNameSnapshot: `Synthetic Item ${i + 1} — Unicode ₹ Check`,
      formulation: 'Globules (40 No.)',
      potency: i % 2 === 0 ? '30C' : '200C',
      dosage: '4 pills',
      dosageUnit: 'oral',
      frequency: i % 3 === 0 ? 'OD' : 'BD',
      duration: '15 days',
      timing: 'Empty stomach',
      specialInstructions: 'Multi-page repeated table header check with non-overlapping text wrapping.',
    })),
    generalAdvice: 'This is a synthetic sample PDF generated solely for automated layout verification.',
    precautions: 'Do not use this sample document for actual medical care.',
    followUpDate: '2027-01-25',
    status: 'SIGNED',
    verificationCode: 'RX-2027-000002-SYNTHETIC-MULTIPAGE',
    isSample: true,
  });
  await fsp.writeFile(path.join(outDir, 'sample-prescription-multipage.pdf'), multiPageSigned);

  process.stdout.write(`Generated sample PDFs in ${outDir}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
