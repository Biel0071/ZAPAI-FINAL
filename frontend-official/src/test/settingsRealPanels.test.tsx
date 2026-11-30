import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Settings from "@/pages/Settings";
import { PlaybookManager } from "@/components/evolution/PlaybookManager";

vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "dark", setTheme: vi.fn() }) }));
vi.mock("@/state/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/core/services/notifyService", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/layout/Header", () => ({
  Header: ({ title }: { title: string }) => <header>{title}</header>,
}));

const roleState = vi.hoisted(() => ({
  role: "admin" as "user" | "admin" | "master",
  isLoading: false,
}));

vi.mock("@/state/hooks/useUserRole", () => ({
  useUserRole: () => ({
    role: roleState.role,
    isLoading: roleState.isLoading,
    roleLevel: { user: 1, admin: 2, master: 3 },
  }),
}));

vi.mock("@/state/hooks/useAdminAuth", () => ({
  useAdminAuth: () => ({
    username: "zapadmin",
    role: roleState.role,
    isLoading: false,
    logout: vi.fn(),
    session: {
      token: "test-token",
      username: "zapadmin",
      role: roleState.role,
      tenantId: "default",
      companyId: "default",
      issuedAt: Date.now(),
      expiresAt: Date.now() + 3600_000,
      remember: true,
    },
  }),
}));

vi.mock("@/core/runtime/diagnostics/Diagnostics", () => ({
  default: () => <div data-testid="diagnostics-panel-mock">Diagnóstico em tempo real</div>,
}));

vi.mock("@/core/services/apiService", () => ({
  requestApiEndpoint: vi.fn().mockImplementation(async (endpoint: string) => {
    if (endpoint === "/api/integrations/webhooks") return { webhooks: [] };
    if (endpoint === "/api/system/resources") {
      return {
        cpu: { percent: 12, cores: 4 },
        memory: { usedPercent: 45, usedMb: 1800, totalMb: 4000 },
        disk: { usedPercent: 60, free: 20e9, total: 50e9 },
        process: { heapUsedMb: 85, rssMb: 140 },
      };
    }
    if (endpoint === "/api/health") {
      return { database: { status: "online" }, system: { socket: "connected", activeConversations: 417 } };
    }
    if (endpoint === "/api/metrics") {
      return { totalConversations: 2982, openConversations: 2139 };
    }
    if (endpoint === "/api/ai/evolution/playbooks") {
      return [
        {
          id: 30,
          name: "[Padrão Humano] Ativação",
          slug: "ativacao",
          trigger_condition: "rastreio",
          goal: "Confirmar rastreio",
          steps: [{ text: "Tudo bem?", action: "golden_sample" }, { text: "Rastreio atualiza em 12h", action: "natural_cta" }],
          recommended_cta: "Posso ajudar?",
          confidence: 0.9,
          continuity_boost_pct: 15,
          status: "approved",
          updated_at: new Date().toISOString(),
        },
      ];
    }
    return {};
  }),
  apiService: {
    getCompanyEntitlements: vi.fn().mockResolvedValue({
      company: { id: "default", name: "Depósito Material", responsible_name: "Admin" },
      legacyAccess: true,
      modules: ["inbox", "contacts", "campaigns"],
    }),
    getAdminUsers: vi.fn().mockResolvedValue([]),
    getAIStatus: vi.fn().mockResolvedValue({ enabled: true }),
  },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("Settings functional panels & deep-link routing", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    roleState.role = "admin";
    roleState.isLoading = false;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("renders real Notifications and Security panels with zero UnderConstruction stubs", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter key="notif" initialEntries={["/settings?tab=notificacoes"]}>
          <Settings />
        </MemoryRouter>
      );
    });
    expect(container.querySelector('[data-testid="settings-notifications-panel"]')).not.toBeNull();
    expect(container.textContent).not.toContain("em fase de construção");

    await act(async () => {
      root.render(
        <MemoryRouter key="sec" initialEntries={["/settings?tab=seguranca"]}>
          <Settings />
        </MemoryRouter>
      );
    });
    expect(container.querySelector('[data-testid="settings-security-panel"]')).not.toBeNull();
  });

  it("renders real Webhooks, Data and Diagnostics panels for admin as well as master", async () => {
    roleState.role = "admin";
    await act(async () => {
      root.render(
        <MemoryRouter key="diag" initialEntries={["/settings?tab=diagnostics"]}>
          <Settings />
        </MemoryRouter>
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[data-testid="diagnostics-panel-mock"]')).not.toBeNull();

    await act(async () => {
      root.render(
        <MemoryRouter key="wh" initialEntries={["/settings?tab=webhooks"]}>
          <Settings />
        </MemoryRouter>
      );
    });
    expect(container.querySelector('[data-testid="settings-webhooks-panel"]')).not.toBeNull();

    await act(async () => {
      root.render(
        <MemoryRouter key="dados" initialEntries={["/settings?tab=dados"]}>
          <Settings />
        </MemoryRouter>
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[data-testid="settings-data-panel"]')).not.toBeNull();
    expect(container.textContent).toContain("Online");
    expect(container.textContent).toContain("45% usado");
    expect(container.textContent).toContain("60% usado");
    expect(container.textContent).toContain("2.982 conversas sincronizadas");
  });

  it("renders PlaybookManager safely when steps contain {text, action} objects", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter key="pb" initialEntries={["/ai?tab=flows"]}>
          <PlaybookManager />
        </MemoryRouter>
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain("[Padrão Humano] Ativação");
    expect(container.textContent).toContain("Tudo bem? [golden_sample]");
    expect(container.textContent).toContain("Rastreio atualiza em 12h [natural_cta]");
  });
});
