import { useCallback, useEffect, useState, useMemo } from "react";
import { Header } from "@/components/layout/Header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MemoryGraphViewer } from "@/components/MemoryGraphViewer";
import { apiService, requestApiEndpoint, MemoryEntry, MemoryAnalytics, MemoryEvolutionOverview, CognitiveEvolutionResponse } from "@/core/services/apiService";
import { EvolutionTab } from "@/pages/AI/EvolutionTab";
import { useUserRole } from "@/state/hooks/useUserRole";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Brain,
  MagnifyingGlass,
  Database,
  ChartPieSlice,
  Tag,
  Clock,
  ChatCircle,
  Checks,
  TrendUp,
  WarningCircle,
  FileText,
  TreeStructure,
  Lightbulb,
  User,
  Target,
  ArrowsClockwise,
  ArrowRight,
} from "@phosphor-icons/react";
import {
  ResponsiveContainer,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar
} from "recharts";

// Constants removed. Using real analytics from API.

const SENTIMENT_COLORS = {
  positive: "#10b981", // Emerald 500
  neutral: "#64748b",  // Slate 500
  negative: "#f43f5e"  // Rose 500
};

type GraphNode = { id: string | number; type: string; label?: string; weight?: number; properties?: Record<string, unknown> };
type GraphEdge = { source: string | number | { id: string | number }; target: string | number | { id: string | number }; relation?: string; weight?: number };

export default function Memory() {
  const { role, isLoading: isRoleLoading } = useUserRole();
  const isAdmin = role === "admin" || role === "master";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialAgentKey = searchParams.get("agentKey") || "";
  const [sessions, setSessions] = useState<{ session_id: string; session_name: string }[]>([]);
  const [sessionId, setSessionId] = useState(() => searchParams.get("sessionId") || "");
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    requestApiEndpoint<{ sessions: typeof sessions }>('/api/ai/history')
      .then((data) => {
        if (alive) {
          setSessions(data.sessions || []);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [isAdmin]);

  if (!isRoleLoading && !isAdmin) {
    return (
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header title="Memória & Evolução — Admin Intelligence Center" subtitle="Acesso restrito a administradores autorizados." />
        <div className="page-container py-10">
          <Card role="alert" className="border-destructive/40 bg-destructive/5 p-6 max-w-xl mx-auto text-center space-y-2">
            <WarningCircle className="h-8 w-8 text-destructive mx-auto" />
            <p className="text-sm font-semibold text-foreground">Acesso administrativo obrigatório</p>
            <p className="text-xs text-muted-foreground">
              A Central de Memória & Evolução é uma inteligência administrativa auditável e requer perfil de administrador ou master com contexto empresarial ativo.
            </p>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <Header
        title="Memória & Evolução — Admin Intelligence Center"
        subtitle="Central única de governança cognitiva, 7 camadas de memória, workers em background e evolução segura com canário/rollback."
      />
      <div className="px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-border/40 bg-card/40 backdrop-blur shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigate("/attendants")}
            className="h-7 rounded-lg text-xs gap-1.5 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
          >
            <span>← Atendentes Digitais</span>
          </Button>
          {initialAgentKey && (
            <Badge variant="outline" className="text-[10px] border-purple-500/40 bg-purple-500/10 text-purple-300 font-mono">
              Agente: {initialAgentKey}
            </Badge>
          )}
          <Label htmlFor="whatsapp-connection-select" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Conexão WhatsApp:</Label>
          <select
            id="whatsapp-connection-select"
            aria-label="WhatsApp da memória"
            className="rounded-lg border border-border/80 bg-background/80 px-2.5 py-1 text-xs font-medium shadow-xs transition-colors hover:bg-muted/50 focus:outline-none focus:ring-1 focus:ring-emerald-500/30 text-foreground"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
          >
            <option value="">Todas as conexões (Geral)</option>
            {sessions.map((s) => (
              <option key={s.session_id} value={s.session_id}>
                {s.session_name || s.session_id}
              </option>
            ))}
          </select>
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
      <ScopedMemory key={`${sessionId || 'all'}:${initialAgentKey || 'all'}`} sessionId={sessionId} initialAgentKey={initialAgentKey} />
    </div>
  );
}

function ScopedMemory({ sessionId, initialAgentKey = "" }: { sessionId: string; initialAgentKey?: string }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [analytics, setAnalytics] = useState<MemoryAnalytics | null>(null);
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [selectedMemory, setSelectedMemory] = useState<MemoryEntry | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<"center" | "overview" | "graph" | "evolution" | "contacts">("center");
  const [graphData, setGraphData] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] }>({ nodes: [], edges: [] });
  const [graphStats, setGraphStats] = useState<Record<string, number> | null>(null);
  const [evolutionData, setEvolutionData] = useState<MemoryEvolutionOverview | null>(null);
  const [evolutionPipeline, setEvolutionPipeline] = useState<CognitiveEvolutionResponse | null>(null);
  const [evolutionError, setEvolutionError] = useState<string | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [availableAgents, setAvailableAgents] = useState<Array<{ key: string; name: string }>>([]);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [nodeTypeFilter, setNodeTypeFilter] = useState<string>("all");
  const [selectedAgentKey, setSelectedAgentKey] = useState<string>(initialAgentKey);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAnalytics(null);
    setMemories([]);
    try {
      let resolvedAgentKey = selectedAgentKey;
      try {
        const agentsRes = await apiService.getAIAgents();
        const agents = (Array.isArray(agentsRes.agents) ? agentsRes.agents : []).flatMap((candidate: unknown) => {
          if (!candidate || typeof candidate !== "object") return [];
          const agent = candidate as Record<string, unknown>;
          if (typeof agent.key !== "string" || !agent.key.trim()) return [];
          return [{ key: agent.key, name: typeof agent.name === "string" && agent.name ? agent.name : agent.key }];
        });
        setAvailableAgents(agents);
        setAgentError(null);
        if (!agents.some((agent) => agent.key === resolvedAgentKey)) {
          resolvedAgentKey = agents.length === 1 ? agents[0].key : "";
          setSelectedAgentKey(resolvedAgentKey);
        }
      } catch (agentLoadErr) {
        resolvedAgentKey = "";
        setAvailableAgents([]);
        setAgentError(agentLoadErr instanceof Error ? agentLoadErr.message : "Não foi possível carregar os atendentes.");
      }

      const analyticsRaw = await apiService.getMemoryAnalytics(sessionId || undefined) as unknown as {
        success?: boolean;
        data?: MemoryAnalytics;
      } & Partial<MemoryAnalytics>;
      const analyticsPayload =
        analyticsRaw && typeof analyticsRaw === "object" && analyticsRaw.success === true && analyticsRaw.data
          ? analyticsRaw.data
          : analyticsRaw && typeof analyticsRaw === "object" && typeof analyticsRaw.totalContacts === "number"
            ? (analyticsRaw as MemoryAnalytics)
            : null;
      if (!analyticsPayload) throw new Error("A API não confirmou a consulta das métricas de memória.");
      setAnalytics(analyticsPayload);

      const searchRaw = await apiService.searchMemory("", sessionId || undefined) as unknown as
        | MemoryEntry[]
        | { success?: boolean; data?: MemoryEntry[] };
      const searchItems = Array.isArray(searchRaw)
        ? searchRaw
        : searchRaw && typeof searchRaw === "object" && searchRaw.success === true && Array.isArray(searchRaw.data)
          ? searchRaw.data
          : null;
      if (!searchItems) throw new Error("A API não confirmou a consulta dos registros de memória.");
      setMemories(searchItems);

      try {
        const [overview, pipeline] = await Promise.all([
          apiService.getMemoryEvolutionOverview({ agentKey: resolvedAgentKey || null, sessionId: sessionId || null }),
          apiService.getCognitiveEvolution(resolvedAgentKey || null, 60, sessionId || null),
        ]);
        if (!overview?.success || !pipeline?.success) throw new Error("A API não confirmou os dados de evolução.");
        setEvolutionData(overview);
        setEvolutionPipeline(pipeline);
        setEvolutionError(null);
      } catch (evolutionLoadErr) {
        setEvolutionData(null);
        setEvolutionPipeline(null);
        setEvolutionError(evolutionLoadErr instanceof Error ? evolutionLoadErr.message : "Dados de evolução indisponíveis.");
      }

      if (resolvedAgentKey) {
        try {
          const graphRaw = await apiService.getMemoryGraph(resolvedAgentKey, 60, sessionId || undefined) as unknown as {
            success?: boolean;
            data?: { nodes?: any[]; edges?: any[]; stats?: any };
            nodes?: any[];
            edges?: any[];
            stats?: any;
          };
          const graphPayload =
            graphRaw && typeof graphRaw === "object" && graphRaw.success === true && graphRaw.data
              ? graphRaw.data
              : graphRaw && typeof graphRaw === "object" && Array.isArray(graphRaw.nodes)
                ? graphRaw
                : null;
          if (!graphPayload) throw new Error("A API não retornou o grafo de memória.");
          setGraphData({ nodes: graphPayload.nodes || [], edges: graphPayload.edges || [] });
          setGraphStats(graphPayload.stats || null);
          setGraphError(null);
        } catch (graphLoadErr) {
          setGraphData({ nodes: [], edges: [] });
          setGraphStats(null);
          setGraphError(graphLoadErr instanceof Error ? graphLoadErr.message : "Grafo de memória indisponível.");
        }
      } else {
        setGraphData({ nodes: [], edges: [] });
        setGraphStats(null);
        setGraphError(null);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Falha ao carregar configurações de memória.";
      console.error("[Memory] Load error:", message);
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [sessionId, selectedAgentKey]);

  const filteredGraphNodes = useMemo(() => {
    if (nodeTypeFilter === "all") return graphData.nodes || [];
    return (graphData.nodes || []).filter((n) => n.type === nodeTypeFilter || n.type === "agent");
  }, [graphData.nodes, nodeTypeFilter]);

  const filteredGraphEdges = useMemo(() => {
    const nodeIds = new Set(filteredGraphNodes.map((n) => n.id));
    return (graphData.edges || []).filter((e) => {
      const src = typeof e.source === "object" ? e.source.id : e.source;
      const tgt = typeof e.target === "object" ? e.target.id : e.target;
      return nodeIds.has(src) && nodeIds.has(tgt);
    });
  }, [graphData.edges, filteredGraphNodes]);

  useEffect(() => {
    void loadData();
  }, [loadData, retryCount]);

  useEffect(() => {
    if (activeTab === "graph" && !selectedAgentKey && availableAgents.length > 0) {
      setSelectedAgentKey(availableAgents[0].key);
    }
  }, [activeTab, selectedAgentKey, availableAgents]);

  useEffect(() => {
    if (loading) return;
    const delayDebounce = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await apiService.searchMemory(searchQuery,sessionId);
        if (res && res.success) {
          setMemories(res.data);
        }
      } catch (err) {
        console.error("[Memory] search error:", err);
      } finally {
        setIsSearching(false);
      }
    }, 400);

    return () => clearTimeout(delayDebounce);
  }, [searchQuery, sessionId]);

  const handleRetry = () => {
    setRetryCount((prev) => prev + 1);
  };

  // Prepare sentiment data
  const sentimentData = [
    { name: "Positivo", value: analytics?.sentiments?.positive || 0, color: SENTIMENT_COLORS.positive },
    { name: "Neutro", value: analytics?.sentiments?.neutral || 0, color: SENTIMENT_COLORS.neutral },
    { name: "Negativo", value: analytics?.sentiments?.negative || 0, color: SENTIMENT_COLORS.negative }
  ].filter(d => d.value > 0);

  const intentData = Object.entries(analytics?.intents || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, value], i) => ({
      name,
      value,
      color: ["#3b82f6", "#10b981", "#f59e0b", "#a855f7", "#ec4899"][i % 5]
    }));

  const selectedAgentName = availableAgents.find((agent) => agent.key === selectedAgentKey)?.name;
  const automaticStyleEvents = (evolutionPipeline?.versions || [])
    .filter((version) => version.reason === "automatic_style")
    .map((version) => {
      const toneLabels: Record<string, string> = { friendly: "amigável", professional: "profissional", neutral: "neutro" };
      const tone = version.summary?.tone;
      const conversations = version.evidence?.distinctConversations;
      const details = [
        tone ? `Tom atualizado para ${toneLabels[tone] || tone}.` : null,
        typeof conversations === "number" ? `Validado em ${conversations} conversas corrigidas.` : null,
      ].filter(Boolean).join(" ");
      return {
        id: `version-${version.id}`,
        title: "Ajuste automático de tom",
        afterBehavior: details || undefined,
        createdAt: version.created_at,
        displayStage: "Aplicado automaticamente",
      };
    });
  const experienceEvents = (evolutionPipeline?.events || []).map((event) => ({
    id: `experience-${event.id}`,
    title: event.title,
    displayStage: event.feedbackRating === "corrected" || event.humanCorrectionText
      ? "Evidência validada"
      : event.humanIntervened
        ? "Intervenção humana"
        : event.feedbackRating || "Analisado",
    createdAt: event.createdAt,
    conversationId: event.conversationId,
    customerUtterance: event.customerUtterance,
    aiReply: event.aiReply,
    humanCorrectionText: event.humanCorrectionText,
    afterBehavior: event.strategyApplied ? `Estratégia aplicada: ${event.strategyApplied}` : undefined,
  }));
  const evolutionEvents = [
    ...(evolutionPipeline?.identified || []).map((event: any) => ({ ...event, displayStage: "Identificado" })),
    ...(evolutionPipeline?.pendingApproval || []).map((event: any) => ({ ...event, displayStage: "Aguardando validação" })),
    ...(evolutionPipeline?.applied || []).map((event: any) => ({ ...event, displayStage: "Aplicado" })),
    ...(evolutionPipeline?.history || []).map((event: any) => ({ ...event, displayStage: event.stage || "Encerrado" })),
    ...automaticStyleEvents,
    ...experienceEvents,
  ].sort((a: any, b: any) => Date.parse(b.updatedAt || b.createdAt || "") - Date.parse(a.updatedAt || a.createdAt || ""));

  return (
    <div className="flex flex-col flex-1">
      <div className="page-container section-stack pb-12 flex-1">
        {error ? (
          <Card className="glass-card rounded-2xl border-destructive/30">
            <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
                <WarningCircle className="h-6 w-6 text-destructive" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-lg font-semibold text-foreground">Falha ao carregar memória</p>
                <p className="text-sm text-muted-foreground">{error}</p>
              </div>
              <Button variant="outline" className="rounded-xl" onClick={handleRetry}>
                Tentar novamente
              </Button>
            </CardContent>
          </Card>
        ) : loading ? (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-4">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="h-24 w-full animate-pulse rounded-2xl bg-muted/40" />
              ))}
            </div>
            <div className="grid gap-6 md:grid-cols-3">
              <div className="h-[400px] w-full animate-pulse rounded-2xl bg-muted/40 md:col-span-1" />
              <div className="h-[400px] w-full animate-pulse rounded-2xl bg-muted/40 md:col-span-2" />
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            
            {/* Enterprise KPIs Banner */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Card className="glass-card rounded-2xl border-border/70 border-l-4 border-l-emerald-500 overflow-hidden shadow-sm">
                <CardContent className="p-5 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Contatos com memória</p>
                    <h3 className="text-3xl font-display font-black text-foreground">{analytics?.totalContacts ?? "—"}</h3>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500">
                    <Brain className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="glass-card rounded-2xl border-border/70 shadow-sm">
                <CardContent className="p-5 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Mensagens na Memória</p>
                    <div className="flex items-baseline gap-2">
                      <h3 className="text-3xl font-display font-black text-foreground">{analytics?.totalMessages || 0}</h3>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">Contatos distintos persistidos</p>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-secondary/10 flex items-center justify-center text-secondary">
                    <ChatCircle className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="glass-card rounded-2xl border-border/70 shadow-sm">
                <CardContent className="p-5 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Conversas analisadas</p>
                    <h3 className="text-3xl font-display font-black text-foreground">{evolutionData?.periodMetrics?.conversationsAnalyzed ?? "—"}</h3>
                    <p className="text-[10px] text-muted-foreground mt-1">No período e escopo selecionados</p>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-500">
                    <ChatCircle className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="glass-card rounded-2xl border-border/70 shadow-sm">
                <CardContent className="p-5 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Memórias ativas</p>
                    <h3 className="text-3xl font-display font-black text-foreground">{evolutionData?.accumulated?.activeMemories ?? "—"}</h3>
                    <p className="text-[10px] text-muted-foreground mt-1">Nós válidos no banco da empresa</p>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500">
                    <Brain className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Navigation Tabs Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/40 pb-3">
              <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as typeof activeTab)} className="w-full sm:w-auto overflow-x-auto">
                <TabsList className="bg-muted/40 p-1 rounded-xl flex-wrap h-auto">
                  <TabsTrigger value="center" className="text-xs font-semibold flex items-center gap-1.5">
                    <Brain size={16} className="text-emerald-400" /> Central Inteligente (7 Camadas)
                  </TabsTrigger>
                  <TabsTrigger value="overview" className="text-xs font-semibold flex items-center gap-1.5">
                    <ChartPieSlice size={16} /> Visão Geral & Métricas
                  </TabsTrigger>
                  <TabsTrigger value="graph" className="text-xs font-semibold flex items-center gap-1.5">
                    <TreeStructure size={16} className="text-emerald-400" /> Grafo Ativo
                  </TabsTrigger>
                  <TabsTrigger value="evolution" className="text-xs font-semibold flex items-center gap-1.5">
                    <TrendUp size={16} className="text-indigo-400" /> Timeline
                  </TabsTrigger>
                  <TabsTrigger value="contacts" className="text-xs font-semibold flex items-center gap-1.5">
                    <User size={16} /> Contatos ({memories.length})
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <div className="flex items-center gap-2">
                <Label htmlFor="memory-agent-select" className="text-xs text-muted-foreground">Atendente</Label>
                <select
                  id="memory-agent-select"
                  aria-label="Atendente da memória"
                  value={selectedAgentKey}
                  onChange={(event) => setSelectedAgentKey(event.target.value)}
                  className="h-8 max-w-48 rounded-lg border border-border/80 bg-background/80 px-2 text-xs text-foreground"
                >
                  <option value="">Todos os atendentes</option>
                  {availableAgents.map((agent) => <option key={agent.key} value={agent.key}>{agent.name}</option>)}
                </select>
                {agentError && <span role="alert" className="max-w-48 truncate text-[10px] text-destructive">Atendentes indisponíveis</span>}
                {activeTab === "graph" && (
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 text-xs">
                    {filteredGraphNodes.length} Nós • {filteredGraphEdges.length} Conexões
                  </Badge>
                )}
                <Button onClick={() => setRetryCount((r) => r + 1)} variant="outline" size="sm" className="h-8 rounded-xl text-xs gap-1.5">
                  <ArrowsClockwise size={14} /> Atualizar
                </Button>
              </div>
            </div>

            {/* TAB 0: CENTRAL INTELIGENTE UNIFICADA */}
            {activeTab === "center" && (
              <EvolutionTab
                agentKey={selectedAgentKey || undefined}
                embeddedAgentKey={selectedAgentKey || undefined}
                embeddedSessionId={sessionId || undefined}
                onSelectAgent={(key) => setSelectedAgentKey(key)}
              />
            )}

            {/* TAB 1: VISÃO GERAL */}
            {activeTab === "overview" && (
              <div className="grid gap-6 md:grid-cols-3">
                {/* Left Column: Settings and Stats Charts */}
                <div className="space-y-6 md:col-span-1">
                  {/* Database facts verified by the successful scoped API response */}
                  <Card className="glass-card rounded-2xl border-border/70">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2">
                        <Database className="h-4.5 w-4.5 text-secondary" />
                        <CardTitle className="text-base font-display">Origem e escopo</CardTitle>
                      </div>
                      <CardDescription className="text-xs">Dados retornados pela consulta autenticada desta empresa.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 text-xs">
                      <div className="flex justify-between items-center py-1.5 border-b border-border/40">
                        <span className="text-muted-foreground">Persistência</span>
                        <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-400 border-none text-[10px]">
                          <Checks className="h-3 w-3 mr-0.5 inline" /> PostgreSQL consultado
                        </Badge>
                      </div>
                      <div className="flex justify-between items-center py-1.5 border-b border-border/40">
                        <span className="text-muted-foreground">Conexão</span>
                        <span className="max-w-[60%] truncate text-right font-semibold text-foreground">{sessionId || "Todas da empresa"}</span>
                      </div>
                      <div className="flex justify-between items-center py-1.5">
                        <span className="text-muted-foreground">Registros exibidos</span>
                        <span className="font-semibold text-foreground">{memories.length} recentes (máx. 100)</span>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Sentiment Pie Chart */}
                  <Card className="glass-card rounded-2xl border-border/70">
                    <CardHeader className="pb-2">
                      <div className="flex items-center gap-2">
                        <ChartPieSlice className="h-4.5 w-4.5 text-emerald-400" />
                        <CardTitle className="text-base font-display">Análise de Sentimento</CardTitle>
                      </div>
                      <CardDescription className="text-xs">Distribuição nos registros recentes carregados.</CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col items-center justify-center p-3 pb-5">
                      {sentimentData.length > 0 ? (
                        <div className="h-40 w-full relative flex items-center justify-center">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={sentimentData}
                                cx="50%"
                                cy="50%"
                                innerRadius={45}
                                outerRadius={65}
                                paddingAngle={4}
                                dataKey="value"
                              >
                                {sentimentData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                              <RechartsTooltip 
                                contentStyle={{ 
                                  backgroundColor: "rgba(30, 41, 59, 0.9)", 
                                  border: "1px solid rgba(148, 163, 184, 0.2)",
                                  borderRadius: "8px",
                                  color: "#fff",
                                  fontSize: "11px"
                                }} 
                              />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="absolute flex flex-col items-center">
                            <span className="text-[10px] uppercase text-muted-foreground">Amostra</span>
                            <span className="text-lg font-bold">{sentimentData.reduce((total, item) => total + item.value, 0)}</span>
                          </div>
                        </div>
                      ) : (
                        <div className="h-40 flex items-center justify-center text-xs text-muted-foreground">
                          Nenhum sentimento detectado
                        </div>
                      )}
                      
                      {/* Legend */}
                      <div className="flex gap-4 text-[10px] mt-2 justify-center w-full">
                        {sentimentData.map(item => (
                          <div key={item.name} className="flex items-center gap-1">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                            <span className="text-muted-foreground">{item.name}: <strong>{item.value}</strong></span>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Right Column: Persisted graph data */}
                <div className="space-y-6 md:col-span-2">
                  {/* Cognitive Graph Summary Card */}
                  <Card className="glass-card rounded-2xl border-border/70">
                    <CardHeader className="pb-3 flex flex-row items-center justify-between">
                      <div>
                        <CardTitle className="text-base font-display flex items-center gap-2">
                          <TreeStructure className="h-4.5 w-4.5 text-emerald-400" />
                          Grafo Cognitivo Ativo
                        </CardTitle>
                        <CardDescription className="text-xs">Topologia semântica retornada pela consulta do atendente.</CardDescription>
                      </div>
                      <Button size="sm" variant="outline" className="text-xs h-8 rounded-xl" onClick={() => setActiveTab("graph")}>
                        Ver Grafo Completo <ArrowRight size={14} className="ml-1" />
                      </Button>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                        <div className="p-3 rounded-xl bg-card/60 border border-border/50">
                          <p className="text-[10px] uppercase text-muted-foreground font-semibold">Tópicos</p>
                          <p className="text-xl font-bold text-foreground mt-0.5">{graphStats?.topics ?? "—"}</p>
                        </div>
                        <div className="p-3 rounded-xl bg-card/60 border border-border/50">
                          <p className="text-[10px] uppercase text-muted-foreground font-semibold">Objeções</p>
                          <p className="text-xl font-bold text-rose-400 mt-0.5">{graphStats?.objections ?? "—"}</p>
                        </div>
                        <div className="p-3 rounded-xl bg-card/60 border border-border/50">
                          <p className="text-[10px] uppercase text-muted-foreground font-semibold">Preferências</p>
                          <p className="text-xl font-bold text-lime-400 mt-0.5">{graphStats?.preferences ?? "—"}</p>
                        </div>
                        <div className="p-3 rounded-xl bg-card/60 border border-border/50">
                          <p className="text-[10px] uppercase text-muted-foreground font-semibold">Conexões</p>
                          <p className="text-xl font-bold text-indigo-400 mt-0.5">{graphStats?.totalEdges ?? "—"}</p>
                        </div>
                      </div>
                      {graphError ? <p role="alert" className="text-xs text-destructive">Grafo indisponível: {graphError}</p> : (
                        <p className="text-xs text-muted-foreground">
                          Os valores acima vêm do grafo persistido do atendente selecionado; sem atendente selecionado, os indicadores ficam indisponíveis.
                        </p>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </div>
            )}

            {/* TAB 2: GRAFO ATIVO DE MEMÓRIA (GRAPHIFY) */}
            {activeTab === "graph" && (
              <div className="space-y-6">
                {/* Node Type Filter Pills */}
                <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
                  <span className="text-xs text-muted-foreground font-semibold flex items-center gap-1 mr-1">
                    <Target size={14} /> Filtrar Nós:
                  </span>
                  {[
                    { key: "all", label: "Todos os Nós", count: graphData.nodes?.length || 0, color: "bg-primary/20 text-primary border-primary/40" },
                    { key: "contact", label: "Contatos", count: graphStats?.contacts ?? graphData.nodes?.filter(n => n.type === 'contact').length ?? 0, color: "bg-blue-500/20 text-blue-400 border-blue-500/40" },
                    { key: "topic", label: "Tópicos", count: graphStats?.topics ?? graphData.nodes?.filter(n => n.type === 'topic').length ?? 0, color: "bg-pink-500/20 text-pink-400 border-pink-500/40" },
                    { key: "episode", label: "Episódios", count: graphStats?.episodes ?? graphData.nodes?.filter(n => n.type === 'episode').length ?? 0, color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40" },
                    { key: "product", label: "Produtos", count: graphStats?.products ?? graphData.nodes?.filter(n => n.type === 'product').length ?? 0, color: "bg-amber-500/20 text-amber-400 border-amber-500/40" },
                    { key: "objection", label: "Objeções", count: graphStats?.objections ?? graphData.nodes?.filter(n => n.type === 'objection').length ?? 0, color: "bg-rose-500/20 text-rose-400 border-rose-500/40" },
                    { key: "preference", label: "Preferências", count: graphStats?.preferences ?? graphData.nodes?.filter(n => n.type === 'preference').length ?? 0, color: "bg-lime-500/20 text-lime-400 border-lime-500/40" },
                    { key: "habit", label: "Hábitos", count: graphStats?.habits ?? graphData.nodes?.filter(n => n.type === 'habit').length ?? 0, color: "bg-yellow-500/20 text-yellow-400 border-yellow-500/40" },
                    { key: "insight", label: "Insights", count: graphStats?.insights ?? graphData.nodes?.filter(n => n.type === 'insight').length ?? 0, color: "bg-teal-500/20 text-teal-400 border-teal-500/40" },
                  ].map((filter) => (
                    <button
                      key={filter.key}
                      onClick={() => setNodeTypeFilter(filter.key)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 whitespace-nowrap ${
                        nodeTypeFilter === filter.key
                          ? `${filter.color} shadow-sm ring-1 ring-white/20`
                          : "bg-card/60 text-muted-foreground border-border/50 hover:bg-muted/40"
                      }`}
                    >
                      {filter.label}
                      <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-background/60 font-mono">
                        {filter.count}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="grid gap-6 md:grid-cols-3">
                  {/* Graph Canvas Visualizer */}
                  <Card className="glass-card rounded-2xl border-border/70 overflow-hidden md:col-span-2 shadow-sm flex flex-col">
                    <CardHeader className="pb-2 border-b border-border/40 bg-muted/10 flex flex-row items-center justify-between">
                      <div>
                        <CardTitle className="text-base font-display flex items-center gap-2">
                          <TreeStructure size={18} className="text-emerald-400" />
                          Grafo de Memória do Atendente
                        </CardTitle>
                        <CardDescription className="text-xs">
                          Nós semânticos capturados por atendente e conexão: entidades, conversas, tópicos e relações.
                        </CardDescription>
                      </div>
                      <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400">
                        {filteredGraphNodes.length} nós visíveis
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-0 flex-1 min-h-[550px] relative bg-background/50">
                      {graphError ? (
                        <div role="alert" className="flex h-[550px] flex-col items-center justify-center gap-3 p-8 text-center text-sm text-destructive">
                          <WarningCircle size={40} />
                          <p>Não foi possível consultar o grafo: {graphError}</p>
                          <Button variant="outline" size="sm" onClick={() => setRetryCount((value) => value + 1)}>Tentar novamente</Button>
                        </div>
                      ) : !selectedAgentKey ? (
                        <div className="flex h-[550px] flex-col items-center justify-center gap-2 p-8 text-center">
                          <User size={40} className="text-muted-foreground/40" />
                          <p className="font-semibold text-foreground text-sm">Selecione um atendente</p>
                          <p className="text-xs text-muted-foreground">O grafo é específico de cada atendente. Escolha um no seletor acima.</p>
                        </div>
                      ) : filteredGraphNodes.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-[550px] text-center p-8">
                          <TreeStructure size={48} className="text-muted-foreground/30 mb-3" />
                          <p className="font-semibold text-foreground text-sm">Nenhum nó registrado neste escopo</p>
                          <p className="text-xs text-muted-foreground max-w-sm mt-1">
                            O banco não retornou nós de memória para o atendente e a conexão selecionados.
                          </p>
                        </div>
                      ) : (
                        <MemoryGraphViewer
                          graphData={{ nodes: filteredGraphNodes, edges: filteredGraphEdges }}
                          height={550}
                          onNodeClick={(node) => setSelectedNode(node)}
                        />
                      )}
                    </CardContent>
                  </Card>

                  {/* Node Details / Inspector Sidebar */}
                  <div className="space-y-6 md:col-span-1">
                    <Card className="glass-card rounded-2xl border-border/70 shadow-sm">
                      <CardHeader className="pb-3 border-b border-border/40">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Lightbulb size={18} className="text-amber-400" />
                            <CardTitle className="text-base font-display">Inspetor do Nó</CardTitle>
                          </div>
                          {selectedNode && (
                            <Badge variant="secondary" className="text-[10px] uppercase font-bold">
                              {selectedNode.type}
                            </Badge>
                          )}
                        </div>
                        <CardDescription className="text-xs">
                          {selectedNode ? "Detalhes do elemento cognitivo selecionado no grafo." : "Clique em qualquer nó do grafo para inspecionar suas conexões."}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="p-4 space-y-4 text-xs">
                        {selectedNode ? (
                          <div className="space-y-3 animate-fadeIn">
                            <div>
                              <span className="text-[10px] uppercase text-muted-foreground font-bold tracking-wider">Rótulo / Identificador</span>
                              <p className="text-sm font-bold text-foreground mt-0.5">{selectedNode.label || selectedNode.id}</p>
                            </div>

                            <div className="grid grid-cols-2 gap-2 py-2 border-y border-border/40">
                              <div>
                                <span className="text-[10px] text-muted-foreground">Tipo de Nó</span>
                                <p className="font-semibold text-foreground uppercase text-[11px]">{selectedNode.type}</p>
                              </div>
                              <div>
                                <span className="text-[10px] text-muted-foreground">Peso / Frequência</span>
                                <p className="font-semibold text-emerald-400 font-mono text-sm">{selectedNode.weight || 1}x</p>
                              </div>
                            </div>

                            {selectedNode.properties && Object.keys(selectedNode.properties).length > 0 && (
                              <div className="space-y-1.5">
                                <span className="text-[10px] uppercase text-muted-foreground font-bold tracking-wider">Metadados & Contexto</span>
                                <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-1 font-mono text-[11px]">
                                  {Object.entries(selectedNode.properties).map(([k, v]) => (
                                    <div key={k} className="flex justify-between gap-2 overflow-hidden text-ellipsis">
                                      <span className="text-muted-foreground">{k}:</span>
                                      <span className="text-foreground truncate max-w-[150px]">{String(v)}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Connected Edges */}
                            <div className="space-y-1.5">
                              <span className="text-[10px] uppercase text-muted-foreground font-bold tracking-wider">Conexões no Grafo</span>
                              <div className="max-h-36 overflow-y-auto space-y-1 scrollbar-thin">
                                {graphData.edges?.filter(e => (typeof e.source === 'object' ? e.source.id : e.source) === selectedNode.id || (typeof e.target === 'object' ? e.target.id : e.target) === selectedNode.id).map((edge, idx) => {
                                  const targetId = (typeof edge.target === 'object' ? edge.target.id : edge.target);
                                  const sourceId = (typeof edge.source === 'object' ? edge.source.id : edge.source);
                                  const isOutgoing = sourceId === selectedNode.id;
                                  return (
                                    <div key={idx} className="flex items-center gap-1.5 p-1.5 rounded-lg bg-card border border-border/40 text-[11px]">
                                      <ArrowRight size={12} className={isOutgoing ? "text-primary" : "text-emerald-400"} />
                                      <span className="text-muted-foreground font-medium">{edge.relation}</span>
                                      <span className="text-foreground truncate ml-auto">{isOutgoing ? targetId : sourceId}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
                            <Target size={32} className="opacity-40 mb-2" />
                            <p className="font-medium text-xs">Nenhum nó selecionado</p>
                            <p className="text-[11px] text-muted-foreground/80 mt-1 max-w-[200px]">
                              Navegue pelo canvas e clique em qualquer nó para inspecionar seus dados semânticos.
                            </p>
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    {/* Taxonomy Cognitive Summary Card */}
                    <Card className="glass-card rounded-2xl border-border/70 shadow-sm">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Resumo da Arquitetura de Memória
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2 text-xs">
                        <div className="flex justify-between items-center py-1 border-b border-border/30">
                          <span className="text-muted-foreground">Episódios Conversacionais</span>
                          <span className="font-semibold">{graphStats?.episodes ?? "—"}</span>
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-border/30">
                          <span className="text-muted-foreground">Tópicos e Conceitos</span>
                          <span className="font-semibold">{graphStats ? Number(graphStats.topics || 0) + Number(graphStats.concepts || 0) : "—"}</span>
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-border/30">
                          <span className="text-muted-foreground">Objeções & Dúvidas</span>
                          <span className="font-semibold text-rose-400">{graphStats?.objections ?? "—"}</span>
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-border/30">
                          <span className="text-muted-foreground">Hábitos e Preferências</span>
                          <span className="font-semibold text-lime-400">{graphStats ? Number(graphStats.preferences || 0) + Number(graphStats.habits || 0) : "—"}</span>
                        </div>
                        <div className="flex justify-between items-center py-1">
                          <span className="text-muted-foreground">Relações no Grafo</span>
                          <span className="font-bold text-foreground font-mono">{graphStats?.totalEdges ?? "—"}</span>
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: ATTENDANT EVOLUTION */}
            {activeTab === "evolution" && (
              <div className="space-y-6">
                {evolutionError && (
                  <Card className="rounded-2xl border-destructive/30">
                    <CardContent className="flex items-center justify-between gap-4 p-4">
                      <p role="alert" className="text-sm text-destructive">Dados de evolução indisponíveis: {evolutionError}</p>
                      <Button variant="outline" size="sm" onClick={() => setRetryCount((value) => value + 1)}>Tentar novamente</Button>
                    </CardContent>
                  </Card>
                )}

                <Card className="glass-card rounded-2xl border-border/70 border-l-4 border-l-indigo-500 overflow-hidden shadow-sm">
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <CardTitle className="text-base font-display">Evolução observada no banco</CardTitle>
                        <CardDescription className="text-xs">
                          {selectedAgentName ? `Atendente: ${selectedAgentName}` : "Todos os atendentes da empresa"}
                          {sessionId ? ` · conexão ${sessionId}` : " · todas as conexões"}
                        </CardDescription>
                      </div>
                      <Badge variant="outline" className="border-indigo-500/30 text-indigo-400">
                        {evolutionData?.dataOrigin?.lastUpdatedAt
                          ? `Atualizado ${new Date(evolutionData.dataOrigin.lastUpdatedAt).toLocaleString("pt-BR")}`
                          : "Sem eventos registrados"}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                      { label: "Conversas no período", value: evolutionData?.periodMetrics?.conversationsAnalyzed },
                      { label: "Interações da IA", value: evolutionData?.periodMetrics?.aiTurnsExecuted },
                      { label: "Aguardando validação", value: evolutionData?.pending?.awaitingApproval },
                      { label: "Melhorias aplicadas", value: evolutionData?.applied?.provenImprovements },
                    ].map((metric) => (
                      <div key={metric.label} className="rounded-xl border border-border/50 bg-card/60 p-4">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{metric.label}</p>
                        <p className="mt-1 text-2xl font-display font-black text-foreground">{metric.value ?? "—"}</p>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                {/* Evolution History Timeline */}
                <Card className="glass-card rounded-2xl border-border/70">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base font-display flex items-center gap-2">
                      <Clock className="h-4.5 w-4.5 text-primary" />
                      Histórico Evolutivo do Atendente
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Interações reais, evidências, ajustes automáticos, aprovações e reversões deste escopo.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {evolutionEvents.length > 0 ? (
                      <div className="space-y-3 max-h-96 overflow-y-auto pr-1 scrollbar-thin">
                        {evolutionEvents.map((log) => (
                          <div key={log.id} className="p-3.5 rounded-xl border border-border/50 bg-card/60 flex items-start justify-between gap-4 text-xs">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <Badge variant="outline" className="text-[10px] uppercase font-bold text-indigo-400 border-indigo-500/30">
                                  {log.displayStage}
                                </Badge>
                                <span className="text-muted-foreground text-[10px]">
                                  {log.updatedAt || log.createdAt ? new Date(log.updatedAt || log.createdAt).toLocaleString('pt-BR') : "Data indisponível"}
                                </span>
                              </div>
                              <p className="font-semibold text-foreground">{log.title || log.patternType || "Proposta sem título"}</p>
                              {log.conversationId && <p className="text-muted-foreground">Conversa #{log.conversationId}</p>}
                              {log.customerUtterance && <p className="text-muted-foreground line-clamp-2">Cliente: {log.customerUtterance}</p>}
                              {log.aiReply && <p className="text-muted-foreground line-clamp-2">Resposta da IA: {log.aiReply}</p>}
                              {log.humanCorrectionText && <p className="text-emerald-400 line-clamp-2">Correção humana: {log.humanCorrectionText}</p>}
                              {log.afterBehavior && <p className="text-muted-foreground">{log.afterBehavior}</p>}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-10 text-muted-foreground border border-dashed border-border/40 rounded-xl">
                        <Clock size={32} className="mx-auto mb-2 opacity-40" />
                        <p className="text-xs font-semibold text-foreground">Nenhum registro de evolução encontrado</p>
                        <p className="text-[11px] text-muted-foreground mt-1">
                          A listagem reflete somente propostas existentes no banco para o escopo selecionado.
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {/* TAB 4: REGISTROS DE CONTATOS */}
            {activeTab === "contacts" && (
              <div className="space-y-6">
                {/* Search Database Card */}
                <Card className="glass-card rounded-2xl border-border/70">
                  <CardHeader className="pb-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <CardTitle className="text-lg font-display flex items-center gap-1.5">
                          <Database className="h-5 w-5 text-primary" />
                          Explorador de Memórias Contextuais
                        </CardTitle>
                        <CardDescription className="text-xs">Consulte e verifique o que a IA aprendeu de cada contato.</CardDescription>
                      </div>
                      
                      {/* Search Bar */}
                      <div className="relative w-full sm:w-64">
                        <MagnifyingGlass className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          placeholder="Buscar por nome, fone, tag..."
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          className="h-9 text-xs pl-9 pr-8 rounded-xl bg-background/50 border-border/80 focus-visible:ring-primary"
                        />
                        {isSearching && (
                          <div className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="px-5 pb-5">
                    
                    <div className="space-y-3 max-h-[550px] overflow-y-auto pr-1.5 scrollbar-thin animate-fadeIn">
                      <AnimatePresence mode="popLayout">
                        {memories.length === 0 ? (
                          <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-border/40 rounded-2xl bg-muted/5"
                          >
                            <Brain className="h-10 w-10 text-muted-foreground/60 mb-2" />
                            <p className="text-sm font-semibold text-foreground">Nenhuma memória encontrada</p>
                            <p className="text-xs text-muted-foreground max-w-sm mt-1">
                              A IA ainda não registrou memórias para esta busca ou não há conversas ativas. As memórias são formadas automaticamente à medida que as conversas avançam.
                            </p>
                          </motion.div>
                        ) : (
                          memories.map((entry, index) => {
                            const sentimentInfo = 
                              entry.sentiment === "positive" 
                                ? { bg: "bg-emerald-500/10 text-emerald-400", label: "Positivo" }
                                : entry.sentiment === "negative"
                                ? { bg: "bg-rose-500/10 text-rose-400", label: "Negativo" }
                                : { bg: "bg-slate-500/10 text-slate-400", label: "Neutro" };

                            return (
                              <motion.div
                                key={entry.id || entry.phone || index}
                                initial={{ opacity: 0, y: 5 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.98 }}
                                transition={{ duration: 0.2, delay: index * 0.02 }}
                                onClick={() => {
                                  setSelectedMemory(entry);
                                  setIsDetailOpen(true);
                                }}
                                className="group p-4 rounded-xl border border-border/60 bg-card/40 hover:bg-card/90 hover:border-primary/40 transition-all cursor-pointer flex flex-col gap-2 relative shadow-sm"
                              >
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2.5">
                                    <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs font-display">
                                      {entry.name ? entry.name.charAt(0).toUpperCase() : "U"}
                                    </div>
                                    <div>
                                      <p className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                                        {entry.name || "Contato sem nome"}
                                        {entry.phone && (
                                          <span className="text-[10px] text-muted-foreground font-mono font-normal">
                                            ({entry.phone})
                                          </span>
                                        )}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <Badge variant="secondary" className={`text-[9px] px-2 py-0.5 border-none ${sentimentInfo.bg}`}>
                                      {sentimentInfo.label}
                                    </Badge>
                                    <Badge variant="outline" className="text-[9px] px-2 py-0.5 border-border/80 text-muted-foreground uppercase">
                                      {entry.intent || "geral"}
                                    </Badge>
                                  </div>
                                </div>

                                {/* Summary preview */}
                                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                                  {entry.summary || "Sem resumo computado ainda. As interações estão sendo analisadas."}
                                </p>

                                {/* Tags and Meta info */}
                                <div className="flex items-center justify-between pt-1 border-t border-border/30 text-[10px] text-muted-foreground">
                                  <div className="flex flex-wrap gap-1 items-center max-w-[80%]">
                                    {entry.tags && entry.tags.length > 0 ? (
                                      entry.tags.slice(0, 3).map((tag, tIndex) => (
                                        <span key={tIndex} className="px-1.5 py-0.2 rounded bg-muted/60 text-muted-foreground font-medium">
                                          #{tag}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="italic opacity-60">Sem etiquetas</span>
                                    )}
                                    {entry.tags && entry.tags.length > 3 && (
                                      <span className="text-[9px] font-semibold text-muted-foreground">
                                        +{entry.tags.length - 3}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <Clock className="h-3 w-3" />
                                    <span>
                                      {entry.last_updated ? new Date(entry.last_updated).toLocaleDateString("pt-BR") : "Recente"}
                                    </span>
                                  </div>
                                </div>
                              </motion.div>
                            );
                          })
                        )}
                      </AnimatePresence>
                    </div>

                  </CardContent>
                </Card>

                {/* Intent & Token Usage Chart */}
                <div className="grid gap-6 sm:grid-cols-2">
                  
                  {/* Intent Bar Chart */}
                  <Card className="glass-card rounded-2xl border-border/70">
                    <CardHeader className="pb-1">
                      <div className="flex items-center gap-2">
                        <ChartPieSlice className="h-4.5 w-4.5 text-primary" />
                        <CardTitle className="text-base font-display">Intenções Mapeadas</CardTitle>
                      </div>
                      <CardDescription className="text-xs">Categorias de intenção identificadas pela IA.</CardDescription>
                    </CardHeader>
                    <CardContent className="p-3">
                      {intentData.length > 0 ? (
                        <div className="h-44 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={intentData} layout="vertical" margin={{ left: -10, right: 10, top: 10, bottom: 5 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.08)" horizontal={true} vertical={false} />
                              <XAxis type="number" stroke="rgba(148, 163, 184, 0.4)" fontSize={9} />
                              <YAxis dataKey="name" type="category" stroke="rgba(148, 163, 184, 0.4)" fontSize={9} width={80} />
                              <RechartsTooltip 
                                contentStyle={{ 
                                  backgroundColor: "rgba(30, 41, 59, 0.9)", 
                                  border: "1px solid rgba(148, 163, 184, 0.2)",
                                  borderRadius: "8px",
                                  fontSize: "11px",
                                  color: "#fff"
                                }} 
                              />
                              <Bar dataKey="value" fill="#3b82f6" radius={[0, 4, 4, 0]} barSize={12}>
                                {intentData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <div className="h-44 flex items-center justify-center text-xs text-muted-foreground">
                          Nenhuma intenção catalogada
                        </div>
                      )}
                    </CardContent>
                  </Card>

                </div>

              </div>
            )}

          </div>
        )}
      </div>

      {/* Inspection Drawer (Sheet) */}
      <Sheet open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <SheetContent className="sm:max-w-md w-full bg-card/95 border-l border-border/80 text-foreground overflow-y-auto pr-3">
          <SheetHeader className="pb-3 border-b border-border/60">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary text-base font-bold font-display">
                {selectedMemory?.name ? selectedMemory.name.charAt(0).toUpperCase() : "U"}
              </div>
              <div className="text-left">
                <SheetTitle className="text-base font-bold font-display text-foreground">{selectedMemory?.name || "Detalhes do Contato"}</SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">{selectedMemory?.phone || "Sem telefone"}</SheetDescription>
              </div>
            </div>
          </SheetHeader>

          {selectedMemory && (
            <div className="py-5 space-y-6">
              
              {/* Intent & Sentiment Badges */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-border p-3 bg-background/40">
                  <span className="text-[10px] text-muted-foreground block font-medium uppercase tracking-wider mb-1">Intenção Identificada</span>
                  <Badge variant="outline" className="text-xs border-primary/30 text-primary bg-primary/5 py-0.5 w-full justify-center">
                    {selectedMemory.intent || "Dúvida"}
                  </Badge>
                </div>
                
                <div className="rounded-xl border border-border p-3 bg-background/40">
                  <span className="text-[10px] text-muted-foreground block font-medium uppercase tracking-wider mb-1">Sentimento Geral</span>
                  <Badge variant="outline" className={`text-xs border-none py-0.5 w-full justify-center ${
                    selectedMemory.sentiment === "positive" 
                      ? "bg-emerald-500/10 text-emerald-400" 
                      : selectedMemory.sentiment === "negative"
                      ? "bg-rose-500/10 text-rose-400"
                      : "bg-slate-500/10 text-slate-400"
                  }`}>
                    {selectedMemory.sentiment === "positive" ? "Positivo" : selectedMemory.sentiment === "negative" ? "Negativo" : "Neutro"}
                  </Badge>
                </div>
              </div>

              {/* AI Executive Summary */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-primary flex items-center gap-1">
                  <FileText className="h-4 w-4" />
                  Resumo Cognitivo da IA
                </Label>
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs leading-relaxed text-foreground italic">
                  "{selectedMemory.summary || "—"}"
                </div>
              </div>

              {/* Tags Section */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <Tag className="h-4 w-4" />
                  Etiquetas Aprendidas
                </Label>
                <div className="flex flex-wrap gap-1.5">
                  {selectedMemory.tags && selectedMemory.tags.length > 0 ? (
                    selectedMemory.tags.map(tag => (
                      <Badge key={tag} variant="secondary" className="text-[10px] px-2 py-0.5 rounded">
                        {tag}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">Nenhuma etiqueta aprendida ainda.</span>
                  )}
                </div>
              </div>

              {/* Metrics section */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <TrendUp className="h-4 w-4" />
                  Estatísticas do Contato
                </Label>
                <div className="rounded-xl border border-border bg-background/25 p-3 text-xs space-y-2">
                  <div className="flex justify-between items-center py-1 border-b border-border/40">
                    <span className="text-muted-foreground">Mensagens processadas</span>
                    <span className="font-semibold">{selectedMemory.metrics?.totalMessages || 0}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-border/40">
                    <span className="text-muted-foreground">Áudios compartilhados</span>
                    <span className="font-semibold">{selectedMemory.metrics?.audioRequests || 0}</span>
                  </div>
                  <div className="flex justify-between items-center py-1">
                    <span className="text-muted-foreground">Última atualização</span>
                    <span>{selectedMemory.last_updated ? new Date(selectedMemory.last_updated).toLocaleString("pt-BR") : "Desconhecido"}</span>
                  </div>
                </div>
              </div>

              {/* Chat Transcript Accordion/Scroller */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <ChatCircle className="h-4 w-4" />
                  Diálogos Gravados no Contexto ({selectedMemory.messages?.length || 0})
                </Label>
                <div className="rounded-xl border border-border bg-background/10 max-h-48 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
                  {selectedMemory.messages && selectedMemory.messages.length > 0 ? (
                    selectedMemory.messages.map((msg, i) => {
                      const isUser = msg.role === "user";
                      return (
                        <div key={i} className={`flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}>
                          <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                            isUser 
                              ? "bg-primary text-white rounded-tr-none" 
                              : "bg-muted/70 text-foreground rounded-tl-none border border-border/50"
                          }`}>
                            {msg.content}
                          </div>
                          <span className="text-[8px] text-muted-foreground px-1">
                            {isUser ? "Cliente" : "IA Assistente"}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center py-4 text-xs text-muted-foreground">
                      Nenhuma mensagem gravada na memória de contexto.
                    </div>
                  )}
                </div>
              </div>

              {/* Actions Footer */}
              <div className="pt-4 border-t border-border flex items-center gap-2">
                <Button className="flex-1 rounded-xl text-xs h-9 font-medium" onClick={() => {
                  setIsDetailOpen(false);
                  navigate("/inbox");
                }}>
                  <ChatCircle className="h-4 w-4 mr-1.5" />
                  Abrir no Chat ao Vivo
                </Button>
                
                <Button variant="outline" className="rounded-xl text-xs h-9 font-medium border-border/80" onClick={() => setIsDetailOpen(false)}>
                  Fechar
                </Button>
              </div>

            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
