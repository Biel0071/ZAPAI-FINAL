import { useEffect, useMemo, useState, memo, useCallback, useRef } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  DollarSign,
  Download,
  Eye,
  FileText,
  Filter,
  Flame,
  Folder,
  FolderInput,
  GripVertical,
  Handshake,
  HelpCircle,
  History,
  Image,
  Layers,
  Lightbulb,
  MessageSquare,
  Mic,
  MoreHorizontal,
  Package,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Plus,
  Rocket,
  Search,
  Send,
  Shield,
  ShoppingBag,
  Smartphone,
  Star,
  Store,
  Tag,
  Target,
  Trash2,
  UserRound,
  Video,
  Workflow,
  X,
  Zap,
  Volume2,
  Check,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ArrowClockwise } from "@phosphor-icons/react";
import { useResolvedAvatar } from "@/hooks/useResolvedAvatar";
import { TagIconBadge } from "@/components/inbox/TagIconBadge";
import { StackedTagsBadge } from "@/components/inbox/StackedTagsBadge";
import { WhatsappLabelBadges } from "@/components/inbox/WhatsappLabelBadges";
import { ImportWhatsappQuickRepliesDialog, ImportWhatsappQuickRepliesMenuItem } from "./ImportWhatsappQuickRepliesDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { InboxSectionBoundary } from "@/components/system/InboxSectionBoundary";
import { useProtectedMediaUrl } from "@/core/runtime/hooks/useProtectedMediaUrl";
import { notify } from "@/core/services/notifyService";
import { apiService, requestApiEndpoint, type ChatMessage, type Conversation } from "@/core/services/apiService";
import type { AiMemoryRecord, InboxAiRuntime, PreviewMediaState, QuickReplyCategoryAppearance, QuickReplyItem } from "../types";
import { cleanQuickReplyPreviewText, looksLikeRawJson } from "../quickReplySlash";
import {
  extractMessageAssetUrl,
  formatPhoneNumber,
  formatConversationTimestamp,
  getConversationSourceLabel,
  getInitials,
  getMediaFileName,
  getMediaTypeLabel,
  getMessageStatusMeta,
  getQuickReplyPreviewText,
  getTagColor,
  inferMediaTypeFromSource,
  sanitizeSidebarText,
  sortMessagesAsc,
} from "../utils";
import { cn } from "@/core/lib/utils";
import { QuickResponseModal } from "./QuickResponseModal";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUserRole } from "@/state/hooks/useUserRole";
import { useAppStore } from "@/state/stores/appStore";

const remoteMediaCache = new Map<string, { media: ChatMessage[]; cachedAt: number }>();

interface SidebarPanelProps {
  isOpen?: boolean;
  selectedConversation: Conversation | null;
  isCustomerOnline?: boolean;
  lastSeenLabel?: string;
  rightPanelTab: "ai" | "lead" | "files" | "qr" | "history" | null;
  setRightPanelTab: (val: "ai" | "lead" | "files" | "qr" | "history" | null) => void;
  rightPanelCollapsed: boolean;
  setRightPanelCollapsed: (val: boolean | ((prev: boolean) => boolean)) => void;
  isTabletLayout: boolean;
  aiEnabledForConversation: boolean;
  aiRuntime: InboxAiRuntime;
  conversationAiOverrideEnabled: boolean;
  suggestingResponse: boolean;
  handleSuggestResponse: () => Promise<void>;
  messages: ChatMessage[];
  aiMemory: AiMemoryRecord | null;
  leadNotes: string;
  setLeadNotes: (val: string) => void;
  handleSaveLeadNotes: () => Promise<void>;
  newTagInput: string;
  setNewTagInput: (val: string) => void;
  handleAddTagToSelectedConversation: (tag?: string) => void | Promise<void>;
  handleRemoveTagFromSelectedConversation: (tag: string) => void;
  updatingAiToggle: boolean;
  handleSetConversationAiEnabled: (val: boolean) => Promise<void>;
  responseSearchQuery: string;
  setResponseSearchQuery: (val: string) => void;
  quickReplies: QuickReplyItem[];
  setQuickReplies?: (updater: QuickReplyItem[] | ((prev: QuickReplyItem[]) => QuickReplyItem[])) => void;
  quickReplyCategoryAppearance?: QuickReplyCategoryAppearance;
  quickReplyCategoryAppearanceError?: boolean;
  onRetryQuickReplyCategoryAppearance?: () => Promise<void>;
  saveQuickReplyCategoryAppearance?: (category: string, appearance: { emoji: string; color: string }) => Promise<void>;
  quickRepliesLoading?: boolean;
  quickRepliesError?: boolean;
  sending: boolean;
  openCreateQuickReplyDialog: () => void;
  quickReplyCategory: string;
  setQuickReplyCategory: (val: string) => void;
  sendQuickReply: (item: QuickReplyItem, delayMs?: number) => Promise<void>;
  toggleFavoriteQuickReply: (id: string) => void;
  openEditQuickReplyDialog: (item: QuickReplyItem) => void;
  duplicateQuickReply: (item: QuickReplyItem) => void;
  deleteQuickReply: (id: string) => void;
  setMessageInput: (val: string) => void;
  handleOpenMediaPreview: (media: PreviewMediaState) => void;
  handleDownloadMedia: (message: ChatMessage) => void;
  aiAgents?: Array<{ id?: string; name: string; active?: boolean }>;
  loadingAgents?: boolean;
  handleSetConversationAgent?: (agentName: string) => Promise<void> | void;
  isDrawer?: boolean;
  onClose?: () => void;
  onAttachMedia?: (message: ChatMessage) => void;
  isWhatsappConnected?: boolean;
  selectedLead?: any;
  setConversations?: React.Dispatch<React.SetStateAction<Conversation[]>>;
}

const SECTIONS = [
  { id: "ai", label: "Atendimento", fullLabel: "Atendimento", icon: MessageSquare, iconSrc: "/assets/icons/tabs/tab_atendimento.png" },
  { id: "qr", label: "Respostas", fullLabel: "Respostas Rápidas", icon: Zap, iconSrc: "/assets/icons/tabs/tab_respostas.png" },
  { id: "files", label: "Arquivos", fullLabel: "Arquivos", icon: Folder, iconSrc: "/assets/icons/tabs/tab_arquivos.png" },
  { id: "history", label: "Histórico", fullLabel: "Histórico", icon: History, iconSrc: "/assets/icons/tabs/tab_historico.png" },
] as const;

const PRESET_CATEGORY_EMOJIS = ["📁", "⚡", "💬", "🏷️", "🎯", "🚀", "💰", "📦", "⭐", "📌", "💡", "🛡️", "🔔", "📞", "🤝", "🔥"];

const PRESET_CATEGORY_ICONS = [
  { key: "📁", name: "Pasta", icon: Folder },
  { key: "⚡", name: "Raio", icon: Zap },
  { key: "💬", name: "Mensagem", icon: MessageSquare },
  { key: "🏷️", name: "Etiqueta", icon: Tag },
  { key: "🎯", name: "Alvo", icon: Target },
  { key: "🚀", name: "Foguete", icon: Rocket },
  { key: "💰", name: "Vendas", icon: DollarSign },
  { key: "📦", name: "Produto", icon: Package },
  { key: "⭐", name: "Destaque", icon: Star },
  { key: "📌", name: "Fixado", icon: Pin },
  { key: "💡", name: "Dica", icon: Lightbulb },
  { key: "🛡️", name: "Garantia", icon: Shield },
  { key: "🔔", name: "Aviso", icon: Bell },
  { key: "📞", name: "Contato", icon: Phone },
  { key: "🤝", name: "Acordo", icon: Handshake },
  { key: "🔥", name: "Urgente", icon: Flame },
  { key: "🛍️", name: "Loja", icon: ShoppingBag },
  { key: "📑", name: "Documento", icon: Layers },
];

const MONOCHROME_CATEGORY_ICONS_MAP: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  "📁": Folder,
  folder: Folder,
  "⚡": Zap,
  zap: Zap,
  "💬": MessageSquare,
  chat: MessageSquare,
  "🏷️": Tag,
  tag: Tag,
  "🎯": Target,
  target: Target,
  "🚀": Rocket,
  rocket: Rocket,
  "💰": DollarSign,
  dollar: DollarSign,
  "📦": Package,
  package: Package,
  "⭐": Star,
  star: Star,
  "📌": Pin,
  pin: Pin,
  "💡": Lightbulb,
  bulb: Lightbulb,
  "🛡️": Shield,
  shield: Shield,
  "🔔": Bell,
  bell: Bell,
  "📞": Phone,
  phone: Phone,
  "🤝": Handshake,
  handshake: Handshake,
  "🔥": Flame,
  fire: Flame,
  "🛍️": ShoppingBag,
  shop: ShoppingBag,
  "🏪": Store,
  store: Store,
  "📑": Layers,
  layers: Layers,
  "❓": HelpCircle,
  help: HelpCircle,
  "✅": CheckCircle2,
  check: CheckCircle2,
};

function CategoryMonochromeIcon({
  iconOrEmoji,
  className = "h-4 w-4 shrink-0",
  style,
}: {
  iconOrEmoji?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const clean = String(iconOrEmoji || "📁").trim();
  const IconComponent =
    MONOCHROME_CATEGORY_ICONS_MAP[clean] ||
    MONOCHROME_CATEGORY_ICONS_MAP[clean.toLowerCase()] ||
    Folder;
  return <IconComponent className={className} style={style} />;
}
const PRESET_CATEGORY_COLORS = [
  { name: "Esmeralda", hex: "#10b981" },
  { name: "Verde", hex: "#16a34a" },
  { name: "Azul", hex: "#3b82f6" },
  { name: "Índigo", hex: "#6366f1" },
  { name: "Roxo", hex: "#a855f7" },
  { name: "Rosa", hex: "#ec4899" },
  { name: "Âmbar", hex: "#f59e0b" },
  { name: "Laranja", hex: "#f97316" },
  { name: "Vermelho", hex: "#ef4444" },
  { name: "Ardósia", hex: "#64748b" },
];

const OFFICIAL_WPP_COLORS = [
  { name: "Verde WhatsApp", hex: "#00d26a", index: 0 },
  { name: "Azul Claro", hex: "#5ac8fa", index: 1 },
  { name: "Azul Índigo", hex: "#5856d6", index: 2 },
  { name: "Rosa", hex: "#ff2d55", index: 3 },
  { name: "Laranja", hex: "#ff9500", index: 4 },
  { name: "Amarelo Ouro", hex: "#ffcc00", index: 5 },
  { name: "Púrpura", hex: "#af52de", index: 6 },
  { name: "Vermelho Alerta", hex: "#ff3b30", index: 7 },
  { name: "Azul Real", hex: "#007aff", index: 8 },
  { name: "Verde Esmeralda", hex: "#34c759", index: 9 },
  { name: "Marrom Dourado", hex: "#a2845e", index: 10 },
  { name: "Cinza", hex: "#8e8e93", index: 11 },
];

function SharedMediaCard({
  message,
  onOpen,
  onDownload,
  onAttach,
}: {
  message: ChatMessage;
  onOpen: (media: PreviewMediaState) => void;
  onDownload: (message: ChatMessage) => void;
  onAttach?: (message: ChatMessage) => void;
}) {
  const rawUrl = extractMessageAssetUrl(message);
  const mediaUrl = useProtectedMediaUrl(rawUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [mediaUrl]);
  const type = message.mediaType ?? inferMediaTypeFromSource(rawUrl) ?? "file";
  const previewType = ["image", "sticker", "audio", "video"].includes(type)
    ? (type as PreviewMediaState["type"])
    : "file";
  const fileName = getMediaFileName(message);
  const open = () => {
    if (mediaUrl && !failed) {
      onOpen({ url: mediaUrl, type: previewType, fileName, messageId: message.id });
    }
  };
  return (
    <div className="min-w-0 rounded-xl border border-border/60 bg-card/40 p-2.5">
      <button
        type="button"
        onClick={open}
        disabled={!mediaUrl || failed}
        aria-label={`Abrir ${fileName}`}
        className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {mediaUrl && !failed && (type === "image" || type === "sticker") ? (
          <img
            src={mediaUrl}
            alt={fileName}
            className="h-full w-full object-contain"
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : type === "video" && mediaUrl && !failed ? (
          <video src={mediaUrl} className="h-full w-full object-cover" preload="metadata" onError={() => setFailed(true)} />
        ) : type === "audio" && mediaUrl && !failed ? (
          <div className="flex flex-col items-center justify-center gap-1.5 p-3 w-full h-full bg-emerald-500/10 text-emerald-400">
            <Volume2 className="h-8 w-8 text-emerald-400 animate-pulse" />
            <span className="text-[10px] font-semibold tracking-wider uppercase text-emerald-300">Mensagem de Áudio</span>
          </div>
        ) : (
          <FileText className="h-8 w-8 text-muted-foreground" />
        )}
      </button>
      <p className="mt-2 truncate text-xs font-medium" title={fileName}>
        {fileName}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {failed ? "Não foi possível abrir este arquivo" : getMediaTypeLabel(type)}
      </p>
      {type === "audio" && mediaUrl && !failed && (
        <div className="mt-1.5 w-full">
          <audio controls preload="none" src={mediaUrl} className="w-full h-7 rounded" />
        </div>
      )}
      <div className="mt-2 flex items-center gap-1">
        <Button size="sm" variant="ghost" className="h-8 flex-1 px-1 text-xs" disabled={!mediaUrl || failed} onClick={open}>
          Abrir
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8"
          disabled={!mediaUrl || failed}
          onClick={() => onDownload(message)}
          aria-label={`Baixar ${fileName}`}
        >
          <Download className="h-4 w-4" />
        </Button>
        {onAttach && (
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            disabled={!mediaUrl || failed}
            onClick={() => onAttach(message)}
            aria-label={`Anexar ${fileName} ao rascunho`}
          >
            <Paperclip className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

export const FUNNEL_STAGES = [
  { id: "new_lead", label: "Novo Lead", color: "border-sky-500/40 text-sky-400 bg-sky-500/10", icon: "🌱" },
  { id: "qualifying", label: "Qualificação", color: "border-indigo-500/40 text-indigo-400 bg-indigo-500/10", icon: "🎯" },
  { id: "price_sent", label: "Orçamento", color: "border-amber-500/40 text-amber-400 bg-amber-500/10", icon: "📑" },
  { id: "negotiation", label: "Negociação", color: "border-orange-500/40 text-orange-400 bg-orange-500/10", icon: "🤝" },
  { id: "payment_pending", label: "Pagamento", color: "border-emerald-500/40 text-emerald-400 bg-emerald-500/10", icon: "💳" },
  { id: "won", label: "Fechado", color: "border-green-500/50 text-green-300 bg-green-500/20", icon: "🏆" },
] as const;

export const LEAD_TEMPERATURES = [
  { id: "hot", label: "Quente", icon: "🔥", color: "border-red-500/40 text-red-400 bg-red-500/10" },
  { id: "warm", label: "Morno", icon: "🌤️", color: "border-amber-500/40 text-amber-400 bg-amber-500/10" },
  { id: "cold", label: "Frio", icon: "❄️", color: "border-blue-500/40 text-blue-400 bg-blue-500/10" },
] as const;

export const SYSTEM_TAG_TRANSLATIONS: Record<string, { label: string; icon?: string }> = {
  price_request: { label: "Pediu Preço", icon: "💬" },
  price_sent: { label: "Orçamento Enviado", icon: "📑" },
  send_price: { label: "Enviar Preço", icon: "📤" },
  warm: { label: "Lead Quente", icon: "🔥" },
  cold: { label: "Lead Frio", icon: "❄️" },
  hot: { label: "Super Quente", icon: "⚡" },
  ficha_gerada: { label: "Ficha Gerada", icon: "📋" },
  question: { label: "Dúvida", icon: "❓" },
  educate: { label: "Educando Lead", icon: "💡" },
  out_of_context: { label: "Fora de Contexto", icon: "🔄" },
  handover_human: { label: "Transf. Humano", icon: "👤" },
};

function useHorizontalDragScroll<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);
  const dragRef = useRef<{
    isDown: boolean;
    startX: number;
    scrollLeft: number;
    hasDragged: boolean;
    resetTimer: number | null;
    detachWindow: (() => void) | null;
  }>({
    isDown: false,
    startX: 0,
    scrollLeft: 0,
    hasDragged: false,
    resetTimer: null,
    detachWindow: null,
  });

  const clearResetTimer = useCallback(() => {
    if (dragRef.current.resetTimer !== null) {
      window.clearTimeout(dragRef.current.resetTimer);
      dragRef.current.resetTimer = null;
    }
  }, []);

  const scheduleHasDraggedReset = useCallback(() => {
    clearResetTimer();
    dragRef.current.resetTimer = window.setTimeout(() => {
      dragRef.current.hasDragged = false;
      dragRef.current.resetTimer = null;
    }, 0);
  }, [clearResetTimer]);

  const applyDragMove = useCallback((clientX: number, preventDefault?: () => void) => {
    const drag = dragRef.current;
    if (!drag.isDown) return;
    const dx = clientX - drag.startX;
    if (Math.abs(dx) > 4) {
      drag.hasDragged = true;
    }
    if (drag.hasDragged && ref.current) {
      preventDefault?.();
      ref.current.scrollLeft = drag.scrollLeft - dx;
    }
  }, []);

  const finishDrag = useCallback(() => {
    if (!dragRef.current.isDown) return;
    dragRef.current.isDown = false;
    dragRef.current.detachWindow?.();
    dragRef.current.detachWindow = null;
    scheduleHasDraggedReset();
  }, [scheduleHasDraggedReset]);

  const onMouseDown = useCallback(
    (e: React.MouseEvent<T>) => {
      if (e.button !== 0) return;
      const el = ref.current;
      if (!el) return;
      clearResetTimer();
      dragRef.current.detachWindow?.();
      dragRef.current.isDown = true;
      dragRef.current.startX = e.clientX;
      dragRef.current.scrollLeft = el.scrollLeft;
      dragRef.current.hasDragged = false;

      if (typeof window !== "undefined") {
        const handleWindowMouseMove = (moveEvent: MouseEvent) => {
          applyDragMove(moveEvent.clientX, () => moveEvent.preventDefault());
        };
        const handleWindowEnd = () => {
          finishDrag();
        };
        window.addEventListener("mousemove", handleWindowMouseMove);
        window.addEventListener("mouseup", handleWindowEnd);
        window.addEventListener("blur", handleWindowEnd);
        dragRef.current.detachWindow = () => {
          window.removeEventListener("mousemove", handleWindowMouseMove);
          window.removeEventListener("mouseup", handleWindowEnd);
          window.removeEventListener("blur", handleWindowEnd);
        };
      }
    },
    [applyDragMove, clearResetTimer, finishDrag],
  );

  const onMouseMove = useCallback(
    (e: React.MouseEvent<T>) => {
      applyDragMove(e.clientX, () => e.preventDefault());
    },
    [applyDragMove],
  );

  const onMouseUp = useCallback(() => {
    finishDrag();
  }, [finishDrag]);

  const onClickCapture = useCallback(
    (e: React.MouseEvent<T>) => {
      if (dragRef.current.hasDragged) {
        e.preventDefault();
        e.stopPropagation();
        clearResetTimer();
        dragRef.current.hasDragged = false;
      }
    },
    [clearResetTimer],
  );

  const onWheel = useCallback((e: React.WheelEvent<T>) => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  }, []);

  useEffect(
    () => () => {
      clearResetTimer();
      dragRef.current.detachWindow?.();
      dragRef.current.detachWindow = null;
    },
    [clearResetTimer],
  );

  return {
    ref,
    handlers: {
      onMouseDown,
      onMouseMove,
      onMouseUp,
      onClickCapture,
      onWheel,
    },
  };
}

function HorizontalDragStrip({
  children,
  className,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  const { ref, handlers } = useHorizontalDragScroll<HTMLDivElement>();
  return (
    <div
      ref={ref}
      {...handlers}
      {...rest}
      className={cn(
        "overflow-x-auto no-scrollbar select-none cursor-grab active:cursor-grabbing touch-pan-x",
        className,
      )}
    >
      {children}
    </div>
  );
}

export const SidebarPanel = memo(function SidebarPanel({
  selectedConversation,
  rightPanelTab,
  setRightPanelTab,
  rightPanelCollapsed,
  setRightPanelCollapsed,
  isTabletLayout,
  aiEnabledForConversation,
  aiRuntime = { loading: false, globalEnabled: true, aiOn: true, providerReady: true } as InboxAiRuntime,
  conversationAiOverrideEnabled,
  suggestingResponse,
  handleSuggestResponse,
  messages = [],
  aiMemory,
  leadNotes,
  setLeadNotes,
  handleSaveLeadNotes,
  newTagInput,
  setNewTagInput,
  handleAddTagToSelectedConversation,
  handleRemoveTagFromSelectedConversation,
  updatingAiToggle,
  handleSetConversationAiEnabled,
  responseSearchQuery,
  setResponseSearchQuery,
  quickReplies = [],
  setQuickReplies,
  quickReplyCategoryAppearance = {},
  quickReplyCategoryAppearanceError = false,
  onRetryQuickReplyCategoryAppearance,
  saveQuickReplyCategoryAppearance,
  quickRepliesLoading = false,
  quickRepliesError = false,
  sending,
  openCreateQuickReplyDialog,
  quickReplyCategory,
  setQuickReplyCategory,
  sendQuickReply,
  toggleFavoriteQuickReply,
  openEditQuickReplyDialog,
  duplicateQuickReply,
  deleteQuickReply,
  setMessageInput,
  handleOpenMediaPreview,
  handleDownloadMedia,
  aiAgents = [],
  loadingAgents = false,
  handleSetConversationAgent,
  isDrawer = false,
  onClose,
  onAttachMedia,
  isWhatsappConnected = true,
  isCustomerOnline,
  lastSeenLabel,
  selectedLead,
  setConversations,
}: SidebarPanelProps) {
  const panelContainerRef = useRef<HTMLElement | null>(null);
  const [panelWidth, setPanelWidth] = useState<number>(360);

  useEffect(() => {
    const el = panelContainerRef.current;
    if (!el) return;

    const measured = el.getBoundingClientRect?.().width || el.clientWidth || 0;
    if (measured > 0) {
      setPanelWidth(measured);
    }

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const nextWidth =
        entry?.contentRect?.width ??
        el.getBoundingClientRect?.().width ??
        el.clientWidth ??
        0;
      if (typeof nextWidth === "number" && nextWidth > 0) {
        setPanelWidth(nextWidth);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isDrawer]);

  const panelWidthMode: "wide" | "medium" | "compact" =
    panelWidth >= 380 ? "wide" : panelWidth >= 310 ? "medium" : "compact";

  const [showDetailedPresence, setShowDetailedPresence] = useState(false);
  const [qrTypeMenuOpen, setQrTypeMenuOpen] = useState(false);
  const [qrCategoryMenuOpen, setQrCategoryMenuOpen] = useState(false);
  const suppressTypePointerOpenRef = useRef(false);
  const wasTypeOpenOnPointerDownRef = useRef(false);
  const suppressCategoryPointerOpenRef = useRef(false);
  const wasCategoryOpenOnPointerDownRef = useRef(false);
  const [fileFilter, setFileFilter] = useState("all");
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [previewReply, setPreviewReply] = useState<QuickReplyItem | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [localTagInput, setLocalTagInput] = useState("");
  const [realLabels, setRealLabels] = useState<Array<{ id: string; name: string; color: number; color_hex: string }>>([]);
  const [loadingRealLabels, setLoadingRealLabels] = useState(false);
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editLabelName, setEditLabelName] = useState("");
  const [editLabelColorHex, setEditLabelColorHex] = useState("#00d26a");
  const [isCreatingNewLabel, setIsCreatingNewLabel] = useState(false);
  const [newLabelColorHex, setNewLabelColorHex] = useState("#00d26a");
  const [autoTagging, setAutoTagging] = useState(false);
  const [updatingFunnel, setUpdatingFunnel] = useState(false);
  const [showSystemTags, setShowSystemTags] = useState(false);

  const { role } = useUserRole();
  const isAdmin = role === "admin" || role === "master";
  const sessions = useAppStore((state) => state.sessions);
  const activeSessionId = useAppStore((state) => state.activeSessionId);
  const [adminSelectedSession, setAdminSelectedSession] = useState<string>("current");

  const availableSessions = useMemo(() => {
    return (sessions || []).filter((s) => Boolean(s && s.id));
  }, [sessions]);

  // Contact pinned quick replies
  const conversationPinnedIds: string[] = useMemo(() => {
    const list =
      (selectedConversation as any)?.pinnedQuickReplies ||
      (selectedConversation as any)?.pinned_quick_replies;
    return Array.isArray(list) ? list : [];
  }, [
    (selectedConversation as any)?.pinnedQuickReplies,
    (selectedConversation as any)?.pinned_quick_replies,
    selectedConversation?.id,
  ]);

  const [contactPinnedIds, setContactPinnedIds] = useState<string[]>([]);

  useEffect(() => {
    setContactPinnedIds(conversationPinnedIds);
  }, [conversationPinnedIds, selectedConversation?.id]);

  const handleTogglePinToContact = async (replyId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!selectedConversation?.id) {
      notify.info("Selecione uma conversa para vincular esta resposta.");
      return;
    }

    const isAlreadyPinned = contactPinnedIds.includes(replyId);
    const nextPinned = isAlreadyPinned
      ? contactPinnedIds.filter((id) => id !== replyId)
      : [...contactPinnedIds, replyId];

    setContactPinnedIds(nextPinned);

    if (setConversations) {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === selectedConversation.id
            ? { ...c, pinnedQuickReplies: nextPinned, pinned_quick_replies: nextPinned }
            : c
        )
      );
    }

    try {
      await apiService.updateConversationMeta(selectedConversation.id, {
        pinnedQuickReplies: nextPinned,
      });
      notify.success(
        isAlreadyPinned
          ? "Resposta desvinculada deste contato."
          : "Resposta vinculada com sucesso a este contato!"
      );
    } catch (err) {
      console.error("[SidebarPanel] Falha ao atualizar respostas vinculadas:", err);
      notify.error("Não foi possível salvar o vínculo com o contato.");
    }
  };

  const isCustomerPresenceOnline = Boolean(
    isCustomerOnline ||
    selectedConversation?.status === "online" ||
    (selectedConversation as any)?.status === "available" ||
    (selectedConversation as any)?.presence === "online" ||
    (selectedConversation as any)?.presence === "available" ||
    (selectedConversation as any)?.isOnline === true
  );

  const handleUpdateFunnelStage = async (stageId: string) => {
    if (!selectedConversation || updatingFunnel) return;
    try {
      setUpdatingFunnel(true);
      await apiService.patchConversation(selectedConversation.id, { funnel_stage: stageId });
      if (setConversations) {
        setConversations((prev) =>
          prev.map((c) => (c.id === selectedConversation.id ? { ...c, funnel_stage: stageId } : c))
        );
      }
      notify.success(`Etapa atualizada para "${FUNNEL_STAGES.find((s) => s.id === stageId)?.label || stageId}"`);
    } catch (e) {
      console.error("Erro ao atualizar etapa do funil", e);
      notify.error("Falha ao atualizar etapa do funil.");
    } finally {
      setUpdatingFunnel(false);
    }
  };

  const handleUpdateTemperature = async (tempId: string) => {
    if (!selectedConversation) return;
    try {
      await apiService.patchConversation(selectedConversation.id, { lead_temperature: tempId });
      if (setConversations) {
        setConversations((prev) =>
          prev.map((c) => (c.id === selectedConversation.id ? { ...c, lead_temperature: tempId } : c))
        );
      }
      notify.success(`Temperatura atualizada para "${LEAD_TEMPERATURES.find((t) => t.id === tempId)?.label || tempId}"`);
    } catch (e) {
      console.error("Erro ao atualizar temperatura", e);
      notify.error("Falha ao atualizar temperatura.");
    }
  };

  const loadRealLabels = useCallback(async (sessionId?: string) => {
    try {
      setLoadingRealLabels(true);
      if (typeof apiService.getWhatsAppLabels !== "function") return;
      const res = await apiService.getWhatsAppLabels(sessionId);
      if (res?.labels && Array.isArray(res.labels)) {
        const valid = res.labels.filter(
          (l) => !l.deleted && l.name && !["não lidas", "favoritos", "grupos"].includes(l.name.toLowerCase().trim())
        );
        setRealLabels(
          valid.map((l) => ({
            id: String(l.id),
            name: l.name,
            color: typeof l.color === "number" ? l.color : 0,
            color_hex: l.color_hex || "#00d26a",
          }))
        );
      }
    } catch (err) {
      console.warn("Failed to load WhatsApp labels:", err);
    } finally {
      setLoadingRealLabels(false);
    }
  }, []);

  useEffect(() => {
    void loadRealLabels(selectedConversation?.sessionId);
  }, [loadRealLabels, selectedConversation?.sessionId]);

  const handleToggleRealLabel = async (labelName: string) => {
    if (!selectedConversation?.id) return;
    const isSelected = activeWhatsAppLabels.some(
      (t) => t.toLowerCase().trim() === labelName.toLowerCase().trim()
    );
    const nextLabels = isSelected
      ? activeWhatsAppLabels.filter((t) => t.toLowerCase().trim() !== labelName.toLowerCase().trim())
      : [...activeWhatsAppLabels, labelName];

    if (setConversations) {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === selectedConversation.id
            ? { ...c, whatsappLabels: nextLabels, whatsapp_labels: nextLabels }
            : c
        )
      );
    }

    try {
      await apiService.patchConversation(selectedConversation.id, {
        whatsappLabels: nextLabels,
      });
      notify.success(isSelected ? `Etiqueta "${labelName}" desvinculada.` : `Etiqueta "${labelName}" aplicada!`);
    } catch {
      notify.error("Não foi possível atualizar a etiqueta no WhatsApp.");
    }
  };

  const handleCreateRealLabel = async () => {
    const trimmed = localTagInput.trim();
    if (!trimmed) return;
    try {
      const colorIdx = OFFICIAL_WPP_COLORS.findIndex((c) => c.hex.toLowerCase() === newLabelColorHex.toLowerCase());
      const res = await apiService.createWhatsAppLabel({
        name: trimmed,
        colorHex: newLabelColorHex,
        color: colorIdx >= 0 ? colorIdx : 0,
        sessionId: selectedConversation?.sessionId,
      });
      if (res?.success && res.label) {
        await handleAddTagToSelectedConversation(res.label.name);
        setLocalTagInput("");
        setIsCreatingNewLabel(false);
        notify.success(`Etiqueta "${res.label.name}" criada e associada!`);
        void loadRealLabels(selectedConversation?.sessionId);
      }
    } catch (err: any) {
      notify.error(err.message || "Erro ao criar etiqueta.");
    }
  };

  const handleSaveEditLabel = async (id: string) => {
    const trimmed = editLabelName.trim();
    if (!trimmed) return;
    try {
      const colorIdx = OFFICIAL_WPP_COLORS.findIndex((c) => c.hex.toLowerCase() === editLabelColorHex.toLowerCase());
      const res = await apiService.updateWhatsAppLabel(id, {
        name: trimmed,
        colorHex: editLabelColorHex,
        color: colorIdx >= 0 ? colorIdx : 0,
        sessionId: selectedConversation?.sessionId,
      });
      if (res?.success) {
        notify.success("Etiqueta atualizada!");
        setEditingLabelId(null);
        void loadRealLabels(selectedConversation?.sessionId);
      }
    } catch (err: any) {
      notify.error(err.message || "Erro ao editar etiqueta.");
    }
  };

  const handleDeleteLabel = async (id: string, name: string) => {
    try {
      await apiService.deleteWhatsAppLabel(id, selectedConversation?.sessionId);
      handleRemoveTagFromSelectedConversation(name);
      notify.success(`Etiqueta "${name}" excluída.`);
      void loadRealLabels(selectedConversation?.sessionId);
    } catch (err: any) {
      notify.error(err.message || "Erro ao excluir etiqueta.");
    }
  };

  const handleSyncLabels = async () => {
    try {
      setLoadingRealLabels(true);
      const res = await apiService.syncWhatsAppLabels(selectedConversation?.sessionId);
      notify.success(`${res?.syncedCount || 0} etiquetas sincronizadas do WhatsApp.`);
      void loadRealLabels(selectedConversation?.sessionId);
    } catch (err: any) {
      notify.error(err.message || "Erro ao sincronizar etiquetas.");
    } finally {
      setLoadingRealLabels(false);
    }
  };

  const handleAutoTagWithAi = async () => {
    if (!selectedConversation?.id) return;
    try {
      setAutoTagging(true);
      const res = await apiService.autoTagConversation(selectedConversation.id);
      if (res?.success) {
        notify.success(`IA aplicou etiquetas: ${res.assigned?.join(", ") || "Atualizado"}`);
        void loadRealLabels(selectedConversation.sessionId);
      }
    } catch (err: any) {
      notify.error(err.message || "Não foi possível analisar e auto-etiquetar a conversa.");
    } finally {
      setAutoTagging(false);
    }
  };
  const [qrTypeFilter, setQrTypeFilter] = useState<"all" | "text" | "audio" | "video" | "image" | "flow">("all");
  const [qrPillFilter, setQrPillFilter] = useState<"all" | "favorites" | "uncategorized">("all");
  const [qrSourceFilter, setQrSourceFilter] = useState<"all" | "whatsapp" | "system">("all");
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [categoryEmoji, setCategoryEmoji] = useState("📁");
  const [categoryColor, setCategoryColor] = useState("#16a34a");
  const [categorySaveError, setCategorySaveError] = useState("");
  const [categorySaving, setCategorySaving] = useState(false);

  // Reorderable sidebar tabs state with drag-and-drop persistence
  const [sectionsOrder, setSectionsOrder] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem("zapflow_sidebar_tabs_order");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length === 4 && parsed.every((id) => ["ai", "qr", "files", "history"].includes(id))) {
            return parsed;
          }
        }
      } catch {}
    }
    return ["ai", "qr", "files", "history"];
  });

  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);

  const orderedSections = useMemo(() => {
    const map = new Map(SECTIONS.map((s) => [s.id, s]));
    return sectionsOrder
      .map((id) => map.get(id as any))
      .filter((s): s is (typeof SECTIONS)[number] => Boolean(s));
  }, [sectionsOrder]);

  const handleTabDragStart = (e: React.DragEvent, id: string) => {
    setDraggedTabId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };

  const handleTabDragOver = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverTabId !== targetId) {
      setDragOverTabId(targetId);
    }
  };

  const handleTabDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const sourceId = draggedTabId || e.dataTransfer.getData("text/plain");
    if (!sourceId || sourceId === targetId) {
      setDraggedTabId(null);
      setDragOverTabId(null);
      return;
    }

    setSectionsOrder((prev) => {
      const next = [...prev];
      const fromIdx = next.indexOf(sourceId);
      const toIdx = next.indexOf(targetId);
      if (fromIdx !== -1 && toIdx !== -1) {
        next.splice(fromIdx, 1);
        next.splice(toIdx, 0, sourceId);
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem("zapflow_sidebar_tabs_order", JSON.stringify(next));
            window.localStorage.setItem("zapai_right_panel_tab", next[0]);
          } catch {}
        }
        setRightPanelTab(next[0] as any);
      }
      return next;
    });

    setDraggedTabId(null);
    setDragOverTabId(null);
  };

  const handleTabDragEnd = () => {
    setDraggedTabId(null);
    setDragOverTabId(null);
  };

  const { avatar: leadAvatar, refetch: refetchAvatar } = useResolvedAvatar(
    selectedConversation?.id,
    selectedConversation?.avatar || (selectedConversation as any)?.profilePictureUrl,
  );
  const [refreshingAvatar, setRefreshingAvatar] = useState(false);

  const handleRefreshAvatar = async () => {
    if (!selectedConversation?.id || refreshingAvatar) return;
    setRefreshingAvatar(true);
    try {
      await refetchAvatar({ force: true });
    } finally {
      setRefreshingAvatar(false);
    }
  };

  useEffect(() => {
    setPreviewReply(null);
    setShowAllFiles(false);
    setFileFilter("all");
  }, [selectedConversation?.id]);

  const activeTab = useMemo(() => {
    if (rightPanelTab === "qr") return "qr";
    if (rightPanelTab === "files") return "files";
    if (rightPanelTab === "history") return "history";
    if (rightPanelTab === "ai") return "ai";
    return (orderedSections[0]?.id as any) || "ai";
  }, [rightPanelTab, orderedSections]);

  const phoneMeta = useMemo(() => {
    if (!selectedConversation) {
      return { display: "Número não informado", isRealPhone: false, isLid: false, isGroup: false, raw: "", badge: null };
    }

    const rawJid = String(selectedConversation.chatId || selectedConversation.phone || "").trim();
    const rawDigits = String(selectedConversation.phone || selectedConversation.chatId || "").replace(/@.*$/, "").replace(/\D/g, "");

    if (rawJid.endsWith("@g.us") || rawJid.includes("@g.us") || selectedConversation.isGroup) {
      return { display: "Grupo WhatsApp", isRealPhone: false, isLid: false, isGroup: true, raw: rawJid, badge: "Grupo" };
    }

    // System accounts (e.g. WhatsApp Business official announcements 0@s.whatsapp.net)
    const isSystemAccount =
      rawJid === "0@s.whatsapp.net" ||
      rawJid.includes("status@broadcast") ||
      rawDigits === "0" ||
      ((selectedConversation.contactName || "").toLowerCase().includes("whatsapp business") && rawDigits.length < 8);

    if (isSystemAccount) {
      return {
        display: "Canal Oficial WhatsApp",
        isRealPhone: false,
        isLid: false,
        isGroup: false,
        raw: "",
        badge: "Oficial",
      };
    }

    // 1. Direct candidates from backend (including mapped_phone from whatsapp_lid_mappings and selectedLead)
    const directCandidates = [
      (selectedConversation as any).mapped_phone,
      (selectedConversation as any).mappedPhone,
      selectedLead?.phone,
      (selectedLead as any)?.whatsapp,
      (selectedLead as any)?.celular,
      selectedConversation.phone,
      (selectedConversation as any).customerPhone,
      (selectedConversation as any).contactPhone,
      (selectedConversation as any).realPhone,
      (selectedConversation as any).whatsappNumber,
      selectedConversation.chatId,
      (selectedConversation as any).jid,
    ];

    for (const cand of directCandidates) {
      if (!cand || typeof cand !== "string") continue;
      const cleanDigits = cand.replace(/@.*$/, "").replace(/\D/g, "");
      if (cleanDigits.length >= 10 && cleanDigits.length <= 13) {
        return {
          display: formatPhoneNumber(cand),
          isRealPhone: true,
          isLid: false,
          isGroup: false,
          raw: cleanDigits,
          badge: "WhatsApp Verificado",
        };
      }
    }

    // 2. Scan conversation messages for customer order/contact details
    if (Array.isArray(messages) && messages.length > 0) {
      for (const m of messages) {
        const text = m.content || "";
        if (!text) continue;

        // Explicit phone label in message: Telefone/Celular/Whats
        const labelMatch = text.match(/(?:Telefone|Celular|Whats(?:App)?|Tel|Cel|Contato)\s*[:=-]?\s*([+0-9()\s-]{8,22})/i);
        if (labelMatch) {
          let digits = labelMatch[1].replace(/\D/g, "");
          if (digits.length === 10 || digits.length === 11) {
            if (!digits.startsWith("55")) digits = "55" + digits;
          }
          if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
            return {
              display: formatPhoneNumber(digits),
              isRealPhone: true,
              isLid: false,
              isGroup: false,
              raw: digits,
              badge: "Detectado no Pedido",
            };
          }
        }

        // Standalone Brazilian mobile phone: DD + 9XXXX-XXXX
        const brMatch = text.match(/(?:\+?55\s?)?(?:\(?([1-9]{2})\)?\s?)?(9\d{4})[-\s]?(\d{4})/);
        if (brMatch) {
          let digits = brMatch[0].replace(/\D/g, "");
          if (digits.length === 10 || digits.length === 11) {
            if (!digits.startsWith("55")) digits = "55" + digits;
          }
          if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
            return {
              display: formatPhoneNumber(digits),
              isRealPhone: true,
              isLid: false,
              isGroup: false,
              raw: digits,
              badge: "Detectado na Conversa",
            };
          }
        }
      }
    }

    // 3. Fallback for pure LID
    const isLid = String(selectedConversation.phone || selectedConversation.chatId || "").includes("@lid") || (rawDigits.length >= 14 && rawDigits.length <= 16);
    if (isLid) {
      return {
        display: `ID WhatsApp: ${rawDigits}`,
        isRealPhone: false,
        isLid: true,
        isGroup: false,
        raw: rawDigits,
        badge: "LID Multi-Device",
      };
    }

    if (rawDigits && rawDigits.length >= 8 && rawDigits.length <= 13) {
      return {
        display: formatPhoneNumber(rawDigits),
        isRealPhone: true,
        isLid: false,
        isGroup: false,
        raw: rawDigits,
        badge: null,
      };
    }

    return { display: "Número não informado", isRealPhone: false, isLid: false, isGroup: false, raw: "", badge: null };
  }, [selectedConversation, messages, selectedLead]);

  const clientPhone = phoneMeta.display;

  const categories = useMemo(
    () => Array.from(new Set((quickReplies || []).map((reply) => reply.category).filter(Boolean))),
    [quickReplies]
  );

  const variableContext = {
    contactName: selectedConversation?.contactName,
    phone: selectedConversation?.phone,
    company: aiMemory?.company,
  };

  const filteredReplies = useMemo(() => {
    return (quickReplies || []).filter((reply) => {
      // Session filter
      if (!isAdmin) {
        // Normal user only sees active session + global
        const itemSession = (reply as any).sessionId ? String((reply as any).sessionId).trim() : null;
        const isGlobal = (reply as any).scopeLevel === "global" || !itemSession;
        if (activeSessionId && itemSession && itemSession !== activeSessionId && !isGlobal) {
          return false;
        }
      } else {
        // Admin user filter
        if (adminSelectedSession === "current" && activeSessionId) {
          const itemSession = (reply as any).sessionId ? String((reply as any).sessionId).trim() : null;
          const isGlobal = (reply as any).scopeLevel === "global" || !itemSession;
          if (itemSession && itemSession !== activeSessionId && !isGlobal) {
            return false;
          }
        } else if (adminSelectedSession !== "all" && adminSelectedSession !== "current") {
          const itemSession = (reply as any).sessionId ? String((reply as any).sessionId).trim() : null;
          const isGlobal = (reply as any).scopeLevel === "global" || !itemSession;
          if (itemSession !== adminSelectedSession && !isGlobal) {
            return false;
          }
        }
      }

      // Search query
      const matchesSearch = `${reply.title} ${reply.text}`
        .toLocaleLowerCase()
        .includes(responseSearchQuery.trim().toLocaleLowerCase());
      if (!matchesSearch) return false;

      // Category filter dropdown
      if (quickReplyCategory !== "all" && reply.category !== quickReplyCategory) return false;

      // Source filter (WhatsApp Web vs Sistema)
      if (qrSourceFilter === "whatsapp" && reply.source !== "whatsapp") return false;
      if (qrSourceFilter === "system" && reply.source === "whatsapp") return false;

      // Pill filter
      if (qrPillFilter === "favorites" && !reply.favorite) return false;
      if (qrPillFilter === "uncategorized" && reply.category) return false;

      // Type filter
      if (qrTypeFilter !== "all") {
        if (qrTypeFilter === "flow") {
          if (!reply.isFlow) return false;
        } else {
          const firstItem = reply.items?.[0] || reply.steps?.[0];
          const itemType = firstItem?.type || "text";
          if (itemType !== qrTypeFilter) return false;
        }
      }

      return true;
    });
  }, [quickReplies, responseSearchQuery, quickReplyCategory, qrPillFilter, qrTypeFilter, qrSourceFilter, isAdmin, adminSelectedSession, activeSessionId]);

  const pinnedRepliesForContact = useMemo(() => {
    if (!contactPinnedIds.length) return [];
    return (quickReplies || []).filter((r) => contactPinnedIds.includes(r.id));
  }, [quickReplies, contactPinnedIds]);

  // Group quick replies by category for intermediate-level view
  const groupedReplies = useMemo(() => {
    const groups: Record<string, QuickReplyItem[]> = {};
    for (const reply of filteredReplies) {
      const cat = (reply.category || "Geral").toUpperCase();
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(reply);
    }
    return groups;
  }, [filteredReplies]);

  const [categoryOrder, setCategoryOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("zapflow_qr_category_order");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const handleMoveCategory = (categoryName: string, direction: "up" | "down") => {
    const allCats = Object.keys(groupedReplies);
    let currentOrder = [...categoryOrder];
    for (const c of allCats) {
      if (!currentOrder.includes(c)) currentOrder.push(c);
    }
    const idx = currentOrder.indexOf(categoryName);
    if (idx < 0) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= currentOrder.length) return;
    const nextOrder = [...currentOrder];
    const temp = nextOrder[idx];
    nextOrder[idx] = nextOrder[targetIdx];
    nextOrder[targetIdx] = temp;
    setCategoryOrder(nextOrder);
    try {
      localStorage.setItem("zapflow_qr_category_order", JSON.stringify(nextOrder));
    } catch {}
  };

  const sortedCategoryEntries = useMemo(() => {
    const entries = Object.entries(groupedReplies);
    return entries.sort(([catA], [catB]) => {
      const idxA = categoryOrder.indexOf(catA);
      const idxB = categoryOrder.indexOf(catB);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return catA.localeCompare(catB);
    });
  }, [groupedReplies, categoryOrder]);

  const handleMoveReplyToFolder = async (replyId: string, targetCategory: string) => {
    try {
      const reply = quickReplies.find((r) => r.id === replyId);
      if (!reply) return;
      const updated = { ...reply, category: targetCategory };
      setQuickReplies?.((prev) => prev.map((r) => (r.id === replyId ? updated : r)));
      await apiService.updateQuickReply(replyId, { category: targetCategory });
    } catch (err) {
      console.error("[SidebarPanel] Erro ao mover resposta rápida de pasta:", err);
    }
  };

  // Drag and Drop state for Categories (Folders) and Quick Reply items
  const [draggedCategory, setDraggedCategory] = useState<string | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);
  const [draggedReply, setDraggedReply] = useState<{ id: string; category: string } | null>(null);
  const [dragOverReplyId, setDragOverReplyId] = useState<string | null>(null);

  const handleReorderCategories = (sourceCat: string, targetCat: string) => {
    if (!sourceCat || !targetCat || sourceCat === targetCat) return;
    const allCats = Object.keys(groupedReplies);
    let currentOrder = [...categoryOrder];
    for (const c of allCats) {
      if (!currentOrder.includes(c)) currentOrder.push(c);
    }
    const sourceIdx = currentOrder.indexOf(sourceCat);
    const targetIdx = currentOrder.indexOf(targetCat);
    if (sourceIdx < 0 || targetIdx < 0) return;

    const nextOrder = [...currentOrder];
    nextOrder.splice(sourceIdx, 1);
    nextOrder.splice(targetIdx, 0, sourceCat);
    setCategoryOrder(nextOrder);
    try {
      localStorage.setItem("zapflow_qr_category_order", JSON.stringify(nextOrder));
    } catch {}
  };

  const handleReorderReplies = (sourceReplyId: string, targetReplyId: string, targetCategory: string) => {
    if (!sourceReplyId || !targetReplyId || sourceReplyId === targetReplyId) return;
    setQuickReplies?.((prev) => {
      const sourceIdx = prev.findIndex((r) => r.id === sourceReplyId);
      const targetIdx = prev.findIndex((r) => r.id === targetReplyId);
      if (sourceIdx < 0 || targetIdx < 0) return prev;

      const next = [...prev];
      const [moved] = next.splice(sourceIdx, 1);
      const updated = { ...moved, category: targetCategory };
      next.splice(targetIdx, 0, updated);

      if (moved.category !== targetCategory) {
        void apiService.updateQuickReply(sourceReplyId, { category: targetCategory }).catch(console.error);
      }
      return next;
    });
  };

  const handleMoveReplyOrder = (replyId: string, direction: "up" | "down") => {
    setQuickReplies?.((prev) => {
      const idx = prev.findIndex((r) => r.id === replyId);
      if (idx < 0) return prev;
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = temp;
      return next;
    });
  };

  const [remoteMediaMessages, setRemoteMediaMessages] = useState<ChatMessage[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(false);

  useEffect(() => {
    const convId = selectedConversation?.id ? String(selectedConversation.id) : null;
    if (!convId) {
      setRemoteMediaMessages([]);
      return;
    }

    const cached = remoteMediaCache.get(convId);
    if (cached && Date.now() - cached.cachedAt < 120_000) {
      setRemoteMediaMessages(cached.media);
      return;
    }

    let isCancelled = false;
    const timer = setTimeout(async () => {
      setLoadingMedia(true);
      try {
        const data = await requestApiEndpoint<{ success?: boolean; media?: any[] }>(
          `/api/conversations/${encodeURIComponent(convId)}/media`
        ).catch(() => null);
        if (!isCancelled && Array.isArray(data?.media)) {
          setRemoteMediaMessages(data.media);
          remoteMediaCache.set(convId, { media: data.media, cachedAt: Date.now() });
        }
      } catch (err) {
        // Silent fallback in test/mock environments
      } finally {
        if (!isCancelled) setLoadingMedia(false);
      }
    }, 250);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [selectedConversation?.id]);

  const orderedMessages = useMemo(() => sortMessagesAsc(messages), [messages]);

  const allMediaCandidates = useMemo(() => {
    const fromProps = messages.filter((m) => Boolean(extractMessageAssetUrl(m)));
    const map = new Map<string, ChatMessage>();
    for (const m of remoteMediaMessages) {
      if (m.id) map.set(String(m.id), m);
    }
    for (const m of fromProps) {
      if (m.id) map.set(String(m.id), m);
    }
    return Array.from(map.values()).sort((a, b) => {
      const ta = new Date(a.createdAt || 0).getTime();
      const tb = new Date(b.createdAt || 0).getTime();
      return tb - ta;
    });
  }, [messages, remoteMediaMessages]);

  const filteredMedia = useMemo(() => {
    return allMediaCandidates.filter((message) => {
      const assetUrl = extractMessageAssetUrl(message);
      const type = message.mediaType ?? inferMediaTypeFromSource(assetUrl);
      if (fileFilter === "all") return true;
      if (fileFilter === "image") return type === "image" || type === "sticker";
      if (fileFilter === "file") return type === "file" || type === "document";
      return type === fileFilter;
    });
  }, [allMediaCandidates, fileFilter]);

  const summary = sanitizeSidebarText(aiMemory?.summary ?? selectedConversation?.summary ?? "");
  const agentName =
    selectedConversation?.agent_name ||
    selectedConversation?.assigned_to ||
    selectedConversation?.assignedAgentName ||
    "";
  const hasCustomerMessage = (messages || []).some((message) => !message.fromMe && Boolean(message.content?.trim()));
  const aiStatus = aiRuntime?.loading
    ? "Verificando IA"
    : aiEnabledForConversation
    ? "Respondendo automaticamente"
    : !aiRuntime?.globalEnabled
    ? "IA global pausada"
    : !aiRuntime?.aiOn
    ? "Provedor indisponível"
    : "IA pausada nesta conversa";

  const chooseReply = (reply: QuickReplyItem) => {
    const entries = reply.isFlow ? reply.steps ?? [] : reply.items ?? [];
    if (reply.isFlow || (reply.steps && reply.steps.length > 1) || (reply.items && reply.items.length > 1) || entries.some((entry) => entry.type !== "text") || (reply as any).mediaUrl) {
      setPreviewReply(reply);
    } else {
      setMessageInput(getQuickReplyPreviewText(reply, variableContext));
    }
  };

  const copyPhoneNumber = () => {
    if (!selectedConversation?.phone) return;
    navigator.clipboard.writeText(selectedConversation.phone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const toggleCategoryCollapse = (cat: string) => {
    setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const openCategoryEditor = (name: string) => {
    const metadata = quickReplyCategoryAppearance[name.toLocaleLowerCase()];
    setEditingCategory(name);
    setCategoryEmoji(metadata?.emoji || "📁");
    setCategoryColor(metadata?.color || "#16a34a");
    setCategorySaveError("");
  };

  const saveCategoryEditor = async () => {
    if (!editingCategory || !saveQuickReplyCategoryAppearance || categorySaving) return;
    const key = editingCategory.toLocaleLowerCase();
    setCategorySaveError("");
    setCategorySaving(true);
    try {
      await saveQuickReplyCategoryAppearance(key, { emoji: categoryEmoji.trim() || "📁", color: categoryColor });
      setEditingCategory(null);
    } catch {
      setCategorySaveError("Não foi possível salvar a aparência da categoria. Tente novamente.");
    } finally {
      setCategorySaving(false);
    }
  };

  // Helper to render type icon for quick reply matching Image 1
  const renderReplyTypeIcon = (reply: QuickReplyItem) => {
    const titleLower = (reply.title || "").toLowerCase();
    const isScript =
      reply.isFlow ||
      titleLower.startsWith("script") ||
      (reply.category || "").toLowerCase() === "scripts";
    if (isScript) return <Filter className="h-4 w-4 shrink-0 text-amber-400" />;
    if (
      titleLower.includes("chale") ||
      titleLower.includes("betoneira") ||
      titleLower.includes("churras")
    ) {
      return <Bot className="h-4 w-4 shrink-0 text-emerald-400" />;
    }
    const firstType = reply.items?.[0]?.type || "text";
    if (firstType === "audio") return <Mic className="h-4 w-4 shrink-0 text-blue-400" />;
    if (firstType === "video") return <Video className="h-4 w-4 shrink-0 text-purple-400" />;
    if (firstType === "image" || firstType === "sticker") return <Image className="h-4 w-4 shrink-0 text-cyan-400" />;
    return <FileText className="h-4 w-4 shrink-0 text-emerald-400" />;
  };

  // Clean contact name without @lid
  const cleanName = useMemo(() => {
    const rawName = (selectedConversation?.contactName || "").trim();
    const rawPhone = (selectedConversation?.phone || "").trim();
    const isLidName =
      rawName.includes("@lid") ||
      (/^\d{14,16}$/.test(rawName.replace(/@.*$/, "")) && !rawName.startsWith("55"));
    if (isLidName) {
      const cleanPhoneDigits = rawPhone.replace(/@.*$/, "").replace(/\D/g, "");
      if (rawPhone && !rawPhone.includes("@lid") && cleanPhoneDigits.length >= 10 && cleanPhoneDigits.length <= 13) {
        return formatPhoneNumber(rawPhone);
      }
      return formatPhoneNumber(rawName);
    }
    let name = rawName;
    if (name.includes("@s.whatsapp.net")) name = name.replace(/@s\.whatsapp\.net.*/, "").trim();
    return name || (rawPhone ? formatPhoneNumber(rawPhone) : "Contato");
  }, [selectedConversation?.contactName, selectedConversation?.phone]);

  // Split official WhatsApp labels from internal AI classifier tags
  const { activeWhatsAppLabels, aiSystemTags } = useMemo(() => {
    // 1. Gather all tags and labels from conversation
    const rawConvLabels: string[] = Array.isArray(selectedConversation?.whatsappLabels) && selectedConversation.whatsappLabels.length > 0
      ? selectedConversation.whatsappLabels
      : (Array.isArray((selectedConversation as any)?.whatsapp_labels) && (selectedConversation as any).whatsapp_labels.length > 0
          ? (selectedConversation as any).whatsapp_labels
          : []);

    const allTags = Array.isArray(selectedConversation?.tags) ? selectedConversation.tags : [];
    
    // 2. Identify known system AI tags
    const aiTags: string[] = [];
    const fromTagsOfficial: string[] = [];
    
    for (const t of allTags) {
      const lower = String(t).toLowerCase().trim();
      const isAiTag = Boolean(
        SYSTEM_TAG_TRANSLATIONS[lower] ||
        ["price_request", "warm", "cold", "hot", "send_price", "price_sent", "ficha_gerada", "question", "educate", "out_of_context", "handover_human", "new_lead", "closed", "ready_to_buy", "purchase_intent", "close_sale"].includes(lower)
      );
      
      const matchesRealLabel = realLabels.some((lbl) => lbl.name.toLowerCase().trim() === lower);
      
      if (matchesRealLabel) {
        fromTagsOfficial.push(t);
      } else if (isAiTag) {
        aiTags.push(t);
      } else {
        fromTagsOfficial.push(t);
      }
    }

    // Merge and deduplicate official WhatsApp labels case-insensitively
    const seen = new Map<string, string>();
    for (const name of [...rawConvLabels, ...fromTagsOfficial]) {
      const lower = String(name).toLowerCase().trim();
      const isAi = Boolean(
        SYSTEM_TAG_TRANSLATIONS[lower] ||
        ["price_request", "warm", "cold", "hot", "send_price", "price_sent", "ficha_gerada", "question", "educate", "out_of_context", "handover_human", "new_lead", "closed", "ready_to_buy", "purchase_intent", "close_sale"].includes(lower)
      );
      if (isAi || !lower) continue;
      
      // Prefer the official casing from realLabels if available
      const matchedReal = realLabels.find((lbl) => lbl.name.toLowerCase().trim() === lower);
      const canonicalName = matchedReal?.name || name;
      
      if (!seen.has(lower)) {
        seen.set(lower, canonicalName);
      }
    }

    return { activeWhatsAppLabels: Array.from(seen.values()), aiSystemTags: aiTags };
  }, [selectedConversation?.whatsappLabels, (selectedConversation as any)?.whatsapp_labels, selectedConversation?.tags, realLabels]);

  const panelContent = !isWhatsappConnected ? (
    <div className="flex h-full min-h-0 w-full flex-col items-center justify-center p-6 text-center text-muted-foreground select-none">
      <div className="rounded-2xl bg-amber-500/10 p-4 ring-1 ring-amber-500/20 mb-3">
        <ArrowClockwise className="h-8 w-8 text-amber-500/70" />
      </div>
      <p className="text-sm font-semibold text-foreground">Conexão Offline</p>
      <p className="mt-1 text-xs text-muted-foreground/80 max-w-[220px] leading-relaxed">
        Os detalhes do cliente ficam protegidos enquanto a sessão do WhatsApp estiver desconectada.
      </p>
    </div>
  ) : selectedConversation ? (
    <Tabs
      value={activeTab}
      onValueChange={(value) => {
        const nextTab = value as "ai" | "lead" | "files" | "qr" | "history";
        setRightPanelTab(nextTab);
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem("zapai_right_panel_tab", nextTab);
          } catch {}
        }
      }}
      className="flex h-full min-h-0 w-full flex-col"
    >
      <div className="shrink-0 border-b border-border/60 px-3 sm:px-4 pb-3 pt-3">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Detalhes da conversa</p>
            <p className="truncate text-xs text-muted-foreground">{cleanName}</p>
          </div>
          {isDrawer ? (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground"
              onClick={onClose}
              aria-label="Fechar painel de detalhes"
              title="Fechar painel"
            >
              <X className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground"
              onClick={() => setRightPanelCollapsed(true)}
              aria-label="Recolher painel de detalhes"
              title="Recolher painel"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          )}
        </div>
        <TooltipProvider delayDuration={150}>
          <TabsList className="grid h-10 w-full grid-cols-4 gap-1 bg-muted/30 p-1 rounded-xl border border-border/60">
            {orderedSections.map((section) => {
              const isDragging = draggedTabId === section.id;
              const isOver = dragOverTabId === section.id && draggedTabId !== section.id;

              return (
                <div
                  key={section.id}
                  draggable
                  onDragStart={(e) => handleTabDragStart(e, section.id)}
                  onDragOver={(e) => handleTabDragOver(e, section.id)}
                  onDrop={(e) => handleTabDrop(e, section.id)}
                  onDragEnd={handleTabDragEnd}
                  className={cn(
                    "relative flex items-center justify-center rounded-lg transition-all duration-150 cursor-grab active:cursor-grabbing select-none",
                    isDragging && "opacity-30 scale-90",
                    isOver && "ring-2 ring-emerald-400 bg-emerald-500/15 scale-105"
                  )}
                  title={`${section.fullLabel} (Segure e arraste para trocar a ordem)`}
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <TabsTrigger
                        value={section.id}
                        className={cn(
                          "group flex items-center justify-center py-1 px-1 rounded-lg h-8 w-full transition-all duration-150",
                          "text-muted-foreground hover:text-foreground hover:bg-muted/60 border border-transparent",
                          "data-[state=active]:bg-card/90 data-[state=active]:text-emerald-400 data-[state=active]:font-semibold data-[state=active]:border-emerald-500/40 data-[state=active]:shadow-xs"
                        )}
                        aria-label={section.fullLabel}
                      >
                        <img
                          src={section.iconSrc}
                          alt={section.label}
                          className="h-5 w-5 object-contain shrink-0 drop-shadow-xs transition-transform duration-150 group-hover:scale-110 select-none pointer-events-none"
                          loading="lazy"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = "none";
                          }}
                        />
                        <span className="sr-only">{section.label}</span>
                      </TabsTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs font-medium">
                      <span>{section.fullLabel}</span>
                      <span className="text-[10px] text-muted-foreground block font-normal">Arraste para mover</span>
                    </TooltipContent>
                  </Tooltip>
                </div>
              );
            })}
          </TabsList>
        </TooltipProvider>
      </div>

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain text-sm scrollbar-thin",
          panelWidth < 310 ? "p-2.5" : "p-3 sm:p-3.5"
        )}
      >
        {/* TAB 1: UNIFIED ATENDIMENTO & CLIENTE */}
        <TabsContent value="ai" className="m-0 space-y-3">
          <InboxSectionBoundary fallbackLabel="Atendimento">
            {/* Box 1: ATENDIMENTO IA (Compact Operational Block) */}
            <section className="space-y-2.5 rounded-xl border border-border/70 bg-card/60 p-3 shadow-xs">
              {/* Header: Title + Status Badge */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Bot className="h-4 w-4 text-emerald-500" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Atendimento IA
                  </span>
                </div>
                <div>
                  {aiEnabledForConversation ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      ATIVA
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/20 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                      PAUSADA
                    </span>
                  )}
                </div>
              </div>

              <div className="border-t border-border/50" />

              {/* Row: IA nesta conversa + Real Switch */}
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="conversation-ai-toggle" className="min-w-0 cursor-pointer">
                  <span className="block text-xs font-semibold text-foreground">IA nesta conversa</span>
                  <span className="mt-0.5 block text-[11px] leading-tight text-muted-foreground">{aiStatus}</span>
                </label>
                <Switch
                  id="conversation-ai-toggle"
                  checked={conversationAiOverrideEnabled}
                  onCheckedChange={handleSetConversationAiEnabled}
                  disabled={updatingAiToggle || Boolean(aiRuntime?.loading)}
                  aria-label="Ativar ou pausar IA nesta conversa"
                />
              </div>

              {/* Row: Atendente responsável */}
              <div className="space-y-1">
                <label htmlFor="conversation-agent" className="block text-xs font-medium text-muted-foreground">
                  Atendente responsável
                </label>
                <select
                  id="conversation-agent"
                  value={agentName}
                  onChange={(event) => void handleSetConversationAgent?.(event.target.value)}
                  disabled={loadingAgents || !handleSetConversationAgent || aiAgents.length === 0}
                  className="h-8.5 w-full rounded-lg border border-border/80 bg-background/80 px-2.5 text-xs font-medium text-foreground hover:border-border focus:outline-none focus:ring-1 focus:ring-primary backdrop-blur-sm transition-colors"
                >
                  <option value="" className="bg-background text-foreground">Agente padrão da conexão</option>
                  {agentName && !aiAgents.some((agent) => agent.name === agentName) && (
                    <option value={agentName} className="bg-background text-foreground">{agentName}</option>
                  )}
                  {aiAgents.map((agent) => (
                    <option key={agent.id || agent.name} value={agent.name} className="bg-background text-foreground">
                      {agent.name}
                      {agent.active === false ? " (pausado)" : ""}
                    </option>
                  ))}
                </select>
                {!loadingAgents && aiAgents.length === 0 && (
                  <p className="text-[10px] text-muted-foreground">Cadastre um agente em IA & Automação.</p>
                )}
              </div>

              {/* Compact Sugerir Resposta Button */}
              <div className="pt-0.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 w-full gap-1.5 rounded-lg border-border/80 text-xs font-medium hover:bg-muted/50 transition-colors"
                  disabled={Boolean(aiRuntime?.loading) || !aiRuntime?.providerReady || suggestingResponse || !hasCustomerMessage}
                  onClick={() => void handleSuggestResponse()}
                >
                  <Bot className="h-3.5 w-3.5 text-primary" />
                  {suggestingResponse ? "Preparando sugestão…" : "Sugerir resposta"}
                </Button>
                {!hasCustomerMessage ? (
                  <p className="mt-1 text-[10px] text-muted-foreground/80">
                    Aguarde uma mensagem do cliente para gerar sugestão.
                  </p>
                ) : null}
              </div>
            </section>

            {/* Box 2: DADOS DO CLIENTE (Directly Below, Zero Waste) */}
            <section className="space-y-2.5 rounded-xl border border-border/70 bg-card/60 p-3 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Dados do Cliente
                </span>
                {selectedConversation.phone && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                    onClick={copyPhoneNumber}
                  >
                    <Copy className="h-3 w-3" />
                    {copiedPhone ? "Copiado!" : "Copiar"}
                  </Button>
                )}
              </div>

              <div className="border-t border-border/50" />

              {/* Contact Avatar + Name + WhatsApp presence status */}
              <div className="flex items-center gap-2.5">
                <div
                  className="relative group/avatar shrink-0 cursor-pointer"
                  onClick={() => window.dispatchEvent(new CustomEvent("zapflow:open-lead-modal"))}
                  title="Abrir ficha completa do contato (Pop-up)"
                >
                  <Avatar className="h-10 w-10 border border-border/60 shadow-xs transition-transform hover:scale-105">
                    {leadAvatar ? (
                      <AvatarImage
                        src={leadAvatar}
                        alt={cleanName}
                        className="object-cover"
                      />
                    ) : null}
                    <AvatarFallback className="bg-primary/10 font-bold text-xs text-primary">
                      {getInitials(cleanName)}
                    </AvatarFallback>
                  </Avatar>
                  {/* Presença do contato: Sincronizada 100% com o header central */}
                  {isCustomerPresenceOnline && (
                    <span
                      className="absolute -bottom-0.5 -left-0.5 z-10 flex h-3.5 w-3.5 items-center justify-center pointer-events-none"
                      title="Cliente online no WhatsApp"
                    >
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 border-2 border-background shadow-[0_0_6px_rgba(16,185,129,0.9)]" />
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRefreshAvatar()}
                    disabled={refreshingAvatar}
                    className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-background border border-border shadow-xs flex items-center justify-center text-muted-foreground hover:text-primary transition-all opacity-80 group-hover/avatar:opacity-100"
                    title="Atualizar foto do WhatsApp"
                    aria-label="Atualizar foto do WhatsApp"
                  >
                    <ArrowClockwise className={cn("h-2.5 w-2.5", refreshingAvatar && "animate-spin text-primary")} />
                  </button>
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-xs font-semibold text-foreground cursor-pointer hover:text-primary transition-colors"
                    title="Clique para abrir ficha completa do contato"
                    onClick={() => window.dispatchEvent(new CustomEvent("zapflow:open-lead-modal"))}
                  >
                    {cleanName}
                  </p>
                  {/* Telefone / Identificador completo logo abaixo do nome */}
                  <p className="text-[11px] font-mono text-muted-foreground select-all truncate mt-0.5" title="Telefone / Identificador WhatsApp">
                    {phoneMeta.display}
                  </p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    {/* Status interativo clicável: sincronizado com header central */}
                    <button
                      type="button"
                      onClick={() => setShowDetailedPresence((prev) => !prev)}
                      className={cn(
                        "inline-flex items-center gap-1 text-[11px] font-medium transition-colors hover:underline cursor-pointer rounded px-1 py-0.2 -ml-1",
                        isCustomerPresenceOnline ? "text-emerald-400 hover:bg-emerald-500/10" : "text-muted-foreground hover:bg-muted"
                      )}
                      title="Clique para alternar entre status e última visualização"
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full inline-block shrink-0",
                          isCustomerPresenceOnline ? "bg-emerald-400 animate-pulse" : "bg-muted-foreground/40"
                        )}
                      />
                      <span>
                        {showDetailedPresence
                          ? (isCustomerPresenceOnline ? "Online agora" : (lastSeenLabel ? `Visto: ${lastSeenLabel}` : "Visto recentemente"))
                          : (isCustomerPresenceOnline ? "Online" : (lastSeenLabel ? `Visto: ${lastSeenLabel}` : "Visto recentemente"))}
                      </span>
                    </button>
                    <span className="text-muted-foreground/40">•</span>
                    <span className="truncate text-[11px] font-medium text-foreground/80">
                      {FUNNEL_STAGES.find((s) => s.id === selectedConversation.funnel_stage)?.label || selectedConversation.funnel_stage || "Novo Lead"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Destaque do Número do Cliente com Botão de Copiar */}
              <div className="flex items-center justify-between rounded-lg bg-emerald-500/[0.08] border border-emerald-500/20 px-2.5 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="h-7 w-7 rounded-md bg-emerald-500/15 flex items-center justify-center text-emerald-400 shrink-0">
                    <Phone className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[10px] font-medium text-emerald-400/90 uppercase tracking-wider">
                        {phoneMeta.isGroup
                          ? "Grupo WhatsApp"
                          : phoneMeta.isLid
                          ? "Identificador WhatsApp"
                          : phoneMeta.isRealPhone
                          ? "Número WhatsApp"
                          : "Contato WhatsApp"}
                      </p>
                      {phoneMeta.badge && (
                        <span className={cn(
                          "px-1.5 py-0.2 rounded text-[9px] font-semibold border",
                          phoneMeta.isRealPhone 
                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/35"
                            : "bg-sky-500/20 text-sky-300 border-sky-500/35"
                        )}>
                          {phoneMeta.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-foreground font-mono select-all break-all mt-0.5">
                      {phoneMeta.display}
                    </p>
                  </div>
                </div>
                {phoneMeta.raw && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-[11px] text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/20 shrink-0"
                    onClick={() => {
                      navigator.clipboard.writeText(phoneMeta.raw);
                      setCopiedPhone(true);
                      setTimeout(() => setCopiedPhone(false), 2000);
                    }}
                    title="Copiar número / identificador"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedPhone ? "Copiado!" : "Copiar"}
                  </Button>
                )}
              </div>

              {/* 2-column compact grid: Origem & Acesso à Ficha 360 do Contato */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-muted/40 px-2.5 py-1.5 border border-border/40">
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Origem</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-foreground">
                    {getConversationSourceLabel(selectedConversation)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("zapflow:open-lead-modal"))}
                  className="rounded-lg bg-muted/40 hover:bg-muted/70 px-2.5 py-1.5 border border-border/40 text-left transition-colors cursor-pointer group"
                  title="Abrir ficha completa do contato com Afunilamento de IA e Análise de Conversa"
                >
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                    <span>Ficha 360</span>
                    <Sparkles className="h-2.5 w-2.5 text-primary group-hover:scale-110 transition-transform" />
                  </p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-primary">
                    Ver Contatos &rarr;
                  </p>
                </button>
              </div>

              {/* Seção de Etiquetas de Contato - Padrão Oficial WhatsApp Web */}
              <div className="border-t border-border/40 pt-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-primary" />
                    <p className="text-xs font-bold text-foreground">Etiquetas WhatsApp</p>
                    {activeWhatsAppLabels.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary/15 text-primary border border-primary/25">
                        {activeWhatsAppLabels.length}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {/* Botão de Auto-Etiquetamento Inteligente com IA */}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px] font-semibold gap-1 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 rounded-md"
                      onClick={handleAutoTagWithAi}
                      disabled={autoTagging}
                      title="Ler conversa com IA e aplicar etiquetas reais automaticamente"
                    >
                      <Sparkles className={cn("h-3 w-3", autoTagging && "animate-spin text-emerald-400")} />
                      <span>{autoTagging ? "Analisando..." : "Auto-IA"}</span>
                    </Button>

                    <Popover open={tagPickerOpen} onOpenChange={setTagPickerOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px] font-medium gap-1 text-primary hover:text-primary hover:bg-primary/10 rounded-md"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Etiquetas</span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        side="bottom"
                        className="w-80 p-3 bg-card/95 backdrop-blur-xl border border-border/80 shadow-2xl rounded-xl z-50 text-foreground"
                      >
                        <div className="space-y-3">
                          {/* Header do Menu de Etiquetas */}
                          <div className="flex items-center justify-between pb-2 border-b border-border/40">
                            <div className="flex items-center gap-1.5">
                              <Tag className="h-3.5 w-3.5 text-primary" />
                              <p className="text-xs font-bold text-foreground">Etiquetas WhatsApp</p>
                              <span className="text-[10px] text-muted-foreground">({realLabels.length})</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                onClick={handleSyncLabels}
                                title="Sincronizar etiquetas com WhatsApp"
                                disabled={loadingRealLabels}
                              >
                                <RefreshCw className={cn("h-3 w-3", loadingRealLabels && "animate-spin text-primary")} />
                              </Button>
                              <button
                                type="button"
                                onClick={() => setTagPickerOpen(false)}
                                className="p-1 rounded text-muted-foreground hover:text-foreground"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          {/* Lista de Etiquetas Reais com Checkbox e Cores */}
                          <div className="max-h-56 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                            {loadingRealLabels && realLabels.length === 0 ? (
                              <div className="py-4 text-center text-xs text-muted-foreground">Carregando etiquetas...</div>
                            ) : realLabels.length === 0 ? (
                              <div className="py-4 text-center text-xs text-muted-foreground">Nenhuma etiqueta encontrada.</div>
                            ) : (
                              realLabels.map((lbl) => {
                                const isSelected = activeWhatsAppLabels.some(
                                  (t) => t.toLowerCase().trim() === lbl.name.toLowerCase().trim()
                                );
                                const isEditing = editingLabelId === lbl.id;

                                if (isEditing) {
                                  return (
                                    <div key={lbl.id} className="p-2 rounded-lg bg-muted/40 border border-primary/30 space-y-2">
                                      <div className="flex gap-1.5 items-center">
                                        <Input
                                          value={editLabelName}
                                          onChange={(e) => setEditLabelName(e.target.value)}
                                          className="h-6 text-xs bg-background"
                                          autoFocus
                                        />
                                        <Button
                                          size="sm"
                                          className="h-6 px-2 text-[10px] font-bold"
                                          onClick={() => handleSaveEditLabel(lbl.id)}
                                        >
                                          Salvar
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          className="h-6 px-1.5 text-[10px]"
                                          onClick={() => setEditingLabelId(null)}
                                        >
                                          X
                                        </Button>
                                      </div>
                                      <div className="flex flex-wrap gap-1">
                                        {OFFICIAL_WPP_COLORS.map((col) => (
                                          <button
                                            key={col.hex}
                                            type="button"
                                            onClick={() => setEditLabelColorHex(col.hex)}
                                            className={cn(
                                              "h-3.5 w-3.5 rounded-full transition-transform",
                                              editLabelColorHex.toLowerCase() === col.hex.toLowerCase()
                                                ? "scale-125 ring-2 ring-primary ring-offset-1"
                                                : "hover:scale-110 opacity-70 hover:opacity-100"
                                            )}
                                            style={{ backgroundColor: col.hex }}
                                            title={col.name}
                                          />
                                        ))}
                                      </div>
                                    </div>
                                  );
                                }

                                return (
                                  <div
                                    key={lbl.id}
                                    className={cn(
                                      "flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer transition-all border group",
                                      isSelected
                                        ? "bg-primary/10 border-primary/40 text-foreground"
                                        : "hover:bg-muted/30 border-transparent text-muted-foreground hover:text-foreground"
                                    )}
                                    onClick={() => handleToggleRealLabel(lbl.name)}
                                  >
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                      <span
                                        className="h-3 w-3 rounded-full shrink-0 shadow-xs"
                                        style={{ backgroundColor: lbl.color_hex || "#00d26a" }}
                                      />
                                      <span className="text-xs font-medium truncate">{lbl.name}</span>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingLabelId(lbl.id);
                                          setEditLabelName(lbl.name);
                                          setEditLabelColorHex(lbl.color_hex || "#00d26a");
                                        }}
                                        className="opacity-0 group-hover:opacity-100 p-1 hover:text-primary transition-opacity"
                                        title="Editar etiqueta"
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteLabel(lbl.id, lbl.name);
                                        }}
                                        className="opacity-0 group-hover:opacity-100 p-1 hover:text-destructive transition-opacity"
                                        title="Excluir etiqueta"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>

                                      <div
                                        className={cn(
                                          "h-4 w-4 rounded border flex items-center justify-center transition-colors shrink-0",
                                          isSelected
                                            ? "bg-primary border-primary text-primary-foreground"
                                            : "border-muted-foreground/40 bg-background/50"
                                        )}
                                      >
                                        {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>

                          {/* Criar Nova Etiqueta WhatsApp */}
                          <div className="pt-2 border-t border-border/40 space-y-2">
                            {!isCreatingNewLabel ? (
                              <button
                                type="button"
                                onClick={() => setIsCreatingNewLabel(true)}
                                className="w-full flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary transition-colors py-1"
                              >
                                <Plus className="h-3.5 w-3.5 text-primary" />
                                <span>+ Criar nova etiqueta WhatsApp</span>
                              </button>
                            ) : (
                              <div className="space-y-2 p-2 bg-muted/20 rounded-lg border border-border/60 animate-in fade-in-0">
                                <div className="flex gap-1.5">
                                  <Input
                                    placeholder="Nome da etiqueta..."
                                    value={localTagInput}
                                    onChange={(e) => setLocalTagInput(e.target.value)}
                                    className="h-7 text-xs bg-background"
                                    autoFocus
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        void handleCreateRealLabel();
                                      }
                                    }}
                                  />
                                  <Button
                                    size="sm"
                                    className="h-7 px-2.5 text-xs font-bold shrink-0"
                                    disabled={!localTagInput.trim()}
                                    onClick={() => void handleCreateRealLabel()}
                                  >
                                    Salvar
                                  </Button>
                                </div>
                                <div className="flex flex-wrap gap-1 pt-1">
                                  {OFFICIAL_WPP_COLORS.map((col) => (
                                    <button
                                      key={col.hex}
                                      type="button"
                                      onClick={() => setNewLabelColorHex(col.hex)}
                                      className={cn(
                                        "h-3.5 w-3.5 rounded-full transition-transform",
                                        newLabelColorHex.toLowerCase() === col.hex.toLowerCase()
                                          ? "scale-125 ring-2 ring-primary ring-offset-1"
                                          : "hover:scale-110 opacity-70 hover:opacity-100"
                                      )}
                                      style={{ backgroundColor: col.hex }}
                                      title={col.name}
                                    />
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                {/* Badges de Etiquetas Reais do WhatsApp com Cores Oficiais */}
                <div className="pt-0.5">
                  {activeWhatsAppLabels.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {activeWhatsAppLabels.map((tag) => {
                        const matched = realLabels.find((l) => l.name.toLowerCase().trim() === tag.toLowerCase().trim());
                        const customHex = matched?.color_hex;
                        return (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium border transition-all shadow-xs"
                            style={
                              customHex
                                ? {
                                    backgroundColor: `${customHex}18`,
                                    borderColor: `${customHex}60`,
                                    color: customHex,
                                  }
                                : undefined
                            }
                          >
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: customHex || "#00d26a" }}
                            />
                            <span className="font-semibold">{tag}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleRealLabel(tag)}
                              className="hover:opacity-80 p-0.5 rounded-full hover:bg-background/20 cursor-pointer"
                              title={`Remover etiqueta ${tag}`}
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setTagPickerOpen(true)}
                      className="w-full py-2 px-3 rounded-lg border border-dashed border-border/70 hover:border-primary/50 bg-muted/20 hover:bg-primary/5 transition-all flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-primary cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Adicionar etiqueta do WhatsApp</span>
                    </button>
                  )}

                  {/* Redirecionamento limpo para os padrões de IA na Ficha do Contato */}
                  {aiSystemTags.length > 0 && (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent("zapflow:open-lead-modal"))}
                      className="w-full mt-2.5 py-1.5 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 text-emerald-400 text-[11px] font-medium flex items-center justify-between transition-colors group cursor-pointer"
                      title="Padrões e tags identificados pelo algoritmo de IA nesta conversa"
                    >
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="h-3 w-3 text-emerald-400 group-hover:scale-110 transition-transform" />
                        <span>{aiSystemTags.length} Padrões de IA no Contato</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground group-hover:text-foreground">Ver na Ficha &rarr;</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Notas do Atendimento */}
              <div className="border-t border-border/40 pt-2">
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="client-notes" className="text-[11px] font-medium text-muted-foreground">
                    Notas do Atendimento
                  </label>
                  {savingNotes && <span className="text-[10px] text-primary">Salvando…</span>}
                </div>
                <textarea
                  id="client-notes"
                  value={leadNotes}
                  onChange={(event) => setLeadNotes(event.target.value)}
                  placeholder="Registre contexto ou preferências deste cliente..."
                  className="min-h-16 w-full resize-y rounded-lg border border-border/70 bg-background/60 p-2 text-xs leading-relaxed outline-none focus:ring-1 focus:ring-primary"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-1.5 h-7 text-xs"
                  disabled={savingNotes}
                  onClick={async () => {
                    setSavingNotes(true);
                    try {
                      await handleSaveLeadNotes();
                    } finally {
                      setSavingNotes(false);
                    }
                  }}
                >
                  {savingNotes ? "Salvando…" : "Salvar notas"}
                </Button>
              </div>

              {/* AI Memory / Summary */}
              {summary ? (
                <details className="rounded-lg border border-border/40 bg-muted/20">
                  <summary className="cursor-pointer p-2 text-[11px] font-medium text-muted-foreground hover:text-foreground">
                    Resumo salvo da conversa
                  </summary>
                  <p className="px-2.5 pb-2 text-xs leading-relaxed text-muted-foreground">
                    {summary}
                  </p>
                  {aiMemory?.last_updated && (
                    <p className="px-2.5 pb-2 text-[9.5px] text-muted-foreground/70">
                      Atualizado em {new Date(aiMemory.last_updated).toLocaleString("pt-BR")}
                    </p>
                  )}
                </details>
              ) : null}
            </section>
          </InboxSectionBoundary>
        </TabsContent>

        {/* TAB 2: INTERMEDIATE-LEVEL RESPOSTAS RÁPIDAS (MATCHING USER REFERENCE) */}
        <TabsContent value="qr" className="m-0 space-y-4">
          <InboxSectionBoundary fallbackLabel="Respostas Rápidas">
            {quickReplyCategoryAppearanceError && (
              <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-amber-600">
                <span>Não foi possível carregar emoji e cor das categorias. O padrão está sendo exibido.</span>
                {onRetryQuickReplyCategoryAppearance && <Button size="sm" variant="outline" className="h-7 shrink-0 px-2 text-[11px]" onClick={() => void onRetryQuickReplyCategoryAppearance().catch(() => undefined)}>Tentar novamente</Button>}
              </div>
            )}
            {/* Admin Connection Filter */}
            {isAdmin && (
              <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-muted/40 border border-border/50 text-xs mb-1 min-w-0 overflow-hidden">
                <div className="flex items-center gap-1.5 text-muted-foreground shrink-0 font-medium text-[11px]">
                  <Smartphone className="h-3.5 w-3.5 text-primary" />
                  <span>Conexão:</span>
                </div>
                <select
                  value={adminSelectedSession}
                  onChange={(e) => setAdminSelectedSession(e.target.value)}
                  className="flex-1 min-w-0 w-full bg-background border border-border rounded-lg px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary truncate"
                  aria-label="Filtrar respostas rápidas por conexão"
                >
                  <option value="current">
                    Este WhatsApp ({activeSessionId || "atual"})
                  </option>
                  <option value="all">
                    ✦ Todos os WhatsApps (Todas as conexões)
                  </option>
                  {availableSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || s.id} ({s.phone || s.id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Source Tabs: Todos / WhatsApp / ZAI */}
            {(() => {
              const waCount = quickReplies.filter((r) => r.source === "whatsapp").length;
              const zaiCount = quickReplies.filter((r) => r.source !== "whatsapp").length;
              const waFullLabel = `WhatsApp (${waCount})`;
              return (
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-border/60 bg-muted/20 p-1">
                  <button
                    type="button"
                    onClick={() => setQrSourceFilter("all")}
                    title={`Todos (${quickReplies.length})`}
                    aria-label={`Todos (${quickReplies.length})`}
                    className={cn(
                      "min-w-0 truncate rounded-lg px-1.5 py-1 text-[10px] font-semibold transition-all",
                      qrSourceFilter === "all"
                        ? "bg-foreground text-background shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Todos ({quickReplies.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrSourceFilter("whatsapp")}
                    title={waFullLabel}
                    aria-label={waFullLabel}
                    className={cn(
                      "min-w-0 truncate rounded-lg px-1.5 py-1 text-[10px] font-semibold transition-all",
                      qrSourceFilter === "whatsapp"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20",
                    )}
                  >
                    {panelWidth < 285 ? `WA (${waCount})` : waFullLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrSourceFilter("system")}
                    title={`ZAI (${zaiCount})`}
                    aria-label={`ZAI (${zaiCount})`}
                    className={cn(
                      "min-w-0 truncate rounded-lg px-1.5 py-1 text-[10px] font-semibold transition-all",
                      qrSourceFilter === "system"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-indigo-600 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20",
                    )}
                  >
                    ZAI ({zaiCount})
                  </button>
                </div>
              );
            })()}

            {/* Top Filter Pills */}
            <div className="space-y-2">
              {(() => {
                const isFilterStripScrollable = panelWidth < 380;
                const filterPills = (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setQrPillFilter("all");
                        setQrTypeFilter("all");
                        setQuickReplyCategory("all");
                        setQrSourceFilter("all");
                      }}
                      className={cn(
                        "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-medium transition-colors",
                        qrPillFilter === "all" && qrTypeFilter === "all" && quickReplyCategory === "all"
                          ? "bg-primary text-primary-foreground font-semibold"
                          : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      Tudo
                    </button>
                    <DropdownMenu
                      open={qrTypeMenuOpen}
                      onOpenChange={(nextOpen) => {
                        if (suppressTypePointerOpenRef.current) {
                          suppressTypePointerOpenRef.current = false;
                          return;
                        }
                        setQrTypeMenuOpen(nextOpen);
                      }}
                    >
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          onPointerDown={() => {
                            wasTypeOpenOnPointerDownRef.current = qrTypeMenuOpen;
                            if (isFilterStripScrollable && !qrTypeMenuOpen) {
                              suppressTypePointerOpenRef.current = true;
                              window.setTimeout(() => {
                                suppressTypePointerOpenRef.current = false;
                              }, 0);
                            }
                          }}
                          onClick={() => {
                            const wasOpen = wasTypeOpenOnPointerDownRef.current;
                            wasTypeOpenOnPointerDownRef.current = false;
                            if (isFilterStripScrollable && !wasOpen) {
                              setQrTypeMenuOpen((prev) => !prev);
                            }
                          }}
                          className={cn(
                            "shrink-0 whitespace-nowrap flex items-center gap-1 rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-medium transition-colors",
                            qrTypeFilter !== "all"
                              ? "bg-primary text-primary-foreground font-semibold"
                              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          Por Tipo <ChevronDown className="h-3 w-3" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuItem onClick={() => setQrTypeFilter("all")}>Todos os tipos</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setQrTypeFilter("text")}>Texto</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setQrTypeFilter("audio")}>Áudio</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setQrTypeFilter("image")}>Imagem</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setQrTypeFilter("video")}>Vídeo</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setQrTypeFilter("flow")}>Fluxo Sequencial</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <button
                      type="button"
                      onClick={() => setQrPillFilter(qrPillFilter === "uncategorized" ? "all" : "uncategorized")}
                      className={cn(
                        "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-medium transition-colors",
                        qrPillFilter === "uncategorized"
                          ? "bg-primary text-primary-foreground font-semibold"
                          : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      Sem Categoria
                    </button>

                    {categories.length > 0 && (
                      <DropdownMenu
                        open={qrCategoryMenuOpen}
                        onOpenChange={(nextOpen) => {
                          if (suppressCategoryPointerOpenRef.current) {
                            suppressCategoryPointerOpenRef.current = false;
                            return;
                          }
                          setQrCategoryMenuOpen(nextOpen);
                        }}
                      >
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            onPointerDown={() => {
                              wasCategoryOpenOnPointerDownRef.current = qrCategoryMenuOpen;
                              if (isFilterStripScrollable && !qrCategoryMenuOpen) {
                                suppressCategoryPointerOpenRef.current = true;
                                window.setTimeout(() => {
                                  suppressCategoryPointerOpenRef.current = false;
                                }, 0);
                              }
                            }}
                            onClick={() => {
                              const wasOpen = wasCategoryOpenOnPointerDownRef.current;
                              wasCategoryOpenOnPointerDownRef.current = false;
                              if (isFilterStripScrollable && !wasOpen) {
                                setQrCategoryMenuOpen((prev) => !prev);
                              }
                            }}
                            className={cn(
                              "shrink-0 whitespace-nowrap flex items-center gap-1 rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-medium transition-colors",
                              quickReplyCategory !== "all"
                                ? "bg-primary text-primary-foreground font-semibold"
                                : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                            )}
                          >
                            Por Categoria <ChevronDown className="h-3 w-3" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                          <DropdownMenuItem onClick={() => setQuickReplyCategory("all")}>
                            Todas as categorias
                          </DropdownMenuItem>
                          {categories.map((cat) => {
                            const app = quickReplyCategoryAppearance[cat.toLocaleLowerCase()] || { emoji: "📁", color: "#16a34a" };
                            return (
                              <DropdownMenuItem key={cat} onClick={() => setQuickReplyCategory(cat)} className="flex items-center gap-2">
                                <CategoryMonochromeIcon iconOrEmoji={app.emoji} className="h-3.5 w-3.5" style={{ color: app.color }} />
                                <span>{cat}</span>
                              </DropdownMenuItem>
                            );
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}

                    <button
                      type="button"
                      onClick={() => setQrPillFilter(qrPillFilter === "favorites" ? "all" : "favorites")}
                      className={cn(
                        "shrink-0 whitespace-nowrap flex items-center gap-1 rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-medium transition-colors",
                        qrPillFilter === "favorites"
                          ? "bg-primary text-primary-foreground font-semibold"
                          : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <Star className="h-3 w-3" />
                      Mais Usadas
                    </button>
                  </>
                );

                return isFilterStripScrollable ? (
                  <HorizontalDragStrip
                    data-testid="qr-filter-pills-strip"
                    className="flex flex-nowrap items-center gap-1 w-full pb-0.5"
                  >
                    {filterPills}
                  </HorizontalDragStrip>
                ) : (
                  <div className="flex flex-wrap gap-1">{filterPills}</div>
                );
              })()}

              {/* Search bar + New button with Dropdown matching Image 1 */}
              <div className="flex items-center gap-1.5 sm:gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label="Pesquisar resposta rápida"
                    value={responseSearchQuery}
                    onChange={(event) => setResponseSearchQuery(event.target.value)}
                    placeholder="Pesquisar resposta rápida"
                    className="h-9 pl-8 text-xs"
                  />
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      className="h-9 shrink-0 gap-1 px-2.5 sm:px-3 text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-medium"
                      aria-label="Criar nova"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Nova
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48 z-50">
                    <DropdownMenuItem
                      onClick={openCreateQuickReplyDialog}
                      className="flex items-center gap-2.5 cursor-pointer py-2"
                    >
                      <Zap className="h-4 w-4 text-amber-400" />
                      <span className="font-semibold text-xs">Respostas Rápidas</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        openCreateQuickReplyDialog();
                      }}
                      className="flex items-center gap-2.5 cursor-pointer py-2"
                    >
                      <Filter className="h-4 w-4 text-blue-400" />
                      <span className="font-semibold text-xs">Script</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => openCategoryEditor("Nova Categoria")}
                      className="flex items-center gap-2.5 cursor-pointer py-2"
                    >
                      <Folder className="h-4 w-4 text-emerald-400" />
                      <span className="font-semibold text-xs">Categoria</span>
                    </DropdownMenuItem>
                    <ImportWhatsappQuickRepliesMenuItem />
                  </DropdownMenuContent>
                </DropdownMenu>
                <ImportWhatsappQuickRepliesDialog />
              </div>
            </div>

            {/* Seção de Respostas Vinculadas a este Contato */}
            {pinnedRepliesForContact.length > 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 shadow-sm space-y-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400 min-w-0 truncate">
                    <Pin className="h-3.5 w-3.5 shrink-0 fill-emerald-400 text-emerald-400 -rotate-45" />
                    <span className="truncate">Vinculadas ao Contato ({pinnedRepliesForContact.length})</span>
                  </span>
                  {panelWidth >= 320 && (
                    <span className="text-[10px] text-muted-foreground/80 shrink-0">Fixas para este lead</span>
                  )}
                </div>
                <div className="space-y-1.5">
                  {pinnedRepliesForContact.map((reply) => (
                    <div
                      key={`contact-pinned-${reply.id}`}
                      className={cn(
                        "group relative flex items-center justify-between rounded-lg border border-emerald-500/20 bg-background/80 hover:border-emerald-500/40 transition-colors",
                        panelWidth < 310 ? "p-1.5 gap-1" : "p-2 gap-1.5"
                      )}
                    >
                      <HorizontalDragStrip className="min-w-0 flex-1 pr-1">
                        <div className="flex w-max min-w-full items-center gap-1.5 whitespace-nowrap">
                          <span className="text-xs font-semibold text-foreground whitespace-nowrap">
                            {reply.title && !looksLikeRawJson(reply.title) ? reply.title : cleanQuickReplyPreviewText(reply)}
                          </span>
                          {panelWidth >= 320 && reply.category && (
                            <span className="rounded bg-muted px-1.5 py-0.2 text-[9px] text-muted-foreground uppercase shrink-0">{reply.category}</span>
                          )}
                          {panelWidth >= 320 && (reply as any).sessionId && (
                            <span className="rounded bg-primary/10 text-primary px-1 text-[9px] font-mono shrink-0">{(reply as any).sessionId}</span>
                          )}
                        </div>
                        {panelWidth >= 320 && (
                          <p className="whitespace-nowrap text-[11px] text-muted-foreground/90 mt-0.5">{getQuickReplyPreviewText(reply, variableContext)}</p>
                        )}
                      </HorizontalDragStrip>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10"
                          title="Desvincular deste contato"
                          aria-label="Desvincular deste contato"
                          onClick={(e) => void handleTogglePinToContact(reply.id, e)}
                        >
                          <PinOff className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          className={cn(
                            "h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium gap-1",
                            panelWidth < 310 ? "px-2" : "px-2.5"
                          )}
                          title="Enviar para este contato"
                          aria-label="Enviar para este contato"
                          onClick={() => void sendQuickReply(reply, 0)}
                        >
                          <Send className="h-3 w-3" />
                          {panelWidth >= 310 && <span>Enviar</span>}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Replies List */}
            {quickRepliesLoading ? (
              <p className="py-6 text-center text-xs text-muted-foreground">Carregando respostas…</p>
            ) : quickRepliesError ? (
              <p
                role="alert"
                className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-500"
              >
                Não foi possível carregar as respostas rápidas. Reabra o Inbox para tentar novamente.
              </p>
            ) : filteredReplies.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                {quickReplies.length
                  ? "Nenhuma resposta rápida encontrada para os filtros selecionados."
                  : "Crie sua primeira resposta rápida para agilizar seu atendimento."}
              </p>
            ) : (
              <div className="space-y-3">
                {sortedCategoryEntries.map(([categoryName, items], catIndex) => {
                  const isCollapsed = Boolean(collapsedCategories[categoryName]);
                  const appearance = quickReplyCategoryAppearance[categoryName.toLocaleLowerCase()] || { emoji: "📁", color: "#16a34a" };
                  const isCompactWidth = panelWidthMode === "compact";
                  const isWideWidth = panelWidthMode === "wide";
                  const showSessionBadge = isWideWidth || (panelWidthMode === "medium" && panelWidth >= 345);
                  const showInlineSecondaryActions = isWideWidth;
                  const showSnippetPreview = isWideWidth;
                  return (
                    <div
                      key={categoryName}
                      className={cn(
                        "rounded-xl border transition-all overflow-hidden",
                        dragOverCategory === categoryName
                          ? "border-primary bg-primary/10 shadow-md ring-2 ring-primary/40 scale-[1.01]"
                          : "border-border/60 bg-card/30"
                      )}
                    >
                      {/* Category Header (Folder card with isolated drag handle) */}
                      <div
                        onDragEnd={() => {
                          setDraggedCategory(null);
                          setDragOverCategory(null);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverCategory !== categoryName) {
                            setDragOverCategory(categoryName);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverCategory === categoryName) {
                            setDragOverCategory(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverCategory(null);
                          try {
                            const raw = e.dataTransfer.getData("application/json");
                            if (!raw) return;
                            const payload = JSON.parse(raw);
                            if (payload.type === "category" && payload.name && payload.name !== categoryName) {
                              handleReorderCategories(payload.name, categoryName);
                            } else if (payload.type === "reply" && payload.id) {
                              handleMoveReplyToFolder(payload.id, categoryName);
                            }
                          } catch (err) {
                            console.error("[SidebarPanel] Erro no drop de categoria:", err);
                          }
                        }}
                        className={cn(
                          "flex items-center justify-between py-2 text-xs font-semibold text-foreground select-none transition-colors",
                          isCompactWidth ? "px-2 gap-1" : "px-3 gap-1.5",
                          draggedCategory === categoryName && "opacity-40",
                          dragOverCategory === categoryName ? "bg-primary/20" : "bg-muted/40 hover:bg-muted/60"
                        )}
                      >
                        <span
                          draggable={true}
                          data-drag-handle="category"
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/json", JSON.stringify({ type: "category", name: categoryName }));
                            e.dataTransfer.effectAllowed = "move";
                            setDraggedCategory(categoryName);
                          }}
                          onDragEnd={() => {
                            setDraggedCategory(null);
                            setDragOverCategory(null);
                          }}
                          title="Arraste para reordenar esta pasta ou solte uma resposta aqui"
                          aria-label={`Reordenar pasta ${categoryName}`}
                          className="flex items-center gap-1.5 shrink-0 text-muted-foreground/50 hover:text-foreground cursor-grab active:cursor-grabbing py-0.5"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                        <HorizontalDragStrip className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => toggleCategoryCollapse(categoryName)}
                            className="flex w-max min-w-full items-center gap-1.5 text-left hover:text-primary transition-colors whitespace-nowrap py-0.5"
                          >
                            <span
                              aria-hidden="true"
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded"
                              style={{ color: appearance.color }}
                            >
                              <CategoryMonochromeIcon iconOrEmoji={appearance.emoji} className="h-4 w-4" style={{ color: appearance.color }} />
                            </span>
                            <span className="whitespace-nowrap">{categoryName}</span>
                            <span className="rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-[10px] text-muted-foreground font-normal shrink-0">{items.length}</span>
                            {isCollapsed ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronUp className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        </HorizontalDragStrip>
                        <div className={cn("flex items-center shrink-0", isCompactWidth ? "gap-0.5" : "gap-1 ml-1")}>
                          <button
                            type="button"
                            disabled={catIndex === 0}
                            title="Mover pasta para cima"
                            aria-label={`Mover pasta ${categoryName} para cima`}
                            className="p-1 rounded text-muted-foreground hover:bg-background/80 hover:text-foreground disabled:opacity-25 disabled:pointer-events-none transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveCategory(categoryName, "up");
                            }}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={catIndex === sortedCategoryEntries.length - 1}
                            title="Mover pasta para baixo"
                            aria-label={`Mover pasta ${categoryName} para baixo`}
                            className="p-1 rounded text-muted-foreground hover:bg-background/80 hover:text-foreground disabled:opacity-25 disabled:pointer-events-none transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveCategory(categoryName, "down");
                            }}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-background/70 hover:text-foreground"
                            onClick={() => openCategoryEditor(categoryName)}
                          >
                            Editar
                          </button>
                        </div>
                      </div>

                      {/* Items List (Quick Reply Items with Grip-only drag & per-row horizontal scroll) */}
                      {!isCollapsed && (
                        <div className="divide-y divide-border/30">
                          {items.map((reply, replyIndex) => {
                            const isWa = reply.source === "whatsapp";
                            const replyDisplayTitle =
                              reply.title && !looksLikeRawJson(reply.title)
                                ? reply.title
                                : cleanQuickReplyPreviewText(reply);
                            const replySessionId = (reply as any).sessionId as string | undefined;

                            return (
                              <div
                                key={reply.id}
                                onDragEnd={() => {
                                  setDraggedReply(null);
                                  setDragOverReplyId(null);
                                }}
                                onDragOver={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  e.dataTransfer.dropEffect = "move";
                                  if (dragOverReplyId !== reply.id) {
                                    setDragOverReplyId(reply.id);
                                  }
                                }}
                                onDragLeave={(e) => {
                                  e.stopPropagation();
                                  if (dragOverReplyId === reply.id) {
                                    setDragOverReplyId(null);
                                  }
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setDragOverReplyId(null);
                                  try {
                                    const raw = e.dataTransfer.getData("application/json");
                                    if (!raw) return;
                                    const payload = JSON.parse(raw);
                                    if (payload.type === "reply" && payload.id && payload.id !== reply.id) {
                                      handleReorderReplies(payload.id, reply.id, categoryName);
                                    }
                                  } catch (err) {
                                    console.error("[SidebarPanel] Erro no drop de resposta rápida:", err);
                                  }
                                }}
                                className={cn(
                                  "group flex items-center justify-between py-1 select-none transition-all",
                                  isCompactWidth ? "gap-1 px-1.5" : "gap-1.5 px-2",
                                  draggedReply?.id === reply.id && "opacity-40 scale-[0.98]",
                                  dragOverReplyId === reply.id
                                    ? "bg-primary/20 border-y-2 border-primary shadow-xs"
                                    : "hover:bg-muted/30"
                                )}
                              >
                                <span
                                  draggable={true}
                                  data-drag-handle="reply"
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    e.dataTransfer.setData("application/json", JSON.stringify({ type: "reply", id: reply.id, category: categoryName }));
                                    e.dataTransfer.effectAllowed = "move";
                                    setDraggedReply({ id: reply.id, category: categoryName });
                                  }}
                                  onDragEnd={() => {
                                    setDraggedReply(null);
                                    setDragOverReplyId(null);
                                  }}
                                  title="Arraste para reordenar ou mover para outra pasta"
                                  aria-label={`Reordenar ${replyDisplayTitle}`}
                                  className="flex items-center text-muted-foreground/30 group-hover:text-muted-foreground/70 shrink-0 pr-0.5 cursor-grab active:cursor-grabbing py-1"
                                >
                                  <GripVertical className="h-3 w-3" />
                                </span>
                                {/* Horizontally Draggable Content Strip + Main Click Button */}
                                <HorizontalDragStrip
                                  data-testid={`qr-item-drag-strip-${reply.id}`}
                                  className="min-w-0 flex-1"
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      if (e.shiftKey) {
                                        setMessageInput(getQuickReplyPreviewText(reply, variableContext));
                                      } else {
                                        chooseReply(reply);
                                      }
                                    }}
                                    onDoubleClick={() => setMessageInput(getQuickReplyPreviewText(reply, variableContext))}
                                    disabled={sending}
                                    className={cn(
                                      "flex w-max min-w-full items-center text-left focus-visible:ring-2 focus-visible:ring-ring rounded-md py-0.5 whitespace-nowrap",
                                      isCompactWidth ? "gap-1.5 px-0.5" : "gap-2 px-1"
                                    )}
                                  >
                                    {renderReplyTypeIcon(reply)}
                                    <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                                      {isCompactWidth ? (
                                        <span
                                          data-testid={`qr-origin-dot-${reply.id}`}
                                          title={isWa ? "WhatsApp" : "ZAI"}
                                          aria-label={isWa ? "Origem: WhatsApp" : "Origem: ZAI"}
                                          className={cn(
                                            "inline-block h-2 w-1.5 rounded-full shrink-0 self-center",
                                            isWa ? "bg-emerald-500" : "bg-indigo-500"
                                          )}
                                        />
                                      ) : (
                                        <span
                                          className={cn(
                                            "rounded px-1 py-0.2 text-[9px] font-bold uppercase shrink-0",
                                            isWa
                                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/35"
                                              : "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/35",
                                          )}
                                        >
                                          {isWa ? "WA" : "ZAI"}
                                        </span>
                                      )}
                                      <span className="text-xs font-semibold text-foreground/95 shrink-0 whitespace-nowrap">
                                        {replyDisplayTitle}
                                      </span>
                                      {showSessionBadge && replySessionId && (
                                        <span className="rounded bg-primary/10 text-primary px-1 text-[9px] font-mono shrink-0">
                                          {replySessionId}
                                        </span>
                                      )}
                                      {showSnippetPreview && (
                                        <span className="text-[11px] text-muted-foreground font-normal whitespace-nowrap">
                                          {reply.isFlow ? "Fluxo sequencial" : getQuickReplyPreviewText(reply, variableContext)}
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                </HorizontalDragStrip>

                                {/* Action Buttons on Right */}
                                <div className={cn("flex items-center shrink-0", isCompactWidth ? "gap-0" : "gap-0.5")}>
                                  {/* Context Menu (...) */}
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                        aria-label={`Opções de ${reply.title}`}
                                      >
                                        <MoreHorizontal className="h-3.5 w-3.5" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-52">
                                      <DropdownMenuItem onClick={() => duplicateQuickReply(reply)}>
                                        <Copy className="mr-2 h-3.5 w-3.5" />
                                        Duplicar Resposta rápida
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => openEditQuickReplyDialog(reply)}>
                                        <Pencil className="mr-2 h-3.5 w-3.5" />
                                        Editar
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => setPreviewReply(reply)}>
                                        <Eye className="mr-2 h-3.5 w-3.5" />
                                        Editar e enviar
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={(e) => void handleTogglePinToContact(reply.id, e)}>
                                        <Pin className="mr-2 h-3.5 w-3.5 text-emerald-400" />
                                        {contactPinnedIds.includes(reply.id) ? "Desvincular deste contato" : "Vincular a este contato"}
                                      </DropdownMenuItem>

                                      <DropdownMenuSeparator />

                                      <DropdownMenuSub>
                                        <DropdownMenuSubTrigger>
                                          <FolderInput className="mr-2 h-3.5 w-3.5 text-primary" />
                                          Mover para pasta
                                        </DropdownMenuSubTrigger>
                                        <DropdownMenuSubContent className="max-h-60 overflow-y-auto">
                                          <DropdownMenuItem
                                            disabled={!reply.category}
                                            onClick={() => handleMoveReplyToFolder(reply.id, "")}
                                          >
                                            <Folder className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                            Sem pasta (Geral)
                                          </DropdownMenuItem>
                                          {categories.map((cat) => (
                                            <DropdownMenuItem
                                              key={cat}
                                              disabled={cat.toUpperCase() === categoryName.toUpperCase()}
                                              onClick={() => handleMoveReplyToFolder(reply.id, cat)}
                                            >
                                              <Folder className="mr-2 h-3.5 w-3.5 text-primary" />
                                              {cat}
                                            </DropdownMenuItem>
                                          ))}
                                        </DropdownMenuSubContent>
                                      </DropdownMenuSub>

                                      <DropdownMenuItem
                                        disabled={replyIndex === 0}
                                        onClick={() => handleMoveReplyOrder(reply.id, "up")}
                                      >
                                        <ArrowUp className="mr-2 h-3.5 w-3.5" />
                                        Mover para cima
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        disabled={replyIndex === items.length - 1}
                                        onClick={() => handleMoveReplyOrder(reply.id, "down")}
                                      >
                                        <ArrowDown className="mr-2 h-3.5 w-3.5" />
                                        Mover para baixo
                                      </DropdownMenuItem>

                                      <DropdownMenuSeparator />

                                      <DropdownMenuItem
                                        className="text-destructive"
                                        onClick={() => deleteQuickReply(reply.id)}
                                      >
                                        <Trash2 className="mr-2 h-3.5 w-3.5" />
                                        Deletar
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>

                                  {/* Eye Button (Preview / Edit & Send) - wide mode only; still available in (...) */}
                                  {showInlineSecondaryActions && (
                                    <TooltipProvider delayDuration={150}>
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                            aria-label={`Editar e enviar ${reply.title}`}
                                            onClick={() => setPreviewReply(reply)}
                                          >
                                            <Eye className="h-3.5 w-3.5" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent side="top">Prévia / Rascunho</TooltipContent>
                                      </Tooltip>
                                    </TooltipProvider>
                                  )}

                                  {/* Pin to Contact Button - wide mode only; still available in (...) */}
                                  {showInlineSecondaryActions && (
                                    <TooltipProvider delayDuration={150}>
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            className={cn(
                                              "h-6 w-6 transition-colors",
                                              contactPinnedIds.includes(reply.id)
                                                ? "text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10"
                                                : "text-muted-foreground/60 hover:text-emerald-400 hover:bg-emerald-500/10"
                                            )}
                                            aria-label={contactPinnedIds.includes(reply.id) ? "Desvincular deste contato" : "Vincular a este contato"}
                                            onClick={(e) => void handleTogglePinToContact(reply.id, e)}
                                          >
                                            {contactPinnedIds.includes(reply.id) ? (
                                              <Pin className="h-3 w-3 fill-emerald-400 -rotate-45" />
                                            ) : (
                                              <Pin className="h-3 w-3 -rotate-45" />
                                            )}
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent side="top">
                                          {contactPinnedIds.includes(reply.id) ? "Desvincular deste contato" : "Vincular a este contato"}
                                        </TooltipContent>
                                      </Tooltip>
                                    </TooltipProvider>
                                  )}

                                  {/* Send Button (Paper Plane - Direct Send) */}
                                  <TooltipProvider delayDuration={150}>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          size="icon"
                                          variant="ghost"
                                          className="h-6 w-6 text-primary hover:bg-primary/10 hover:text-primary"
                                          disabled={sending || !isWhatsappConnected}
                                          aria-label={`Enviar ${reply.title} agora`}
                                          onClick={() => void sendQuickReply(reply, 0)}
                                        >
                                          <Send className="h-3 w-3" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent side="top">Enviar diretamente</TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-muted-foreground text-center pt-2">
              Clique para rascunho · Ícone <Send className="inline h-3 w-3 text-primary mx-0.5" /> envia direto ao cliente
            </p>
          </InboxSectionBoundary>
        </TabsContent>

        {/* TAB 3: SHARED MEDIA / FILES */}
        <TabsContent value="files" className="m-0 space-y-4">
          <InboxSectionBoundary fallbackLabel="Arquivos">
            <div>
              <h3 className="font-semibold">Arquivos compartilhados</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Arquivos do histórico carregado desta conversa. Carregue mensagens anteriores para consultar arquivos mais
                antigos.
              </p>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                { value: "all", label: "Todos", icon: Folder },
                { value: "image", label: "Imagens", icon: Image },
                { value: "video", label: "Vídeos", icon: Video },
                { value: "audio", label: "Áudios", icon: Mic },
                { value: "file", label: "Docs", icon: FileText },
              ].map((filter) => (
                <Button
                  key={filter.value}
                  size="sm"
                  variant={fileFilter === filter.value ? "secondary" : "ghost"}
                  className="h-8 gap-1.5 px-2 text-xs"
                  onClick={() => {
                    setFileFilter(filter.value);
                    setShowAllFiles(false);
                  }}
                >
                  <filter.icon className="h-3.5 w-3.5" />
                  {filter.label}
                </Button>
              ))}
            </div>
            {loadingMedia ? (
              <div className="mt-4 flex flex-col items-center justify-center p-8 text-center text-xs text-muted-foreground gap-2 rounded-xl border border-dashed border-border/60">
                <ArrowClockwise className="h-5 w-5 animate-spin text-emerald-500" />
                <span>Buscando mídias no histórico...</span>
              </div>
            ) : filteredMedia.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Nenhum arquivo encontrado neste histórico.
              </p>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  {filteredMedia.slice(0, showAllFiles ? undefined : 6).map((message) => (
                    <SharedMediaCard
                      key={message.id}
                      message={message}
                      onOpen={handleOpenMediaPreview}
                      onDownload={handleDownloadMedia}
                      onAttach={onAttachMedia}
                    />
                  ))}
                </div>
                {filteredMedia.length > 6 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3 h-9 w-full text-xs"
                    onClick={() => setShowAllFiles((value) => !value)}
                  >
                    {showAllFiles ? "Mostrar menos" : `Ver mais ${filteredMedia.length - 6} arquivos`}
                  </Button>
                )}
              </>
            )}
          </InboxSectionBoundary>
        </TabsContent>

        {/* TAB 4: AUDIT LOGS & CHAT TIMELINE */}
        <TabsContent value="history" className="m-0 space-y-4">
          <InboxSectionBoundary fallbackLabel="Histórico">
            <div>
              <h3 className="font-semibold">Linha do Tempo & Histórico do Chat</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Registro de eventos de atendimento, IA, recebimento de mídia e status das mensagens.
              </p>
            </div>

            <div className="relative border-l-2 border-border/60 ml-3 mt-4 space-y-5 pl-4">
              {/* Event: AI / Attendant Mode */}
              <div className="relative">
                <div className="absolute -left-[23px] top-0 flex h-6 w-6 items-center justify-center rounded-full bg-primary/20 border border-primary/40 text-primary">
                  {aiEnabledForConversation ? <Bot className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />}
                </div>
                <div className="text-xs">
                  <span className="font-semibold text-foreground">
                    Modo Atual: {aiEnabledForConversation ? "IA Autônoma Ativa" : "Atendimento Humano"}
                  </span>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {aiEnabledForConversation
                      ? `Provedor: ${aiRuntime?.provider || "Padrão"} · Modelo: ${aiRuntime?.model || "Configurado"}`
                      : "Operador humano no controle da conversa"}
                  </p>
                </div>
              </div>

              {/* Message Events Timeline */}
              {orderedMessages.slice(-15).reverse().map((msg) => {
                const isClient = !msg.fromMe;
                const mediaType = msg.mediaType || inferMediaTypeFromSource(extractMessageAssetUrl(msg));
                const timeStr = msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
                
                return (
                  <div key={msg.id} className="relative">
                    <div
                      className={cn(
                        "absolute -left-[23px] top-0.5 flex h-6 w-6 items-center justify-center rounded-full border text-[10px]",
                        isClient
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-500"
                          : msg.isAI
                          ? "bg-purple-500/10 border-purple-500/30 text-purple-500"
                          : "bg-blue-500/10 border-blue-500/30 text-blue-500"
                      )}
                    >
                      {isClient ? (
                        <UserRound className="h-3 w-3" />
                      ) : msg.isAI ? (
                        <Bot className="h-3 w-3" />
                      ) : (
                        <Send className="h-2.5 w-2.5" />
                      )}
                    </div>
                    <div className="text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-foreground">
                          {isClient
                            ? "Cliente Enviou"
                            : msg.isAI
                            ? "IA Respondeu"
                            : "Atendente Enviou"}
                        </span>
                        <span className="text-[10px] text-muted-foreground/80 font-mono">{timeStr}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                        {mediaType ? (
                          <span className="flex items-center gap-1 font-medium text-foreground/80">
                            [{getMediaTypeLabel(mediaType)}] {msg.content || ""}
                          </span>
                        ) : (
                          msg.content || "Mensagem de texto"
                        )}
                      </p>
                      {msg.status && (
                        <div className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground/70">
                          <span>Status:</span>
                          <span className={cn("font-medium", getMessageStatusMeta(msg.status).className)}>
                            {getMessageStatusMeta(msg.status).label}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Earliest message available in the loaded history */}
              {orderedMessages[0]?.createdAt && (
                <div className="relative">
                  <div className="absolute -left-[23px] top-0 flex h-6 w-6 items-center justify-center rounded-full bg-muted border border-border text-muted-foreground">
                    <Clock className="h-3 w-3" />
                  </div>
                  <div className="text-xs">
                    <span className="font-semibold text-foreground">Primeira mensagem carregada</span>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {new Date(orderedMessages[0].createdAt).toLocaleString("pt-BR")}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </InboxSectionBoundary>
        </TabsContent>
      </div>

      <Dialog open={editingCategory !== null} onOpenChange={(open) => { if (!open) setEditingCategory(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span>Editar categoria</span>
              <span className="font-mono text-xs text-muted-foreground">({editingCategory})</span>
            </DialogTitle>
            <DialogDescription>Personalize o ícone monocromático e a cor desta categoria do Inbox.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            {/* Live Preview */}
            <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/30 p-2.5">
              <span className="text-xs text-muted-foreground font-medium">Prévia no Inbox:</span>
              <div className="flex items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold border shadow-xs transition-colors"
                  style={{
                    backgroundColor: `${categoryColor}18`,
                    borderColor: `${categoryColor}50`,
                    color: categoryColor,
                  }}
                >
                  <CategoryMonochromeIcon iconOrEmoji={categoryEmoji} className="h-3.5 w-3.5 shrink-0" style={{ color: categoryColor }} />
                  <span>{editingCategory}</span>
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-white shadow-xs transition-colors"
                  style={{ backgroundColor: categoryColor || "#10b981" }}
                >
                  <CategoryMonochromeIcon iconOrEmoji={categoryEmoji} className="h-3.5 w-3.5 shrink-0 text-white" />
                  <span>{editingCategory}</span>
                </span>
              </div>
            </div>

            {/* Monochromatic Icon Selection */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-foreground/90">
                <label htmlFor="category-emoji-input" className="cursor-pointer">
                  Ícone monocromático da categoria
                </label>
                <span className="text-[11px] text-muted-foreground font-normal">Uma cor apenas (assume a cor selecionada)</span>
              </div>
              <div className="flex items-center gap-2">
                <div
                  className="h-9 w-9 rounded-lg flex items-center justify-center border shrink-0 transition-colors"
                  style={{
                    borderColor: `${categoryColor}60`,
                    backgroundColor: `${categoryColor}15`,
                    color: categoryColor,
                  }}
                  title="Prévia do ícone monocromático"
                >
                  <CategoryMonochromeIcon iconOrEmoji={categoryEmoji} className="h-5 w-5" style={{ color: categoryColor }} />
                </div>
                <Input
                  id="category-emoji-input"
                  value={categoryEmoji}
                  maxLength={8}
                  onChange={(event) => setCategoryEmoji(event.target.value)}
                  aria-label="Emoji da categoria"
                  className="w-16 text-center text-sm font-mono shrink-0"
                />
                <div className="flex flex-wrap items-center gap-1 flex-1 p-1 bg-muted/20 border border-border/50 rounded-lg">
                  {PRESET_CATEGORY_ICONS.map(({ key, name, icon: IconComp }) => {
                    const isSelected = (categoryEmoji || "").trim() === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCategoryEmoji(key)}
                        className={cn(
                          "h-7 w-7 rounded flex items-center justify-center transition-all hover:scale-110",
                          isSelected
                            ? "ring-2 ring-offset-1 ring-offset-background font-bold shadow-xs"
                            : "bg-muted/30 hover:bg-muted/60"
                        )}
                        style={{
                          color: categoryColor,
                          ...(isSelected
                            ? {
                                backgroundColor: `${categoryColor}25`,
                                ringColor: categoryColor,
                              }
                            : {}),
                        }}
                        title={name}
                      >
                        <IconComp className="h-3.5 w-3.5" style={{ color: categoryColor }} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Color Selection */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-foreground/90">
                <span>Cor da categoria</span>
                <span className="font-mono text-[11px] text-muted-foreground">{categoryColor}</span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="color"
                  value={categoryColor}
                  onChange={(event) => setCategoryColor(event.target.value)}
                  className="h-8 w-14 p-0.5 cursor-pointer rounded border border-border/60 shrink-0"
                  aria-label="Cor da categoria"
                />
                <div className="flex flex-wrap items-center gap-1.5 flex-1 p-1.5 bg-muted/20 border border-border/50 rounded-md">
                  {PRESET_CATEGORY_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setCategoryColor(c.hex)}
                      className={cn(
                        "h-5 w-5 rounded-full transition-transform hover:scale-125",
                        categoryColor.toLowerCase() === c.hex.toLowerCase() && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                      )}
                      style={{ backgroundColor: c.hex }}
                      title={c.name}
                    />
                  ))}
                </div>
              </div>
            </div>

            {categorySaveError && <p role="alert" className="text-xs text-destructive">{categorySaveError}</p>}
            <Button className="w-full" disabled={categorySaving} onClick={() => void saveCategoryEditor()}>{categorySaving ? "Salvando…" : "Salvar categoria"}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <QuickResponseModal
        isOpen={Boolean(previewReply)}
        onClose={() => setPreviewReply(null)}
        quickReply={previewReply}
        recipientName={selectedConversation.contactName}
        recipientPhone={selectedConversation.phone}
        onDispatch={sendQuickReply}
        disabled={sending || !isWhatsappConnected}
      />
    </Tabs>
  ) : (
    <div className="p-5 text-sm text-muted-foreground">Selecione uma conversa para ver os detalhes.</div>
  );

  if (isDrawer) {
    return (
      <div
        ref={panelContainerRef as React.RefObject<HTMLDivElement>}
        data-panel-width-mode={panelWidthMode}
        className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-background"
      >
        {panelContent}
      </div>
    );
  }

  return (
    <aside
      ref={panelContainerRef as React.RefObject<HTMLElement>}
      data-panel-width-mode={panelWidthMode}
      className={cn(
        "h-full min-h-0 w-full border-l border-border/60 bg-background",
        isTabletLayout ? "hidden" : "hidden md:flex md:flex-col"
      )}
      aria-label="Painel da conversa"
    >
      {rightPanelCollapsed ? (
        <div className="flex flex-col items-center gap-3 py-4">
          <TooltipProvider delayDuration={150}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-10 w-10"
                  aria-label="Expandir painel de detalhes"
                  onClick={() => setRightPanelCollapsed(false)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="left">Expandir painel</TooltipContent>
            </Tooltip>
            {orderedSections.map((section) => (
              <Tooltip key={section.id}>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className={cn("h-10 w-10", activeTab === section.id && "bg-primary/10 text-primary")}
                    aria-label={section.label}
                    onClick={() => {
                      setRightPanelTab(section.id as any);
                      setRightPanelCollapsed(false);
                    }}
                  >
                    <img src={section.iconSrc} alt={section.label} className="h-5 w-5 object-contain shrink-0" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="left">{section.label}</TooltipContent>
              </Tooltip>
            ))}
          </TooltipProvider>
        </div>
      ) : (
        panelContent
      )}
    </aside>
  );
});
