import { useState, useMemo, useEffect, useCallback, useRef, memo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Brain,
  Trash,
  CaretLeft,
  CaretRight,
  Check,
  DotsThreeVertical,
  PaperPlaneTilt,
  MagnifyingGlass,
  ArrowUp,
  ArrowDown,
  X,
  Smiley,
  Paperclip,
  Sparkle,
  Microphone,
  ChatCircleDots,
  Robot,
  WifiHigh,
  File as FileIcon,
  Warning,
  WarningCircle,
  Info,
  ShieldCheck,
  UserSwitch,
  UserCircle,
  CheckCircle,
  WhatsappLogo,
  ArrowsClockwise,
  Megaphone,
  Receipt,
  Lightning,
  QrCode,
  PushPin,
  FileText,
  Image as ImageIcon,
  Gear,
  ArrowsLeftRight,
  CircleNotch,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useTheme } from "next-themes";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { ChatHeaderBar } from "@/components/inbox/ChatHeaderBar";
import { LeadDrawer } from "@/components/contacts/LeadDrawer";
import { useResolvedAvatar } from "@/hooks/useResolvedAvatar";
import { NewMessagesBanner } from "@/components/inbox/NewMessagesBanner";
import { MessageRow } from "./MessageRow";
import { QuickResponseModal, type QuickResponseItem } from "./QuickResponseModal";
import { QuickCampaignDispatchModal } from "@/components/campaigns/QuickCampaignDispatchModal";
import { OrderSheetModal } from "./OrderSheetModal";
import { CreateOrderModal } from "./CreateOrderModal";
import { QuoteBuilderModal } from "@/components/commerce/QuoteBuilderModal";
import { AttachmentActionMenu, usePinnedActions, ACTION_MENU_ITEMS } from "./AttachmentActionMenu";
import { CustomerOrdersDrawer } from "./CustomerOrdersDrawer";
import { CatalogSelectorPopover, formatProductMessage, type CatalogProduct } from "./CatalogSelectorPopover";
import { ProductDetailDrawer, type CartItem } from "./ProductDetailDrawer";
import { ProductFormModal, type EditableProduct } from "@/components/products/ProductFormModal";
import { ShoppingBag } from "lucide-react";
import { FlowExecutionBanner, matchesConversationFlow, type FlowExecutionData } from "./FlowExecutionBanner";
import { buildSlashOptions, cleanQuickReplyPreviewText, looksLikeRawJson, needsFlowPreview, type QuickReplySourceFilter, type SlashOption } from "../quickReplySlash";
import { ZaiAssistantComposer } from "./ZaiAssistantComposer";
import { useAiCountdown } from "@/state/hooks/useAiCountdown";
import { getSharedSocket } from "@/core/runtime/socket/socketManager";
import { cn } from "@/core/lib/utils";
import { apiService, requestApiEndpoint } from "@/core/services/apiService";
import { useToast } from "@/state/hooks/use-toast";
import { toast as sonnerToast } from "sonner";
import type { ChatMessage, Conversation, ConversationContextCapsule } from "@/core/services/apiService";
import { useAppStore, type AIResponseProgress } from "@/state/stores/appStore";

function getActiveSessionIdentity() {
  const { sessions, activeSessionId } = useAppStore.getState();
  const session = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  return { name: session?.pushName || session?.name || "", phone: session?.phone || "" };
}
import type { ComposerAttachment, PreviewMediaState, QuickReplyItem } from "../types";
import {
  toConversationDateLabel,
  formatPlaybackTime,
  extractMessageAssetUrl,
  getMediaFileName,
  getMediaTypeLabel,
  getQuickReplyPreviewText,
  formatPhoneNumber,
  formatConversationTimestamp,
  getInitials,
} from "../utils";

interface ActiveChatPaneProps {
  selectedConversation: Conversation | null;
  messages: ChatMessage[];
  messageInput: string;
  setMessageInput: React.Dispatch<React.SetStateAction<string>>;
  sending: boolean;
  isRealtimeConnected: boolean;
  isWhatsappConnected: boolean;
  backendOnline: boolean;
  isTyping: boolean | "composing" | "recording";
  suggestingResponse: boolean;
  aiProgress?: AIResponseProgress | null;
  replyingTo: ChatMessage | null;
  setReplyingTo: (val: ChatMessage | null) => void;
  attachments: ComposerAttachment[];
  removeAttachment: (id: string) => void;
  updateAttachmentCaption?: (id: string, caption: string) => void;
  handleAttachFiles: (e: any) => void;
  isRecording: boolean;
  recordingTime: number;
  handleCancelRecording: () => void;
  handleToggleRecording: () => void;
  showEmojiPicker: boolean;
  setShowEmojiPicker: (val: boolean | ((prev: boolean) => boolean)) => void;
  EmojiPickerComponent: any;
  emojiPickerData: any;
  handleInsertEmoji: (emoji: any) => void;
  handleSendMessage: (text?: string) => Promise<void>;
  isDraggingFiles: boolean;
  setIsDraggingFiles: (val: boolean) => void;
  messagesScrollRef: React.RefObject<HTMLDivElement | null>;
  loadMoreTriggerRef: React.RefObject<HTMLDivElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  messageInputRef: React.RefObject<HTMLTextAreaElement | null>;
  conversationSearchInputRef: React.RefObject<HTMLInputElement | null>;
  conversationSearchOpen: boolean;
  setConversationSearchOpen: (val: boolean) => void;
  conversationSearchQuery: string;
  setConversationSearchQuery: (val: string) => void;
  activeConversationSearchIndex: number;
  setActiveConversationSearchIndex: (val: number | ((prev: number) => number)) => void;
  inboxRuntimeState: "ONLINE" | "DEGRADED" | "WHATSAPP_OFFLINE" | "OFFLINE";
  canUseBackend: boolean;
  canSendMessages: boolean;
  aiEnabledForConversation: boolean;
  conversationAiOverrideEnabled: boolean;
  handleSetConversationAiEnabled: (val: boolean, reactivateAt?: string | null) => Promise<void>;
  isTabletLayout: boolean;
  showLeadPanel?: boolean;
  setShowLeadPanel: (val: boolean) => void;
  onBack?: () => void;
  handleClearSelectedConversation: () => void;
  archivedChatIds: string[];
  handleArchiveSelectedConversation: () => void;
  handleUnarchiveSelectedConversation: () => void;
  handleBlockContact: () => void;
  handleUnblockContact: () => void;
  setRightPanelTab: (val: "ai" | "lead" | "files" | "qr" | "history" | null) => void;
  setRightPanelCollapsed: (val: boolean | ((prev: boolean) => boolean)) => void;
  messagesLoadFailed: boolean;
  loadingMessages: boolean;
  loadingOlderMessages: boolean;
  historySyncStatus: "idle" | "requesting" | "requested" | "imported" | "error";
  handleLoadOlderMessages: () => Promise<void>;
  handleRetryMessages: () => Promise<void>;
  unseenRealtimeCount: number;
  scrollToLatestMessage: (behavior?: ScrollBehavior) => void;
  keyboardOffset: number;
  isMobile: boolean;
  messageReactions: Record<string, string>;
  handleReactMessage: (messageId: string, emoji: string) => void;
  setPreviewMedia: (media: PreviewMediaState | null) => void;
  setPreviewZoom: (zoom: number | ((prev: number) => number)) => void;
  activeMessageMenuId: string | null;
  setActiveMessageMenuId: (val: string | null) => void;
  activeReactionPickerMessageId: string | null;
  setActiveReactionPickerMessageId: (val: string | null) => void;
  handleCopyMessage: (message: ChatMessage) => void;
  handleReplyMessage: (message: ChatMessage) => void;
  handleForwardMessage: (message: ChatMessage) => void;
  handleDeleteMessage: (messageId: string, scope?: "local" | "everyone") => Promise<void>;
  handleDownloadMedia: (message: ChatMessage) => void;
  handleToggleAudioPlayback: (messageId: string, url: string) => void;
  loadingAudioMessageId: string | null;
  playingAudioMessageId: string | null;
  audioProgress: number;
  audioDuration: number;
  quickReplies: QuickReplyItem[];
  sendQuickReply: (item: QuickReplyItem, delayMs?: number, customSteps?: any[]) => Promise<void>;
  applyPendingBackgroundUpdates: () => Promise<void>;
  pendingBackgroundUpdates: number;
  error: string | null;
  aiAgents?: any[];
  loadingAgents?: boolean;
  handleSetConversationAgent?: (agentName: string) => Promise<void>;
  aiRuntime?: any;
}

const MOBILE_TOUCH_TARGET_CLASS = "h-10 w-10 min-h-10 min-w-10 rounded-full flex items-center justify-center shrink-0";

export const ActiveChatPane = memo(function ActiveChatPane({
  selectedConversation,
  messages,
  messageInput,
  setMessageInput,
  sending,
  isRealtimeConnected,
  isWhatsappConnected,
  backendOnline,
  isTyping,
  suggestingResponse,
  aiProgress,
  replyingTo,
  setReplyingTo,
  attachments,
  removeAttachment,
  updateAttachmentCaption,
  handleAttachFiles,
  isRecording,
  recordingTime,
  handleCancelRecording,
  handleToggleRecording,
  showEmojiPicker,
  setShowEmojiPicker,
  EmojiPickerComponent,
  emojiPickerData,
  handleInsertEmoji,
  handleSendMessage,
  isDraggingFiles,
  setIsDraggingFiles,
  messagesScrollRef,
  loadMoreTriggerRef,
  fileInputRef,
  messageInputRef,
  conversationSearchInputRef,
  conversationSearchOpen,
  setConversationSearchOpen,
  conversationSearchQuery,
  setConversationSearchQuery,
  activeConversationSearchIndex,
  setActiveConversationSearchIndex,
  inboxRuntimeState,
  canUseBackend,
  canSendMessages,
  aiEnabledForConversation,
  conversationAiOverrideEnabled,
  handleSetConversationAiEnabled,
  isTabletLayout,
  showLeadPanel = false,
  setShowLeadPanel,
  onBack,
  handleClearSelectedConversation,
  archivedChatIds,
  handleArchiveSelectedConversation,
  handleUnarchiveSelectedConversation,
  handleBlockContact,
  handleUnblockContact,
  setRightPanelTab,
  setRightPanelCollapsed,
  messagesLoadFailed,
  loadingMessages,
  loadingOlderMessages,
  historySyncStatus,
  handleLoadOlderMessages,
  handleRetryMessages,
  unseenRealtimeCount,
  scrollToLatestMessage,
  keyboardOffset,
  isMobile,
  messageReactions,
  handleReactMessage,
  setPreviewMedia,
  setPreviewZoom,
  activeMessageMenuId,
  setActiveMessageMenuId,
  activeReactionPickerMessageId,
  setActiveReactionPickerMessageId,
  handleCopyMessage,
  handleReplyMessage,
  handleForwardMessage,
  handleDeleteMessage,
  handleDownloadMedia,
  handleToggleAudioPlayback,
  loadingAudioMessageId,
  playingAudioMessageId,
  audioProgress,
  audioDuration,
  quickReplies,
  sendQuickReply,
  applyPendingBackgroundUpdates,
  pendingBackgroundUpdates,
  error,
  aiAgents = [],
  loadingAgents = false,
  handleSetConversationAgent,
  aiRuntime,
}: ActiveChatPaneProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [generatingSheet, setGeneratingSheet] = useState(false);
  const [isAiSuggestionOpen, setIsAiSuggestionOpen] = useState(false);
  const [contextCapsule, setContextCapsule] = useState<ConversationContextCapsule | null>(null);
  const [contextCapsuleExpanded, setContextCapsuleExpanded] = useState(false);
  const [quickReplySourceTab, setQuickReplySourceTab] = useState<QuickReplySourceFilter>("all");
  const [syncingWaReplies, setSyncingWaReplies] = useState(false);
  const waAutoSyncSessionRef = useRef<string | null>(null);
  const quickReplyCarouselRef = useRef<HTMLDivElement | null>(null);
  const quickReplyDragRef = useRef<{ isDown: boolean; startX: number; scrollLeft: number; hasDragged: boolean }>({
    isDown: false,
    startX: 0,
    scrollLeft: 0,
    hasDragged: false,
  });
  const sheetRequestVersion = useRef(0);
  const storeActiveSessionId = useAppStore((state) => state.activeSessionId);
  const effectiveQuickReplySessionId =
    (storeActiveSessionId && storeActiveSessionId !== "all" ? storeActiveSessionId : selectedConversation?.sessionId) || "main";

  const handleSyncWhatsappQuickReplies = useCallback(async (forceResync = true) => {
    if (syncingWaReplies) return;
    if (typeof apiService?.syncWhatsappQuickReplies !== "function") return;
    setSyncingWaReplies(true);
    try {
      const res = await apiService.syncWhatsappQuickReplies(effectiveQuickReplySessionId, forceResync);
      if (res?.success) {
        window.dispatchEvent(new Event("zapai:quick-replies-reload"));
        if (forceResync) {
          toast({
            title: res.extracted > 0 ? "Respostas do WhatsApp detectadas" : "WhatsApp conectado",
            description: res.extracted > 0
              ? `${res.extracted} respostas verificadas (${res.created} novas, ${res.updated} atualizadas).`
              : "Nenhuma resposta rápida encontrada no WhatsApp conectado. Você pode importar manualmente no menu Gerenciar.",
          });
        }
      } else if (forceResync) {
        toast({
          title: "Não foi possível detectar automaticamente",
          description: res?.reason || "Conecte o WhatsApp ou importe suas respostas manualmente em Gerenciar > Importar do WhatsApp.",
        });
      }
    } catch {
      if (forceResync) {
        toast({
          title: "Falha ao detectar respostas do WhatsApp",
          description: "Verifique a conexão do WhatsApp ou importe manualmente em Gerenciar.",
          variant: "destructive",
        });
      }
    } finally {
      setSyncingWaReplies(false);
    }
  }, [effectiveQuickReplySessionId, syncingWaReplies, toast]);

  useEffect(() => {
    if (!isWhatsappConnected || !canUseBackend) return;
    if (waAutoSyncSessionRef.current === effectiveQuickReplySessionId) return;
    waAutoSyncSessionRef.current = effectiveQuickReplySessionId;
    void handleSyncWhatsappQuickReplies(false);
  }, [isWhatsappConnected, canUseBackend, effectiveQuickReplySessionId, handleSyncWhatsappQuickReplies]);

  useEffect(() => {
    setGeneratingSheet(false);
    setIsAiSuggestionOpen(false);
    setContextCapsuleExpanded(false);
    return () => { sheetRequestVersion.current += 1; };
  }, [selectedConversation?.id]);

  useEffect(() => {
    let active = true;
    const convId = selectedConversation?.id;
    const meta = selectedConversation?.contextTokenMeta;

    if (!convId) {
      setContextCapsule(null);
      return () => { active = false; };
    }

    if (selectedConversation?.hasContextToken && meta?.prunedMessagesCount) {
      setContextCapsule({
        active: true,
        tokenPreview: "zctx1...",
        byteLength: Number(meta.byteLength || 0),
        prunedMessagesCount: Number(meta.prunedMessagesCount || 0),
        from: meta.from || null,
        to: meta.to || null,
        intent: "information",
        stage: "new_lead",
        commercial: {},
        facts: {},
        highlights: [],
        summary: selectedConversation.summary || "",
      });
    } else {
      setContextCapsule(null);
    }

    if (typeof apiService?.getConversationInsights === "function") {
      void apiService.getConversationInsights(String(convId))
        .then((res) => {
          if (!active || !res) return;
          const capsule = ((res as any)?.contextCapsule || (res as any)?.data?.contextCapsule) as ConversationContextCapsule | null | undefined;
          if (capsule && capsule.active) {
            setContextCapsule(capsule);
          }
        })
        .catch(() => {
          // Non-blocking context capsule fetch
        });
    }

    return () => { active = false; };
  }, [selectedConversation?.id, selectedConversation?.hasContextToken, selectedConversation?.contextTokenMeta, selectedConversation?.summary]);

  const [activeSheetModalData, setActiveSheetModalData] = useState<any>(null);
  const [isSheetModalOpen, setIsSheetModalOpen] = useState(false);

  const [headerActionsConfig, setHeaderActionsConfig] = useState<{
    search: boolean;
    sheet: boolean;
    orders: boolean;
    transfer: boolean;
    broadcast: boolean;
    finalize: boolean;
  }>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem("zapflow_inbox_header_actions");
        if (saved) return { search: true, sheet: true, orders: true, transfer: true, broadcast: true, finalize: true, ...JSON.parse(saved) };
      } catch {}
    }
    return { search: true, sheet: true, orders: true, transfer: true, broadcast: true, finalize: true };
  });

  const [isHeaderActionsDialogOpen, setIsHeaderActionsDialogOpen] = useState(false);

  const toggleHeaderAction = (key: "search" | "sheet" | "orders" | "transfer" | "broadcast" | "finalize") => {
    setHeaderActionsConfig((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem("zapflow_inbox_header_actions", JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  };

  const handleGenerateSheet = async () => {
    if (!selectedConversation?.id) return;
    const version = ++sheetRequestVersion.current;
    setGeneratingSheet(true);
    try {
      const res = await requestApiEndpoint<any>(`/api/conversations/${encodeURIComponent(selectedConversation.id)}/generate-sheet`, "POST");
      if (version !== sheetRequestVersion.current) return;
      if (res?.suggestedText) {
        setMessageInput(res.suggestedText);
      }
      if (res?.sheet || res?.profile || res?.suggestedText) {
        setActiveSheetModalData(res.sheet || res.profile || { rawText: res.suggestedText });
        setIsSheetModalOpen(true);
      }
      toast({
        title: "Ficha de Pedido Pronta",
        description: "Os dados da negociação foram apurados e abertos no centro da tela.",
      });
    } catch (err: any) {
      if (version !== sheetRequestVersion.current) return;
      toast({
        title: "Erro ao gerar ficha",
        description: err?.message || "Não foi possível gerar a ficha do atendimento.",
        variant: "destructive",
      });
    } finally {
      if (version === sheetRequestVersion.current) setGeneratingSheet(false);
    }
  };

  const [isReconnectingSession, setIsReconnectingSession] = useState(false);
  const handleReconnectWhatsApp = useCallback(async () => {
    setIsReconnectingSession(true);
    try {
      const storeActiveSessionId = useAppStore.getState().activeSessionId;
      const targetSessionId = (storeActiveSessionId && storeActiveSessionId !== "all" ? storeActiveSessionId : selectedConversation?.sessionId) || "main";
      await apiService.reconnectSession(targetSessionId);
      toast({
        title: "Tentando reconectar WhatsApp...",
        description: `Enviando comando de reconexão para a sessão "${targetSessionId}". Aguardando sincronização com a rede WhatsApp.`,
      });
    } catch (_err: any) {
      toast({
        title: "Falha ao reconectar",
        description: "Não foi possível restabelecer a conexão automaticamente. Acesse a tela de Conexões para escanear o QR code.",
        variant: "destructive",
      });
    } finally {
      setIsReconnectingSession(false);
    }
  }, [selectedConversation?.sessionId, toast]);

  const [selectedQuickReplyModal, setSelectedQuickReplyModal] = useState<QuickResponseItem | null>(null);
  const [isQuickReplyModalOpen, setIsQuickReplyModalOpen] = useState(false);
  const [isDisparoModalOpen, setIsDisparoModalOpen] = useState(false);
  const [activeFlowData, setActiveFlowData] = useState<FlowExecutionData | null>(null);
  const quickReplyDispatchRef = useRef(false);
  const { resolvedTheme } = useTheme();

  const { avatar: activeChatAvatar } = useResolvedAvatar(
    selectedConversation?.id,
    selectedConversation?.avatar || (selectedConversation as any)?.profilePictureUrl,
  );

  const [leadDrawerOpen, setLeadDrawerOpen] = useState(false);

  useEffect(() => {
    const handleOpenModal = () => setLeadDrawerOpen(true);
    window.addEventListener("zapflow:open-lead-modal", handleOpenModal);
    return () => window.removeEventListener("zapflow:open-lead-modal", handleOpenModal);
  }, []);

  const handleUpdateLeadInChat = useCallback(
    async (id: string, updates: any) => {
      if (!selectedConversation) return;
      const conversationId = String(selectedConversation.id || id);

      // Optimistic update in Zustand appStore
      useAppStore.getState().updateConversationRealtime({
        id: conversationId,
        ...(updates.name ? { contactName: updates.name, name: updates.name } : {}),
        ...(updates.phone ? { phone: updates.phone } : {}),
        ...(updates.lead_temperature ? { lead_temperature: updates.lead_temperature } : {}),
        ...(updates.funnel_stage ? { funnel_stage: updates.funnel_stage } : {}),
        ...(updates.tags ? { tags: updates.tags } : {}),
        ...(updates.notes ? { notes: updates.notes } : {}),
      });

      try {
        await apiService.patchConversation(conversationId, updates);
      } catch (err: any) {
        console.error("Falha ao salvar atualizações do contato:", err);
        toast({ title: "Erro ao salvar alterações do contato", variant: "destructive" });
      }
    },
    [selectedConversation, toast]
  );

  useEffect(() => {
    setSelectedQuickReplyModal(null);
    setIsQuickReplyModalOpen(false);
  }, [selectedConversation?.id]);

  useEffect(() => {
    let active = true;
    const phone = selectedConversation?.phone;
    setActiveFlowData(null);
    if (!phone || !selectedConversation?.id) return () => { active = false; };
    const context = { conversationId: selectedConversation.id, sessionId: selectedConversation.sessionId, phone: selectedConversation.phone };
    const matches = (data: Partial<FlowExecutionData> | null | undefined) => matchesConversationFlow(data, context);

    apiService.getActiveQuickReplyFlow(phone, context).then((res) => {
      if (active && matches(res?.flow)) setActiveFlowData(res.flow);
    }).catch((error) => console.warn("[FLOW_TIMELINE] active flow load failed", error));

    const handleFlowDispatched = (e: Event) => {
      const customEvent = e as CustomEvent<FlowExecutionData>;
      if (customEvent.detail && matches(customEvent.detail)) {
        setActiveFlowData(customEvent.detail);
      }
    };
    window.addEventListener("flow:dispatched", handleFlowDispatched);

    const socket = getSharedSocket();
    if (!socket) {
      return () => {
        active = false;
        window.removeEventListener("flow:dispatched", handleFlowDispatched);
      };
    }

    const started = (data: FlowExecutionData) => {
      if (matches(data)) {
        console.info("[FLOW_TIMELINE] started", data);
        setActiveFlowData((prev) => ({ ...(prev || {}), ...data, nextSendAt: data.nextSendAt ?? prev?.nextSendAt ?? null, status: "running" }));
      }
    };
    const updated = (data: FlowExecutionData) => {
      if (matches(data)) {
        console.info("[FLOW_TIMELINE] updated", data);
        setActiveFlowData((prev) => ({ ...(prev || {}), ...data, nextSendAt: data.nextSendAt ?? prev?.nextSendAt ?? null, status: "running" }));
      }
    };
    const paused = (data: any) => {
      if (matches(data)) {
        console.info("[FLOW_TIMELINE] paused", data);
        setActiveFlowData((prev) => ({ ...(prev || {}), ...data, isPaused: true, status: "paused" }));
      }
    };
    const resumed = (data: any) => {
      if (matches(data)) {
        console.info("[FLOW_TIMELINE] resumed", data);
        setActiveFlowData((prev) => ({ ...(prev || {}), ...data, isPaused: false, status: "running" }));
      }
    };
    const ended = (data: any) => {
      if (matches(data)) {
        console.info("[FLOW_TIMELINE] completed", data);
        setActiveFlowData((prev) => (prev ? { ...prev, currentStep: prev.totalSteps, status: "completed", nextSendAt: null } : null));
        setTimeout(() => {
          setActiveFlowData((prev) => (prev?.status === "completed" ? null : prev));
        }, 2500);
      }
    };
    const cancelled = (data: any) => {
      if (matches(data)) {
        console.info("[FLOW_TIMELINE] cancelled", data);
        setActiveFlowData((prev) => (prev ? { ...prev, status: "cancelled", nextSendAt: null } : null));
        setTimeout(() => {
          setActiveFlowData((prev) => (prev?.status === "cancelled" ? null : prev));
        }, 1200);
      }
    };

    socket.on("flow:started", started);
    socket.on("flow:step_updated", updated);
    socket.on("flow:paused", paused);
    socket.on("flow:resumed", resumed);
    socket.on("flow:cancelled", cancelled);
    socket.on("flow:finished", ended);

    return () => {
      active = false;
      window.removeEventListener("flow:dispatched", handleFlowDispatched);
      socket.off("flow:started", started);
      socket.off("flow:step_updated", updated);
      socket.off("flow:paused", paused);
      socket.off("flow:resumed", resumed);
      socket.off("flow:cancelled", cancelled);
      socket.off("flow:finished", ended);
    };
  }, [selectedConversation?.id, selectedConversation?.phone, selectedConversation?.sessionId]);

  // While a quick-reply flow is running, resync the real timer/steps every 3s (socket events can be missed).
  const hasActiveFlow = Boolean(activeFlowData && activeFlowData.status !== "completed");
  useEffect(() => {
    const phone = selectedConversation?.phone;
    if (!hasActiveFlow || !phone || !selectedConversation?.id) return;
    const context = { conversationId: selectedConversation.id, sessionId: selectedConversation.sessionId, phone: selectedConversation.phone };
    let active = true;
    const interval = setInterval(() => {
      apiService.getActiveQuickReplyFlow(phone, context).then((res) => {
        if (!active) return;
        if (matchesConversationFlow(res?.flow, context)) {
          setActiveFlowData((prev) => ({ ...(prev || {}), ...res.flow }));
        } else if (res && !res.flow) {
          // Do not erase flow while still executing steps; only clear after completion or 45s inactivity
          setActiveFlowData((prev) => {
            if (!prev) return null;
            if (prev.status === "completed") return null;
            if (prev.totalSteps > 0 && prev.currentStep >= prev.totalSteps) return null;
            if (Date.now() - (prev.startedAt || 0) < 45000) return prev;
            return null;
          });
        }
      }).catch(() => undefined);
    }, 3000);
    return () => { active = false; clearInterval(interval); };
  }, [hasActiveFlow, selectedConversation?.id, selectedConversation?.phone, selectedConversation?.sessionId]);

  const targetReactivateAt = selectedConversation?.ai_reactivate_at || selectedConversation?.aiReactivateAt || selectedConversation?.aiPausedUntil;
  const { timeLeft, isWaiting: isAiCountdownActive } = useAiCountdown(targetReactivateAt);



  const handleDispatchQuickReply = async (item: QuickResponseItem, customDelayMs: number, customSteps?: any[]) => {
    if (!selectedConversation?.phone || !isWhatsappConnected) throw new Error("Conecte o WhatsApp antes de enviar.");
    if (quickReplyDispatchRef.current) throw new Error("Aguarde o envio atual.");
    quickReplyDispatchRef.current = true;
    const rawStepsCount = customSteps?.length || (item.steps?.length ? item.steps.length : (item.items?.length ? item.items.length : 1));
    setActiveFlowData({
      chatId: selectedConversation.phone,
      conversationId: selectedConversation.id,
      sessionId: selectedConversation.sessionId,
      flowName: item.title || "Resposta rápida",
      currentStep: 0,
      totalSteps: rawStepsCount,
      startedAt: Date.now(),
      nextSendAt: Date.now() + (customDelayMs || 2000),
      stepDelaySeconds: Math.round((customDelayMs || 2000) / 1000),
      status: "running",
    });
    try {
      await sendQuickReply(item, customDelayMs, customSteps);
      // Do not rely only on the socket event: fetch the running flow so the banner always appears.
      const context = { conversationId: selectedConversation.id, sessionId: selectedConversation.sessionId, phone: selectedConversation.phone };
      void apiService.getActiveQuickReplyFlow(selectedConversation.phone, context).then((res) => {
        if (matchesConversationFlow(res?.flow, context)) setActiveFlowData((prev) => ({ ...(prev || {}), ...res.flow }));
      }).catch(() => undefined);
    } finally {
      quickReplyDispatchRef.current = false;
    }
  };
  const [activeSlashIndex, setActiveSlashIndex] = useState(0);
  const [slashMenuDismissed, setSlashMenuDismissed] = useState(false);

  const handleSelectSlashSuggestion = useCallback((item: SlashOption) => {
    setSlashMenuDismissed(true);
    if (needsFlowPreview(item.reply)) {
      // Multi-step/media replies go through the flow executor (FlowExecutionBanner: steps, %, pause).
      setMessageInput("");
      setSelectedQuickReplyModal(item.reply);
      setIsQuickReplyModalOpen(true);
      return;
    }
    setMessageInput(item.text);
    setTimeout(() => {
      if (messageInputRef.current) {
        messageInputRef.current.focus();
        messageInputRef.current.setSelectionRange(item.text.length, item.text.length);
        messageInputRef.current.style.height = "auto";
        messageInputRef.current.style.height = `${Math.min(messageInputRef.current.scrollHeight, 140)}px`;
      }
    }, 0);
  }, [setMessageInput, messageInputRef]);
  const [activeTab, setActiveTab] = useState<'emoji' | 'sticker'>('emoji');
  const [stickers, setStickers] = useState<{ id: string; url: string; name: string }[]>([]);
  const [loadingStickers, setLoadingStickers] = useState(false);
  const [aiRemainingSeconds, setAiRemainingSeconds] = useState(0);
  const [dismissedBanners, setDismissedBanners] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setDismissedBanners({});
  }, [selectedConversation?.id]);

  const aiProgressActive = Boolean(aiProgress && ["analyzing", "generating", "queued", "waiting", "typing", "sending"].includes(aiProgress.status));

  useEffect(() => {
    if (!aiProgressActive || !aiProgress?.estimatedCompletionAt) {
      setAiRemainingSeconds(0);
      return;
    }

    const updateRemaining = () => {
      const remainingMs = Math.max(0, new Date(aiProgress.estimatedCompletionAt as string).getTime() - Date.now());
      setAiRemainingSeconds(Math.ceil(remainingMs / 1000));
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 250);
    return () => window.clearInterval(timer);
  }, [aiProgress?.estimatedCompletionAt, aiProgressActive]);

  const loadStickers = useCallback(async () => {
    setLoadingStickers(true);
    try {
      const list = await apiService.getStickers();
      setStickers(list);
    } catch (err) {
      console.error("Failed to load stickers:", err);
    } finally {
      setLoadingStickers(false);
    }
  }, []);

  const handleSendSticker = async (stickerUrl: string) => {
    if (!selectedConversation) return;
    if (quickReplyDispatchRef.current) return;
    quickReplyDispatchRef.current = true;
    try {
      const fileName = stickerUrl.split('/').pop() || 'sticker.webp';
      const response = await fetch(stickerUrl);
      const blob = await response.blob();
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = async () => {
        const base64data = (reader.result as string).split(',')[1];
        try {
          const res = await apiService.sendMediaMessage({
            phone: selectedConversation.phone,
            fileName,
            mimeType: 'image/webp',
            mediaType: 'sticker',
            dataBase64: base64data,
            conversationId: selectedConversation.id,
            contactId: selectedConversation.contactId,
            sessionId: selectedConversation.sessionId || undefined,
            requestId: `inbox-sticker-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          });
          if (res.success) {
            setShowEmojiPicker(false);
          }
        } catch (err) {
          console.error('Failed to send sticker media message:', err);
        } finally {
          quickReplyDispatchRef.current = false;
        }
      };
    } catch (err) {
      console.error('Failed to process sticker for sending:', err);
      quickReplyDispatchRef.current = false;
    }
  };

  const handleSendProductMessage = async (product: any, formattedMessage?: string) => {
    if (!selectedConversation) return;

    if (product.id === 'catalog_root') {
      try {
        const res = await apiService.sendNativeCatalog({
          phone: selectedConversation.phone,
          remoteJid: (selectedConversation as any).remoteJid || (selectedConversation.phone.includes('@') ? selectedConversation.phone : undefined),
          conversationId: selectedConversation.id,
          sessionId: selectedConversation.sessionId || 'main',
        });
        if (res?.success) {
          sonnerToast.success('Catálogo enviado!');
        } else {
          throw new Error(res?.error || 'Erro ao enviar catálogo');
        }
      } catch (e: any) {
        sonnerToast.error('Erro ao enviar catálogo: ' + (e.message || ''));
      }
      return;
    }

    // 1. Direct native WhatsApp commerce dispatch (productMessage via Baileys)
    try {
      const optimisticId = `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const now = new Date().toISOString();
      const isBlockProd = (product.name || product.title || '').toLowerCase().includes('bloco') || (product.code || '').toLowerCase().includes('bloc');
      const defaultProdImg = isBlockProd ? '/assets/catalog/real/bloco_10_100un.png' : `/assets/catalog/${product.code?.toLowerCase() || 'bloco_10_100un'}.png`;
      const fallbackBlockImages = [
        '/assets/catalog/real/bloco_10_100un.png',
        '/assets/catalog/real/bloco_10_100un_2.png',
        '/assets/catalog/real/bloco_10_100un_3.png'
      ];
      const productImages = Array.isArray(product.images) && product.images.length > 0
        ? product.images
        : (isBlockProd ? fallbackBlockImages : [defaultProdImg]);
      const productImageUrl = productImages[0] || product.image || product.productImage || defaultProdImg;
      const formattedText = formattedMessage || `*${product.name || product.title}*\nR$ ${(Number(product.price) || 0).toFixed(2)}`;

      const optimisticMessage: ChatMessage = {
        id: optimisticId,
        conversationId: selectedConversation.id,
        content: formattedText,
        fromMe: true,
        createdAt: now,
        timestamp: now,
        status: "sending",
        type: "product",
        mediaType: "product",
        mediaUrl: productImageUrl,
        url: productImageUrl,
        mediaPath: productImageUrl,
        product: {
          id: product.id || product.productId,
          name: product.name || product.title,
          price: product.price,
          images: productImages,
        },
      };

      // Add to UI immediately so the user sees the sent product instantly
      useAppStore.getState().addMessage(selectedConversation.id, optimisticMessage);
      useAppStore.getState().updateConversationRealtime({
        id: selectedConversation.id,
        lastMessage: formattedText,
        lastMessageType: "product" as any,
        updatedAt: now,
      });

      const res = await apiService.sendNativeCommerceProduct({
        phone: selectedConversation.phone,
        remoteJid: (selectedConversation as any).remoteJid || (selectedConversation.phone.includes('@') ? selectedConversation.phone : undefined),
        productId: product.id || product.productId,
        product: {
          id: product.id || product.productId,
          productId: product.id || product.productId,
          name: product.name || product.title,
          title: product.name || product.title,
          description: product.description || '',
          price: product.price,
          currency: 'BRL',
          images: Array.isArray(product.images) ? product.images : (product.image ? [product.image] : []),
          productImage: (Array.isArray(product.images) && product.images[0]) || product.image,
          code: product.code,
        },
        conversationId: selectedConversation.id,
        sessionId: selectedConversation.sessionId || 'main',
      });

      if (res?.success) {
        useAppStore.getState().addMessage(selectedConversation.id, {
          ...optimisticMessage,
          id: res.whatsappMessageId || (res as any).persistedMessage?.id || optimisticId,
          status: "sent",
        });
        sonnerToast.success(`"${product.name || 'Produto'}" enviado como produto oficial no WhatsApp!`);
        return;
      } else {
        throw new Error((res as any)?.error || 'Erro ao processar produto');
      }
    } catch (commerceErr: any) {
      console.error('[handleSendProductMessage] Direct native commerce dispatch failed:', commerceErr);
      sonnerToast.error('Erro ao enviar produto comercial', {
        description: commerceErr?.message || 'Verifique a conexão do WhatsApp.',
      });
      throw commerceErr;
    }
  };

  const handleSendMultipleProducts = async (products: CatalogProduct[]) => {
    if (!selectedConversation || products.length === 0) return;
    try {
      const now = new Date().toISOString();
      for (const p of products) {
        const optimisticId = `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const isBlockP = (p.name || '').toLowerCase().includes('bloco') || (p.code || '').toLowerCase().includes('bloc');
        const defaultImg = isBlockP ? '/assets/catalog/bloco_10_100un.png' : `/assets/catalog/${p.code?.toLowerCase() || 'bloco_10_100un'}.png`;
        const pImg = (Array.isArray(p.images) && p.images[0]) || (p as any).image || defaultImg;
        const text = `*${p.name}*\nR$ ${(Number(p.price) || 0).toFixed(2)}`;
        useAppStore.getState().addMessage(selectedConversation.id, {
          id: optimisticId,
          conversationId: selectedConversation.id,
          content: text,
          fromMe: true,
          createdAt: now,
          timestamp: now,
          status: "sending",
          type: "product",
          mediaType: "product",
          mediaUrl: pImg,
          url: pImg,
          mediaPath: pImg,
          product: { id: p.id, name: p.name, price: p.price, images: Array.isArray(p.images) && p.images.length > 0 ? p.images : [pImg] },
        });
      }

      const res = await apiService.sendNativeCommerceProduct({
        phone: selectedConversation.phone,
        remoteJid: (selectedConversation as any).remoteJid || (selectedConversation.phone.includes('@') ? selectedConversation.phone : undefined),
        productIds: products.map((p) => p.id),
        conversationId: selectedConversation.id,
        sessionId: selectedConversation.sessionId || 'main',
      });
      if (res?.success) {
        sonnerToast.success(`${products.length} produtos enviados no chat!`);
      }
    } catch (err: any) {
      sonnerToast.error('Falha ao enviar produtos', { description: err?.message });
      throw err;
    }
  };

  // WhatsApp Native Commerce / Product Details & Cart state
  const [selectedProductForDetails, setSelectedProductForDetails] = useState<CatalogProduct | null>(null);
  const [isProductDetailOpen, setIsProductDetailOpen] = useState(false);
  const [isEditProductModalOpen, setIsEditProductModalOpen] = useState(false);
  const [editingProductForModal, setEditingProductForModal] = useState<EditableProduct | null>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [isCustomerOrdersOpen, setIsCustomerOrdersOpen] = useState(false);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [isCreateOrderOpen, setIsCreateOrderOpen] = useState(false);
  const [isQuoteModalOpen, setIsQuoteModalOpen] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const { pinnedIds, togglePin } = usePinnedActions();

  const insertStorePixMessage = useCallback(async () => {
    const storeSessionId = useAppStore.getState().activeSessionId || selectedConversation?.sessionId || undefined;
    try {
      const result = await apiService.getSessionPix({ sessionId: storeSessionId });
      if (!result.configured) {
        toast({
          title: "PIX da loja não cadastrado",
          description: "Cadastre a chave em Atendente IA › Loja e dados comerciais deste WhatsApp.",
          variant: "destructive",
        });
        return;
      }
      const pixMsg = [
        "💳 *PAGAMENTO VIA PIX*",
        `Favorecido: ${result.pix.merchantName}`,
        `Chave PIX: ${result.pix.key}`,
        "",
        "PIX copia e cola:",
        result.payload,
        "",
        "_Por favor, envie o comprovante após a transferência._",
      ].join("\n");
      setMessageInput((prev) => (prev ? `${prev}\n\n${pixMsg}` : pixMsg));
      messageInputRef.current?.focus();
    } catch (error) {
      toast({
        title: "Não foi possível gerar o PIX",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    }
  }, [selectedConversation?.sessionId, setMessageInput, toast]);

  const handleAttachmentAction = useCallback((actionId: string) => {
    switch (actionId) {
      case "catalogo": {
        setIsCatalogOpen(true);
        break;
      }
      case "orcamento": {
        setIsQuoteModalOpen(true);
        break;
      }
      case "cobrar":
        setIsCreateOrderOpen(true);
        break;
      case "quick_replies":
        setIsQuickReplyModalOpen(true);
        break;
      case "pix":
        void insertStorePixMessage();
        break;
      case "documento":
        if (fileInputRef.current) {
          fileInputRef.current.accept = ".pdf,.doc,.docx,.xls,.xlsx,.txt";
          fileInputRef.current.click();
        }
        break;
      case "fotos_videos":
        if (fileInputRef.current) {
          fileInputRef.current.accept = "image/*,video/*";
          fileInputRef.current.click();
        }
        break;
      case "audio":
        if (fileInputRef.current) {
          fileInputRef.current.accept = "audio/*";
          fileInputRef.current.click();
        }
        break;
      case "camera":
        if (fileInputRef.current) {
          fileInputRef.current.accept = "image/*";
          fileInputRef.current.capture = "environment";
          fileInputRef.current.click();
        }
        break;
      case "contato": {
        const session = getActiveSessionIdentity();
        const contactCard = ["👤 *CONTATO COMERCIAL*", "━━━━━━━━━━━━━━━━━━━━━━", session.name, session.phone && `WhatsApp: ${session.phone}`].filter(Boolean).join("\n");
        setMessageInput((prev) => (prev ? `${prev}\n\n${contactCard}` : contactCard));
        messageInputRef.current?.focus();
        break;
      }
      case "enquete":
        setMessageInput((prev) => (prev ? `${prev}\n\n📊 *Enquete:* ` : `📊 *Enquete:* `));
        messageInputRef.current?.focus();
        break;
      case "evento":
        setMessageInput((prev) => (prev ? `${prev}\n\n📅 *Agendamento:* ` : `📅 *Agendamento:* `));
        messageInputRef.current?.focus();
        break;
      case "nova_figurinha":
        if (fileInputRef.current) {
          fileInputRef.current.accept = "image/png,image/webp,image/jpeg";
          fileInputRef.current.click();
        }
        break;
      default:
        break;
    }
  }, [insertStorePixMessage]);

  useEffect(() => {
    if (!selectedConversation?.id) return;
    apiService.getCommerceOrders?.({
      conversationId: selectedConversation.id,
      phone: selectedConversation.phone,
      status: "pending",
    })?.then(res => {
      if (res?.success && typeof res.total === "number") {
        setPendingOrdersCount(res.total);
      }
    })?.catch?.(() => {});

    const socket = getSharedSocket();
    if (!socket || typeof socket.on !== "function") return;

    const handleOrderNotify = (order: any) => {
      if (!order) return;
      if (order.phone === selectedConversation?.phone || order.conversationId === selectedConversation?.id) {
        setPendingOrdersCount(prev => prev + 1);
        toast({
          title: "Novo Pedido no WhatsApp!",
          description: `${order.orderTitle || "Pedido do Catálogo"} - R$ ${Number(order.totalAmount || 0).toFixed(2)}`,
        });
      }
    };

    socket.on("commerce:order_received", handleOrderNotify);
    return () => {
      socket.off("commerce:order_received", handleOrderNotify);
    };
  }, [selectedConversation?.id, selectedConversation?.phone, toast]);

  const handleOpenProductDetails = useCallback((product: any) => {
    setSelectedProductForDetails(product);
    setIsProductDetailOpen(true);
  }, []);

  const handleCloseProductDetails = useCallback(() => {
    setIsProductDetailOpen(false);
  }, []);

  const handleEditProductFromDrawer = useCallback((prod: CatalogProduct) => {
    setEditingProductForModal({
      id: prod.id,
      name: prod.name,
      code: prod.code,
      price: prod.price,
      description: prod.description,
      category: prod.category,
      stock: prod.stock,
      images: prod.images,
      shipping: prod.shipping,
      condition: prod.condition,
      whatsapp_url: prod.whatsapp_url,
    });
    setIsEditProductModalOpen(true);
  }, []);

  const handleAddToCart = useCallback((product: CatalogProduct) => {
    setCartItems((prev) => {
      const idx = prev.findIndex((item) => item.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { product, quantity: 1 }];
    });
    toast({
      title: "Adicionado ao carrinho!",
      description: product.name,
    });
  }, [toast]);

  const handleUpdateCartQuantity = useCallback((productId: string, delta: number) => {
    setCartItems((prev) => {
      return prev
        .map((item) => {
          if (item.product.id === productId) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[];
    });
  }, []);

  const handleRemoveFromCart = useCallback((productId: string) => {
    setCartItems((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const handleSendProductFromDrawer = useCallback((product: CatalogProduct) => {
    const formatted = formatProductMessage(product);
    void handleSendProductMessage(product, formatted);
    setIsProductDetailOpen(false);
  }, [handleSendProductMessage]);

  const handleSendCartOrderToChat = useCallback(async (items: CartItem[], total: number) => {
    if (items.length === 0) return;
    const formattedTotal = total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const itemsList = items.map((item) => {
      const p = typeof item.product.price === "number" ? item.product.price : parseFloat(String(item.product.price)) || 0;
      const subtotal = (p * item.quantity).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      return `• ${item.product.name} × ${item.quantity} (${subtotal})`;
    }).join("\n");

    const orderText = `🛒 *PEDIDO / CARRINHO - DEPÓSITO VISTA ALEGRE*\n━━━━━━━━━━━━━━━━━━━━━━\n${itemsList}\n━━━━━━━━━━━━━━━━━━━━━━\n💰 *Total Estimado:* ${formattedTotal}\n\n📦 *Entrega:* A combinar com o atendente\n💳 *Pagamento:* PIX, Dinheiro ou Cartão na entrega\n━━━━━━━━━━━━━━━━━━━━━━\n💬 _Deseja confirmar a entrega deste pedido?_`;

    await handleSendMessage(orderText);
  }, [handleSendMessage]);

  const handleDisparoExecuted = useCallback(
    (disparoInfo: any) => {
      if (!selectedConversation || !disparoInfo) return;
      const targetPhone = (selectedConversation as any).mapped_phone || selectedConversation.phone || "";
      const text = `[DISPARO REALIZADO]\n📢 Fluxo: ${disparoInfo.flowName}\n🛡️ Modo: ${disparoInfo.cadence}\n📱 Destinatário: ${selectedConversation.contactName || "Contato"} (${formatPhoneNumber(targetPhone)})\n⏱️ Etapas: ${disparoInfo.totalSteps || 1} etapa(s)\n━━━━━━━━━━━━━━━━━━━━\n${disparoInfo.previewText || ""}`;
      const newDisparoMsg: ChatMessage = {
        id: `disparo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        conversationId: selectedConversation.id,
        phone: targetPhone,
        text,
        content: text,
        fromMe: true,
        direction: "outgoing",
        status: "sent",
        sender: "campaign",
        type: "disparo",
        timestamp: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        sessionId: selectedConversation.sessionId || "main",
        analysis_json: disparoInfo,
        metadata: disparoInfo,
      } as any;

      useAppStore.getState().addMessage(selectedConversation.id, newDisparoMsg);
      setTimeout(() => {
        scrollToLatestMessage();
      }, 50);
    },
    [selectedConversation, scrollToLatestMessage],
  );

  const handleOpenMediaPreview = useCallback(
    (media: PreviewMediaState) => {
      setPreviewZoom(1);
      setPreviewMedia(media);
    },
    [setPreviewMedia, setPreviewZoom],
  );

  const handleToggleMessageMenu = useCallback(
    (messageId: string) => {
      setActiveMessageMenuId(activeMessageMenuId === messageId ? null : messageId);
    },
    [activeMessageMenuId, setActiveMessageMenuId],
  );

  const handleToggleReactionPicker = useCallback(
    (messageId: string) => {
      setActiveReactionPickerMessageId(
        activeReactionPickerMessageId === messageId ? null : messageId,
      );
    },
    [activeReactionPickerMessageId, setActiveReactionPickerMessageId],
  );

  const messageGroups = useMemo(() => {
    const groups = new Map<string, ChatMessage[]>();
    messages.forEach((message) => {
      const key = toConversationDateLabel(message.createdAt);
      const previous = groups.get(key) ?? [];
      groups.set(key, [...previous, message]);
    });

    return [...groups.entries()].map(([label, entries]) => ({ label, entries }));
  }, [messages]);

  const conversationSearchMatches = useMemo(() => {
    const query = conversationSearchQuery.trim().toLowerCase();
    if (!query) return [];
    return messages.filter((message) => {
      const searchableText = [
        message.content,
        message.caption,
        extractMessageAssetUrl(message) ? getMediaFileName(message) : "",
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return searchableText.includes(query);
    });
  }, [conversationSearchQuery, messages]);

  const activeConversationSearchMessageId =
    conversationSearchMatches[activeConversationSearchIndex]?.id ?? null;

  const navigateConversationSearch = useCallback(
    (direction: 1 | -1) => {
      setActiveConversationSearchIndex((current) => {
        const total = conversationSearchMatches.length;
        if (total === 0) return 0;
        return (current + direction + total) % total;
      });
    },
    [conversationSearchMatches.length, setActiveConversationSearchIndex],
  );

  useEffect(() => {
    setActiveConversationSearchIndex(0);
  }, [conversationSearchQuery, selectedConversation?.id, setActiveConversationSearchIndex]);

  useEffect(() => {
    if (!activeConversationSearchMessageId) return;
    const escapedId =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(activeConversationSearchMessageId)
        : activeConversationSearchMessageId.replace(/["\\]/g, "\\$&");
    const target = document.querySelector<HTMLElement>(`[data-message-id="${escapedId}"]`);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeConversationSearchMessageId]);

  const slashSuggestions = useMemo(
    () => (slashMenuDismissed ? [] : buildSlashOptions(quickReplies, messageInput, quickReplySourceTab)),
    [messageInput, quickReplies, quickReplySourceTab, slashMenuDismissed],
  );

  const isInterventionNeeded = useMemo(() => {
    if (!selectedConversation) return false;
    const tags = Array.isArray(selectedConversation.tags) ? selectedConversation.tags : [];
    const status = String(selectedConversation.status || "").toLowerCase();
    const funnelStage = String((selectedConversation as any).funnel_stage || (selectedConversation as any).funnelStage || "").toLowerCase();
    return (
      tags.some((t) => {
        const lower = String(t).toLowerCase();
        return (
          lower.includes("intervencao") ||
          lower.includes("intervenção") ||
          lower.includes("precisa_humano") ||
          lower.includes("delirio") ||
          lower.includes("delírio") ||
          lower.includes("atencao_humana") ||
          lower.includes("atenção_humana") ||
          lower.includes("needs_human")
        );
      }) ||
      status === "intervencao_humana" ||
      status === "pending_human" ||
      status === "needs_human" ||
      funnelStage === "intervencao_humana" ||
      funnelStage === "precisa_humano" ||
      Boolean((selectedConversation as any).needsHuman || (selectedConversation as any).needs_human)
    );
  }, [selectedConversation]);

  useEffect(() => {
    setActiveSlashIndex(0);
  }, [slashSuggestions.length]);

  return (
    <Popover open={showEmojiPicker} onOpenChange={setShowEmojiPicker}>
    <div className="flex flex-1 flex-col h-full min-w-0 overflow-hidden relative bg-background">
      {selectedConversation ? (
        <div className="flex flex-1 flex-col h-full min-w-0 overflow-hidden">
          <ChatHeaderBar
            statusBadges={
              isInterventionNeeded ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-600 text-white border border-red-400 animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.7)] shrink-0">
                  <WarningCircle weight="fill" className="h-3 w-3 text-white" />
                  ATENÇÃO HUMANA
                </span>
              ) : null
            }
            contactName={(() => {
              const fullTitle = (selectedConversation.name || "").trim();
              const rawContact = (selectedConversation.contactName || "").trim();
              const rawName = (fullTitle && (fullTitle.length > rawContact.length || !rawContact))
                ? fullTitle
                : (rawContact || fullTitle);
              const rawPhone = (selectedConversation.phone || "").trim();
              const isLidName =
                rawName.includes("@lid") ||
                (/^\d{14,16}$/.test(rawName.replace(/@.*$/, "")) && !rawName.startsWith("55"));
              if (isLidName) {
                const cleanPhoneDigits = rawPhone.replace(/@.*$/, "").replace(/\D/g, "");
                if (rawPhone && !rawPhone.includes("@lid") && cleanPhoneDigits.length >= 10 && cleanPhoneDigits.length <= 13) {
                  return formatPhoneNumber(rawPhone);
                }
                if (fullTitle && !fullTitle.includes("@lid")) return fullTitle;
                return formatPhoneNumber(rawName);
              }
              const cleaned = rawName.replace(/@s\.whatsapp\.net.*/, "").trim();
              const digitsOnly = cleaned.replace(/\D/g, "");
              if (digitsOnly.length >= 10 && (digitsOnly === cleaned || cleaned.startsWith("+") || cleaned.startsWith("55"))) {
                return formatPhoneNumber(cleaned);
              }
              return cleaned || fullTitle || (rawPhone ? formatPhoneNumber(rawPhone) : "Contato");
            })()}
            avatar={activeChatAvatar || ""}
            tags={selectedConversation.tags ?? []}
            initials={getInitials(selectedConversation.name || selectedConversation.contactName || "C")}
            isMobile={isMobile}
            onBack={onBack ?? (() => setShowLeadPanel(false))}
            onContactClick={() => {
              setLeadDrawerOpen(true);
            }}
            phoneLabel={(() => {
              if (!selectedConversation) return undefined;
              const mapped = (selectedConversation as any).mapped_phone || (selectedConversation as any).mappedPhone;
              if (mapped) return formatPhoneNumber(mapped);
              const rawPhone = (selectedConversation.phone || "").trim();
              const cleanPhoneDigits = rawPhone.replace(/@.*$/, "").replace(/\D/g, "");
              if (
                rawPhone &&
                !rawPhone.includes("@lid") &&
                !(cleanPhoneDigits.length >= 14 && cleanPhoneDigits.length <= 16 && !cleanPhoneDigits.startsWith("55"))
              ) {
                return formatPhoneNumber(rawPhone);
              }
              if (cleanPhoneDigits) {
                return `ID WhatsApp: ${cleanPhoneDigits}`;
              }
              return undefined;
            })()}
            lastSeenLabel={selectedConversation ? formatConversationTimestamp((selectedConversation as any).lastMessageAt || (selectedConversation as any).lastInteractionAt || (selectedConversation as any).timestamp || selectedConversation.updatedAt) : undefined}
            statusLabel={
              isTyping === "recording"
                ? "gravando áudio..."
                : (isTyping === "composing" || isTyping === true)
                  ? "digitando..."
                  : (selectedConversation?.status === "online" ||
                     (selectedConversation as any)?.status === "available" ||
                     (selectedConversation as any)?.presence === "online" ||
                     (selectedConversation as any)?.presence === "available" ||
                     (selectedConversation as any)?.isOnline === true)
                    ? "online"
                    : undefined
            }
            rightActions={
              <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                {/* 1. Buscar */}
                {headerActionsConfig.search && (
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setConversationSearchOpen(true)}
                          className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors border border-border/40 select-none cursor-pointer bg-background/50"
                          title="Buscar na conversa"
                          aria-label="Buscar na conversa"
                        >
                          <MagnifyingGlass className="h-4 w-4" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="text-xs">
                        Buscar na conversa
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {/* 2. Gerar Ficha */}
                {headerActionsConfig.sheet && (
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          disabled={generatingSheet}
                          onClick={handleGenerateSheet}
                          className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors border border-border/40 select-none cursor-pointer bg-background/50 disabled:opacity-50"
                          title={generatingSheet ? "Gerando ficha..." : "Gerar Ficha com IA"}
                          aria-label="Gerar Ficha"
                        >
                          {generatingSheet ? (
                            <CircleNotch className="h-4 w-4 animate-spin text-muted-foreground" />
                          ) : (
                            <FileText className="h-4 w-4" />
                          )}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="text-xs">
                        {generatingSheet ? "Gerando ficha..." : "Gerar Ficha com IA"}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {/* 2.5 Pedidos WhatsApp Commerce */}
                {headerActionsConfig.orders && (
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setIsCustomerOrdersOpen(true)}
                          className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors border border-border/40 select-none cursor-pointer bg-background/50 relative"
                          title="Abrir pedidos recebidos do catálogo WhatsApp"
                          aria-label="Pedidos WhatsApp"
                        >
                          <ShoppingBag className="h-4 w-4" />
                          {pendingOrdersCount > 0 && (
                            <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[9px] font-bold">
                              {pendingOrdersCount}
                            </span>
                          )}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="text-xs">
                        Pedidos do Catálogo ({pendingOrdersCount})
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {/* 3. Transferir */}
                {headerActionsConfig.transfer && aiAgents && aiAgents.length > 0 && handleSetConversationAgent ? (
                  <DropdownMenu>
                    <TooltipProvider delayDuration={150}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors border border-border/40 select-none cursor-pointer bg-background/50"
                              title="Transferir atendimento para outro atendente"
                              aria-label="Transferir atendimento"
                            >
                              <ArrowsLeftRight className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="text-xs">
                          Transferir Atendimento
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <DropdownMenuContent align="end" className="w-56 bg-popover/95 border-border/80 text-popover-foreground">
                      <div className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground border-b border-border/40">
                        Transferir para:
                      </div>
                      <DropdownMenuItem
                        className="text-xs cursor-pointer py-1.5 gap-2"
                        onClick={() => void handleSetConversationAgent("")}
                      >
                        <Robot className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>Padrão da conexão</span>
                      </DropdownMenuItem>
                      {aiAgents.map((agent) => (
                        <DropdownMenuItem
                          key={agent.id || agent.name}
                          className="text-xs cursor-pointer py-1.5 gap-2"
                          onClick={() => void handleSetConversationAgent(agent.name)}
                        >
                          <UserCircle className="h-3.5 w-3.5 text-emerald-400" />
                          <span>{agent.name}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}

                {/* 4. Pop-up de Disparos */}
                {headerActionsConfig.broadcast && (
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setIsDisparoModalOpen(true)}
                          className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors border border-border/40 select-none cursor-pointer bg-background/50"
                          title="Abrir Pop-up de Disparos para este contato"
                          aria-label="Abrir Pop-up de Disparos"
                        >
                          <Megaphone className="h-4 w-4" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="text-xs">
                        Pop-up de Disparos
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {/* 5. Finalizar */}
                {headerActionsConfig.finalize && (
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => {
                            handleArchiveSelectedConversation();
                          }}
                          className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors border border-border/40 select-none cursor-pointer bg-background/50"
                          title="Finalizar atendimento"
                          aria-label="Finalizar atendimento"
                        >
                          <CheckCircle className="h-4 w-4" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="text-xs">
                        Finalizar Atendimento
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {/* 6. Menu adicional (...) */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/80 border border-border/40 shrink-0"
                      title="Menu adicional"
                      aria-label="Opções adicionais"
                    >
                      <DotsThreeVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem
                      className="flex items-center gap-2 text-xs cursor-pointer text-foreground hover:bg-muted"
                      onClick={() => setIsHeaderActionsDialogOpen(true)}
                    >
                      <Gear className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>Personalizar Ações Rápidas (Admin)</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="flex items-center gap-2 text-xs cursor-pointer text-emerald-400 hover:bg-emerald-500/10 focus:bg-emerald-500/10"
                      onClick={() => setIsDisparoModalOpen(true)}
                    >
                      <Megaphone className="h-3.5 w-3.5 text-emerald-400" weight="fill" />
                      <span>Pop-up de Disparos</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="flex items-center gap-2 text-xs cursor-pointer text-foreground hover:bg-muted"
                      onClick={() => {
                        handleClearSelectedConversation();
                      }}
                    >
                      <Trash className="h-3.5 w-3.5" />
                      <span>Limpar conversa</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="flex items-center gap-2 text-xs cursor-pointer text-foreground hover:bg-muted"
                      onClick={() => {
                        const isArchived = archivedChatIds.includes(selectedConversation.id) || String(selectedConversation.status).toLowerCase() === 'archived';
                        if (isArchived) {
                          handleUnarchiveSelectedConversation();
                        } else {
                          handleArchiveSelectedConversation();
                        }
                      }}
                    >
                      {(archivedChatIds.includes(selectedConversation.id) || String(selectedConversation.status).toLowerCase() === 'archived') ? (
                        <>
                          <CaretLeft className="h-3.5 w-3.5" />
                          <span>Desarquivar conversa</span>
                        </>
                      ) : (
                        <>
                          <CaretRight className="h-3.5 w-3.5" />
                          <span>Arquivar conversa</span>
                        </>
                      )}
                    </DropdownMenuItem>
                    {selectedConversation.isBlocked ? (
                      <DropdownMenuItem
                        className="flex items-center gap-2 text-xs cursor-pointer text-green-500 hover:bg-green-500/10 focus:bg-green-500/10 focus:text-green-500"
                        onClick={() => {
                          handleUnblockContact();
                        }}
                      >
                        <Check className="h-3.5 w-3.5 text-green-500" />
                        <span>Desbloquear contato</span>
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem
                        className="flex items-center gap-2 text-xs cursor-pointer text-destructive hover:bg-destructive/10 focus:bg-destructive/10 focus:text-destructive"
                        onClick={() => {
                          handleBlockContact();
                        }}
                      >
                        <Check className="h-3.5 w-3.5 text-destructive" />
                        <span>Bloquear contato</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator className="border-t border-border/40 my-1" />
                    <DropdownMenuItem
                      className="flex items-center gap-2 text-xs cursor-pointer text-emerald-400 hover:bg-emerald-500/10 focus:bg-emerald-500/10"
                      onClick={handleGenerateSheet}
                    >
                      <FileIcon className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Gerar ficha IA</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* Painel button (Mobile/Tablet Sheet OR Split Desktop Lateral Toggle) */}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 xl:w-auto xl:px-2.5 rounded-lg text-xs font-medium text-foreground hover:bg-muted flex items-center justify-center gap-1.5 transition-colors border border-border/40 shrink-0"
                  onClick={() => {
                    if (isTabletLayout || isMobile) {
                      setShowLeadPanel(true);
                    } else {
                      setRightPanelCollapsed((prev) => !prev);
                    }
                  }}
                  title="Alternar painel de atendimento e ferramentas"
                  aria-label="Abrir painel da conversa"
                >
                  <Info className="h-4 w-4 text-primary shrink-0" weight="bold" />
                  <span className="hidden xl:inline text-xs font-semibold">Painel</span>
                </Button>
              </div>
            }
          />

          {/* Pop-up Modal Unificado do Lead ao clicar no avatar ou nome */}
          <LeadDrawer
            lead={
              leadDrawerOpen && selectedConversation
                ? {
                    id: String(selectedConversation.id),
                    conversationId: String(selectedConversation.id),
                    name: selectedConversation.contactName || selectedConversation.name || "Contato",
                    phone: (selectedConversation as any).mapped_phone || selectedConversation.phone || (selectedConversation as any).contactPhone || "",
                    mappedPhone: (selectedConversation as any).mapped_phone || "",
                    avatarUrl: activeChatAvatar || selectedConversation.avatar || (selectedConversation as any).profilePictureUrl,
                    temperature: (selectedConversation as any).lead_temperature || (selectedConversation as any).temperature || "cold",
                    funnelStage: selectedConversation.funnel_stage || (selectedConversation as any).funnelStage || "new_lead",
                    tags: Array.isArray(selectedConversation.tags) ? selectedConversation.tags : [],
                    status: selectedConversation.status,
                    lastMessage: selectedConversation.lastMessage,
                    updatedAt: selectedConversation.updatedAt,
                    sessionId: selectedConversation.sessionId,
                    notes: (selectedConversation as any).notes || "",
                    leadIntent: (selectedConversation as any).lead_intent || (selectedConversation as any).leadIntent || "",
                    leadConfidence: typeof (selectedConversation as any).lead_confidence === "number" ? Number((selectedConversation as any).lead_confidence) : undefined,
                    nextAction: (selectedConversation as any).next_action || (selectedConversation as any).nextAction || "",
                    lastMessageAt: (selectedConversation as any).lastMessageAt || (selectedConversation as any).lastInteractionAt || (selectedConversation as any).timestamp || selectedConversation.updatedAt,
                    createdAt: (selectedConversation as any).created_at || (selectedConversation as any).createdAt,
                    channelName: selectedConversation.sessionId || (selectedConversation as any).session_id || "main",
                  }
                : null
            }
            onClose={() => setLeadDrawerOpen(false)}
            onUpdateLead={handleUpdateLeadInChat}
            fromInbox
          />

          {isInterventionNeeded && (
            <div className="bg-red-500/15 border-b border-red-500/30 px-3 sm:px-4 py-2 flex items-center justify-between gap-2 text-xs text-red-100 backdrop-blur-sm animate-pulse">
              <div className="flex items-center gap-2 min-w-0">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-90" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600 shadow-[0_0_8px_rgba(239,68,68,0.9)]" />
                </span>
                <span className="truncate text-xs">
                  <strong className="text-red-200">Intervenção Humana Necessária:</strong> A IA pausou as respostas para evitar informações incorretas ou repetições. Assuma o atendimento pelo chat abaixo.
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[10px] font-semibold border-red-400/50 hover:bg-red-500/20 text-white shrink-0"
                onClick={() => void handleSetConversationAiEnabled(true)}
              >
                Reativar IA
              </Button>
            </div>
          )}

          {conversationSearchOpen && (
            <div className="flex items-center gap-2 border-b border-border bg-card/70 px-3 py-2">
              <div className="relative min-w-0 flex-1">
                <MagnifyingGlass className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={conversationSearchInputRef}
                  value={conversationSearchQuery}
                  onChange={(event) => setConversationSearchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") navigateConversationSearch(event.shiftKey ? -1 : 1);
                    if (event.key === "Escape") {
                      setConversationSearchOpen(false);
                      setConversationSearchQuery("");
                    }
                  }}
                  placeholder="Buscar nas mensagens..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <span className="w-24 text-center text-[11px] tabular-nums text-muted-foreground">
                {conversationSearchMatches.length > 0
                  ? `${activeConversationSearchIndex + 1} de ${conversationSearchMatches.length}`
                  : conversationSearchQuery.trim()
                    ? "0 resultados"
                    : "Digite para buscar"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => navigateConversationSearch(-1)}
                disabled={conversationSearchMatches.length === 0}
                title="Resultado anterior"
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => navigateConversationSearch(1)}
                disabled={conversationSearchMatches.length === 0}
                title="Próximo resultado"
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => {
                  setConversationSearchOpen(false);
                  setConversationSearchQuery("");
                }}
                title="Fechar busca"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

          {/* Connection & Realtime Status Banners */}
          {inboxRuntimeState === "DEGRADED" && !dismissedBanners["degraded"] && (
            <div className="border-b border-yellow-500/20 bg-yellow-500/10 px-3 py-1 flex items-center justify-between gap-2 text-[11px] text-yellow-400 select-none animate-fade-in shrink-0">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="relative flex h-1.5 w-1.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yellow-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-yellow-500"></span>
                </span>
                <span className="truncate">Conexão degradada. Sincronização automática ativa.</span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedBanners((prev) => ({ ...prev, degraded: true }))}
                className="text-yellow-400/70 hover:text-yellow-300 p-0.5 rounded shrink-0 transition-colors"
                aria-label="Dispensar aviso de conexão degradada"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {inboxRuntimeState === "OFFLINE" && !dismissedBanners["offline"] && (
            <div className="border-b border-red-500/20 bg-red-500/10 px-3 py-1 flex items-center justify-between gap-2 text-[11px] text-red-400 select-none shrink-0 animate-fade-in">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="relative flex h-1.5 w-1.5 shrink-0">
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-red-500"></span>
                </span>
                <span className="truncate">Servidor offline. Exibindo dados locais.</span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedBanners((prev) => ({ ...prev, offline: true }))}
                className="text-red-400/70 hover:text-red-300 p-0.5 rounded shrink-0 transition-colors"
                aria-label="Dispensar aviso de servidor offline"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {(inboxRuntimeState === "WHATSAPP_OFFLINE" || !isWhatsappConnected) && !dismissedBanners["wa_offline"] && (
            <div className="border-b border-amber-500/25 bg-amber-500/10 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-300 select-none shrink-0 animate-fade-in">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="relative flex h-1.5 w-1.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-500"></span>
                </span>
                <span className="truncate font-medium" title="WhatsApp desconectado · Mensagens salvas com segurança no banco.">WhatsApp desconectado · Mensagens salvas no banco.</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isReconnectingSession}
                  className="h-6 rounded px-2.5 text-[10px] font-semibold bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 hover:text-emerald-200 transition-all"
                  onClick={handleReconnectWhatsApp}
                >
                  {isReconnectingSession ? "Reconectando..." : "Reconectar"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 rounded px-2.5 text-[10px] font-semibold bg-amber-500/10 border-amber-500/20 text-amber-400 hover:bg-amber-500/20 hover:text-amber-300 transition-all"
                  onClick={() => navigate("/connections")}
                >
                  Conectar Outro
                </Button>
                <button
                  type="button"
                  onClick={() => setDismissedBanners((prev) => ({ ...prev, wa_offline: true }))}
                  className="text-amber-400/70 hover:text-amber-300 p-0.5 rounded transition-colors"
                  aria-label="Dispensar aviso de WhatsApp desconectado"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {aiRuntime?.globalEnabled === false && selectedConversation && !dismissedBanners["ai_paused"] && (
            <div className="border-b border-emerald-300 dark:border-primary/20 bg-emerald-50 text-emerald-950 dark:bg-primary/5 dark:text-foreground px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] select-none shrink-0 animate-fade-in">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <Robot className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="truncate">
                  Automação pausada na loja. Você pode responder manualmente.
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDismissedBanners((prev) => ({ ...prev, ai_paused: true }))}
                  className="text-muted-foreground hover:text-foreground p-0.5 rounded shrink-0 transition-colors"
                  aria-label="Dispensar aviso de automação pausada"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {pendingBackgroundUpdates > 0 && (
            <div className="border-b border-border bg-muted/40 px-4 py-2">
              <div className="mx-auto flex max-w-3xl items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {pendingBackgroundUpdates === 1
                    ? "Nova mensagem disponível em segundo plano."
                    : `${pendingBackgroundUpdates} novas mensagens disponíveis em segundo plano.`}
                </p>
                <Button type="button" size="sm" variant="ghost" onClick={applyPendingBackgroundUpdates}>
                  Atualizar chat
                </Button>
              </div>
            </div>
          )}



          {activeFlowData && selectedConversation && matchesConversationFlow(activeFlowData, { conversationId: selectedConversation.id, sessionId: selectedConversation.sessionId, phone: selectedConversation.phone }) && (
            <FlowExecutionBanner key={selectedConversation.id} flowData={activeFlowData} onCancelFlow={() => setActiveFlowData(null)} />
          )}

          {contextCapsule?.active && (
            <div className="border-b border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-1.5 text-xs shrink-0">
              <div className="mx-auto max-w-3xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500 shrink-0">
                      <ShieldCheck className="h-3.5 w-3.5" weight="fill" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground">Token de Contexto Cripto ativo</span>
                        <Badge variant="secondary" className="text-[10px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          {contextCapsule.prunedMessagesCount} mensagens (&gt;30d) compactadas · {contextCapsule.byteLength} B
                        </Badge>
                      </div>
                      {contextCapsule.summary && !contextCapsuleExpanded && (
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">{contextCapsule.summary}</p>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2.5 text-[11px] text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                    onClick={() => setContextCapsuleExpanded((prev) => !prev)}
                  >
                    {contextCapsuleExpanded ? "Ocultar" : "Ver contexto"}
                  </Button>
                </div>

                {contextCapsuleExpanded && (
                  <div className="mt-2 pt-2 border-t border-emerald-500/20 space-y-2 text-[11px] max-h-52 overflow-y-auto pr-1">
                    {(contextCapsule.from || contextCapsule.to) && (
                      <p className="text-muted-foreground">
                        <span className="font-semibold text-foreground">Período selado:</span>{" "}
                        {contextCapsule.from ? contextCapsule.from.slice(0, 10) : "?"} até{" "}
                        {contextCapsule.to ? contextCapsule.to.slice(0, 10) : "?"} · Estágio:{" "}
                        <span className="font-medium text-foreground">{contextCapsule.stage}</span> · Intenção:{" "}
                        <span className="font-medium text-foreground">{contextCapsule.intent}</span>
                      </p>
                    )}

                    {Object.keys(contextCapsule.commercial || {}).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(contextCapsule.commercial).map(([k, v]) => (
                          <Badge key={k} variant="outline" className="text-[10px] border-emerald-500/30 bg-background/60">
                            {k}: {v}
                          </Badge>
                        ))}
                      </div>
                    )}

                    {Object.values(contextCapsule.facts || {}).length > 0 && (
                      <div className="space-y-1">
                        <p className="font-semibold text-foreground">Fatos preservados:</p>
                        <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
                          {Object.values(contextCapsule.facts).slice(0, 8).map((fact, idx) => (
                            <li key={idx}>
                              <span className="font-medium text-foreground">{fact.label || "Dado"}:</span> {fact.value}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {contextCapsule.highlights?.length > 0 && (
                      <div className="space-y-1">
                        <p className="font-semibold text-foreground">Destaques históricos preservados:</p>
                        <div className="space-y-1">
                          {contextCapsule.highlights.map((h, idx) => (
                            <div key={idx} className="rounded-md bg-background/60 border border-border/60 px-2 py-1 text-muted-foreground">
                              <span className="font-semibold text-foreground">
                                [{h.d || "hist"} {h.r === "a" ? "Atendente/IA" : "Cliente"}]:
                              </span>{" "}
                              {h.t}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1 chat-area-bg">
            <div
              key={selectedConversation?.id}
              ref={messagesScrollRef}
              className={cn(
                "mx-auto max-w-3xl space-y-3 p-4 pb-24 md:pb-16 animate-conversation-swap",
                isDraggingFiles && "rounded-xl border border-dashed border-primary p-3",
              )}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFiles(false);
                if (e.dataTransfer.files.length > 0) {
                  const fakeEvent = {
                    target: { files: e.dataTransfer.files },
                  };
                  handleAttachFiles(fakeEvent);
                }
              }}
            >
              <div ref={loadMoreTriggerRef} className="h-1 w-full" aria-hidden />
              {messages.length > 0 && (
                <div className="flex flex-col items-center gap-1 py-1">
                  <Button type="button" variant="ghost" size="sm" disabled={loadingOlderMessages || historySyncStatus === "requesting"} onClick={() => void handleLoadOlderMessages()}>
                    {loadingOlderMessages || historySyncStatus === "requesting"
                      ? "Buscando mensagens anteriores…"
                      : "Carregar mensagens anteriores"}
                  </Button>
                  {historySyncStatus === "imported" && <p role="status" className="text-xs text-muted-foreground">Novas mensagens históricas foram sincronizadas.</p>}
                </div>
              )}
              {isDraggingFiles && <p className="text-xs text-muted-foreground">Solte arquivos aqui para anexar.</p>}

              {messagesLoadFailed && messages.length > 0 && (
                <div className="rounded-lg border border-border bg-card p-3 text-center">
                  <p className="text-sm text-muted-foreground">
                    Falha temporária ao atualizar mensagens. Mantendo os últimos dados em tela.
                  </p>
                  <Button type="button" variant="outline" size="sm" className="mt-3" onClick={handleRetryMessages}>
                    Tentar novamente
                  </Button>
                </div>
              )}

              {loadingMessages ? (
                <div className="space-y-4 animate-fade-in">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton
                      key={i}
                      className={cn("h-14 rounded-2xl", i % 2 === 0 ? "w-3/4" : "ml-auto w-1/2")}
                    />
                  ))}
                </div>
              ) : messages.length === 0 ? (
                messagesLoadFailed ? (
                  <div className="flex flex-col items-center justify-center py-16 animate-fade-in">
                    <p className="text-sm text-muted-foreground">Não foi possível carregar as mensagens.</p>
                    <Button type="button" variant="outline" size="sm" className="mt-3" onClick={handleRetryMessages}>
                      Tentar novamente
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-16 gap-3 animate-fade-in">
                    <div className="rounded-2xl bg-muted/30 p-4 ring-1 ring-border/40">
                      <ChatCircleDots className="h-8 w-8 text-muted-foreground/40" />
                    </div>
                    <div className="text-center">
                      <p className="text-sm font-semibold text-foreground">Nenhuma mensagem nesta conversa</p>
                      <p className="mt-1 text-xs text-muted-foreground/70">O WhatsApp só permite buscar mensagens anteriores a partir de uma mensagem já conhecida nesta conversa.</p>
                    </div>
                  </div>
                )
              ) : (
                <div className="animate-fade-in">
                  {messageGroups.map((group) => (
                    <div key={group.label} className="space-y-3 mb-3">
                      <div className="flex justify-center">
                        <Badge variant="secondary" className="text-[10px]">
                          {group.label}
                        </Badge>
                      </div>
                      {group.entries.map((message) => (
                        <MessageRow
                          key={message.id}
                          message={message}
                          reaction={messageReactions[message.id]}
                          onReact={handleReactMessage}
                          onOpenMediaPreview={handleOpenMediaPreview}
                          isMenuOpen={activeMessageMenuId === message.id}
                          isReactionPickerOpen={activeReactionPickerMessageId === message.id}
                          onToggleMenu={handleToggleMessageMenu}
                          onToggleReactionPicker={handleToggleReactionPicker}
                          onCopyMessage={handleCopyMessage}
                          onReplyMessage={handleReplyMessage}
                          onForwardMessage={handleForwardMessage}
                          onDeleteMessage={handleDeleteMessage}
                          onDownloadMedia={handleDownloadMedia}
                          onToggleAudio={handleToggleAudioPlayback}
                          isAudioLoading={loadingAudioMessageId === message.id}
                          isAudioPlaying={playingAudioMessageId === message.id}
                          audioProgress={playingAudioMessageId === message.id ? audioProgress : 0}
                          audioDuration={playingAudioMessageId === message.id ? audioDuration : 0}
                          backendOnline={inboxRuntimeState !== "OFFLINE"}
                          searchQuery={conversationSearchQuery}
                          isActiveSearchMatch={activeConversationSearchMessageId === message.id}
                          onOpenProductDetails={handleOpenProductDetails}
                          onOpenOrdersDrawer={() => setIsCustomerOrdersOpen(true)}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              )}

            </div>
          </ScrollArea>

          <NewMessagesBanner
            unseenRealtimeCount={unseenRealtimeCount}
            onScrollToLatest={scrollToLatestMessage}
          />

          <div
            className={cn(
              "border-t border-border bg-card/95 p-3 md:relative md:p-4 shrink-0",
              isMobile && "fixed inset-x-0 bottom-0 z-30 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
              isMobile && showLeadPanel && "hidden pointer-events-none opacity-0"
            )}
            style={isMobile ? { bottom: `calc(${keyboardOffset}px + env(safe-area-inset-bottom))` } : undefined}
          >
            <div className="mx-auto max-w-3xl space-y-3">
              {selectedConversation?.isBlocked && (
                <div className="flex items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive animate-fade-in mb-2">
                  <div className="flex items-center gap-2">
                    <Warning className="h-4.5 w-4.5 shrink-0" />
                    <span className="text-xs font-medium">Este contato está bloqueado.</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 bg-destructive text-white hover:bg-destructive/95 text-xs font-semibold px-3 rounded-lg"
                    onClick={handleUnblockContact}
                  >
                    Desbloquear
                  </Button>
                </div>
              )}

              {/* Resposta IA Disponível — Componente unificado compacto sobre o composer */}
              {selectedConversation && (
                <ZaiAssistantComposer
                  key={selectedConversation.id}
                  selectedConversation={selectedConversation}
                  messages={messages}
                  handleSendMessage={handleSendMessage}
                  setMessageInput={setMessageInput}
                  messageInputRef={messageInputRef}
                  disabled={!canSendMessages}
                  isOpen={isAiSuggestionOpen}
                  onOpenChange={setIsAiSuggestionOpen}
                  hideDefaultTrigger={true}
                />
              )}

               {((isTyping === "composing" || isTyping === "recording" || isTyping === true) || suggestingResponse) && (
                <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground animate-pulse">
                  <div className="flex space-x-1">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60 animate-bounce"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60 animate-bounce"
                      style={{ animationDelay: "150ms" }}
                    />
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60 animate-bounce"
                      style={{ animationDelay: "300ms" }}
                    />
                  </div>
                  <span>{suggestingResponse ? "IA analisando..." : (isTyping === "recording" ? "gravando áudio..." : "digitando...")}</span>
                </div>
              )}

              {replyingTo && (
                <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/40 p-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-muted-foreground">Respondendo</p>
                    <p className="truncate text-xs">{(replyingTo.caption ?? replyingTo.content ?? "Mensagem").trim()}</p>
                  </div>
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setReplyingTo(null)}>
                    Cancelar
                  </Button>
                </div>
              )}

              {attachments.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {attachments.map((attachment) => (
                    <div key={attachment.id} className="relative rounded-lg border border-border bg-muted/40 p-2">
                      <p className="truncate text-xs font-medium">{attachment.file.name}</p>
                      {attachment.mediaType === "image" && (
                        <img
                          src={attachment.previewUrl}
                          alt={attachment.file.name}
                          className="mt-2 h-20 w-full rounded object-cover"
                        />
                      )}
                      {attachment.mediaType === "video" && (
                        <video src={attachment.previewUrl} className="mt-2 h-20 w-full rounded object-cover" />
                      )}
                      {attachment.mediaType === "audio" && (
                        <audio src={attachment.previewUrl} controls className="mt-2 w-full" />
                      )}
                      {attachment.mediaType === "file" && <FileIcon className="mt-2 h-8 w-8 text-muted-foreground" />}
                      {(attachment.mediaType === "image" || attachment.mediaType === "video") && (
                        <div className="mt-2">
                          <input
                            type="text"
                            placeholder="Legenda..."
                            value={attachment.caption || ""}
                            onChange={(e) => updateAttachmentCaption?.(attachment.id, e.target.value)}
                            className="w-full text-[10px] bg-background/50 rounded border border-border/30 px-2 py-1 text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => removeAttachment(attachment.id)}
                        className="absolute right-1 top-1 rounded-md bg-background p-1 text-muted-foreground md:hover:text-foreground"
                      >
                        <Trash className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {!selectedConversation?.isBlocked && canSendMessages && !isRecording && (() => {
                const whatsappReplies = quickReplies.filter((qr) => qr.source === "whatsapp");
                const systemReplies = quickReplies.filter((qr) => qr.source !== "whatsapp");
                const visibleList = quickReplySourceTab === "whatsapp"
                  ? whatsappReplies
                  : quickReplySourceTab === "system"
                    ? systemReplies
                    : quickReplies;

                const barToneClass =
                  quickReplySourceTab === "whatsapp"
                    ? "border-emerald-500/45 bg-emerald-500/10"
                    : quickReplySourceTab === "system"
                      ? "border-indigo-500/45 bg-indigo-500/10"
                      : "border-border/50 bg-muted/20";

                return (
                  <div
                    data-testid="quick-replies-bar"
                    className={cn(
                      "flex flex-col gap-1.5 rounded-xl border px-2 py-1.5 mb-1 select-none w-full max-w-full transition-colors duration-150",
                      barToneClass,
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1" role="tablist" aria-label="Origem das respostas rápidas">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={quickReplySourceTab === "all"}
                          onClick={() => setQuickReplySourceTab("all")}
                          className={cn(
                            "px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all",
                            quickReplySourceTab === "all"
                              ? "bg-foreground text-background border-foreground shadow-xs"
                              : "bg-background/60 text-muted-foreground border-border/60 hover:text-foreground",
                          )}
                        >
                          Todos ({quickReplies.length})
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={quickReplySourceTab === "whatsapp"}
                          onClick={() => setQuickReplySourceTab("whatsapp")}
                          className={cn(
                            "px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all flex items-center gap-1",
                            quickReplySourceTab === "whatsapp"
                              ? "bg-emerald-600 text-white border-emerald-400 shadow-xs"
                              : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/20",
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          WhatsApp ({whatsappReplies.length})
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={quickReplySourceTab === "system"}
                          onClick={() => setQuickReplySourceTab("system")}
                          className={cn(
                            "px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all flex items-center gap-1",
                            quickReplySourceTab === "system"
                              ? "bg-indigo-600 text-white border-indigo-400 shadow-xs"
                              : "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/35 hover:bg-indigo-500/20",
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          ZAI ({systemReplies.length})
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={syncingWaReplies}
                          onClick={() => void handleSyncWhatsappQuickReplies(true)}
                          title="Detectar respostas rápidas do WhatsApp conectado"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors"
                        >
                          <ArrowsClockwise className={cn("h-3 w-3", syncingWaReplies && "animate-spin")} />
                          {syncingWaReplies ? "Detectando..." : "Detectar WA"}
                        </button>
                        <button
                          type="button"
                          className="px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:underline"
                          onClick={() => {
                            setRightPanelTab("qr");
                            setRightPanelCollapsed(false);
                            if (isTabletLayout || isMobile) setShowLeadPanel(true);
                          }}
                        >
                          Gerenciar
                        </button>
                      </div>
                    </div>

                    {visibleList.length > 0 ? (
                      <div
                        ref={quickReplyCarouselRef}
                        data-testid="quick-replies-carousel"
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          const el = quickReplyCarouselRef.current;
                          if (!el) return;
                          quickReplyDragRef.current = {
                            isDown: true,
                            startX: e.clientX,
                            scrollLeft: el.scrollLeft,
                            hasDragged: false,
                          };
                        }}
                        onMouseMove={(e) => {
                          const drag = quickReplyDragRef.current;
                          if (!drag.isDown) return;
                          const dx = e.clientX - drag.startX;
                          if (Math.abs(dx) > 4) {
                            drag.hasDragged = true;
                          }
                          if (drag.hasDragged && quickReplyCarouselRef.current) {
                            e.preventDefault();
                            quickReplyCarouselRef.current.scrollLeft = drag.scrollLeft - dx;
                          }
                        }}
                        onMouseUp={() => {
                          quickReplyDragRef.current.isDown = false;
                          window.setTimeout(() => {
                            quickReplyDragRef.current.hasDragged = false;
                          }, 0);
                        }}
                        onMouseLeave={() => {
                          quickReplyDragRef.current.isDown = false;
                          window.setTimeout(() => {
                            quickReplyDragRef.current.hasDragged = false;
                          }, 0);
                        }}
                        onClickCapture={(e) => {
                          if (quickReplyDragRef.current.hasDragged) {
                            e.preventDefault();
                            e.stopPropagation();
                            quickReplyDragRef.current.hasDragged = false;
                          }
                        }}
                        onWheel={(e) => {
                          const el = quickReplyCarouselRef.current;
                          if (!el) return;
                          if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                            el.scrollLeft += e.deltaY;
                          }
                        }}
                        className="grid grid-rows-2 grid-flow-col auto-cols-max gap-1.5 w-full max-w-full overflow-x-auto no-scrollbar select-none cursor-grab active:cursor-grabbing touch-pan-x pt-0.5"
                      >
                        {visibleList.map((item, idx) => {
                          const isWa = item.source === "whatsapp";
                          const labelText = item.title && !looksLikeRawJson(item.title) ? item.title : cleanQuickReplyPreviewText(item);
                          return (
                            <button
                              key={item.id || idx}
                              type="button"
                              data-quick-reply-source={isWa ? "whatsapp" : "system"}
                              title={item.isFlow || item.items?.some(entry => entry.type !== "text") ? "Abrir prévia antes de enviar" : "Inserir no rascunho para revisar"}
                              onClick={() => {
                                if (item.isFlow || (item.steps && item.steps.length > 1) || (item.items && item.items.length > 1) || item.items?.some(entry => entry.type !== "text") || (item as any).mediaUrl) {
                                  setSelectedQuickReplyModal(item);
                                  setIsQuickReplyModalOpen(true);
                                } else {
                                  setMessageInput(getQuickReplyPreviewText(item, { contactName: selectedConversation.contactName, phone: selectedConversation.phone }));
                                  messageInputRef.current?.focus();
                                }
                              }}
                              className={cn(
                                "inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border shadow-xs rounded-full transition-all duration-150 active:scale-95 shrink-0",
                                isWa
                                  ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/25"
                                  : "border-indigo-500/45 bg-indigo-500/15 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-500/25",
                              )}
                            >
                              <span
                                className={cn(
                                  "px-1 py-0.2 rounded text-[9px] font-bold uppercase tracking-tight",
                                  isWa ? "bg-emerald-600/25 text-emerald-700 dark:text-emerald-300" : "bg-indigo-600/25 text-indigo-700 dark:text-indigo-300",
                                )}
                              >
                                {isWa ? "WA" : "ZAI"}
                              </span>
                              <span className="truncate max-w-[180px]">{labelText}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground px-1">
                        {quickReplySourceTab === "whatsapp"
                          ? "Nenhuma resposta rápida do WhatsApp salva ainda. Clique em \"Detectar WA\" ou importe em Gerenciar."
                          : quickReplySourceTab === "system"
                            ? "Nenhuma resposta rápida do ZAI cadastrada ainda."
                            : "Nenhuma resposta rápida cadastrada ainda."}
                      </p>
                    )}
                  </div>
                );
              })()}

              {sending && <p role="status" className="mb-2 flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-primary"><span className="h-2 w-2 animate-pulse rounded-full bg-primary" />Colocando mensagem na fila de envio…</p>}

              <div className="relative flex flex-wrap items-center gap-x-1 gap-y-1.5 w-full">
                {isRecording ? (
                  /* Audio Recording Mode UI */
                  <div className="flex flex-1 items-center justify-between bg-muted/40 rounded-xl px-4 py-1 h-11 border border-border/60 animate-pulse">
                    <div className="flex items-center">
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500"></span>
                      </span>
                      <span className="text-xs font-semibold text-foreground/95 ml-2.5 font-mono">
                        Gravando áudio: {formatPlaybackTime(recordingTime)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 rounded-full text-destructive hover:bg-destructive/10"
                        onClick={handleCancelRecording}
                        title="Descartar gravação"
                      >
                        <Trash className="h-4.5 w-4.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        className="h-8 w-8 rounded-full bg-[#25D366] hover:bg-[#25D366]/90 text-white"
                        onClick={handleToggleRecording}
                        title="Enviar gravação"
                      >
                        <Check className="h-4.5 w-4.5" weight="bold" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  /* Standard Input Mode UI */
                  <>
                    {/* Floating Slash Commands Autocomplete */}
                    {slashSuggestions.length > 0 && (
                      <div className="absolute bottom-full left-0 right-0 z-40 mb-2 max-h-56 overflow-y-auto rounded-xl border border-border/80 bg-popover/95 text-popover-foreground p-1.5 shadow-2xl backdrop-blur-md scrollbar-thin">
                        <div className="px-2.5 py-1 text-[10px] font-bold text-muted-foreground/70 uppercase tracking-wider border-b border-border/40 mb-1 flex items-center justify-between">
                          <span>Comandos & Atalhos Rápidos</span>
                          <span className="text-[9px] font-normal lowercase font-mono">Tab ou Enter para inserir</span>
                        </div>
                        {slashSuggestions.map((item, index) => {
                          const isWa = item.source === "whatsapp";
                          return (
                            <button
                              key={item.cmd + index}
                              type="button"
                              onClick={() => handleSelectSlashSuggestion(item)}
                              className={cn(
                                "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors border-l-2",
                                isWa ? "border-l-emerald-500" : "border-l-indigo-500",
                                index === activeSlashIndex
                                  ? (isWa ? "bg-emerald-600 text-white font-semibold shadow-xs" : "bg-indigo-600 text-white font-semibold shadow-xs")
                                  : "hover:bg-muted/70 text-foreground",
                              )}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span
                                  className={cn(
                                    "font-mono font-bold text-[11px] px-1.5 py-0.5 rounded",
                                    index === activeSlashIndex
                                      ? "bg-white/20 text-white"
                                      : isWa
                                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                                        : "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
                                  )}
                                >
                                  {item.cmd}
                                </span>
                                <span className="truncate opacity-90">{item.text}</span>
                              </div>
                              <span
                                className={cn(
                                  "text-[10px] shrink-0 ml-3 font-medium",
                                  index === activeSlashIndex
                                    ? "text-white/90"
                                    : isWa
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-indigo-600 dark:text-indigo-400",
                                )}
                              >
                                {item.desc}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* 1. Menu de Anexo WhatsApp Web (📎 Paperclip) — À esquerda como WhatsApp Web */}
                    <AttachmentActionMenu
                      disabled={!selectedConversation || !canSendMessages}
                      onAction={handleAttachmentAction}
                      pinnedIds={pinnedIds}
                      onTogglePin={togglePin}
                    />

                    {/* 2. Emojis (😀 Smiley) */}
                    <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 rounded-full flex items-center justify-center shrink-0 text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] transition-colors select-none"
                      aria-label="Abrir emojis"
                      title="Emojis"
                      data-emoji-trigger
                      disabled={!selectedConversation || !canSendMessages}
                    >
                      <Smiley className="h-5 w-5" />
                    </Button>
                    </PopoverTrigger>

                    {/* 3. Catálogo WhatsApp Popover (Controlado pelo isCatalogOpen, abre tanto pelo PIN quanto pelo Menu de Anexo) */}
                    <div
                      className={cn("relative", !pinnedIds.includes("catalogo") && "hidden")}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        togglePin("catalogo");
                      }}
                    >
                      <CatalogSelectorPopover
                        disabled={false}
                        canSendToChat={Boolean(selectedConversation && canSendMessages)}
                        isOpen={isCatalogOpen}
                        onOpenChange={setIsCatalogOpen}
                        hideTrigger={!pinnedIds.includes("catalogo")}
                        onSendProduct={handleSendProductMessage}
                        onSendMultipleProducts={handleSendMultipleProducts}
                        onInsertInComposer={(text) => {
                          setMessageInput((prev) => (prev ? `${prev}\n\n${text}` : text));
                          if (messageInputRef.current) {
                            messageInputRef.current.focus();
                          }
                        }}
                      />
                    </div>

                    {!pinnedIds.includes("catalogo") && (
                      <CatalogSelectorPopover
                        disabled={false}
                        canSendToChat={Boolean(selectedConversation && canSendMessages)}
                        isOpen={isCatalogOpen}
                        onOpenChange={setIsCatalogOpen}
                        hideTrigger={true}
                        onSendProduct={handleSendProductMessage}
                        onSendMultipleProducts={handleSendMultipleProducts}
                        onInsertInComposer={(text) => {
                          setMessageInput((prev) => (prev ? `${prev}\n\n${text}` : text));
                          if (messageInputRef.current) {
                            messageInputRef.current.focus();
                          }
                        }}
                      />
                    )}

                    {/* 4. Botões de Ação Fixados (PIN / HIDE no Rodapé ao lado do Emoji e Catálogo) */}
                    {ACTION_MENU_ITEMS.filter((it) => it.id !== "catalogo" && pinnedIds.includes(it.id)).map((item) => {
                      const Icon = item.icon;
                      return (
                        <Button
                          key={item.id}
                          type="button"
                          variant="ghost"
                          size="icon"
                          className={cn(
                            "h-9 w-9 rounded-full flex items-center justify-center shrink-0 text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] transition-colors select-none"
                          )}
                          aria-label={item.label}
                          title={`${item.label} — Clique com botão direito para ocultar / desafixar`}
                          onClick={() => handleAttachmentAction(item.id)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            togglePin(item.id);
                          }}
                          disabled={!selectedConversation || !canSendMessages}
                        >
                          <Icon className="h-5 w-5" />
                        </Button>
                      );
                    })}

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "h-9 w-9 rounded-full flex items-center justify-center shrink-0 text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] transition-colors select-none",
                        isAiSuggestionOpen && "text-[#e9edef] bg-[#202c33]"
                      )}
                      aria-label="Resposta IA disponível"
                      title="Sugestão de resposta IA"
                      onClick={() => setIsAiSuggestionOpen((prev) => !prev)}
                      disabled={!selectedConversation || !canSendMessages}
                    >
                      <Sparkle className="h-5 w-5" />
                    </Button>

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      accept="*/*"
                      onChange={handleAttachFiles}
                    />

                    <div className="flex flex-1 min-w-[240px] items-end gap-1.5">
                    <textarea
                      ref={messageInputRef}
                      rows={1}
                      placeholder={
                        !canUseBackend
                          ? "Reconectando..."
                          : !isWhatsappConnected
                            ? "WhatsApp offline"
                            : selectedConversation
                              ? "Mensagem..."
                              : "Selecione uma conversa"
                      }
                      className="flex min-h-[40px] max-h-[140px] w-full flex-1 resize-none rounded-2xl border border-input bg-background/90 px-3.5 py-2 sm:py-2.5 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50 scrollbar-none text-foreground leading-snug overflow-y-auto"
                      value={messageInput}
                      disabled={!selectedConversation || !canSendMessages}
                      onChange={(event) => {
                        const val = event.target.value;
                        if (!val.startsWith("/")) {
                          setSlashMenuDismissed(false);
                        } else if (slashMenuDismissed && val.length === 1) {
                          setSlashMenuDismissed(false);
                        }
                        setMessageInput(val);
                        const textarea = event.target;
                        textarea.style.height = "auto";
                        textarea.style.height = `${Math.min(textarea.scrollHeight, 140)}px`;
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const text = e.dataTransfer.getData("text/plain");
                        if (text) {
                          setMessageInput((prev) => (prev ? `${prev} ${text}` : text));
                        }
                      }}
                      onKeyDown={(event) => {
                        if (slashSuggestions.length > 0) {
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            setActiveSlashIndex((prev) => (prev + 1) % slashSuggestions.length);
                            return;
                          }
                          if (event.key === "ArrowUp") {
                            event.preventDefault();
                            setActiveSlashIndex(
                              (prev) => (prev - 1 + slashSuggestions.length) % slashSuggestions.length,
                            );
                            return;
                          }
                          if (event.key === "Enter" || event.key === "Tab") {
                            event.preventDefault();
                            const selected = slashSuggestions[activeSlashIndex];
                            if (selected) {
                              handleSelectSlashSuggestion(selected);
                            }
                            return;
                          }
                          if (event.key === "Escape") {
                            event.preventDefault();
                            setSlashMenuDismissed(true);
                            return;
                          }
                        }

                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          void handleSendMessage();
                          if (messageInputRef.current) {
                            messageInputRef.current.style.height = "auto";
                          }
                        }
                      }}
                    />

                    {messageInput.trim().length === 0 && attachments.length === 0 ? (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className={cn("rounded-full text-muted-foreground hover:text-foreground", MOBILE_TOUCH_TARGET_CLASS)}
                        onClick={handleToggleRecording}
                        disabled={!selectedConversation || !canSendMessages || sending}
                        title="Gravar áudio"
                      >
                        <Microphone className="h-5 w-5" />
                      </Button>
                    ) : (
                      <Button
                        size="icon"
                        className={cn("rounded-full bg-primary text-primary-foreground shadow-xs hover:scale-105 active:scale-95 transition-all duration-150", MOBILE_TOUCH_TARGET_CLASS)}
                        onClick={() => void handleSendMessage()}
                        disabled={!selectedConversation || !canSendMessages || sending}
                        aria-label="Enviar mensagem"
                      >
                        {sending ? (
                          <span className="h-4 w-4 rounded-full border-2 border-primary-foreground border-t-transparent animate-spin" />
                        ) : (
                          <PaperPlaneTilt weight="fill" className="h-5 w-5" />
                        )}
                      </Button>
                    )}
                    </div>
                  </>
                )}

                {showEmojiPicker && (
                  <PopoverContent
                    side="top"
                    align="start"
                    sideOffset={8}
                    collisionPadding={12}
                    onOpenAutoFocus={(event) => event.preventDefault()}
                    onCloseAutoFocus={(event) => { event.preventDefault(); messageInputRef.current?.focus(); }}
                    aria-label="Emojis e figurinhas"
                    data-emoji-picker
                    className="emoji-popover flex w-[352px] max-w-[calc(100vw-24px)] flex-col gap-2 overflow-hidden rounded-2xl border-border bg-popover p-2 shadow-xl"
                  >
                    {/* Tab Header */}
                    <div className="flex border-b border-border pb-1.5 px-1 gap-4 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setActiveTab('emoji')}
                        className={cn(
                          "pb-1 transition-colors",
                          activeTab === 'emoji' ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Emojis
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('sticker');
                          void loadStickers();
                        }}
                        className={cn(
                          "pb-1 transition-colors",
                          activeTab === 'sticker' ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Figurinhas
                      </button>
                    </div>

                    {/* Tab Content */}
                    {activeTab === 'emoji' ? (
                      EmojiPickerComponent && emojiPickerData ? (
                        <EmojiPickerComponent
                          data={emojiPickerData}
                          onEmojiSelect={handleInsertEmoji}
                          previewPosition="none"
                          skinTonePosition="none"
                          theme={resolvedTheme === "light" ? "light" : "dark"}
                          dynamicWidth
                          locale="pt"
                          perLine={8}
                          emojiVersion={15}
                        />
                      ) : (
                        <div className="w-full p-3 text-xs text-muted-foreground text-center">Carregando emojis...</div>
                      )
                    ) : (
                      <div className="w-full min-h-0 flex-1 max-h-[300px] overflow-y-auto scrollbar-thin">
                        {loadingStickers ? (
                          <div className="flex items-center justify-center h-full text-xs text-muted-foreground">
                            Carregando figurinhas...
                          </div>
                        ) : stickers.length === 0 ? (
                          <div className="flex items-center justify-center h-full text-xs text-muted-foreground text-center p-4">
                            Nenhuma figurinha recebida ou enviada ainda.
                          </div>
                        ) : (
                          <div className="grid grid-cols-4 gap-2 p-1">
                            {stickers.map((sticker) => (
                              <button
                                key={sticker.id}
                                type="button"
                                onClick={() => void handleSendSticker(sticker.url)}
                                className="group relative flex items-center justify-center rounded-md border border-border/40 bg-muted/20 p-1 hover:bg-muted/40 hover:border-primary/50 transition-all aspect-square"
                              >
                                <img
                                  src={sticker.url}
                                  alt="Sticker"
                                  className="h-14 w-14 object-contain transition-transform group-hover:scale-110"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </PopoverContent>
                )}
              </div>
            </div>

            {error && <p className="mt-2 text-center text-xs text-destructive">{error}</p>}
          </div>
        </div>
      ) : !isWhatsappConnected ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center animate-fade-in h-full bg-background select-none">
          <div className="relative mb-6">
            <div className="rounded-3xl bg-amber-500/10 p-6 ring-1 ring-amber-500/20 shadow-2xl backdrop-blur-md">
              <WhatsappLogo className="h-16 w-16 text-amber-400" weight="duotone" />
            </div>
            <span className="absolute -top-1 -right-1 flex h-4 w-4">
              <span className="relative inline-flex rounded-full h-4 w-4 bg-amber-500 border-2 border-background"></span>
            </span>
          </div>
          <h3 className="text-xl font-bold text-foreground">Sessão WhatsApp Desconectada</h3>
          <p className="mt-2 text-xs sm:text-sm text-muted-foreground max-w-md leading-relaxed">
            Esta conexão de WhatsApp está desconectada ou desativada. Os dados serão exibidos assim que ela for reconectada ou ao selecionar outra conexão ativa no topo.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              size="default"
              disabled={isReconnectingSession}
              onClick={handleReconnectWhatsApp}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-2 shadow-lg shadow-emerald-900/30 px-5"
            >
              <ArrowsClockwise className={cn("h-4 w-4", isReconnectingSession && "animate-spin")} />
              {isReconnectingSession ? "Reconectando..." : "Reconectar WhatsApp"}
            </Button>
            <Button
              size="default"
              variant="outline"
              onClick={() => navigate("/connections")}
              className="border-amber-500/30 text-amber-300 hover:bg-amber-500/10 gap-2 px-5"
            >
              <UserSwitch className="h-4 w-4" />
              Conectar Outro Número
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 text-muted-foreground animate-fade-in h-full">
          <div className="rounded-2xl bg-muted/30 p-6 ring-1 ring-border/40">
            <ChatCircleDots className="h-12 w-12 text-muted-foreground/40" />
          </div>
          <div className="text-center max-w-[220px]">
            <p className="text-sm font-semibold text-foreground">Selecione uma conversa</p>
            <p className="mt-1.5 text-xs text-muted-foreground/70 leading-relaxed">
              Escolha um contato na lista ao lado para visualizar as mensagens.
            </p>
          </div>
        </div>
      )}
      {selectedConversation && (
        <QuickResponseModal
          isOpen={isQuickReplyModalOpen}
          onClose={() => setIsQuickReplyModalOpen(false)}
          quickReply={selectedQuickReplyModal}
          recipientName={selectedConversation.contactName}
          disabled={!isWhatsappConnected || sending}
          onDispatch={handleDispatchQuickReply}
        />
      )}
      {selectedConversation && (
        <QuickCampaignDispatchModal
          open={isDisparoModalOpen}
          onClose={() => setIsDisparoModalOpen(false)}
          onDispatched={handleDisparoExecuted}
          contact={{
            id: selectedConversation.id,
            name: selectedConversation.contactName || selectedConversation.name || "Contato",
            phone: (selectedConversation as any).mapped_phone || selectedConversation.phone || "",
            sessionId: selectedConversation.sessionId,
            avatarUrl: activeChatAvatar || selectedConversation.avatar,
          }}
        />
      )}
      {selectedConversation && isSheetModalOpen && (
        <OrderSheetModal
          isOpen={isSheetModalOpen}
          onClose={() => setIsSheetModalOpen(false)}
          sheet={activeSheetModalData}
          conversationId={selectedConversation.id}
          customerName={selectedConversation.contactName || "Cliente"}
          customerPhone={selectedConversation.phone || ""}
          onInsertInComposer={(text) => setMessageInput(text)}
          onFinalized={() => {
            setIsSheetModalOpen(false);
          }}
        />
      )}

      {/* WhatsApp Official Product Details & Shopping Cart Drawer */}
      <ProductDetailDrawer
        product={selectedProductForDetails}
        isOpen={isProductDetailOpen}
        onClose={handleCloseProductDetails}
        onEditProduct={handleEditProductFromDrawer}
        onProductUpdated={(updated) => setSelectedProductForDetails(updated)}
        onSendProductToChat={handleSendProductFromDrawer}
        onSendCartOrderToChat={handleSendCartOrderToChat}
        cartItems={cartItems}
        onAddToCart={handleAddToCart}
        onUpdateCartQuantity={handleUpdateCartQuantity}
        onRemoveFromCart={handleRemoveFromCart}
        onClearCart={handleClearCart}
      />

      {/* WhatsApp Product Form Modal (for editing product from drawer) */}
      <ProductFormModal
        isOpen={isEditProductModalOpen}
        onClose={() => setIsEditProductModalOpen(false)}
        product={editingProductForModal}
        onSaved={(updated) => {
          if (selectedProductForDetails?.id === updated?.id) {
            setSelectedProductForDetails(updated);
          }
        }}
        onDeleted={(deletedId) => {
          if (selectedProductForDetails?.id === deletedId) {
            setIsProductDetailOpen(false);
            setSelectedProductForDetails(null);
          }
        }}
      />

      {/* WhatsApp Customer Orders Drawer */}
      {selectedConversation && (
        <CustomerOrdersDrawer
          isOpen={isCustomerOrdersOpen}
          onClose={() => setIsCustomerOrdersOpen(false)}
          conversationId={selectedConversation.id}
          customerPhone={selectedConversation.phone}
          customerName={selectedConversation.contactName || selectedConversation.name}
          onOrderConfirmed={() => {
            setPendingOrdersCount((prev) => Math.max(0, prev - 1));
          }}
        />
      )}

      {/* WhatsApp Native Commerce Order Creator ("Cobrar / Criar Pedido") */}
      {selectedConversation && (
        <CreateOrderModal
          isOpen={isCreateOrderOpen}
          onClose={() => setIsCreateOrderOpen(false)}
          conversationId={selectedConversation.id}
          customerPhone={selectedConversation.phone}
          customerName={selectedConversation.contactName || selectedConversation.name}
          sessionId={selectedConversation.sessionId || "main"}
          onOrderCreated={() => {
            setPendingOrdersCount((prev) => prev + 1);
          }}
        />
      )}

      {/* WhatsApp Commercial Quote Builder ("Orçamento") */}
      {selectedConversation && (
        <QuoteBuilderModal
          isOpen={isQuoteModalOpen}
          onClose={() => setIsQuoteModalOpen(false)}
          conversationId={selectedConversation.id}
          clientPhone={selectedConversation.phone}
          clientName={selectedConversation.contactName || selectedConversation.name}
          sessionId={selectedConversation.sessionId || "main"}
          onQuoteSent={() => {
            // Callback após envio do orçamento
          }}
        />
      )}

      {/* Dialog para Personalizar Ações Rápidas do Topo (Admin) */}
      <Dialog open={isHeaderActionsDialogOpen} onOpenChange={setIsHeaderActionsDialogOpen}>
        <DialogContent className="max-w-sm bg-card border-border/80">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <Gear className="h-4 w-4 text-muted-foreground" />
              <span>Ações Rápidas do Topo</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Escolha quais funções e ícones minimalistas ficam ativos no cabeçalho do atendimento:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            {[
              { id: "search" as const, icon: MagnifyingGlass, label: "Buscar na Conversa", desc: "Pesquisa por termos no histórico" },
              { id: "sheet" as const, icon: FileText, label: "Gerar Ficha IA", desc: "Ficha cadastral e resumo do lead" },
              { id: "orders" as const, icon: ShoppingBag, label: "Pedidos WhatsApp", desc: "Carrinho e pedidos do catálogo" },
              { id: "transfer" as const, icon: ArrowsLeftRight, label: "Transferir Atendente", desc: "Transferência para outros operadores" },
              { id: "broadcast" as const, icon: Megaphone, label: "Pop-up de Disparos", desc: "Abertura rápida de mensagens em massa" },
              { id: "finalize" as const, icon: CheckCircle, label: "Finalizar Atendimento", desc: "Conclusão e arquivamento rápido" },
            ].map((action) => {
              const ActionIcon = action.icon;
              return (
                <div key={action.id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/20 border border-border/40 hover:bg-muted/30 transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-7 w-7 rounded-md bg-muted/40 flex items-center justify-center text-muted-foreground shrink-0 border border-border/40">
                      <ActionIcon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">{action.label}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{action.desc}</p>
                    </div>
                  </div>
                  <Switch
                    checked={headerActionsConfig[action.id]}
                    onCheckedChange={() => toggleHeaderAction(action.id)}
                    aria-label={`Ativar ou desativar ${action.label}`}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2 border-t border-border/40">
            <Button
              size="sm"
              className="text-xs font-medium"
              onClick={() => setIsHeaderActionsDialogOpen(false)}
            >
              Salvar Preferências
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
    </Popover>
  );
});
