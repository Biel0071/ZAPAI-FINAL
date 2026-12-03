import React, { useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiService } from "@/core/services/apiService";
import {
  TrendingUp,
  BarChart2,
  DollarSign,
  Users,
  Clock,
  CheckCircle2,
  Zap,
  ShieldCheck,
  RefreshCw,
  MessageSquare,
  Activity,
  Bot,
  Brain,
  AlertTriangle,
} from "lucide-react";
import { AIAssistantGuideCard } from "@/components/ai/AIAssistantGuideCard";
import { AIExecutiveInsightsCard } from "@/components/ai/AIExecutiveInsightsCard";

export default function Analytics() {
  const [loading, setLoading] = useState(false);
  const [metrics, setMetrics] = useState<any>(null);

  const fetchBIMetrics = async () => {
    setLoading(true);
    try {
      const res = await apiService.getMetrics().catch(() => null);
      setMetrics(res || {});
    } catch (err) {
      console.error("[ANALYTICS_BI] Error fetching BI metrics:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBIMetrics();
  }, []);

  return (
    <div className="flex flex-col min-h-full bg-background">
      <Header
        title="Business Intelligence & Analytics Enterprise (50+ Indicadores)"
        subtitle="Telemetria executiva, análise de retenção, custos de IA, funil de vendas e performance em tempo real"
      />

      <div className="w-full max-w-[var(--content-max-width)] mx-auto px-3.5 sm:px-5 lg:px-6 py-3.5 sm:py-4 space-y-4">
        <AIAssistantGuideCard />

        <AIExecutiveInsightsCard />

        {/* METRICAS CHAVE DO BI */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
          <Card className="bg-card border-border/60 p-4">
            <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider block">Conversas Hoje</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl font-black text-foreground">{metrics?.activeConversations ?? metrics?.activeChats ?? "—"}</span>
              <MessageSquare className="h-4 w-4 text-emerald-400" />
            </div>
          </Card>

          <Card className="bg-card border-border/60 p-4">
            <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider block">Mensagens Processadas</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl font-black text-emerald-400">{metrics?.messagesProcessed ?? metrics?.messagesToday ?? metrics?.totalMessages ?? "—"}</span>
              <Activity className="h-4 w-4 text-emerald-400" />
            </div>
          </Card>

          <Card className="bg-card border-border/60 p-4">
            <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider block">Respostas por IA</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl font-black text-purple-400">{metrics?.aiResponses ?? "—"}</span>
              <Bot className="h-4 w-4 text-purple-400" />
            </div>
          </Card>

          <Card className="bg-card border-border/60 p-4">
            <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider block">Taxa de Resolução IA</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl font-black text-cyan-400">—</span>
              <Brain className="h-4 w-4 text-cyan-400" />
            </div>
          </Card>

          <Card className="bg-card border-border/60 p-4">
            <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider block">Tempo Médio Resposta</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl font-black text-amber-400">{metrics?.avgResponseTime ? `${metrics.avgResponseTime}s` : "—"}</span>
              <Clock className="h-4 w-4 text-amber-400" />
            </div>
          </Card>

          <Card className="bg-card border-border/60 p-4">
            <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider block">Saúde do WhatsApp</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-xl font-bold text-emerald-400">
                {metrics?.sessions != null ? (metrics.sessions > 0 ? `${metrics.sessions} Online` : "Offline") : "—"}
              </span>
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
          </Card>
        </div>

        {/* ABAS ESPECIFICAS DO BI */}
        <Tabs defaultValue="comercial" className="w-full space-y-6">
          <TabsList className="bg-card border border-border p-1 rounded-xl">
            <TabsTrigger value="comercial" className="text-xs data-[state=active]:bg-emerald-600 data-[state=active]:text-white gap-2">
              <DollarSign className="h-4 w-4" /> Desempenho Comercial & Vendas
            </TabsTrigger>
            <TabsTrigger value="atendimento" className="text-xs data-[state=active]:bg-emerald-600 data-[state=active]:text-white gap-2">
              <Users className="h-4 w-4" /> SLAs & Operação
            </TabsTrigger>
            <TabsTrigger value="ia" className="text-xs data-[state=active]:bg-emerald-600 data-[state=active]:text-white gap-2">
              <Bot className="h-4 w-4" /> IA Engine & Custos de Tokens
            </TabsTrigger>
          </TabsList>

          <TabsContent value="comercial" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="bg-card border-border p-5 space-y-2">
                <span className="text-xs font-bold text-muted-foreground uppercase">Receita Estimada no Mês</span>
                <p className="text-3xl font-black text-emerald-400">—</p>
                <span className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1">
                  Sem vendas fechadas registradas no período
                </span>
              </Card>

              <Card className="bg-card border-border p-5 space-y-2">
                <span className="text-xs font-bold text-muted-foreground uppercase">Ticket Médio por Cliente</span>
                <p className="text-3xl font-black text-foreground">
                  {metrics?.averageTicket ? `R$ ${Number(metrics.averageTicket).toFixed(2)}` : "—"}
                </p>
                <span className="text-[11px] text-muted-foreground">
                  {metrics?.closedPurchases ? `Calculado com base em ${metrics.closedPurchases} compras fechadas` : "Sem compras fechadas registradas no período"}
                </span>
              </Card>

              <Card className="bg-card border-border p-5 space-y-2">
                <span className="text-xs font-bold text-muted-foreground uppercase">Taxa de Conversão do Funil</span>
                <p className="text-3xl font-black text-cyan-400">
                  {metrics?.conversionRate != null ? `${metrics.conversionRate}%` : "—"}
                </p>
                <span className="text-[11px] text-cyan-400 font-semibold">Leads Qualificados -&gt; Clientes</span>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="atendimento" className="space-y-4">
            <Card className="bg-card border-border p-5 space-y-3">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Clock className="h-5 w-5 text-emerald-400" /> SLAs e Resolução de Primeira Resposta (FCR)
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground">
                A maioria dos atendimentos é processada automaticamente pelo motor de automação ZAI.
              </CardDescription>
            </Card>
          </TabsContent>

          <TabsContent value="ia" className="space-y-4">
            <Card className="bg-card border-border p-5 space-y-3">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Brain className="h-5 w-5 text-purple-400" /> Consumo de Tokens & Latência da IA
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground">
                {metrics?.tokensToday != null || metrics?.totalTokens != null
                  ? `Total de ${metrics?.tokensToday ?? metrics?.totalTokens ?? 0} tokens consumidos${metrics?.avgLatencyMs ? ` com tempo médio de inferência de ${metrics.avgLatencyMs}ms` : ""}.`
                  : "Telemetria de consumo de tokens sincronizada em tempo real conforme as interações da IA."}
              </CardDescription>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
