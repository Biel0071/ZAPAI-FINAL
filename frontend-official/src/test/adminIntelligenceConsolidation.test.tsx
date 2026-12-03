import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const roleState = vi.hoisted(() => ({
  role: "user" as "user" | "admin" | "master",
  isLoading: false,
}));

const apiMocks = vi.hoisted(() => ({
  getCompanyEntitlements: vi.fn().mockResolvedValue({ company: { id: "c1" }, legacyAccess: true, modules: null }),
  getMemoryEvolutionOverview: vi.fn().mockResolvedValue({
    success: true,
    accumulated: {},
    periodMetrics: {},
    pending: {},
    applied: {},
    governance: { workers: [], recentRuns: [], canaryActive: 0, autoRollbacks: 0 },
  }),
  listEnterpriseMemories: vi.fn().mockResolvedValue({ success: true, items: [], categoryCounts: {}, total: 0 }),
  getCognitiveEvolution: vi.fn().mockResolvedValue({
    success: true,
    identified: [],
    pendingApproval: [],
    applied: [],
    history: [],
    versions: [],
    timeline: [],
  }),
  getResultsAndConversations: vi.fn().mockResolvedValue({ success: true, metrics: {}, byAlgorithm: [], conversations: [] }),
  getAIAgents: vi.fn().mockResolvedValue({ success: true, agents: [] }),
  getConnections: vi.fn().mockResolvedValue([]),
  getMemories: vi.fn().mockResolvedValue({ memories: [] }),
  searchMemory: vi.fn().mockResolvedValue([]),
  getMemoryGraph: vi.fn().mockResolvedValue({ nodes: [], edges: [], stats: {} }),
  getMemoryAnalytics: vi.fn().mockResolvedValue({ summary: {} }),
  getEvolutionDashboard: vi.fn().mockResolvedValue({ metrics: {} }),
}));

vi.mock("@/state/hooks/useUserRole", () => ({
  useUserRole: () => ({
    role: roleState.role,
    isLoading: roleState.isLoading,
    roleLevel: { user: 1, supervisor: 2, admin: 3, master: 4 },
  }),
}));

vi.mock("@/state/hooks/useAdminAuth", () => ({
  useAdminAuth: () => ({
    username: "tester",
    logout: vi.fn(),
  }),
}));

vi.mock("@/state/hooks/use-mobile", () => ({
  useIsMobile: () => false,
  useViewMode: () => "desktop",
  setViewMode: vi.fn(),
}));

vi.mock("@/state/hooks/usePwaInstall", () => ({
  usePwaInstall: () => ({ isInstallable: false, isInstalled: false, promptInstall: vi.fn() }),
}));

vi.mock("@/state/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn() }),
}));

vi.mock("@/state/stores/appStore", () => ({
  useAppStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      isMobileChatOpen: false,
      sessions: [],
      activeSessionId: null,
    }),
}));

vi.mock("@/state/stores/systemHealthStore", () => ({
  useSystemHealthStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      backendStatus: "online",
      wsStatus: "connected",
      isOffline: false,
      status: "online",
      latencyMs: 12,
      health: { status: "ok" },
      startPolling: vi.fn(),
      startPollingHealth: vi.fn(),
    }),
}));

vi.mock("@/components/layout/Header", () => ({
  Header: ({ title }: { title: string }) => <header>{title}</header>,
}));

vi.mock("@/components/MemoryGraphViewer", () => ({
  MemoryGraphViewer: () => <div data-testid="memory-graph-mock" />,
}));

vi.mock("@/core/services/apiService", () => ({
  apiService: apiMocks,
  requestApiEndpoint: vi.fn().mockResolvedValue({ data: [] }),
}));

import { Sidebar } from "@/components/layout/Sidebar";
import Memory from "@/pages/Memory";

describe("Single Admin Intelligence Center consolidation (/memory)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    roleState.role = "user";
    roleState.isLoading = false;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("hides 'Inteligência & Memória' in Sidebar for ordinary users and exposes it for admin/master", async () => {
    roleState.role = "user";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/dashboard"]}>
          <Sidebar />
        </MemoryRouter>
      );
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain("Inteligência & Memória");

    roleState.role = "admin";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/dashboard"]}>
          <Sidebar />
        </MemoryRouter>
      );
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Inteligência & Memória");
    const memoryLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes("Inteligência & Memória")
    );
    expect(memoryLink?.getAttribute("href")).toBe("/memory");
  });

  it("blocks ordinary users from /memory intelligence center without fetching admin endpoints", async () => {
    roleState.role = "user";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/memory"]}>
          <Memory />
        </MemoryRouter>
      );
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Acesso administrativo obrigatório");
    expect(apiMocks.getMemoryEvolutionOverview).not.toHaveBeenCalled();

    roleState.role = "master";
    apiMocks.getMemoryAnalytics.mockResolvedValueOnce({
      totalContacts: 42,
      totalMessages: 120,
      totalAudioRequests: 3,
      sentiments: { positive: 10, negative: 0, neutral: 32 },
      intents: {},
      topTags: [],
    });
    apiMocks.getMemories.mockResolvedValueOnce([]);
    apiMocks.searchMemory.mockResolvedValueOnce([]);
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/memory"]}>
          <Memory />
        </MemoryRouter>
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain("Acesso administrativo obrigatório");
    expect(container.textContent).not.toContain("Falha ao carregar memória");
    expect(container.textContent).toContain("Memória & Evolução — Admin Intelligence Center");
  });

  it("ensures AttendantsPage no longer embeds duplicate Step 6 or Memória & Evolução tab", () => {
    const attendantsSource = fs.readFileSync(
      path.resolve(__dirname, "../pages/Attendants/AttendantsPage.tsx"),
      "utf-8"
    );
    expect(attendantsSource).not.toContain("6. Memória Neural");
    expect(attendantsSource).not.toContain("<EvolutionTab");
    expect(attendantsSource).not.toContain("<MemoryView");
  });
});
