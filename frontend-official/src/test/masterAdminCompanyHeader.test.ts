import { describe, it, expect, beforeEach } from "vitest";
import { buildApiHeaders } from "@/core/lib/apiGuard";
import { persistAdminAuthSession, clearAdminAuthSession } from "@/core/lib/adminAuthSession";

describe("buildApiHeaders master_admin company context", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAdminAuthSession();
  });

  it("attaches x-admin-company-context from master session tenantId for AI/config endpoints when none is explicitly selected", async () => {
    persistAdminAuthSession({
      token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VybmFtZSI6InphcGFkbWluIiwicm9sZSI6Im1hc3Rlcl9hZG1pbiIsInRlbmFudElkIjoiZGVmYXVsdCJ9.sig",
      username: "zapadmin",
      role: "master_admin",
      tenantId: "default",
      companyId: "default",
      issuedAt: Date.now(),
      expiresAt: Date.now() + 3600_000,
      remember: true,
    });

    const aiHeaders = await buildApiHeaders("/api/ai/memory/analytics");
    expect(aiHeaders["x-admin-company-context"]).toBe("default");
    expect(aiHeaders["x-tenant-id"]).toBe("default");

    const evolutionHeaders = await buildApiHeaders("/api/ai/memory-evolution/overview");
    expect(evolutionHeaders["x-admin-company-context"]).toBe("default");

    // Admin/master-global routes keep !x-admin-company-context untouched unless explicitly switched
    const adminUsersHeaders = await buildApiHeaders("/api/admin/users");
    expect(adminUsersHeaders["x-admin-company-context"]).toBeUndefined();

    const companyHeaders = await buildApiHeaders("/api/company/entitlements");
    expect(companyHeaders["x-admin-company-context"]).toBeUndefined();
  });

  it("preserves explicit zai_admin_company_context over default tenant", async () => {
    persistAdminAuthSession({
      token: "tok",
      username: "zapadmin",
      role: "master_admin",
      tenantId: "default",
      companyId: "default",
      issuedAt: Date.now(),
      expiresAt: Date.now() + 3600_000,
      remember: true,
    });
    window.localStorage.setItem("zai_admin_company_context", "empresa-b");

    const aiHeaders = await buildApiHeaders("/api/ai/memory/analytics");
    expect(aiHeaders["x-admin-company-context"]).toBe("empresa-b");
  });
});
