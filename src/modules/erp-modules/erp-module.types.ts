export interface ErpModuleAuthorizationContext {
  userId: string;
  organizationId: string;
  isSuperAdmin: boolean;
}

export interface RequestAuditMeta {
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface CreateErpModuleInput {
  moduleName: string;
}

export interface ListErpModulesQuery {
  search?: string;
}

export interface ErpModuleDto {
  id: string;
  moduleName: string;
  createdAt: string;
}

export interface ListErpModulesResultDto {
  totalModules: number;
  modules: ErpModuleDto[];
}
