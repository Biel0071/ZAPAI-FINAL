import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AttendantItemCard } from "@/components/attendants/AttendantItemCard";
import { DigitalTeamView } from "@/components/ai/DigitalTeamView";
import { AddAttendantCard } from "@/components/attendants/AddAttendantCard";
import { EXAMPLE_ATTENDANTS } from "@/components/attendants/exampleAttendants";
import { getAvatar3DSnapshotVersion } from "@/components/avatar-engine/avatar3d/look3d";
import { MemoryDetailDrawer, type MemoryNodeData } from "@/components/evolution/MemoryDetailDrawer";
import { ActiveBrainGraph } from "@/components/evolution/ActiveBrainGraph";
import { Pagination } from "@/components/ui/pagination";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.clearAllMocks();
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

async function renderComponent(element: React.ReactNode) {
  await act(async () => {
    root.render(element);
  });
}

describe("ZAI CRM — Design System & Attendants Real vs Example Separation", () => {
  it("does not invent a team member or performance numbers when no attendant data exists", async () => {
    await renderComponent(
      <DigitalTeamView
        agents={[]}
        onSelectAgent={() => undefined}
        onOpenNewAgentWizard={() => undefined}
      />
    );

    expect(container.textContent).toContain("Nenhum atendente digital cadastrado nesta empresa.");
    expect(container.textContent).not.toContain("Camila");
    expect(container.textContent).not.toContain("127");
    expect(container.textContent).not.toContain("98%");
    expect(container.textContent).not.toContain("38");
    expect(container.textContent).toContain("Sem métrica disponível");
  });

  it("renders a REAL attendant with solid styling, status indicator, and Edit action", async () => {
    const handleSelect = vi.fn();
    const handleEdit = vi.fn();

    await renderComponent(
      <AttendantItemCard
        attendant={{
          id: "agent-camila",
          key: "camila",
          name: "Camila",
          role: "Vendas & Orçamentos",
          isExample: false,
          active: true,
          avatarConfig: { agentId: "camila", body: "female" },
        }}
        isSelected={true}
        onSelect={handleSelect}
        onEdit={handleEdit}
      />
    );

    // Expect name and Online status
    expect(container.textContent).toContain("Camila");
    expect(container.textContent).toContain("Online");
    expect(container.textContent).toContain("Editar");

    // Verify it doesn't have the example badge
    expect(container.textContent).not.toContain("Exemplo");

    // Click triggers edit callback
    const editBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Editar"
    );
    expect(editBtn).toBeDefined();
    await act(async () => {
      editBtn?.click();
    });
    expect(handleEdit).toHaveBeenCalled();
  });

  it("shows the saved 3D portrait in a square face-and-shoulders viewport", async () => {
    const avatar = { agentId: "camila", body: "female" as const };
    const portrait = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLItAAAAABJRU5ErkJggg==";

    await renderComponent(
      <AttendantItemCard
        attendant={{
          id: "agent-camila",
          key: "camila",
          name: "Camila",
          isExample: false,
          avatarConfig: {
            ...avatar,
            snapshotDataUrl: portrait,
            snapshotVersion: getAvatar3DSnapshotVersion(avatar),
          },
        }}
        isSelected={false}
        onSelect={() => undefined}
      />
    );

    const snapshot = container.querySelector<HTMLImageElement>("[data-avatar-snapshot='true']");
    const viewport = container.querySelector<HTMLElement>("[data-attendant-avatar-portrait='true']");
    expect(snapshot?.src).toBe(portrait);
    expect(viewport?.className).toContain("h-[68px]");
    expect(viewport?.className).toContain("w-[68px]");
    expect(container.querySelector("[data-avatar-portrait-pending='true']")).toBeNull();
  });

  it("renders an EXAMPLE attendant with dashed styling, Exemplo badge, and Ver Modelo action", async () => {
    const handleSelect = vi.fn();
    const joaoExample = EXAMPLE_ATTENDANTS.find((e) => e.name === "João")!;
    expect(joaoExample).toBeDefined();
    expect(joaoExample.isExample).toBe(true);

    await renderComponent(
      <AttendantItemCard
        attendant={{
          id: joaoExample.id,
          key: joaoExample.key,
          name: joaoExample.name,
          role: joaoExample.role,
          isExample: true,
          avatarConfig: joaoExample.avatarConfig,
        }}
        isSelected={false}
        onSelect={handleSelect}
      />
    );

    // Expect João, badge Exemplo, and Ver Modelo button
    expect(container.textContent).toContain("João");
    expect(container.textContent).toContain("Exemplo");
    expect(container.textContent).toContain("Ver Modelo");

    // Verify that Online status dot is NOT shown for examples
    expect(container.textContent).not.toContain("Online");
  });

  it("renders AddAttendantCard and fires creation callback", async () => {
    const handleAdd = vi.fn();
    await renderComponent(<AddAttendantCard onAdd={handleAdd} />);

    expect(container.textContent).toContain("Novo Atendente");
    expect(container.textContent).toContain("Criar funcionário digital");

    const addBtn = container.querySelector("button");
    expect(addBtn).toBeDefined();
    await act(async () => {
      addBtn?.click();
    });
    expect(handleAdd).toHaveBeenCalledTimes(1);
  });
});

describe("ZAI CRM — Active Brain Graph & Memory Detail Drawer", () => {
  const sampleMemory: MemoryNodeData = {
    id: "mem-test-1",
    label: "PIX com 5% de Desconto",
    type: "payment",
    desc: "Oferecer 5% de desconto para pagamentos à vista via chave PIX da loja.",
    confidence: 96,
    facts: [
      "Regra comercial prioritária para fechamento rápido",
      "Aplicável a todos os orçamentos e pedidos",
    ],
    connections: ["Fechamento Comercial", "Pagamentos", "Chave PIX Oficial"],
    conversationSnippet: "Cliente perguntou se tinha desconto à vista. Camila informou 5% no PIX.",
  };

  it("renders MemoryDetailDrawer with facts, connections, conversation snippet, and actions", async () => {
    const handleClose = vi.fn();
    const handleEdit = vi.fn();
    const handleTransform = vi.fn();
    const handleArchive = vi.fn();

    await renderComponent(
      <MemoryDetailDrawer
        memory={sampleMemory}
        onClose={handleClose}
        onEdit={handleEdit}
        onTransformToRule={handleTransform}
        onArchive={handleArchive}
      />
    );

    // Expect Title, Badge, and Assertiveness
    expect(container.textContent).toContain("PIX com 5% de Desconto");
    expect(container.textContent).toContain("Pagamento & PIX");
    expect(container.textContent).toContain("Assertividade 96%");

    // Expect Resumo & Facts
    expect(container.textContent).toContain("Oferecer 5% de desconto para pagamentos à vista");
    expect(container.textContent).toContain("Regra comercial prioritária para fechamento rápido");

    // Expect Connections
    expect(container.textContent).toContain("Fechamento Comercial");
    expect(container.textContent).toContain("Chave PIX Oficial");

    // Expect Action Buttons
    expect(container.textContent).toContain("Editar");
    expect(container.textContent).toContain("Virar Regra");
    expect(container.textContent).toContain("Arquivar Memória");

    // Test Action Trigger
    const transformBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Virar Regra")
    );
    expect(transformBtn).toBeDefined();
    await act(async () => {
      transformBtn?.click();
    });
    expect(handleTransform).toHaveBeenCalledWith(sampleMemory);

    const closeBtn = container.querySelector('button[title="Fechar Detalhes"]') as HTMLButtonElement | null;
    expect(closeBtn).toBeDefined();
    await act(async () => {
      closeBtn?.click();
    });
    expect(handleClose).toHaveBeenCalled();
  });

  it("renders ActiveBrainGraph with central attendant node and categorized memories", async () => {
    const handleSelect = vi.fn();

    await renderComponent(
      <ActiveBrainGraph
        attendantName="Camila"
        avatarConfig={{ agentId: "camila", body: "female" }}
        memories={[sampleMemory]}
        selectedCategory="todos"
        selectedMemoryId={null}
        onSelectMemory={handleSelect}
        height={400}
      />
    );

    // Expect Central Attendant Node
    expect(container.textContent).toContain("Camila");
    expect(container.textContent).toContain("CÉREBRO ATIVO");
    expect(container.textContent).toContain("Atendente selecionado");
    expect(container.textContent).toContain("Pagamentos & PIX1 itens");
    expect(container.textContent).not.toContain("Clientes0 itens");

    // Expect Toolbar Controls
    expect(container.querySelector('button[title="Aumentar Zoom"]')).toBeDefined();
    expect(container.querySelector('button[title="Diminuir Zoom"]')).toBeDefined();
    expect(container.querySelector('button[title="Centralizar e Enquadrar"]')).toBeDefined();
  });

  it("summarizes a large all-category graph and derives category links from real memory edges", async () => {
    const memories: MemoryNodeData[] = Array.from({ length: 20 }, (_, index) => ({
      id: `memory-${index + 1}`,
      label: `Contato ${index + 1}`,
      type: index === 19 ? "payment" : "client",
      connectionIds: index === 0 ? ["memory-20"] : [],
    }));

    await renderComponent(
      <ActiveBrainGraph
        attendantName="Camila"
        memories={memories}
        centralConnectionIds={["memory-1"]}
        selectedCategory="todos"
        selectedMemoryId={null}
        onSelectMemory={vi.fn()}
        height={400}
      />
    );

    expect(container.textContent).toContain("Selecione uma categoria para explorar memórias individuais");
    expect(container.textContent).not.toContain("Contato 20");
    expect(container.querySelectorAll('[data-testid="category-relationship"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="category-relationship"]')?.getAttribute("aria-label")).toContain("1 conexão");
    expect(container.querySelectorAll('[data-testid="central-category-relationship"]')).toHaveLength(1);
  });

  it("shows real memory nodes after a category filter narrows the graph", async () => {
    const memories: MemoryNodeData[] = [
      { id: "client-1", label: "Cliente Alfa", type: "client", connectionIds: ["client-2"] },
      { id: "client-2", label: "Cliente Beta", type: "client" },
      ...Array.from({ length: 12 }, (_, index) => ({ id: `other-${index}`, label: `Outro ${index}`, type: "topic" })),
    ];

    await renderComponent(
      <ActiveBrainGraph
        attendantName="Camila"
        memories={memories}
        selectedCategory="client"
        selectedMemoryId={null}
        onSelectMemory={vi.fn()}
        height={400}
      />
    );

    expect(container.querySelectorAll('[data-testid="memory-leaf"]')).toHaveLength(2);
    expect(container.textContent).toContain("Cliente Alfa");
    expect(container.textContent).toContain("Cliente Beta");
    expect(container.textContent).not.toContain("Outro 0");
  });
});

describe("ZAI CRM — Canonical Pagination Component", () => {
  it("renders null when totalPages <= 1", async () => {
    const handlePageChange = vi.fn();
    await renderComponent(
      <Pagination
        currentPage={1}
        totalPages={1}
        pageSize={10}
        onPageChange={handlePageChange}
      />
    );
    expect(container.textContent).toBe("");
  });

  it("renders desktop and mobile pagination elements and responds to clicks", async () => {
    const handlePageChange = vi.fn();
    await renderComponent(
      <Pagination
        currentPage={2}
        totalPages={5}
        pageSize={10}
        onPageChange={handlePageChange}
      />
    );

    // Desktop page buttons
    expect(container.textContent).toContain("1");
    expect(container.textContent).toContain("2");
    expect(container.textContent).toContain("3");
    expect(container.textContent).toContain("4");
    expect(container.textContent).toContain("5");

    // Mobile layout text
    expect(container.textContent).toContain("Página 2 de 5");

    // Click next page
    const nextBtn = container.querySelector('button[aria-label="Próxima página"]') as HTMLButtonElement | null;
    expect(nextBtn).toBeDefined();
    await act(async () => {
      nextBtn?.click();
    });
    expect(handlePageChange).toHaveBeenCalledWith(3);

    // Click previous page
    const prevBtn = container.querySelector('button[aria-label="Página anterior"]') as HTMLButtonElement | null;
    expect(prevBtn).toBeDefined();
    await act(async () => {
      prevBtn?.click();
    });
    expect(handlePageChange).toHaveBeenCalledWith(1);
  });

  it("renders ellipsis when totalPages > 7", async () => {
    const handlePageChange = vi.fn();
    await renderComponent(
      <Pagination
        currentPage={5}
        totalPages={10}
        pageSize={10}
        onPageChange={handlePageChange}
      />
    );

    expect(container.textContent).toContain("...");
    expect(container.textContent).toContain("10");
  });
});
