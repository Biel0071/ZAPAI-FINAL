import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Memory from "@/pages/Memory";

const mocks = vi.hoisted(() => ({
  requestApiEndpoint: vi.fn(),
  getMemoryAnalytics: vi.fn(),
  searchMemory: vi.fn(),
  getAgentEvolution: vi.fn(),
  getMemoryGraph: vi.fn(),
  saveMemorySettings: vi.fn(),
  flushMemory: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/components/layout/Header", () => ({ Header: () => null }));
vi.mock("@/components/MemoryGraphViewer", () => ({
  MemoryGraphViewer: ({ graphData, onNodeClick }: { graphData: { nodes: Array<{ id: string; label: string }> }; onNodeClick: (node: unknown) => void }) => (
    <div aria-label="Grafo de memória">
      {graphData.nodes.map((node) => <button key={node.id} onClick={() => onNodeClick(node)}>{node.label}</button>)}
    </div>
  ),
}));
vi.mock("@/core/services/apiService", () => ({
  apiService: {
    getMemoryAnalytics: mocks.getMemoryAnalytics,
    searchMemory: mocks.searchMemory,
    getAgentEvolution: mocks.getAgentEvolution,
    getMemoryGraph: mocks.getMemoryGraph,
    saveMemorySettings: mocks.saveMemorySettings,
    flushMemory: mocks.flushMemory,
  },
  requestApiEndpoint: mocks.requestApiEndpoint,
}));
vi.mock("@/state/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("recharts", () => {
  const Wrapper = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Wrapper, AreaChart: Wrapper, Area: Wrapper, CartesianGrid: Wrapper,
    XAxis: Wrapper, YAxis: Wrapper, Tooltip: Wrapper, PieChart: Wrapper, Pie: Wrapper,
    Cell: () => null, BarChart: Wrapper, Bar: Wrapper,
  };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let container: HTMLDivElement;
let entries: Array<Record<string, unknown>>;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  entries = Array.from({ length: 30 }, (_, index) => ({
    id: `memory-${index}`,
    name: `Contato ${index}`,
    phone: `551199999${String(index).padStart(4, "0")}`,
    summary: `Resumo do contato ${index}`,
    sentiment: "positive",
    intent: "informação",
    tags: [`tag-${index}`],
    last_updated: "2026-12-01T12:00:00Z",
  }));
  mocks.requestApiEndpoint.mockResolvedValue({ sessions: [{ session_id: "wa-main", session_name: "Principal" }] });
  mocks.getMemoryAnalytics.mockResolvedValue({ success: true, data: { totalContacts: entries.length, sentiments: {}, intents: {} } });
  mocks.searchMemory.mockImplementation(async (query: string) => ({
    success: true,
    data: query ? entries.filter((entry) => `${entry.name} ${entry.phone} ${entry.summary}`.toLowerCase().includes(query.toLowerCase())) : entries,
  }));
  mocks.getAgentEvolution.mockResolvedValue({ success: true, evolution: {}, history: [] });
  mocks.getMemoryGraph.mockResolvedValue({
    success: true,
    data: {
      nodes: [
        { id: "contact-1", type: "contact", label: "Nó de contato", weight: 1 },
        { id: "topic-1", type: "topic", label: "Nó de tópico", weight: 1 },
      ],
      edges: [{ source: "contact-1", target: "topic-1", relation: "interessa" }],
      stats: { contacts: 1, topics: 1 },
    },
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

async function renderMemory() {
  await act(async () => {
    root.render(<MemoryRouter><Memory /></MemoryRouter>);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
}

async function clickButton(label: string) {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>("[role=tab], button")).find((item) => item.textContent?.includes(label));
  expect(button).toBeTruthy();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    button!.click();
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
  });
}

describe("Central de memória", () => {
  it("mostra contatos em lotes e permite exibir os próximos resultados", async () => {
    await renderMemory();
    await clickButton("Registros de Contatos");

    expect(document.body.textContent).toContain("Contato 23");
    expect(document.body.textContent).not.toContain("Contato 24");
    expect(document.body.textContent).toContain("Mostrando 24 de 30 contatos encontrados.");

    await clickButton("Exibir mais 6");
    expect(document.body.textContent).toContain("Contato 29");
    expect(document.body.textContent).toContain("Mostrando 30 de 30 contatos encontrados.");
    expect(document.body.textContent).not.toContain("Exibir mais");
  });

  it("limpa o nó inspecionado quando o filtro do grafo muda", async () => {
    await renderMemory();
    await clickButton("Grafo Ativo de Memória");
    await clickButton("Nó de contato");
    expect(document.body.textContent).toContain("Nó de contato");
    expect(document.body.textContent).toContain("Detalhes do elemento cognitivo selecionado no grafo.");

    await clickButton("Tópicos");
    expect(document.body.textContent).toContain("Nenhum nó selecionado");
    expect(document.querySelector('button[aria-pressed="true"]')?.textContent).toContain("Tópicos");
  });
});
