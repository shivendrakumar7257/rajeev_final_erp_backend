import { prisma } from '../../config/database.js';
import type { AdminAuthorizationContext } from '../admins/admin.types.js';
import { websiteAccessService } from './website-access.service.js';
import { formatMoney, resolveDateRange } from './website-hub.constants.js';

export class WebsiteDashboardService {
  public async getDashboard(
    auth: AdminAuthorizationContext,
    query: { websiteId?: string; preset?: string; from?: string; to?: string },
  ) {
    if (query.websiteId) {
      await websiteAccessService.assertWebsiteCapability(auth, query.websiteId, 'WEBSITE_DASHBOARD_READ');
    }
    const allowedIds = await websiteAccessService.resolveAccessibleWebsiteIds(auth);
    const range = resolveDateRange(query.preset, query.from, query.to);

    const websiteWhere = {
      organizationId: auth.organizationId,
      ...(query.websiteId ? { id: query.websiteId } : allowedIds !== null ? { id: { in: allowedIds } } : {}),
    };

    const [
      totalWebsites,
      activeWebsites,
      websites,
    ] = await Promise.all([
      prisma.website.count({ where: websiteWhere }),
      prisma.website.count({ where: { ...websiteWhere, status: 'ACTIVE' } }),
      prisma.website.findMany({ where: websiteWhere, select: { id: true, websiteType: true, enabledFeatures: true } }),
    ]);

    const ids = websites.map((w) => w.id);
    const dateFilter = { gte: range.start, lte: range.end };

    const [
      publishedBlogs,
      draftBlogs,
      publishedEvents,
      galleryAlbums,
      galleryMedia,
      totalProducts,
      activeProducts,
      lowStockProducts,
      storeOrders,
      storeRevenueAgg,
      contactEnquiries,
      academyCourses,
      academyStudents,
      coursePurchases,
      activeEnrolments,
      expiredEnrolments,
      courseRevenueAgg,
    ] = await Promise.all([
      prisma.websiteBlog.count({ where: { websiteId: { in: ids }, status: 'PUBLISHED' } }),
      prisma.websiteBlog.count({ where: { websiteId: { in: ids }, status: 'DRAFT' } }),
      prisma.websiteEvent.count({ where: { websiteId: { in: ids }, status: 'PUBLISHED' } }),
      prisma.websiteGalleryAlbum.count({ where: { websiteId: { in: ids }, status: 'PUBLISHED' } }),
      prisma.websiteGalleryItem.count({ where: { websiteId: { in: ids }, status: 'ACTIVE' } }),
      prisma.storeProduct.count({ where: { websiteId: { in: ids } } }),
      prisma.storeProduct.count({ where: { websiteId: { in: ids }, status: 'ACTIVE' } }),
      prisma.storeProduct.count({ where: { websiteId: { in: ids }, status: 'ACTIVE', stockQuantity: { lte: 10 } } }),
      prisma.storeOrder.count({ where: { websiteId: { in: ids }, createdAt: dateFilter } }),
      prisma.commercePayment.aggregate({
        where: { websiteId: { in: ids }, paymentPurpose: 'MEDICINE_ORDER', status: 'VERIFIED', paidAt: dateFilter },
        _sum: { amount: true },
      }),
      prisma.storeEnquiry.count({ where: { websiteId: { in: ids }, createdAt: dateFilter } }),
      prisma.academyCourse.count({ where: { websiteId: { in: ids } } }),
      prisma.academyStudent.count({ where: { websiteId: { in: ids } } }),
      prisma.academyCoursePurchase.count({ where: { websiteId: { in: ids }, status: 'PAID', paidAt: dateFilter } }),
      prisma.academyEnrolment.count({ where: { websiteId: { in: ids }, accessStatus: 'ACTIVE' } }),
      prisma.academyEnrolment.count({ where: { websiteId: { in: ids }, accessStatus: 'EXPIRED' } }),
      prisma.commercePayment.aggregate({
        where: { websiteId: { in: ids }, paymentPurpose: 'ACADEMY_COURSE', status: 'VERIFIED', paidAt: dateFilter },
        _sum: { amount: true },
      }),
    ]);

    return {
      period: { label: range.label, start: range.start.toISOString(), end: range.end.toISOString() },
      summary: {
        totalWebsites,
        activeWebsites,
        content: { publishedBlogs, draftBlogs, publishedEvents, galleryAlbums, galleryMedia },
        medicineStore: {
          totalProducts,
          activeProducts,
          lowStockProducts,
          storeOrders,
          storeRevenue: formatMoney(storeRevenueAgg._sum.amount),
          contactEnquiries,
        },
        wellnessAcademy: {
          academyCourses,
          academyStudents,
          coursePurchases,
          activeEnrolments,
          expiredEnrolments,
          courseRevenue: formatMoney(courseRevenueAgg._sum.amount),
        },
      },
    };
  }
}

export const websiteDashboardService = new WebsiteDashboardService();
