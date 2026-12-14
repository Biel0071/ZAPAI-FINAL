import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { DashboardView } from "@/pages/lovable/pages/DashboardView";
import {
  createDashboardLovableViewModel,
  getDashboardMapRows,
  type DashboardMapScope,
} from "@/core/adapters/lovable/dashboardAdapter";
import { createAnalyticsLovableViewModel } from "@/core/adapters/lovable/analyticsAdapter";
import {
  apiService,
  type DashboardSummaryResponse,
  type MetricsSummary,
  type RuntimeHealthState,
  type AIStatusResponse,
  type AIMetricsResponse,
} from "@/core/services/apiService";
import { reportFrontendIssue } from "@/core/runtime/services/frontendHealthService";
import { useAppStore } from "@/state/stores/appStore";
import { useRuntime } from "@/state/providers/RuntimeProvider";

const STATUS_POLL_MS = 15_000;
const HEAVY_REFRESH_MS = 30_000;
const VALID_TABS = ["overview", "map", "conversations", "ai", "commercial"] as const;

type DashboardTab = (typeof VALID_TABS)[number];
type DashboardDateRange = "today" | "yesterday" | "7days" | "15days" | "30days" | "90days" | "week" | "month" | "year" | "hour" | "custom" | "all" | "day";

function normalizeTab(candidate: string | null): DashboardTab {
  if (candidate === "map" || candidate === "conversations") return "map";
  if (candidate === "overview" || candidate === "ai" || candidate === "commercial" || candidate === "operations") return "overview";
  return "overview";
}

import { AIExecutiveInsightsCard } from "@/components/ai/AIExecutiveInsightsCard";

export default function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const querySessionId = searchParams.get('sessionId');
  const { forceRefresh, status: runtimeStatus } = useRuntime();

  const sessions = useAppStore((state) => state.sessions);
  const conversations = useAppStore((state) => state.conversations);
  const activeSessionId = useAppStore((state) => state.activeSessionId);

  const effectiveSessionId = querySessionId || (activeSessionId && activeSessionId !== "all" ? activeSessionId : null);

  const selectedSession = useMemo(() => {
    if (!effectiveSessionId || effectiveSessionId === "all") return null;
    return (Array.isArray(sessions) ? sessions : []).find(
      (s) => s && (s.id === effectiveSessionId || s.sessionId === effectiveSessionId)
    );
  }, [sessions, effectiveSessionId]);

  const isSessionConnected = useMemo(() => {
    if (effectiveSessionId && effectiveSessionId !== "all") {
      return Boolean(selectedSession && (selectedSession.connected || selectedSession.status === "connected"));
    }
    return Array.isArray(sessions) && sessions.length > 0 && sessions.some(
      (s) => s && (s.connected || s.status === "connected")
    );
  }, [effectiveSessionId, selectedSession, sessions]);

  const [activeTab, setActiveTab] = useState<DashboardTab>(() => normalizeTab(searchParams.get("tab")));
  const [activeMapScope, setActiveMapScope] = useState<DashboardMapScope>("regions");
  const [dateRange, setDateRange] = useState<DashboardDateRange>("30days");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [timeStart, setTimeStart] = useState("");
  const [timeEnd, setTimeEnd] = useState("");

  const [aiStatus, setAiStatus] = useState<AIStatusResponse | null>(null);
  const [aiMetrics, setAiMetrics] = useState<AIMetricsResponse | null>(null);
  const [databaseMetrics, setDatabaseMetrics] = useState<MetricsSummary | null>(null);
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummaryResponse | null>(null);
  const [recalculatingGeo, setRecalculatingGeo] = useState(false);
  const summaryRequestSeqRef = useRef(0);

  const metricWindow = useMemo(() => {
    const now = new Date();
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let start = new Date(0);
    let end = now;
    if (dateRange === 'today' || dateRange === 'day') start = day;
    if (dateRange === 'yesterday') { start = new Date(day.getTime() - 86_400_000); end = day; }
    const days = dateRange === '7days' ? 7 : dateRange === '15days' ? 15 : dateRange === '30days' ? 30 : dateRange === '90days' ? 90 : 0;
    if (days) start = new Date(now.getTime() - days * 86_400_000);
    if (dateRange === 'hour') start = new Date(now.getTime() - 3_600_000);
    if (dateRange === 'week') { start = new Date(day); start.setDate(day.getDate() - ((day.getDay() + 6) % 7)); }
    if (dateRange === 'month') start = new Date(now.getFullYear(), now.getMonth(), 1);
    if (dateRange === 'year') start = new Date(now.getFullYear(), 0, 1);
    if (dateRange === 'custom') {
      start = customStart ? new Date(`${customStart}T00:00:00`) : new Date(0);
      end = customEnd ? new Date(`${customEnd}T23:59:59.999`) : now;
    }
    if (timeStart) start.setHours(Number(timeStart.slice(0, 2)), Number(timeStart.slice(3, 5)), 0, 0);
    if (timeEnd) end.setHours(Number(timeEnd.slice(0, 2)), Number(timeEnd.slice(3, 5)), 59, 999);
    return { start: start.toISOString(), end: end.toISOString() };
  }, [dateRange, customStart, customEnd, timeStart, timeEnd]);

  const loadDashboardData = useCallback(() => {
    if (!isSessionConnected) return Promise.resolve();
    const seq = ++summaryRequestSeqRef.current;
    const metricsPromise = apiService.getMetrics(effectiveSessionId, {
      ...metricWindow,
      end: !timeEnd && dateRange !== "yesterday" && !(dateRange === "custom" && customEnd)
        ? new Date().toISOString()
        : metricWindow.end,
    })
      .then((metrics) => { if (seq === summaryRequestSeqRef.current) setDatabaseMetrics(metrics); })
      .catch((error) => {
        if (seq === summaryRequestSeqRef.current) setDatabaseMetrics(null);
        reportFrontendIssue({ type: 'unexpected_error', service: 'dashboard.getMetrics', message: error instanceof Error ? error.message : 'Falha ao carregar métricas reais' });
      });

    const summaryPromise = typeof apiService.getDashboardSummary === "function"
      ? apiService.getDashboardSummary({
          sessionId: effectiveSessionId,
          dateRange,
          startDate: customStart || undefined,
          endDate: customEnd || undefined,
          timeStart: timeStart || undefined,
          timeEnd: timeEnd || undefined,
        })
          .then((summary) => {
            if (seq === summaryRequestSeqRef.current) setDashboardSummary(summary);
          })
          .catch((error) => {
            if (seq === summaryRequestSeqRef.current) setDashboardSummary(null);
            reportFrontendIssue({ type: 'unexpected_error', service: 'dashboard.getDashboardSummary', message: error instanceof Error ? error.message : 'Falha ao carregar resumo do dashboard' });
          })
      : Promise.resolve();

    return Promise.all([metricsPromise, summaryPromise]);
  }, [isSessionConnected, effectiveSessionId, metricWindow, timeStart, timeEnd, dateRange, customStart, customEnd]);

  useEffect(() => {
    let active = true;
    const seq = ++summaryRequestSeqRef.current;
    setDatabaseMetrics(null);
    setDashboardSummary(null);
    if (!isSessionConnected) {
      return () => { active = false; };
    }
    const load = () => {
      if (!active || seq !== summaryRequestSeqRef.current) return Promise.resolve();
      return loadDashboardData();
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, HEAVY_REFRESH_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [isSessionConnected, loadDashboardData]);

  const handleRecalculateGeo = useCallback(async () => {
    if (recalculatingGeo || typeof apiService.recalculateCustomerGeo !== "function") return;
    try {
      setRecalculatingGeo(true);
      await apiService.recalculateCustomerGeo(effectiveSessionId);
      await loadDashboardData();
    } catch (error) {
      reportFrontendIssue({
        type: 'unexpected_error',
        service: 'dashboard.recalculateCustomerGeo',
        message: error instanceof Error ? error.message : 'Falha ao recalcular geolocalização dos clientes',
      });
    } finally {
      setRecalculatingGeo(false);
    }
  }, [recalculatingGeo, effectiveSessionId, loadDashboardData]);

  const activeSessions = useMemo(
    () => (Array.isArray(sessions) ? sessions.filter((s) => s && s.status === "connected").length : 0),
    [sessions]
  );
  const totalSessions = Array.isArray(sessions) ? sessions.length : 0;
  const sessionState = activeSessions > 0 ? "online" : "offline";

  const loadStatus = useCallback(async () => {
    try {
      await forceRefresh({ skipConversations: true });
      const [status, metrics] = await Promise.all([
        apiService.getAIStatus().catch(() => null),
        apiService.getAIMetrics(effectiveSessionId).catch(() => null),
      ]);
      setAiStatus(status);
      setAiMetrics(metrics);
    } catch (error) {
      reportFrontendIssue({
        type: "unexpected_error",
        service: "dashboard.loadStatus",
        message: error instanceof Error ? error.message : "Falha ao carregar status do dashboard",
      });
    }
  }, [forceRefresh, effectiveSessionId]);

  useEffect(() => {
    void loadStatus();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadStatus();
    }, STATUS_POLL_MS);

    return () => window.clearInterval(intervalId);
  }, [loadStatus]);

  useEffect(() => {
    const nextTab = normalizeTab(searchParams.get("tab"));
    setActiveTab((current) => (current === nextTab ? current : nextTab));
  }, [searchParams]);

  const handleTabChange = useCallback(
    (candidate: any) => {
      const nextTab = normalizeTab(candidate);
      setActiveTab(nextTab);
      const params = new URLSearchParams(searchParams);
      if (nextTab === 'overview') params.delete('tab'); else params.set('tab', nextTab);
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleResetMap = useCallback(() => {
    setActiveMapScope("regions");
    handleTabChange("map");
  }, [handleTabChange]);

  // Filters only real conversation timestamps. No metric multipliers or estimates.
  const filteredConversations = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let start: Date | null = null;
    let end: Date | null = null;

    if (dateRange === "today" || dateRange === "day") start = startOfToday;
    if (dateRange === "yesterday") {
      start = new Date(startOfToday.getTime() - 86_400_000);
      end = startOfToday;
    }
    const rollingDays = dateRange === "7days" ? 7 : dateRange === "15days" ? 15 : dateRange === "30days" ? 30 : dateRange === "90days" ? 90 : 0;
    if (rollingDays) start = new Date(now.getTime() - rollingDays * 86_400_000);
    if (dateRange === "hour") start = new Date(now.getTime() - 3_600_000);
    if (dateRange === "week") {
      start = new Date(startOfToday);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    }
    if (dateRange === "month") start = new Date(now.getFullYear(), now.getMonth(), 1);
    if (dateRange === "year") start = new Date(now.getFullYear(), 0, 1);
    if (dateRange === "custom") {
      start = customStart ? new Date(`${customStart}T00:00:00`) : null;
      end = customEnd ? new Date(`${customEnd}T23:59:59.999`) : null;
    }

    const startMinutes = timeStart ? Number(timeStart.slice(0, 2)) * 60 + Number(timeStart.slice(3, 5)) : null;
    const endMinutes = timeEnd ? Number(timeEnd.slice(0, 2)) * 60 + Number(timeEnd.slice(3, 5)) : null;

    if (!isSessionConnected) {
      return [];
    }

    const targetSession = effectiveSessionId ? String(effectiveSessionId).trim().toLowerCase() : "";

    return conversations.filter((conversation) => {
      if (targetSession) {
        const convSession = conversation.sessionId ? String(conversation.sessionId).trim().toLowerCase() : "";
        if (convSession && convSession !== targetSession) return false;
      }
      const activityAt = conversation.lastMessageAt || conversation.updatedAt;
      if (!activityAt) return false;
      const timestamp = new Date(activityAt);
      if (!Number.isFinite(timestamp.getTime())) return false;
      if (start && timestamp < start) return false;
      if (end && timestamp > end) return false;
      const minutes = timestamp.getHours() * 60 + timestamp.getMinutes();
      if (startMinutes != null && minutes < startMinutes) return false;
      if (endMinutes != null && minutes > endMinutes) return false;
      return true;
    });
  }, [conversations, customEnd, customStart, dateRange, timeEnd, timeStart, effectiveSessionId, isSessionConnected]);

  const filteredMetrics = isSessionConnected ? databaseMetrics : null;
  const activeDashboardSummary = isSessionConnected ? dashboardSummary : null;
  const dashboardViewModel = useMemo(
    () =>
      createDashboardLovableViewModel({
        conversations: filteredConversations,
        metrics: filteredMetrics,
        sessions,
        runtimeStatus: isSessionConnected ? runtimeStatus : "offline",
        sessionState: isSessionConnected ? sessionState : "offline",
        activeSessions: isSessionConnected ? activeSessions : 0,
        totalSessions,
        dashboardSummary: activeDashboardSummary,
      }),
    [filteredConversations, filteredMetrics, sessions, runtimeStatus, sessionState, activeSessions, totalSessions, isSessionConnected, activeDashboardSummary],
  );

  const analyticsViewModel = useMemo(
    () =>
      createAnalyticsLovableViewModel({
        metrics: filteredMetrics,
        conversationCount: filteredConversations.length,
        conversations: filteredConversations,
        dashboardSummary: activeDashboardSummary,
      }),
    [filteredMetrics, filteredConversations, activeDashboardSummary],
  );

  const currentMapRows = useMemo(
    () => getDashboardMapRows(dashboardViewModel.map, activeMapScope),
    [activeMapScope, dashboardViewModel.map],
  );

  const handleExportMap = useCallback(() => {
    const header = ["escopo", "label", "detalhe", "leads", "percentual"];
    const scopeLabel = activeMapScope === "regions"
      ? "região"
      : activeMapScope === "states"
        ? "estado"
        : activeMapScope === "cities"
          ? "cidade"
          : "ddd";
    const lines = currentMapRows.map((row) => [scopeLabel, row.label, row.meta, String(row.count), `${row.share}%`]);
    const csv = [header, ...lines]
      .map((columns) => columns.map((value) => `"${String(value).split('"').join('""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `dashboard-mapa-${activeMapScope}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, [activeMapScope, currentMapRows]);

  return (
    <div className="flex flex-col min-h-full bg-background">
      <Header title="Hub ZAI" subtitle="Central inteligente de atendimento, IA e inteligência comercial" />

      <div className="w-full max-w-[var(--content-max-width)] mx-auto px-3.5 sm:px-5 lg:px-6 py-2.5 sm:py-3 space-y-3">
        {activeTab === "overview" && <AIExecutiveInsightsCard />}
        <DashboardView
          viewModel={dashboardViewModel}
          analyticsViewModel={analyticsViewModel}
          isSessionConnected={isSessionConnected}
          activeSessionName={selectedSession?.name || effectiveSessionId || undefined}
          activeTab={activeTab}
          activeMapScope={activeMapScope}
          mapRows={currentMapRows}
          onTabChange={handleTabChange}
          onMapScopeChange={setActiveMapScope}
          onResetMap={handleResetMap}
          onExportMap={handleExportMap}
          onRecalculateGeo={handleRecalculateGeo}
          recalculatingGeo={recalculatingGeo}
          dateRange={dateRange}
          onDateRangeChange={setDateRange}
          customStart={customStart}
          customEnd={customEnd}
          timeStart={timeStart}
          timeEnd={timeEnd}
          onCustomStartChange={setCustomStart}
          onCustomEndChange={setCustomEnd}
          onTimeStartChange={setTimeStart}
          onTimeEndChange={setTimeEnd}
          aiStatus={aiStatus}
          aiMetrics={aiMetrics}
        />
      </div>
    </div>
  );
}
