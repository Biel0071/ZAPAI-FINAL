import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  WhatsappLogo,
  QrCode,
  Plus,
  Trash,
  CheckCircle,
  XCircle,
  Spinner,
  Phone,
  ArrowClockwise,
  PencilSimple,
  ChartBar,
  Sparkle,
  Chats,
  Headset,
  ArrowsLeftRight,
} from "@phosphor-icons/react";
import { Header } from "@/components/layout/Header";
import ConnectionsView from "@/pages/lovable/pages/ConnectionsPageView";
import { createConnectionsLovableViewModel } from "@/core/adapters/lovable/connectionsAdapter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/core/lib/utils";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatGridSkeleton } from "@/components/ui/loading-skeleton";
import { OperationalStatusBadge } from "@/components/enterprise/OperationalStatusBadge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiService, requestApiEndpoint, type SessionInfo } from "@/core/services/apiService";
import { notify } from "@/core/services/notifyService";
import { reportFrontendIssue } from "@/core/runtime/services/frontendHealthService";
import { useAppStore } from "@/state/stores/appStore";
import { useUserRole } from "@/state/hooks/useUserRole";
import { normalizeSession as backendNormalizeSession } from "@/core/services/normalizeSession";
import { SafeRender } from "@/components/system/SafeRender";
import { HistoryBootstrapPanel } from '@/components/evolution/HistoryBootstrapPanel';
import { WebBridgeCard } from "@/components/connections/WebBridgeCard";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { AgentAvatarPortrait } from "@/components/avatar-engine/AgentAvatarPortrait";

type SessionAutomationItem = {
  id: string;
  contactId?: string;
  kind: "contact";
  sources: string[];
  campaignStates: string[];
  conversationId?: string;
  phone: string;
  name?: string;
  attempts: number;
  followupsSent: number;
};

type SessionAutomationContact = {
  key: string;
  phone: string;
  name?: string;
  items: SessionAutomationItem[];
};

function groupSessionAutomations(items: SessionAutomationItem[]): SessionAutomationContact[] {
  const groups = new Map<string, SessionAutomationContact>();
  items.forEach((item) => {
    const phone = String(item.phone || "").trim();
    const key = phone || item.conversationId || item.id;
    const group = groups.get(key) || { key, phone, name: item.name, items: [] };
    if (!group.name && item.name) group.name = item.name;
    group.items.push(item);
    groups.set(key, group);
  });
  return Array.from(groups.values());
}

interface Session extends SessionInfo {
  name: string;
  status: "connected" | "connecting" | "qr" | "disconnected";
  whatsappName?: string | null;
  linkedAgent?: {
    key: string;
    name: string;
    role: string;
    status: string;
    active: boolean;
    avatar?: string;
    avatarConfig?: any;
  } | null;
}

type SessionEventPayload = {
  sessionId?: string;
  name?: string;
  sessionName?: string;
  whatsappName?: string;
  qr?: string;
  qrCode?: string;
  qrcode?: string;
  base64?: string;
  phone?: string;
  status?: string;
};

function normalizeBackendStatus(status?: string, connected?: boolean): Session["status"] {
  const normalizedStatus = (status || "").toLowerCase();
  if (connected || normalizedStatus === "connected" || normalizedStatus === "online" || normalizedStatus === "active" || normalizedStatus === "open") {
    return "connected";
  }
  if (normalizedStatus === "connecting") return "connecting";
  if (normalizedStatus === "qr" || normalizedStatus === "qr_ready" || normalizedStatus === "awaiting_qr") return "qr";
  return "disconnected";
}

function localNormalizeSession(item: SessionInfo): Session {
  const legacyName = (item as SessionInfo & { session_name?: string; name?: string }).session_name;
  const resolvedName = item.name || legacyName || item.id;
  const whatsappName = (item as any).whatsappName || (item as any).whatsAppName || (item as any).whatsapp_name || null;

  return {
    id: item.id || resolvedName,
    phone: item.phone,
    connected: item.connected,
    name: resolvedName,
    whatsappName,
    status: normalizeBackendStatus(item.status, item.connected),
  };
}

function normalizeSessionName(name: string): string {
  return name.trim().replace(/\s+/g, "_").toLowerCase();
}

function extractQrPayload(payload?: SessionEventPayload): string | undefined {
  const candidate = payload?.qr ?? payload?.qrCode ?? payload?.qrcode ?? payload?.base64;
  if (!candidate) return undefined;
  return candidate.trim();
}

function resolveQrImage(qr?: string): string | null {
  if (!qr) return null;

  const cleaned = qr.trim();
  if (!cleaned) return null;

  if (cleaned.startsWith("data:image/")) return cleaned;

  return `data:image/png;base64,${cleaned.replace(/\s/g, "")}`;
}

function statusMeta(status: Session["status"]) {
  if (status === "connected") return { label: "Conectado", tone: "online" as const, lineClass: "h-1 bg-success" };
  if (status === "connecting") return { label: "Conectando", tone: "warning" as const, lineClass: "h-1 bg-warning" };
  if (status === "qr") return { label: "QR pronto", tone: "warning" as const, lineClass: "h-1 bg-warning" };
  return { label: "Desconectado", tone: "offline" as const, lineClass: "h-1 bg-muted" };
}

export default function Connections() {
  const navigate = useNavigate();
  const { role } = useUserRole();
  const isAdmin = role === "admin" || role === "master";
  const storeSessions = useAppStore((state) => state.sessions);
  const storeLastQr = useAppStore((state) => state.lastQr);

  const [showQRModal, setShowQRModal] = useState(false);
  const [isActivationDialogOpen, setIsActivationDialogOpen] = useState(false);
  const [newSessionName, setNewSessionName] = useState("");
  const [sessionNameError, setSessionNameError] = useState<string | null>(null);
  const [editingSession, setEditingSession] = useState<Session | null>(null);
  const [editedSessionName, setEditedSessionName] = useState('');
  const [onboardingMode, setOnboardingMode] = useState<'manual' | 'prompt' | 'history' | 'store' | null>(null);
  const [onboardingStatus, setOnboardingStatus] = useState<{ total: number; imported: number; pending: number; failed: number } | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSessionsLoading, setIsSessionsLoading] = useState(true);
  const [numberLimit, setNumberLimit] = useState<number | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [createStatus, setCreateStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [restartingSessionId, setRestartingSessionId] = useState<string | null>(null);
  const [reactivatingSessionId, setReactivatingSessionId] = useState<string | null>(null);
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<SessionAutomationItem[]>([]);
  const [selectedReviewContactKeys, setSelectedReviewContactKeys] = useState<string[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [contactActionKey, setContactActionKey] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [activeModalSessionId, setActiveModalSessionId] = useState<string | null>(null);
  const [deleteConfirmSessionId, setDeleteConfirmSessionId] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const sessionLoadInFlightRef = useRef(false);

  const [allAgents, setAllAgents] = useState<any[]>([]);
  const [adminUsers, setAdminUsers] = useState<Array<{ id: number; username: string; role: string }>>([]);
  const [overviewBySessionId, setOverviewBySessionId] = useState<Record<string, any>>({});
  const [updatingOwnerSessionId, setUpdatingOwnerSessionId] = useState<string | null>(null);
  const [templateModalSessionId, setTemplateModalSessionId] = useState<string | null>(null);
  const [templateSourceKey, setTemplateSourceKey] = useState<string>("");
  const [templateCopyStore, setTemplateCopyStore] = useState<boolean>(true);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState<boolean>(false);

  const fetchAgentsList = useCallback(async () => {
    try {
      const res = await apiService.getAIAgents();
      if (res && Array.isArray(res.agents)) {
        setAllAgents(res.agents.filter((a: any) => !a.isPlatformAssistant && a.key !== "zaibot"));
      }
    } catch (_) { notify.error('Não foi possível carregar a lista de atendentes.'); }
  }, []);

  const fetchAdminConnectionsMeta = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [usersRes, overviewRes] = await Promise.all([
        typeof apiService.getAdminUsers === "function" ? apiService.getAdminUsers() : Promise.resolve([]),
        typeof apiService.getConnectionsOverview === "function"
          ? apiService.getConnectionsOverview()
          : Promise.resolve({ connections: [] }),
      ]);
      if (Array.isArray(usersRes)) {
        setAdminUsers(usersRes.map((u: any) => ({ id: Number(u.id), username: String(u.username || u.email || u.id), role: String(u.role || "user") })));
      }
      const nextMap: Record<string, any> = {};
      for (const row of overviewRes?.connections || []) {
        if (row?.sessionId) nextMap[row.sessionId] = row;
      }
      setOverviewBySessionId(nextMap);
    } catch (_) {
      // silent background metadata load
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchAgentsList();
  }, [fetchAgentsList]);

  useEffect(() => {
    void fetchAdminConnectionsMeta();
  }, [fetchAdminConnectionsMeta]);

  const handleChangeConnectionOwner = async (sessionId: string, rawUserId: string) => {
    if (!isAdmin || updatingOwnerSessionId === sessionId || typeof apiService.setConnectionOwner !== "function") return;
    const nextOwnerId = rawUserId ? Number(rawUserId) : null;
    setUpdatingOwnerSessionId(sessionId);
    try {
      const res = await apiService.setConnectionOwner(sessionId, nextOwnerId);
      if (res?.success === false) throw new Error("Não foi possível atualizar o dono deste WhatsApp.");
      setOverviewBySessionId((prev) => ({
        ...prev,
        [sessionId]: { ...(prev[sessionId] || {}), ownerUserId: nextOwnerId },
      }));
      notify.success("Dono da conexão atualizado com sucesso.");
    } catch (err: any) {
      notify.error(err?.message || "Erro ao definir dono da conexão.");
    } finally {
      setUpdatingOwnerSessionId(null);
    }
  };

  const handleOpenTemplateModal = (sessionId: string) => {
    setTemplateModalSessionId(sessionId);
    setTemplateSourceKey(allAgents[0]?.key || "");
    setTemplateCopyStore(true);
  };

  const handleConfirmApplyTemplate = async () => {
    if (!templateModalSessionId || !templateSourceKey || isApplyingTemplate) return;
    if (typeof apiService.applyAgentTemplateToConnection !== "function") return;
    setIsApplyingTemplate(true);
    try {
      const res = await apiService.applyAgentTemplateToConnection(
        templateModalSessionId,
        templateSourceKey,
        templateCopyStore
      );
      if (res?.success === false) throw new Error("Não foi possível replicar o atendente molde.");
      notify.success("Atendente e estrutura replicados para esta conexão!");
      setTemplateModalSessionId(null);
      await Promise.all([fetchAgentsList(), fetchAdminConnectionsMeta()]);
    } catch (err: any) {
      notify.error(err?.message || "Erro ao aplicar molde no WhatsApp.");
    } finally {
      setIsApplyingTemplate(false);
    }
  };

  const handleOpenSwitchAttendant = (session: Session) => {
    navigate(`/attendants?sessionId=${encodeURIComponent(session.id)}`);
  };

  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyModalSessionId, setHistoryModalSessionId] = useState<string | null>(null);
  const [historyModalMode, setHistoryModalMode] = useState<'history' | 'prompt' | 'manual' | 'store'>('history');
  const prevSessionStatusesRef = useRef<Record<string, string>>({});

  const sessions = useMemo(() => {
    return (storeSessions ?? []).map((s) => {
      const candidates = allAgents.filter((a: any) => a.sessionId === s.id || a.sessionIds?.includes(s.id));
      const ambiguousAttendant = candidates.length > 1;
      const fromAgentList = candidates.length === 1 ? candidates[0] : null;
      const rawAgent = (s as any).linkedAgent || s.raw?.linkedAgent || null;
      const linkedAgent = ambiguousAttendant ? null : (rawAgent || fromAgentList || null);
      return {
        id: s.id,
        name: s.name,
        phone: s.phone ?? undefined,
        whatsappName: s.pushName ?? undefined,
        connected: s.status === "connected",
        status: s.status === "error" || s.status === "unknown" ? "disconnected" as const : s.status as Session["status"],
        linkedAgent,
        ambiguousAttendant,
      };
    });
  }, [storeSessions, allAgents]);

  const safeSessions = useMemo(() => (Array.isArray(sessions) ? sessions : []), [sessions]);
  const isAtNumberLimit = numberLimit !== null && safeSessions.length >= numberLimit;
  useEffect(() => {
    let active = true;
    void apiService.getCompanyEntitlements().then((result) => { if (active) setNumberLimit(result.numberLimit); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const sessionsRef = useRef<Session[]>(safeSessions);
  const creatingSessionsRef = useRef<Set<string>>(new Set());

  const activeSession = useMemo(() => {
    return safeSessions.find((s) => s.status === "connected" || s.connected);
  }, [safeSessions]);

  const handleOpenHistoryModal = useCallback((sessionId?: string, mode: 'history' | 'prompt' | 'manual' | 'store' = 'history') => {
    const targetId = sessionId || activeSession?.id || safeSessions[0]?.id || null;
    setHistoryModalSessionId(targetId);
    setHistoryModalMode(mode);
    setIsHistoryModalOpen(true);
  }, [activeSession, safeSessions]);

  // Auto-close modal when connection connects
  useEffect(() => {
    safeSessions.forEach((s) => {
      const prev = prevSessionStatusesRef.current[s.id];
      if (prev && (prev === "connecting" || prev === "qr") && s.status === "connected") {
        setIsActivationDialogOpen(false);
        setShowQRModal(false);
        setActiveModalSessionId(null);
      }
      prevSessionStatusesRef.current[s.id] = s.status;
    });
  }, [safeSessions]);
 
  const [isLogsDialogOpen, setIsLogsDialogOpen] = useState(false);
  const [logsSessionId, setLogsSessionId] = useState<string | null>(null);
  const [sessionLogs, setSessionLogs] = useState<Array<{
    event: string;
    level: string;
    message: string;
    timestamp: string;
  }>>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const logsEndRef = useRef<HTMLDivElement | null>(null);
 
  const fetchLogs = useCallback(async (sessionId: string) => {
    try {
      const details = await apiService.getSessionStatusDetails(sessionId);
      if (details && Array.isArray(details.logs)) {
        setSessionLogs(details.logs);
      } else {
        setSessionLogs([]);
      }
    } catch (error) {
      console.error("Failed to fetch session logs:", error);
    }
  }, []);
 
  useEffect(() => {
    if (!isLogsDialogOpen || !logsSessionId) return;
 
    setIsLoadingLogs(true);
    void fetchLogs(logsSessionId).finally(() => setIsLoadingLogs(false));
 
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLogs(logsSessionId);
      }
    }, 3000);
 
    return () => window.clearInterval(intervalId);
  }, [isLogsDialogOpen, logsSessionId, fetchLogs]);
 
  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [sessionLogs]);
 
  const handleOpenLogs = (sessionId: string) => {
    setLogsSessionId(normalizeSessionName(sessionId));
    setIsLogsDialogOpen(true);
  };

  useEffect(() => {
    sessionsRef.current = safeSessions;
  }, [safeSessions]);

  // Keep the onboarding visible while history is imported after QR pairing.
  useEffect(() => {
    if (!activeModalSessionId || !isActivationDialogOpen) return;
    const session = safeSessions.find((s) => s.id === activeModalSessionId);
    if (session && session.status === "connected") {
      setShowQRModal(false);
    }
  }, [activeModalSessionId, isActivationDialogOpen, safeSessions]);

  useEffect(() => {
    if (!activeModalSessionId || !isActivationDialogOpen || safeSessions.find((s) => s.id === activeModalSessionId)?.status !== 'connected') return;
    let active = true;
    const load = () => requestApiEndpoint<{ total: number; imported: number; pending: number; failed: number }>(`/api/ai/history/${encodeURIComponent(activeModalSessionId)}/status`)
      .then((status) => { if (active) setOnboardingStatus(status); }).catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 8000);
    return () => { active = false; window.clearInterval(timer); };
  }, [activeModalSessionId, isActivationDialogOpen, safeSessions]);

  const chooseOnboardingMode = (mode: 'manual' | 'prompt' | 'history' | 'store') => {
    setOnboardingMode(mode);
    setIsActivationDialogOpen(false);
    const targetId = activeModalSessionId || activeSession?.id || safeSessions[0]?.id || null;
    setActiveModalSessionId(null);
    setShowQRModal(false);
    handleOpenHistoryModal(targetId || undefined, mode);
  };

  const loadSessions = useCallback(async (options?: { silent?: boolean }) => {
    if (sessionLoadInFlightRef.current) return;
    sessionLoadInFlightRef.current = true;
    setSessionsError(null);
    const isSilent = Boolean(options?.silent);
    if (!isSilent) setIsSessionsLoading(true);
    try {
      const sessionsData = await apiService.listSessions();
      const normalized = (sessionsData ?? []).map(backendNormalizeSession);
      useAppStore.getState().setSessions(normalized);

      // Sync QR codes for any QR-ready sessions into the store's lastQr map
      normalized.forEach((session) => {
        if (session.status === "qr") {
          const qr = extractQrPayload(session.raw);
          if (qr) {
            useAppStore.getState().setLastQr(session.id, qr);
          }
        }
      });
    } catch (error) {
      setSessionsError(error instanceof Error ? error.message : 'Não foi possível carregar as conexões.');
      reportFrontendIssue({
        type: "unexpected_error",
        service: "connections.loadSessions",
        message: error instanceof Error ? error.message : "Falha ao carregar sessões",
      });
    } finally {
      sessionLoadInFlightRef.current = false;
      if (!isSilent) setIsSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    const loadInitialData = async () => {
      try {
        const sessionsResult = await Promise.allSettled([
          loadSessions(),
        ]);

        if (sessionsResult[0].status === "rejected") {
          reportFrontendIssue({
            type: "unexpected_error",
            service: "connections.loadInitialData",
            message: sessionsResult[0].reason instanceof Error ? sessionsResult[0].reason.message : "Falha no carregamento inicial de sessões",
          });
        }
      } catch (error) {
        reportFrontendIssue({
          type: "unexpected_error",
          service: "connections.loadInitialData",
          message: error instanceof Error ? error.message : "Falha ao carregar dados iniciais",
        });
      }
    };

    void loadInitialData();
  }, [loadSessions]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadSessions({ silent: true });
    }, 5_000);

    return () => window.clearInterval(intervalId);
  }, [loadSessions]);

  const handleCreateSession = async () => {
    if (isAtNumberLimit) {
      notify.error("O limite de números WhatsApp do pacote foi atingido.");
      return;
    }
    const rawSessionName = newSessionName.trim();
    if (!rawSessionName || isCreating) return;

    const sessionName = normalizeSessionName(rawSessionName);

    const existingSession = sessionsRef.current.find(
      (s) => normalizeSessionName(s.id) === sessionName
    );
    if (existingSession) {
      if (existingSession.status === "connected") {
        setSessionNameError("Sessão já existe e está conectada.");
        return;
      }
      if (existingSession.status === "connecting" || existingSession.status === "qr") {
        setSessionNameError("Sessão já está em processo de conexão.");
        return;
      }
    }

    if (creatingSessionsRef.current.has(sessionName)) {
      return;
    }
    creatingSessionsRef.current.add(sessionName);

    setSessionNameError(null);
    setOnboardingStatus(null);
    setIsActivationDialogOpen(true);
    setIsConnecting(true);
    setIsCreating(true);
    setCreateStatus("loading");
    setActiveModalSessionId(sessionName);
    setShowQRModal(true);

    useAppStore.getState().upsertSession(
      backendNormalizeSession({ id: sessionName, status: "connecting", name: rawSessionName.trim() })
    );

    try {
      const response = await apiService.startSession(rawSessionName.trim());
      const qr = extractQrPayload(response as SessionEventPayload);

      if (qr) {
        useAppStore.getState().setLastQr(sessionName, qr);
        useAppStore.getState().upsertSession(
          backendNormalizeSession({ id: sessionName, status: "qr", name: rawSessionName.trim() })
        );
        setShowQRModal(true);
        notify.success("QR gerado com sucesso.");
      } else {
        notify.success("Sessão criada. Aguardando atualização do WhatsApp.");
      }

      setCreateStatus("success");
      await loadSessions({ silent: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao ativar sessão";
      setCreateStatus("error");
      setSessionNameError(message);
      notify.error(message);
      setIsConnecting(false);
      reportFrontendIssue({
        type: "unexpected_error",
        service: "connections.handleCreateSession",
        message,
      });
    } finally {
      creatingSessionsRef.current.delete(sessionName);
      setIsCreating(false);
    }
  };

  const handleConnectSession = async (sessionId: string) => {
    const normalizedId = normalizeSessionName(sessionId);
    if (restartingSessionId === normalizedId) return;

    setRestartingSessionId(normalizedId);
    setIsConnecting(true);
    setActiveModalSessionId(normalizedId);
    setIsActivationDialogOpen(true); // Abrir a modal de status/QR code automaticamente
    setShowQRModal(true);

    try {
      const response = await apiService.reconnectSession(sessionId);
      const qr = extractQrPayload(response as SessionEventPayload);
      if (qr) {
        useAppStore.getState().setLastQr(sessionId, qr);
        setShowQRModal(true);
      }
      useAppStore.getState().upsertSession(
        backendNormalizeSession({ id: sessionId, status: qr ? "qr" : "connecting" })
      );
      notify.success(qr ? "QR renovado com sucesso." : "Reconexão iniciada.");
      await loadSessions({ silent: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao reconectar sessão";
      notify.error(message);
      reportFrontendIssue({
        type: "unexpected_error",
        service: "connections.handleConnectSession",
        message,
      });
    } finally {
      setRestartingSessionId(null);
      setIsConnecting(false);
    }
  };

  const handleRestoreSession = async (sessionId: string) => {
    const normalizedId = normalizeSessionName(sessionId);
    if (restartingSessionId === normalizedId) return;

    setRestartingSessionId(normalizedId);
    setIsConnecting(true);

    try {
      // createSession points to /session/start, bypassing the forceNew: true destruction of /reconnect
      setActiveModalSessionId(normalizedId);
      setIsActivationDialogOpen(true);
      setShowQRModal(true);
      const response = await apiService.createSession(sessionId);
      const qr = extractQrPayload(response as SessionEventPayload);
      if (qr) {
        useAppStore.getState().setLastQr(sessionId, qr);
      }
      useAppStore.getState().upsertSession(
        backendNormalizeSession({ id: sessionId, status: qr ? "qr" : "connecting" })
      );
      notify.success(qr ? "Necessário novo QR Code." : "Reconexão solicitada.");
      await loadSessions({ silent: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao reconectar sessão";
      notify.error(message);
    } finally {
      setRestartingSessionId(null);
      setIsConnecting(false);
    }
  };

  const handleGenerateQr = async (session: Session) => {
    const normalizedId = normalizeSessionName(session.id);
    if (restartingSessionId === normalizedId || deletingSessionId === normalizedId) return;
    await handleConnectSession(session.id);
  };

  const handleRenameSession = async () => {
    if (!editingSession) return;
    const sessionName = editedSessionName.trim();
    if (!sessionName || sessionName.length > 100) {
      notify.error('Informe um nome com até 100 caracteres.');
      return;
    }
    try {
      await requestApiEndpoint(`/api/sessions/${encodeURIComponent(editingSession.id)}/name`, 'PATCH', { sessionName });
      useAppStore.getState().upsertSession(backendNormalizeSession({ ...editingSession, name: sessionName }));
      setEditingSession(null);
      await loadSessions({ silent: true });
      notify.success('Nome da sessão atualizado.');
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'Falha ao renomear sessão.');
    }
  };

  const handleLogoutSession = async (sessionId: string) => {
    try {
      await apiService.logoutSession(sessionId);
      notify.success("Sessão desconectada.");
      useAppStore.getState().upsertSession(
        backendNormalizeSession({ id: sessionId, status: "disconnected" })
      );
      await loadSessions({ silent: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao desconectar sessão";
      notify.error(message);
      reportFrontendIssue({
        type: "unexpected_error",
        service: "connections.handleLogoutSession",
        message,
      });
    }
  };

  const isReviewSessionConnected = (sessionId: string) =>
    safeSessions.some((session) => session.id === sessionId && session.status === "connected");

  const loadSessionAutomations = async (sessionId: string) => {
    if (!isReviewSessionConnected(sessionId)) {
      setReviewError("Conecte este número antes de revisar ou reativar envios.");
      return;
    }
    setReviewLoading(true);
    setReviewError(null);
    try {
      const response = await requestApiEndpoint<{ items: SessionAutomationItem[] }>(
        `/api/outbound-queue/session/${encodeURIComponent(sessionId)}/automations`,
        "GET",
      );
      const nextItems = Array.isArray(response?.items) ? response.items : [];
      setReviewItems(nextItems);
      const visibleContactKeys = new Set(groupSessionAutomations(nextItems).map((contact) => contact.key));
      setSelectedReviewContactKeys((current) => current.filter((key) => visibleContactKeys.has(key)));
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Falha ao carregar as pendências deste número.");
    } finally {
      setReviewLoading(false);
    }
  };

  const openAutomationReview = async (sessionId: string) => {
    if (!isReviewSessionConnected(sessionId)) {
      notify.error("Conecte este número antes de revisar ou reativar envios.");
      return;
    }
    setReviewSessionId(sessionId);
    setReviewItems([]);
    setSelectedReviewContactKeys([]);
    setReviewError(null);
    await loadSessionAutomations(sessionId);
  };

  const handleSessionAutomationAction = async (contact: SessionAutomationContact, action: "resume" | "cancel") => {
    const sessionId = reviewSessionId;
    if (!sessionId || !isReviewSessionConnected(sessionId)) {
      setReviewError("A sessão foi desconectada. Reconecte o número para continuar.");
      return;
    }
    setContactActionKey(contact.key);
    setReviewError(null);
    try {
      await requestApiEndpoint<{ success: true }>(
        `/api/outbound-queue/session/${encodeURIComponent(sessionId)}/automations/action`,
        "POST",
        { action, contactId: contact.items[0]?.contactId || contact.items[0]?.id || contact.key },
      );
      await loadSessionAutomations(sessionId);
      notify.success(action === "resume" ? "Pendências do contato retomadas." : "Pendências do contato canceladas.");
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Falha ao atualizar as pendências do contato.");
    } finally {
      setContactActionKey(null);
    }
  };

  const handleResumeSessionAutomations = async (sessionId: string) => {
    if (!isReviewSessionConnected(sessionId)) {
      setReviewError("A sessão foi desconectada. Reconecte o número para retomar os envios.");
      return;
    }
    setReactivatingSessionId(normalizeSessionName(sessionId));
    setReviewError(null);
    try {
      const response = await requestApiEndpoint<{ resumed: { queueItems: number; campaigns: number; followups?: number } }>(
        `/api/outbound-queue/session/${encodeURIComponent(sessionId)}/resume`,
        "POST",
      );
      const { queueItems = 0, campaigns = 0, followups = 0 } = response?.resumed || {};
      notify.success(queueItems || campaigns || followups
        ? `Reativados: ${queueItems} tarefas, ${campaigns} campanhas e ${followups} follow-ups.`
        : "Não há tarefas, campanhas ou follow-ups pausados para este número.");
      setReviewSessionId(null);
      setReviewItems([]);
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Falha ao reativar os envios pausados.");
    } finally {
      setReactivatingSessionId(null);
    }
  };

  const openDeleteConfirm = (sessionId: string) => {
    setDeleteConfirmSessionId(normalizeSessionName(sessionId));
    setDeleteConfirmOpen(true);
  };

  const executeDelete = async (purgeData: boolean) => {
    const sessionId = deleteConfirmSessionId;
    if (!sessionId) return;

    setDeleteConfirmOpen(false);
    setDeletingSessionId(sessionId);
    try {
      if (purgeData) {
        await apiService.purgeSession(sessionId);
        notify.success("Sessão e dados relacionados removidos.");
      } else {
        await apiService.deleteSession(sessionId);
        notify.success("Sessão removida. Contatos e conversas preservados.");
      }
      useAppStore.getState().removeSession(sessionId);
      if (activeModalSessionId === sessionId) {
        setActiveModalSessionId(null);
        setShowQRModal(false);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao deletar sessão";
      notify.error(message);
      reportFrontendIssue({
        type: "unexpected_error",
        service: "connections.handleDelete",
        message,
      });
    } finally {
      setDeletingSessionId(null);
      setDeleteConfirmSessionId(null);
    }
  };

  const currentQr = activeModalSessionId ? storeLastQr[activeModalSessionId] : null;
  const currentQrImage = resolveQrImage(currentQr ?? undefined);
  const currentQrSession = safeSessions.find((session) => session.id === activeModalSessionId);
  const isQrModalVisible = showQRModal && (currentQrSession?.status === "qr" || currentQrSession?.status === "connecting" || currentQrSession?.status === "connected");
  const showQrImage = isQrModalVisible && currentQrSession?.status === "qr" && Boolean(currentQrImage);

  const qrModalDescription = useMemo(() => {
    if (currentQrSession?.status === "connected") return "Conectado";
    if (currentQrSession?.status === "qr" && currentQrImage) return "Escaneie o QR com o WhatsApp";
    return "Aguardando geração do QR";
  }, [currentQrImage, currentQrSession?.status]);

  const lovableConnectionsViewModel = createConnectionsLovableViewModel(safeSessions);

  return (
    <div className="flex flex-col min-h-full">
      <Header
        title="Conexões WhatsApp"
        subtitle="Gerencie suas sessões oficiais de WhatsApp em tempo real"
        actions={
          <>
            <Button size="sm" className="rounded-xl shadow-glow" onClick={() => setIsActivationDialogOpen(true)} disabled={isAtNumberLimit} title={isAtNumberLimit ? "Limite do pacote atingido" : "Nova conexão WhatsApp"}>
              <Plus weight="bold" className="h-4 w-4" />
              Nova Conexão
            </Button>
          </>
        }
      />

      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
        {sessionsError && <div role="alert" className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <p>{sessionsError}</p><Button variant="outline" size="sm" onClick={() => void loadSessions()}>Tentar novamente</Button>
        </div>}
        <SafeRender scope="connections-view">
          <ConnectionsView
            connectedCount={lovableConnectionsViewModel.connected}
            connectingCount={lovableConnectionsViewModel.connecting}
            disconnectedCount={lovableConnectionsViewModel.disconnected}
            activeSessionName={activeSession ? activeSession.name : "Nenhuma ativa"}
            onRefresh={() => void loadSessions()}
            onOpenDiagnostics={() => navigate("/settings?tab=diagnostics")}
            activationDialog={null}
            isLoading={isSessionsLoading}
            hasSessions={safeSessions.length > 0}
            loadingState={<StatGridSkeleton count={3} />}
            emptyState={
              <Card className="glass-card rounded-2xl border-border/70 bg-card/85">
                <CardContent className="p-0">
                  <EmptyState
                    icon={<WhatsappLogo className="h-6 w-6 text-muted-foreground" weight="duotone" />}
                    title="Nenhuma sessão criada"
                    description="Crie a primeira sessão oficial do WhatsApp para habilitar QR, reconnect e realtime dentro do runtime consolidado."
                    action={
                      <Button className="rounded-xl shadow-glow" onClick={() => setIsActivationDialogOpen(true)} disabled={isAtNumberLimit}>
                        Criar primeira sessão
                      </Button>
                    }
                  />
                </CardContent>
              </Card>
            }
            sessionCards={
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {safeSessions.map((session) => {
                  const meta = statusMeta(session.status);
                  const normalizedId = normalizeSessionName(session.id);
                  const isRestarting = restartingSessionId === normalizedId;
                  const isDeleting = deletingSessionId === normalizedId;
                  const preventQrRegeneration = session.status === "connected" || session.status === "connecting" || session.status === "qr" || isRestarting;
                  const isConnected = session.status === "connected";

                  return (
                    <Card 
                      key={session.id} 
                      className={cn(
                        "glass-card overflow-hidden rounded-2xl border-border/70 bg-card/85 transition-all duration-300 cursor-pointer select-none",
                        "hover:border-primary/50 hover:shadow-[0_0_20px_rgba(37,211,102,0.15)] hover:scale-[1.01]"
                      )}
                      onDoubleClick={() => handleOpenHistoryModal(session.id, 'history')}
                      title="Dê 2 cliques para abrir a Central de IA & Histórico de Mensagens"
                    >
                      <div className={meta.lineClass} />
                      <CardContent className="space-y-3 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-whatsapp/10">
                              <WhatsappLogo weight="fill" className="h-4 w-4 text-whatsapp" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <h3 className="truncate font-display text-sm font-semibold flex items-center gap-1.5" title={`Nome da Conexão: ${session.name}`}>
                                  {session.name}
                                </h3>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingSession(session);
                                    setEditedSessionName(session.name);
                                  }}
                                  className="text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded"
                                  title="Editar nome da conexão"
                                >
                                  <PencilSimple className="h-3 w-3" />
                                </button>
                                <span className="text-[10px] text-muted-foreground/70 font-mono">({session.id})</span>
                              </div>
                              {session.whatsappName && (
                                <p className="flex items-center gap-1 text-[11px] font-medium text-whatsapp truncate" title={`Perfil no WhatsApp: ${session.whatsappName}`}>
                                  <Sparkle weight="fill" className="h-2.5 w-2.5 shrink-0" />
                                  <span>Zap: {session.whatsappName}</span>
                                </p>
                              )}
                              <p className="flex items-center gap-1 text-xs text-muted-foreground truncate" title={`Número: ${session.phone || "Sem número"}`}>
                                <Phone weight="fill" className="h-3 w-3 shrink-0" />
                                {session.phone || "Sem número vinculado"}
                              </p>
                            </div>
                          </div>
                          <OperationalStatusBadge label={meta.label} tone={meta.tone} pulse={session.status === "connecting"} />
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/40 bg-background/30 p-2.5 text-[11px]">
                          <div className="space-y-0.5">
                            <p className="text-[9px] text-muted-foreground/80 font-medium uppercase tracking-wider">Sincronia</p>
                            <p className="font-semibold text-foreground truncate">
                              {session.status === "connected" ? "Ativa" : "Pendente"}
                            </p>
                          </div>
                          <div className="space-y-0.5 border-l border-border/40 pl-2">
                            <p className="text-[9px] text-muted-foreground/80 font-medium uppercase tracking-wider">Runtime</p>
                            <p className="font-semibold text-foreground truncate">Oficial V4</p>
                          </div>
                          <div className="space-y-0.5 border-l border-border/40 pl-2">
                            <p className="text-[9px] text-muted-foreground/80 font-medium uppercase tracking-wider">Websocket</p>
                            <p className="font-semibold text-foreground truncate">
                              {session.status === "connected" ? "Conectado" : "Offline"}
                            </p>
                          </div>
                        </div>

                        {/* Linked Attendant Section (1 Número WhatsApp = 1 Atendente Principal) */}
                        <div className="p-2.5 rounded-xl border border-border/50 bg-background/40 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider flex items-center gap-1.5">
                              <Headset className="h-3.5 w-3.5 text-emerald-400" />
                              Atendente Vinculado
                            </span>
                            {session.linkedAgent ? (
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[9px] px-1.5 py-0 font-bold",
                                  session.linkedAgent.active !== false
                                    ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
                                    : "text-amber-400 border-amber-500/30 bg-amber-500/10"
                                )}
                              >
                                {session.linkedAgent.active !== false ? "● Ativo" : "○ Pausado"}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[9px] text-muted-foreground border-border/60">
                                {session.ambiguousAttendant ? "Revisar vínculo" : "Nenhum"}
                              </Badge>
                            )}
                          </div>

                          {session.linkedAgent ? (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <AgentAvatarPortrait
                                  avatarConfig={session.linkedAgent.avatarConfig}
                                  name={session.linkedAgent.name}
                                  state={session.linkedAgent.active ? "WORKING" : "IDLE"}
                                  className="h-8 w-8 rounded-full border border-emerald-500/40 bg-background"
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-foreground truncate">{session.linkedAgent.name}</p>
                                  <p className="text-[10px] text-emerald-400 truncate font-medium">{session.linkedAgent.role || "Função não definida"}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenSwitchAttendant(session);
                                  }}
                                  className="h-7 text-[10px] px-2 rounded-lg border-border/60 hover:text-emerald-400"
                                  title="Trocar atendente vinculado a este número"
                                >
                                  Trocar
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigate(`/attendants?agent=${encodeURIComponent(session.linkedAgent?.key || '')}`);
                                  }}
                                  className="h-7 text-[10px] px-2 rounded-lg border-border/60 hover:text-emerald-400"
                                  title="Configurar atendente"
                                >
                                  Configurar
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <span className="text-xs text-muted-foreground italic">Sem atendente para este WhatsApp</span>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenSwitchAttendant(session);
                                }}
                                className="h-7 text-[11px] px-2.5 rounded-lg border-emerald-500/30 text-emerald-400 bg-emerald-500/5 hover:bg-emerald-500/10 font-medium"
                              >
                                + Vincular Atendente
                              </Button>
                            </div>
                          )}
                        </div>

                        {isAdmin && (
                          <div
                            className="p-2.5 rounded-xl border border-border/50 bg-background/40 space-y-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground shrink-0">
                                Dono
                              </span>
                              <select
                                aria-label={`Dono do WhatsApp ${session.name || session.id}`}
                                value={overviewBySessionId[session.id]?.ownerUserId ?? ""}
                                disabled={updatingOwnerSessionId === session.id}
                                onChange={(e) => void handleChangeConnectionOwner(session.id, e.target.value)}
                                className="h-7 flex-1 min-w-0 rounded-lg border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                              >
                                <option value="">Sem dono definido</option>
                                {adminUsers.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.username} ({u.role})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={allAgents.length === 0}
                              onClick={() => handleOpenTemplateModal(session.id)}
                              className="w-full h-7 rounded-lg text-[11px] gap-1.5 border-emerald-500/30 text-emerald-300 bg-emerald-500/5 hover:bg-emerald-500/15"
                            >
                              <ArrowsLeftRight className="h-3.5 w-3.5" />
                              <span>Usar atendente como molde</span>
                            </Button>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <Button 
                            variant="default" 
                            size="sm" 
                            className="h-8 rounded-xl px-2.5 gap-1.5 text-[11px] shadow-glow font-medium bg-primary hover:bg-primary/90 text-primary-foreground" 
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              handleOpenHistoryModal(session.id, 'history'); 
                            }} 
                            title="Abrir Central de IA, Criação de Agente & Leitura de Mensagens"
                          >
                            <Sparkle className="h-3.5 w-3.5" weight="fill" />
                            <span>IA & Agente</span>
                          </Button>
                          <Button variant="outline" size="sm" className="h-8 rounded-xl px-2 gap-1 text-[11px]" onClick={(e) => { e.stopPropagation(); setEditingSession(session); setEditedSessionName(session.name); }} title="Editar nome da sessão">
                            <PencilSimple className="h-3.5 w-3.5" /> Editar
                          </Button>
                          <Button variant="outline" size="sm" className="h-8 rounded-xl px-2 gap-1 text-[11px]" onClick={(e) => { e.stopPropagation(); navigate(`/dashboard?sessionId=${encodeURIComponent(session.id)}`); }} title="Ver métricas da sessão">
                            <ChartBar className="h-3.5 w-3.5" /> Métricas
                          </Button>
                          <Button 
                            variant="outline" 
                            size="sm" 
                            className="flex-1 h-8 text-[11px] rounded-xl px-2 gap-1"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleGenerateQr(session);
                            }}
                            disabled={preventQrRegeneration || isDeleting}
                            title="Gerar / renovar QR Code"
                          >
                            {isRestarting ? <Spinner className="h-3 w-3 animate-spin" /> : <QrCode className="h-3.5 w-3.5" />}
                            <span>QR</span>
                          </Button>
                          
                          {session.status === "connected" ? (
                            <>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-xl px-2.5 gap-1.5 text-[11px] border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10"
                              onClick={(e) => {
                                e.stopPropagation();
                                const el = document.getElementById("webbridge-card-section");
                                if (el) {
                                  el.scrollIntoView({ behavior: 'smooth' });
                                }
                              }}
                              title="Visualizar e gerenciar a Conexão 2 WebBridge (Commerce Engine)"
                            >
                              <WhatsappLogo className="h-3.5 w-3.5 text-emerald-400" />
                              <span>Web Bridge</span>
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-xl px-2.5 gap-1.5 text-[11px] border-amber-500/30 text-amber-300 hover:bg-amber-500/10"
                              onClick={(e) => {
                                e.stopPropagation();
                                void openAutomationReview(session.id);
                              }}
                              disabled={reviewLoading && reviewSessionId === session.id}
                              title="Revisar tarefas, campanhas e follow-ups pausados antes de reativar"
                            >
                              {reviewLoading && reviewSessionId === session.id ? <Spinner className="h-3 w-3 animate-spin" /> : <ArrowClockwise className="h-3.5 w-3.5" />}
                              <span>Reativar envios</span>
                            </Button>
                            <Button 
                              variant="outline" 
                              size="sm" 
                              className="flex-1 h-8 text-[11px] rounded-xl px-2 gap-1 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleLogoutSession(session.id);
                              }}
                              disabled={isRestarting || isDeleting}
                              title="Desconectar sessão do WhatsApp"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Desconectar</span>
                            </Button>
                            </>
                          ) : session.status === "disconnected" ? (
                            <Button 
                              variant="default"
                              size="sm" 
                              className="flex-1 h-8 text-[11px] rounded-xl px-2 gap-1 shadow-glow"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRestoreSession(session.id);
                              }}
                              disabled={isRestarting || isDeleting}
                              title="Tentar recuperar sessão ativa sem resetar credenciais"
                            >
                              {isRestarting ? <Spinner className="h-3 w-3 animate-spin" /> : <ArrowClockwise className="h-3.5 w-3.5" />}
                              <span>Reconectar</span>
                            </Button>
                          ) : (
                            <Button 
                              variant="outline" 
                              size="sm" 
                              className="flex-1 h-8 text-[11px] rounded-xl px-2 gap-1"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleConnectSession(session.id);
                              }}
                              disabled={isRestarting || isDeleting}
                              title="Reiniciar conexão"
                            >
                              {isRestarting ? <Spinner className="h-3 w-3 animate-spin" /> : <ArrowClockwise className="h-3.5 w-3.5" />}
                              <span>Reiniciar</span>
                            </Button>
                          )}

                          <Button 
                            variant="outline" 
                            size="sm" 
                            className="h-8 w-8 p-0 shrink-0 text-[11px] rounded-xl border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDeleteConfirm(session.id);
                            }}
                            disabled={isDeleting}
                            title="Excluir sessão"
                          >
                            {isDeleting ? <Spinner className="h-3.5 w-3.5 animate-spin" /> : <Trash className="h-3.5 w-3.5" />}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}

                {/* 2ª Conexão: WebBridge Companion para Catálogo e Comércio Oficial */}
                <WebBridgeCard sessionId="main" />
              </div>
            }
          />
        </SafeRender>
      </motion.div>

      <Dialog open={Boolean(editingSession)} onOpenChange={(open) => { if (!open) setEditingSession(null); }}>
        <DialogContent className="sm:max-w-md border-border/80 bg-card/95">
          <DialogHeader><DialogTitle>Editar sessão</DialogTitle><DialogDescription>O nome exibido pode mudar. O histórico e o identificador da conexão permanecem vinculados.</DialogDescription></DialogHeader>
          <Label htmlFor="edited-session-name">Nome exibido</Label>
          <Input id="edited-session-name" value={editedSessionName} maxLength={100} onChange={(event) => setEditedSessionName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void handleRenameSession(); }} />
          <Button disabled={!editedSessionName.trim()} onClick={() => void handleRenameSession()}>Salvar nome</Button>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(reviewSessionId)} onOpenChange={(open) => {
        if (!open && !contactActionKey && !reactivatingSessionId) {
          setReviewSessionId(null);
          setReviewItems([]);
          setReviewError(null);
          setSelectedReviewContactKeys([]);
        }
      }}>
        <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto border-border/80 bg-card/95">
          <DialogHeader>
            <DialogTitle>Revisar envios pausados</DialogTitle>
            <DialogDescription>
              Cada escolha vale somente para as pendências do contato. Nada será enviado enquanto permanecer pausado.
            </DialogDescription>
          </DialogHeader>

          {reviewSessionId && !isReviewSessionConnected(reviewSessionId) && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              Este número está desconectado. Reconecte para retomar ou cancelar pendências.
            </div>
          )}
          {reviewError && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{reviewError}</div>}

          {reviewLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Spinner className="h-4 w-4 animate-spin" /> Carregando pendências…</div>
          ) : reviewItems.length === 0 ? (
            <div className="rounded-lg border border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
              {reviewError ? "Não foi possível carregar as pendências." : "Não há tarefas, campanhas ou follow-ups aguardando revisão."}
            </div>
          ) : (
            <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
              {groupSessionAutomations(reviewItems).map((contact) => {
                const queueAttempts = contact.items.reduce((total, item) => total + Number(item.attempts || 0), 0);
                const followupsSent = contact.items.reduce((maximum, item) => Math.max(maximum, Number(item.followupsSent || 0)), 0);
                const sources = Array.from(new Set(contact.items.flatMap((item) => item.sources || []).filter(Boolean)));
                const campaignStates = Array.from(new Set(contact.items.flatMap((item) => item.campaignStates || []).filter(Boolean)));
                const hasFollowup = sources.includes("Follow-up IA");
                const hasTask = sources.some((source) => source !== "Campanha" && source !== "Follow-up IA");
                const busy = contactActionKey === contact.key;
                const selected = selectedReviewContactKeys.includes(contact.key);
                return (
                  <div key={contact.key} className="grid gap-3 rounded-xl border border-border/70 bg-background/40 p-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                    <div className="flex min-w-0 items-start gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${contact.name || contact.phone || "contato"} para nova campanha`}
                        checked={selected}
                        onChange={(event) => setSelectedReviewContactKeys((current) => event.target.checked ? [...current, contact.key] : current.filter((key) => key !== contact.key))}
                        className="mt-1 h-4 w-4 accent-primary"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-foreground">{contact.name || "Contato"}</div>
                        <div className="truncate text-xs text-muted-foreground">{contact.phone || "Telefone indisponível"}</div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {campaignStates.map((state) => <Badge key={state} variant="secondary" className="text-[10px]">Campanha: {state}</Badge>)}
                          <span className="self-center text-[10px] text-muted-foreground">Follow-ups enviados: {hasFollowup ? followupsSent : "—"}</span>
                          <span className="self-center text-[10px] text-muted-foreground">Tentativas da tarefa: {hasTask ? queueAttempts : "—"}</span>
                          <span className="self-center text-[10px] text-muted-foreground">Origem: {sources.join(", ") || "—"}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" className="h-8" disabled={!reviewSessionId || !isReviewSessionConnected(reviewSessionId) || Boolean(contactActionKey) || Boolean(reactivatingSessionId)} onClick={() => void handleSessionAutomationAction(contact, "cancel")}>
                        {busy ? <Spinner className="mr-1 h-3 w-3 animate-spin" /> : null}Cancelar
                      </Button>
                      <Button size="sm" className="h-8" disabled={!reviewSessionId || !isReviewSessionConnected(reviewSessionId) || Boolean(contactActionKey) || Boolean(reactivatingSessionId)} onClick={() => void handleSessionAutomationAction(contact, "resume")}>
                        {busy ? <Spinner className="mr-1 h-3 w-3 animate-spin" /> : <ArrowClockwise className="mr-1 h-3.5 w-3.5" />}Retomar
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-col-reverse justify-between gap-2 border-t border-border/60 pt-3 sm:flex-row sm:items-center">
            <Button
              variant="outline"
              disabled={!reviewSessionId || !isReviewSessionConnected(reviewSessionId) || Boolean(contactActionKey) || Boolean(reactivatingSessionId) || selectedReviewContactKeys.length === 0}
              onClick={() => {
                const selectedContacts = groupSessionAutomations(reviewItems)
                  .filter((contact) => selectedReviewContactKeys.includes(contact.key))
                  .map((contact) => ({ id: contact.items.find((item) => item.conversationId)?.conversationId || contact.phone, name: contact.name, phone: contact.phone }));
                navigate("/campaigns", { state: { reactivationContacts: selectedContacts, reactivationSessionId: reviewSessionId } });
                setReviewSessionId(null);
              }}
            >
              Iniciar nova campanha ({selectedReviewContactKeys.length})
            </Button>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" disabled={reviewLoading || Boolean(contactActionKey) || Boolean(reactivatingSessionId) || !reviewSessionId || !isReviewSessionConnected(reviewSessionId)} onClick={() => reviewSessionId && void loadSessionAutomations(reviewSessionId)}>Atualizar lista</Button>
              <Button
                variant="outline"
                className="border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
                disabled={!reviewSessionId || !isReviewSessionConnected(reviewSessionId) || Boolean(contactActionKey) || Boolean(reactivatingSessionId) || reviewItems.length === 0}
                onClick={() => reviewSessionId && void handleResumeSessionAutomations(reviewSessionId)}
              >
                {reactivatingSessionId ? <Spinner className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ArrowClockwise className="mr-1 h-3.5 w-3.5" />}
                Retomar todas
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ============ SWITCH ATTENDANT MODAL ============ */}


      {/* ============ NEW CONNECTION MODAL ============ */}
      <Dialog
        open={isActivationDialogOpen}
        onOpenChange={(open) => {
          setIsActivationDialogOpen(open);
          if (!open) {
            setShowQRModal(false);
            if (activeModalSessionId) {
              useAppStore.getState().clearLastQr(activeModalSessionId);
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-lg border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="font-display">Conectar WhatsApp oficial</DialogTitle>
            <DialogDescription>
              Crie uma nova sessão e escaneie o QR Code para conectar o número do WhatsApp.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {!activeModalSessionId ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="name">Nome da sessão</Label>
                  <Input
                    id="name"
                    placeholder="Ex: vendas_1"
                    value={newSessionName}
                    onChange={(e) => {
                      setNewSessionName(e.target.value);
                      if (sessionNameError) setSessionNameError(null);
                    }}
                  />
                  {sessionNameError && <p className="text-xs text-destructive">{sessionNameError}</p>}
                </div>

                <Button className="w-full gap-2 rounded-xl" onClick={() => void handleCreateSession()} disabled={!newSessionName.trim() || isCreating || isAtNumberLimit}>
                  {isCreating ? <Spinner weight="bold" className="h-4 w-4 animate-spin" /> : <QrCode weight="bold" className="h-4 w-4" />}
                  {createStatus === "success" ? "Sessão criada" : createStatus === "error" ? "Falha na criação" : isCreating ? "Criando sessão..." : "Gerar QR oficial"}
                </Button>
              </>
            ) : (
              isQrModalVisible && (
                <div className="space-y-4 rounded-2xl border border-border/70 bg-background/50 p-4 text-center">
                  {showQrImage ? (
                    <div className="qr-container mx-auto w-fit relative inline-flex items-center justify-center p-3 bg-white rounded-2xl shadow-xl border border-border">
                      <img
                        src={currentQrImage ?? undefined}
                        alt="QR Code da sessão WhatsApp"
                        className="mx-auto block h-[260px] w-[260px] rounded-xl object-contain"
                      />
                      {/* Logo ZAI centralizado no meio do QR Code (Black and White) */}
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="h-14 w-14 rounded-2xl bg-white shadow-xl border-2 border-black/85 p-1.5 flex items-center justify-center">
                          <BrandLogo
                            size={38}
                            variant="bw"
                            className="object-contain"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border bg-muted/30 p-4 text-xs text-muted-foreground flex flex-col items-center justify-center min-h-[260px] gap-3">
                      <Spinner className="h-8 w-8 animate-spin text-primary" />
                      <span>
                        {currentQrSession?.status === "connected"
                          ? "Sessão conectada com sucesso!"
                          : "Aguardando QR code da sessão..."}
                      </span>
                    </div>
                  )}
                  <div className="space-y-2">
                    <OperationalStatusBadge 
                      label={currentQrSession ? statusMeta(currentQrSession.status).label : "Aguardando"} 
                      tone={currentQrSession ? statusMeta(currentQrSession.status).tone : "warning"} 
                      pulse={currentQrSession?.status === "connecting"} 
                    />
                    <p className="text-sm text-muted-foreground">{qrModalDescription}</p>
                    <p className="text-xs text-muted-foreground/80">Sessão: {activeModalSessionId}</p>
                  </div>
                </div>
              )
            )}
            {activeModalSessionId && currentQrSession?.status === 'connected' && (
              <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                  <CheckCircle className="h-6 w-6" />
                </div>
                <p className="font-semibold text-emerald-400">WhatsApp Conectado com Sucesso!</p>
                <p className="text-xs text-muted-foreground">Sessão ativa e sincronizada em segundo plano.</p>
                <Button variant="default" className="w-full rounded-xl" onClick={() => { setIsActivationDialogOpen(false); setActiveModalSessionId(null); }}>
                  Concluir
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ============ DELETE CONFIRMATION MODAL ============ */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Trash className="h-5 w-5 text-destructive" />
              Excluir sessão{deleteConfirmSessionId ? `: ${deleteConfirmSessionId}` : ""}
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed">
              Escolha como deseja excluir esta sessão:
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">

            <div className="space-y-3">
              <button
                type="button"
                onClick={() => void executeDelete(false)}
                className="w-full rounded-xl border border-border bg-card/60 p-4 text-left transition-all hover:border-primary/40 hover:bg-card/80 group"
              >
                <p className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors">
                  Excluir apenas a sessão
                </p>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Remove a conexão WhatsApp. Contatos, conversas e memória IA são <strong className="text-foreground">preservados</strong>.
                </p>
              </button>

              <button
                type="button"
                onClick={() => void executeDelete(true)}
                className="w-full rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-left transition-all hover:border-destructive/60 hover:bg-destructive/10 group"
              >
                <p className="font-semibold text-sm text-destructive">
                  Excluir sessão e todos os dados
                </p>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Remove a conexão, <strong className="text-destructive/80">contatos</strong>, <strong className="text-destructive/80">conversas</strong>, <strong className="text-destructive/80">memória IA</strong> e <strong className="text-destructive/80">arquivos</strong> relacionados. Ação irreversível.
                </p>
              </button>
            </div>

            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => setDeleteConfirmOpen(false)}
            >
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
 
      {/* ============ CONNECTION LOGS MODAL ============ */}
      <Dialog open={isLogsDialogOpen} onOpenChange={setIsLogsDialogOpen}>
        <DialogContent className="max-w-2xl border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader className="flex flex-row items-center justify-between pb-2 border-b border-border/40">
            <div className="space-y-0.5">
              <DialogTitle className="font-display text-lg font-semibold flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
                </span>
                Logs de Conexão WhatsApp
              </DialogTitle>
              <DialogDescription className="text-xs">Monitoramento de eventos e mensagens em tempo real</DialogDescription>
            </div>
          </DialogHeader>
          <div className="space-y-4 pt-4">
            <div className="flex items-center gap-3">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="logs-session-select" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Sessão Selecionada</Label>
                <select
                  id="logs-session-select"
                  value={logsSessionId || ""}
                  onChange={(e) => setLogsSessionId(e.target.value || null)}
                  className="w-full h-9 rounded-xl border border-border/60 bg-background/50 px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {safeSessions.length === 0 && (
                    <option value="">Nenhuma sessão cadastrada</option>
                  )}
                  {safeSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id}) - {s.status === "connected" ? "Online" : "Offline"}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                variant="outline"
                size="icon"
                className="mt-6 h-9 w-9 rounded-xl shrink-0 border-border/60 hover:bg-muted/50"
                onClick={() => logsSessionId && void fetchLogs(logsSessionId)}
                title="Atualizar logs manualmente"
              >
                <ArrowClockwise className="h-4 w-4" />
              </Button>
            </div>
 
            <div className="flex flex-col gap-2.5 rounded-2xl border border-border/50 bg-background/60 p-3">
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Histórico de Eventos</p>
              <div className="h-[320px] overflow-y-auto rounded-xl border border-border/30 bg-background/30 p-3 space-y-3 font-mono text-xs scrollbar-thin">
                {isLoadingLogs && sessionLogs.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2.5 text-muted-foreground">
                    <Spinner className="h-6 w-6 animate-spin text-primary" />
                    <span>Carregando histórico...</span>
                  </div>
                ) : sessionLogs.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground text-center py-10">
                    <p className="font-semibold text-sm">Nenhum evento registrado</p>
                    <p className="text-xs text-muted-foreground/70 max-w-sm">Conecte a sessão ou envie/receba mensagens pelo WhatsApp para ver as entradas e saídas aqui.</p>
                  </div>
                ) : (
                  <>
                    {sessionLogs.map((log, index) => {
                      let levelTone: "online" | "warning" | "offline" = "online";
                      if (log.level === "warn" || log.level === "warning") levelTone = "warning";
                      if (log.level === "error" || log.level === "fatal") levelTone = "offline";
 
                      return (
                        <div key={index} className="flex flex-col gap-1 border-b border-border/20 pb-2.5 last:border-0 last:pb-0 animate-fade-in">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <span className={cn(
                                "rounded px-1.5 py-0.5 text-[9px] font-bold uppercase select-none tracking-wide",
                                levelTone === "online" && "bg-success/10 text-success border border-success/15",
                                levelTone === "warning" && "bg-warning/10 text-warning border border-warning/15",
                                levelTone === "offline" && "bg-destructive/10 text-destructive border border-destructive/15"
                              )}>
                                {log.level}
                              </span>
                              <span className="font-semibold text-foreground/90">{log.event}</span>
                            </div>
                            <span className="text-[10px] text-muted-foreground/60 select-none">
                              {new Date(log.timestamp).toLocaleTimeString()}
                            </span>
                          </div>
                          <p className="text-muted-foreground/90 leading-relaxed break-words whitespace-pre-wrap">{log.message}</p>
                        </div>
                      );
                    })}
                    <div ref={logsEndRef} />
                  </>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <Button
                variant="ghost"
                size="sm"
                className="rounded-xl px-4"
                onClick={() => setIsLogsDialogOpen(false)}
              >
                Fechar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ============ MODAL: CENTRAL DE IA, HISTÓRICO & CRIAÇÃO DE AGENTE ============ */}
      <Dialog open={isHistoryModalOpen} onOpenChange={setIsHistoryModalOpen}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto p-0 border-border/80 bg-card/95 backdrop-blur-xl rounded-2xl shadow-2xl">
          <DialogHeader className="sr-only">
            <DialogTitle>Central de IA, Histórico & Criação de Agente</DialogTitle>
            <DialogDescription>
              Sincronize mensagens, analise mídias e crie ou treine seu atendente de inteligência artificial.
            </DialogDescription>
          </DialogHeader>
          <HistoryBootstrapPanel
            isModal={true}
            initialSessionId={historyModalSessionId || undefined}
            requestedMode={historyModalMode}
            onClose={() => setIsHistoryModalOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {/* ============ MODAL: USAR ATENDENTE COMO MOLDE ============ */}
      <Dialog
        open={Boolean(templateModalSessionId)}
        onOpenChange={(open) => {
          if (!open) setTemplateModalSessionId(null);
        }}
      >
        <DialogContent className="max-w-md border-border/80 bg-card/95 backdrop-blur-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-display text-base">Usar atendente como molde</DialogTitle>
            <DialogDescription className="text-xs">
              Cria uma cópia independente do atendente escolhido para este WhatsApp.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="template-source-agent" className="text-xs font-semibold">
                Atendente molde
              </Label>
              <select
                id="template-source-agent"
                value={templateSourceKey}
                onChange={(e) => setTemplateSourceKey(e.target.value)}
                className="w-full h-9 rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
              >
                {allAgents.map((ag: any) => (
                  <option key={ag.key} value={ag.key}>
                    {ag.name} {ag.role ? `(${ag.role})` : ""}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-border/60 bg-background/40 cursor-pointer">
              <input
                type="checkbox"
                checked={templateCopyStore}
                onChange={(e) => setTemplateCopyStore(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border text-emerald-500 focus:ring-emerald-500 cursor-pointer"
              />
              <span className="text-xs space-y-0.5">
                <span className="font-semibold text-foreground block">Copiar loja também</span>
                <span className="text-[11px] text-muted-foreground block">
                  Clona a loja vinculada ao molde e todos os seus produtos para este novo WhatsApp.
                </span>
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setTemplateModalSessionId(null)}
              className="rounded-xl text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={!templateSourceKey || isApplyingTemplate}
              onClick={() => void handleConfirmApplyTemplate()}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              {isApplyingTemplate ? "Aplicando molde..." : "Replicar para este WhatsApp"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
