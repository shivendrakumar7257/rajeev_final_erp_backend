import { prisma } from '../../../config/database.js';
import type {
  LabIntegrationPort,
  LabReportSummary,
} from '../../doctor-management/integrations/doctor-integrations.types.js';

/**
 * Real Phase 22 Laboratory Management adapter replacing the unconfigured placeholder
 * inside doctorIntegrations.lab. Strictly returns ONLY released current reports.
 */
export const labDoctorAdapter: LabIntegrationPort = {
  isAvailable: true,

  async getReportsForPatient(organizationId: string, patientId: string): Promise<LabReportSummary[]> {
    const reports = await prisma.labReportDocument.findMany({
      where: {
        organizationId,
        patientId,
        status: 'RELEASED',
        isCurrent: true,
      },
      include: {
        order: {
          include: {
            items: { select: { itemCodeSnapshot: true, itemNameSnapshot: true } },
          },
        },
      },
      orderBy: { releasedAt: 'desc' },
      take: 50,
    });

    return reports.map((r) => ({
      labReportRefId: r.id,
      testReference: r.order.items.map((i) => i.itemCodeSnapshot).join(', ') || null,
      testName: r.order.items.map((i) => i.itemNameSnapshot).join(', ') || r.reportNumber,
      status: r.status,
      finalizedAt: r.releasedAt?.toISOString() ?? null,
      reportUrl: `/api/v1/lab/reports/${r.id}/download`,
    }));
  },

  async getReportByRef(organizationId: string, labReportRefId: string): Promise<LabReportSummary | null> {
    const r = await prisma.labReportDocument.findFirst({
      where: {
        id: labReportRefId,
        organizationId,
        status: 'RELEASED',
      },
      include: {
        order: { include: { items: { select: { itemCodeSnapshot: true, itemNameSnapshot: true } } } },
      },
    });
    if (!r) return null;

    return {
      labReportRefId: r.id,
      testReference: r.order.items.map((i) => i.itemCodeSnapshot).join(', ') || null,
      testName: r.order.items.map((i) => i.itemNameSnapshot).join(', ') || r.reportNumber,
      status: r.status,
      finalizedAt: r.releasedAt?.toISOString() ?? null,
      reportUrl: `/api/v1/lab/reports/${r.id}/download`,
    };
  },
};
