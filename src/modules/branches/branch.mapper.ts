import type { Branch, BranchCertification } from '@prisma/client';
import { env } from '../../config/env.js';
import type { StorageService } from '../../services/storage/storage.service.js';
import type {
  BranchCertificationDto,
  BranchCreateResponseDto,
  BranchDetailDto,
  BranchListItemDto,
} from './branch.types.js';
import { formatContentDisposition } from './branch.upload.js';

export type BranchWithCertifications = Branch & {
  certifications: BranchCertification[];
};

export type BranchWithCertificationCount = Branch & {
  _count: {
    certifications: number;
  };
};

async function resolveBranchImageUrl(branch: Branch, storage: StorageService): Promise<string> {
  if (storage.getProviderType() === 's3') {
    const signedUrl = await storage.getSignedDownloadUrl(branch.branchImageKey, {
      responseContentType: branch.branchImageMimeType,
    });
    if (signedUrl) {
      return signedUrl;
    }
  }
  return `${env.API_PREFIX}/branches/${branch.id}/image`;
}

async function resolveCertificationUrl(
  branchId: string,
  cert: BranchCertification,
  storage: StorageService,
): Promise<string> {
  if (storage.getProviderType() === 's3') {
    const signedUrl = await storage.getSignedDownloadUrl(cert.fileKey, {
      responseContentDisposition: formatContentDisposition(cert.originalFileName),
      responseContentType: cert.mimeType,
    });
    if (signedUrl) {
      return signedUrl;
    }
  }
  return `${env.API_PREFIX}/branches/${branchId}/certifications/${cert.id}/download`;
}

export async function mapCertificationToDto(
  branchId: string,
  cert: BranchCertification,
  storage: StorageService,
): Promise<BranchCertificationDto> {
  return {
    id: cert.id,
    originalFileName: cert.originalFileName,
    mimeType: cert.mimeType,
    fileSize: cert.fileSize,
    url: await resolveCertificationUrl(branchId, cert, storage),
    createdAt: cert.createdAt.toISOString(),
  };
}

export async function mapBranchCreateResponse(
  branch: Branch,
  certifications: BranchCertification[],
  storage: StorageService,
): Promise<BranchCreateResponseDto> {
  const [imageUrl, mappedCerts] = await Promise.all([
    resolveBranchImageUrl(branch, storage),
    Promise.all(certifications.map((cert) => mapCertificationToDto(branch.id, cert, storage))),
  ]);

  return {
    id: branch.id,
    branchCode: branch.branchCode,
    branchName: branch.branchName,
    branchAddress: branch.branchAddress,
    branchMobile: branch.branchMobile,
    branchEmail: branch.branchEmail,
    branchImage: {
      url: imageUrl,
    },
    certifications: mappedCerts,
    isActive: branch.isActive,
    createdAt: branch.createdAt.toISOString(),
  };
}

export async function mapBranchListItem(
  branch: BranchWithCertificationCount,
  storage: StorageService,
): Promise<BranchListItemDto> {
  return {
    id: branch.id,
    branchCode: branch.branchCode,
    branchName: branch.branchName,
    branchAddress: branch.branchAddress,
    branchMobile: branch.branchMobile,
    branchEmail: branch.branchEmail,
    branchImage: {
      url: await resolveBranchImageUrl(branch, storage),
    },
    certificationCount: branch._count.certifications,
    isActive: branch.isActive,
    deletedAt: branch.deletedAt ? branch.deletedAt.toISOString() : null,
    createdAt: branch.createdAt.toISOString(),
  };
}

export async function mapBranchDetail(
  branch: BranchWithCertifications,
  storage: StorageService,
): Promise<BranchDetailDto> {
  const [imageUrl, mappedCerts] = await Promise.all([
    resolveBranchImageUrl(branch, storage),
    Promise.all(
      branch.certifications.map((cert) => mapCertificationToDto(branch.id, cert, storage)),
    ),
  ]);

  return {
    id: branch.id,
    branchCode: branch.branchCode,
    branchName: branch.branchName,
    branchAddress: branch.branchAddress,
    branchMobile: branch.branchMobile,
    branchEmail: branch.branchEmail,
    branchImage: {
      url: imageUrl,
      mimeType: branch.branchImageMimeType,
      size: branch.branchImageSize,
    },
    certifications: mappedCerts,
    isActive: branch.isActive,
    deletedAt: branch.deletedAt ? branch.deletedAt.toISOString() : null,
    createdAt: branch.createdAt.toISOString(),
    updatedAt: branch.updatedAt.toISOString(),
  };
}
