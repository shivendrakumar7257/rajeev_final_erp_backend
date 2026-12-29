import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  generateA4PrintableIdCardsPdf,
  generateCr80IdCardPdf,
  type IdCardRenderData,
} from '../modules/hrms/id-cards/id-card.pdf.js';
import { generateLetterPdf } from '../modules/hrms/letters/letter.pdf.js';

async function createSyntheticPng(width: number, height: number, bg: string, label: string): Promise<Buffer> {
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="${bg}"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="${Math.max(12, Math.floor(height * 0.24))}" font-weight="bold">${label}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function main(): Promise<void> {
  const outDir = path.resolve('docs/samples/phase8');
  await fsp.mkdir(outDir, { recursive: true });

  const logoBuffer = await createSyntheticPng(160, 160, '#0F4C81', 'RH');
  const signatureBuffer = await createSyntheticPng(260, 70, '#1E293B', 'SAMPLE SIGN');
  const photoBuffer = await createSyntheticPng(240, 300, '#334155', 'PHOTO');

  const baseCard: IdCardRenderData = {
    organizationDisplayName: 'Sample Healthcare Clinic Pvt. Ltd.',
    companyAddress: '100 Sample Tower, Demo Road, Example City 000001',
    officialContactNumber: '+91-00000-00000',
    officialWebsite: 'https://example.invalid',
    primaryColor: '#0F4C81',
    secondaryColor: '#1E88E5',
    termsAndInstructions: 'SAMPLE CARD ONLY — Non-transferable. Report loss to HR immediately.',
    showBloodGroup: true,
    showEmergencyContact: false,
    logoBuffer,
    signatureBuffer,
    employeePhotoBuffer: photoBuffer,
    fullName: 'Dr. Sample Person With A Reasonably Long Name',
    employeeCode: 'EMP-9991',
    cardNumber: 'IDC-999901',
    designation: 'Senior Consultant — General Practice',
    departmentName: 'Outpatient Clinical Services',
    branchName: 'Sample Central Branch',
    bloodGroup: 'O+',
    issuedDateIso: '2026-12-29',
    validFromIso: '2026-12-29',
    validUntilIso: '2028-12-29',
    verificationUrl: 'https://example.invalid/verify/SAMPLE_NON_LIVE_TOKEN_DO_NOT_USE',
    isSample: true,
  };

  const cardPdf = await generateCr80IdCardPdf(baseCard);
  await fsp.writeFile(path.join(outDir, 'sample-id-card-cr80.pdf'), cardPdf);

  const a4Pdf = await generateA4PrintableIdCardsPdf(
    [baseCard],
    'SAMPLE — Printable Employee ID Card (A4)',
  );
  await fsp.writeFile(path.join(outDir, 'sample-id-card-a4.pdf'), a4Pdf);

  const bulkPdf = await generateA4PrintableIdCardsPdf(
    [
      baseCard,
      {
        ...baseCard,
        fullName: 'Ananya Verma (Sample)',
        employeeCode: 'EMP-9992',
        cardNumber: 'IDC-999902',
        designation: 'Laboratory Technologist',
        departmentName: 'Diagnostic Pathology',
        branchName: 'Sample North Branch',
        bloodGroup: 'B+',
      },
      {
        ...baseCard,
        fullName: 'Rohan Kulkarni (Sample)',
        employeeCode: 'EMP-9993',
        cardNumber: 'IDC-999903',
        designation: 'Clinical Pharmacist',
        departmentName: 'Pharmacy Services',
        branchName: 'Sample East Branch',
        bloodGroup: 'A+',
      },
    ],
    'SAMPLE — Bulk Employee ID Cards (A4)',
  );
  await fsp.writeFile(path.join(outDir, 'sample-bulk-id-cards-a4.pdf'), bulkPdf);

  const offerPdf = await generateLetterPdf({
    organizationName: 'Sample Healthcare Clinic Pvt. Ltd.',
    organizationAddress: '100 Sample Tower, Demo Road, Example City 000001',
    officialContactNumber: '+91-00000-00000',
    primaryColor: '#0F4C81',
    letterNumber: 'OFR-SAMPLE-001',
    letterTypeLabel: 'Offer Letter',
    issueDateIso: '2026-12-29',
    recipientName: 'Dr. Sample Candidate',
    employeeCode: 'EMP-9991',
    subject: 'Offer of Employment — Senior Consultant',
    bodyText:
      'Dear Dr. Sample Candidate,\n\nWe are pleased to extend this SAMPLE offer of employment for the position of Senior Consultant in the Outpatient Clinical Services department at our Sample Central Branch.\n\nEmployment Type: FULL_TIME\nProposed Joining Date: 2027-01-15\nProbation Period: 90 days\nNotice Period: 30 days\n\nPlease note that compensation terms are governed separately by an authorized contract and are intentionally omitted from this sample.\n\nWe look forward to welcoming you to our team.',
    signatoryName: 'Sample HR Director',
    logoBuffer,
    signatureBuffer,
    isSample: true,
  });
  await fsp.writeFile(path.join(outDir, 'sample-offer-letter.pdf'), offerPdf);

  const appointmentPdf = await generateLetterPdf({
    organizationName: 'Sample Healthcare Clinic Pvt. Ltd.',
    organizationAddress: '100 Sample Tower, Demo Road, Example City 000001',
    officialContactNumber: '+91-00000-00000',
    primaryColor: '#0F4C81',
    letterNumber: 'APT-SAMPLE-001',
    letterTypeLabel: 'Appointment Letter',
    issueDateIso: '2026-12-29',
    recipientName: 'Dr. Sample Employee',
    employeeCode: 'EMP-9991',
    subject: 'Letter of Appointment — Senior Consultant',
    bodyText:
      'Dear Dr. Sample Employee,\n\nWith reference to your acceptance of our offer, we are pleased to formally appoint you as Senior Consultant in the Outpatient Clinical Services department at our Sample Central Branch.\n\nDate of Joining: 2027-01-15\nReporting Manager: Sample Medical Director\nProbation Period: 90 days\nNotice Period: 30 days\n\nYour appointment is subject to completion of HR onboarding formalities and compliance with published organizational policies.\n\nNote: This document uses a scanned placeholder signature image for demonstration and is NOT a cryptographic digital signature.',
    signatoryName: 'Sample HR Director',
    logoBuffer,
    signatureBuffer,
    isSample: true,
  });
  await fsp.writeFile(path.join(outDir, 'sample-appointment-letter.pdf'), appointmentPdf);

  process.stdout.write(`Generated 5 sample PDFs in ${outDir}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
