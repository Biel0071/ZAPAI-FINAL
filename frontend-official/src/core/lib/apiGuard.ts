import { getAdminAuthTenantId, isAdminAuthSessionValid, loadAdminAuthSession } from "@/core/lib/adminAuthSession";

export const DEFAULT_TENANT_ID = "default";

export const REQUIRED_API_ENDPOINTS = [
  "/api/health",
  "/api/conversations",
  "/api/contacts",
  "/api/session-status",
  "/api/metrics",
] as const;

export const PUBLISH_BLOCKER_ENDPOINTS = ["/api/health", "/api/conversations"] as const;

export function getCurrentTenantId(): string {
  const session = loadAdminAuthSession();
  return getAdminAuthTenantId(session) ?? DEFAULT_TENANT_ID;
}

async function readAccessToken(): Promise<{ token: string | null; tenantId: string }> {
  const adminSession = loadAdminAuthSession();
  if (isAdminAuthSessionValid(adminSession) && adminSession?.token) {
    const tenantId = String(adminSession.tenantId ?? adminSession.companyId ?? DEFAULT_TENANT_ID).trim() || DEFAULT_TENANT_ID;
    return { token: adminSession.token, tenantId };
  }

  return { token: null, tenantId: DEFAULT_TENANT_ID };
}

export async function buildApiHeaders(endpoint?: string): Promise<Record<string, string>> {
  const { token, tenantId } = await readAccessToken();
  const adminSession = loadAdminAuthSession();
  let adminCompanyContext = "";
  try { adminCompanyContext = window.localStorage.getItem("zai_admin_company_context") || ""; } catch { /* unavailable storage */ }
  if (
    !adminCompanyContext &&
    endpoint &&
    adminSession?.role === "master" &&
    tenantId &&
    tenantId !== "master-global" &&
    !/^(\/api)?\/(admin|company)(\/|$)/i.test(endpoint.trim())
  ) {
    adminCompanyContext = tenantId;
  }

  return {
    Accept: "application/json",
    "Content-Type": "application/json",
    "x-tenant-id": getCurrentTenantId(),
    ...(adminCompanyContext ? { "x-admin-company-context": adminCompanyContext } : {}),
    "ngrok-skip-browser-warning": "true",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
