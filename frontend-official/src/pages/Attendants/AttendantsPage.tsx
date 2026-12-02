import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Header } from "@/components/layout/Header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Headset,
  Plus,
  Play,
  Pause,
  Copy,
  Trash,
  Sliders,
  WhatsappLogo,
  Storefront,
  CheckCircle,
  Clock,
  Sparkle,
  ChatCircleText,
  ArrowsLeftRight,
  ShieldCheck,
  Robot,
  TrendUp,
  TShirt,
  ArrowsClockwise,
  Brain,
  Scissors,
  Smiley,
  Eyeglasses,
  FloppyDisk,
  PencilSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { apiService, API_ORIGIN, type AIMetricsDatePreset, type AIMetricsResponse, type AIStatusResponse } from "@/core/services/apiService";
import { useAppStore } from "@/state/stores/appStore";
import { notify } from "@/core/services/notifyService";
import { cn, generateUuid } from "@/core/lib/utils";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ZaiPlatformAssistantView } from "@/components/ai/ZaiPlatformAssistantView";
import { EvolutionQuestionsQueuePanel } from "@/components/ai/EvolutionQuestionsQueuePanel";
import { AgentCustomizerModal } from "@/components/ai/AgentCustomizerModal";
import { AgentProfileModal } from "@/components/ai/AgentProfileModal";
import { NewAgentWizardModal } from "@/components/ai/NewAgentWizardModal";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AvatarEditorModal } from "@/components/avatar-engine/AvatarEditorModal";
import { ZaiAvatarRenderer } from "@/components/avatar-engine/ZaiAvatarRenderer";
import { AgentAvatarPortrait } from "@/components/avatar-engine/AgentAvatarPortrait";
import { EXAMPLE_ATTENDANTS } from "@/components/attendants/exampleAttendants";
import { Pagination } from "@/components/ui/pagination";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  Wand2,
  Key,
  Cpu,
  Layers,
  Sparkles,
  Target,
  Heart,
  Zap,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Smile,
  RefreshCw,
  Crown,
  Coins,
  Timer,
  FileText,
  Volume2,
  History,
  RotateCcw,
  GitCompare,
  Camera,
  Lock,
  Trash2,
  Shield,
  Footprints,
  Shirt,
  Calendar,
  HelpCircle,
  X,
} from "lucide-react";
import {
  OBJECTIVES,
  resolveObjectiveDef,
  TONE_OPTIONS,
  PROVIDER_OPTIONS,
  QUICK_TEST_PROMPTS,
  getProviderDef,
} from "@/pages/AI/AgentTab";
import { ProviderLogo } from "@/components/ai/ProviderLogo";
import { StorePromptTemplatePanel } from "@/components/ai/StorePromptTemplatePanel";
import { StorePixPanel } from "@/components/stores/StorePixPanel";
import { supportsWebGL } from "@/components/avatar-engine/avatar3d/webglSupport";
import { getAvatar3DSnapshotVersion } from "@/components/avatar-engine/avatar3d/look3d";
import { useUserRole } from "@/state/hooks/useUserRole";
import { createAgentAvatar, buildStoreVisualDNA, resolveSpriteForAvatar, resolveBaseSpriteForAvatar, applyStylePreset } from "@/components/avatar-engine/CharacterFactory";
import { resolveAccessoryFlags } from "@/components/avatar-engine/avatarLook";
import {
  AVATAR_HAIRS,
  AVATAR_FACES,
  AVATAR_OUTFITS,
  AVATAR_ACCESSORIES,
  AVATAR_STYLES,
  HAIRSTYLES_FEMALE,
  HAIRSTYLES_MALE,
  CLOTHING_STYLES,
  SLOT_LOWER_BODY_ITEMS,
  SLOT_FOOTWEAR_ITEMS,
  SLOT_UNIFORM_ITEMS,
  FACIAL_HAIR_OPTIONS,
  POSE_OPTIONS,
  HAIR_COLORS,
  SKIN_TONES,
  buildSlotUpdate,
  resolveItemSpriteForGender,
  resolveHairColorForHair,
  resolveItemDisplayForGender,
  type AgentAvatarConfig,
  type PoseId,
  type SlotUpdateTarget,
} from "@/components/avatar-engine/AvatarDefinition";
import type { CameraPreset, ZaiAvatar3DHandle } from "@/components/avatar-engine/avatar3d/ZaiAvatar3D";
import { AvatarItemPreview } from "@/components/avatar-engine/AvatarItemPreview";
const CommercialPanel = React.lazy(() => import("@/components/evolution/HistoryBootstrapPanel").then(module => ({ default: module.HistoryBootstrapPanel })));
const AgentTab = React.lazy(() => import("@/pages/AI/AgentTab").then(module => ({ default: module.AgentTab })));
const ZaiAvatar3D = React.lazy(() => import("@/components/avatar-engine/avatar3d/ZaiAvatarStage"));

const DEFAULT_PERSONALITY_CATALOG = [
  {
    id: "executivo_direto",
    label: "Executivo e Direto",
    summary: "Respostas curtas, objetividade máxima, foco em fechamento e mínima contextualização.",
    recommendedTone: "objetivo",
    recommendedResponseStyle: "short_natural",
    recommendedTemperature: 0.35,
  },
  {
    id: "analitico_dados",
    label: "Analítico e Orientado a Dados",
    summary: "Mais análise, comparações claras, argumentação estruturada nos dados reais.",
    recommendedTone: "profissional",
    recommendedResponseStyle: "detailed",
    recommendedTemperature: 0.45,
  },
  {
    id: "consultivo_amigavel",
    label: "Consultivo e Amigável",
    summary: "Linguagem acolhedora, explicações didáticas e orientação passo a passo.",
    recommendedTone: "acolhedor",
    recommendedResponseStyle: "balanced",
    recommendedTemperature: 0.7,
  },
  {
    id: "operacional_diagnostico",
    label: "Operacional e Diagnóstico",
    summary: "Identificação estruturada de problemas, procedimentos, pré-condições e precisão técnica.",
    recommendedTone: "tecnico",
    recommendedResponseStyle: "balanced",
    recommendedTemperature: 0.35,
  },
] as const;

const ROUTING_MODE_OPTIONS = [
  { id: "AUTO", label: "AUTO", desc: "Escolhe o melhor motor disponível com fallback automático" },
  { id: "FAST", label: "FAST", desc: "Menor latência (Groq / Lite / Local rápido)" },
  { id: "QUALITY", label: "QUALITY", desc: "Máxima precisão e raciocínio disponível" },
  { id: "LOCAL", label: "LOCAL", desc: "Exclusivo no Ollama / ZAI da VPS (custo zero)" },
  { id: "SPECIFIC", label: "SPECIFIC", desc: "Fixa exatamente o provedor e modelo selecionados" },
] as const;

function normalizeRouterProviderId(id?: string): string {
  const clean = String(id || "").toLowerCase().trim();
  if (!clean || clean === "vps_engine" || clean === "vps" || clean === "zai") return "zai";
  if (clean === "anthropic") return "claude";
  if (clean === "google") return "gemini";
  return clean;
}

export interface SandboxChatMessage {
  id: string;
  sender: "user" | "agent";
  text: string;
  cleanText: string;
  timestamp: string;
  media?: {
    type: string;
    url: string;
    caption?: string;
  } | null;
  quickReplyTitle?: string | null;
  metrics?: {
    responseTimeMs: number;
    tokens?: number;
    provider?: string;
    model?: string;
    isFastPath?: boolean;
    effectiveConfig?: {
      personalityId?: string;
      objectiveId?: string;
      toneId?: string;
      responseStyleId?: string;
      temperature?: number;
      routingMode?: string;
    };
    parameterWarnings?: string[];
    needsHuman?: boolean;
    circuitBreakerTriggered?: boolean;
    learningEventCreated?: boolean;
    learningQuestion?: string;
    xpEarned?: {
      total: number;
      reason: string;
      breakdown?: Record<string, number>;
    };
    telemetry?: {
      executionId: string;
      provider: string;
      providerDisplayName?: string;
      model: string;
      originalProvider?: string;
      inputTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
      tokensMethod?: "measured" | "estimated" | "not_available";
      contextTimeMs?: number;
      inferenceTimeMs?: number;
      totalLatencyMs?: number;
      estimatedCostUsd?: number;
      costLabel?: string;
      executionType?: "vps_local" | "free_api" | "paid_api" | "fallback";
      executionTypeLabel?: string;
      infrastructureNote?: string;
      fallbackActivated?: boolean;
    };
  };
}

function SandboxAudioPlayer({ src, caption }: { src: string; caption?: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const fullUrl = useMemo(() => {
    if (!src) return "";
    if (/^https?:\/\//i.test(src)) return src;
    const clean = src.startsWith("/") ? src : `/${src}`;
    return `${API_ORIGIN}${clean}`;
  }, [src]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  };

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="mt-2 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-2.5 flex flex-col gap-1.5 shadow-xs">
      <audio
        ref={audioRef}
        src={fullUrl}
        onTimeUpdate={() => audioRef.current && setCurrentTime(audioRef.current.currentTime)}
        onLoadedMetadata={() => audioRef.current && setDuration(audioRef.current.duration || 0)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        preload="metadata"
      />
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          className="h-8 w-8 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black flex items-center justify-center transition-transform active:scale-95 shadow-xs cursor-pointer shrink-0"
          title={isPlaying ? "Pausar áudio" : "Ouvir áudio oficial"}
        >
          {isPlaying ? <Pause weight="fill" className="h-4 w-4" /> : <Play weight="fill" className="h-4 w-4 ml-0.5" />}
        </button>

        <div className="flex-1 space-y-1">
          <div className="flex items-center justify-between text-[10px] text-emerald-300 font-mono">
            <span className="flex items-center gap-1 font-medium">
              <span className={cn("w-1.5 h-1.5 rounded-full bg-emerald-400", isPlaying ? "animate-pulse" : "")} />
              <span>{isPlaying ? "Reproduzindo áudio gravado" : "Áudio Oficial da Resposta Rápida"}</span>
            </span>
            <span>{formatTime(currentTime)} / {formatTime(duration)}</span>
          </div>

          <div
            className="w-full bg-emerald-950/70 rounded-full h-1.5 cursor-pointer relative overflow-hidden"
            onClick={(e) => {
              if (!audioRef.current || !duration) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const clickPos = (e.clientX - rect.left) / rect.width;
              audioRef.current.currentTime = clickPos * duration;
              setCurrentTime(clickPos * duration);
            }}
          >
            <div
              className="bg-emerald-400 h-full rounded-full transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>
      {caption && (
        <p className="text-[10px] text-muted-foreground italic px-1">{caption}</p>
      )}
    </div>
  );
}

function SandboxMediaPreview({ media }: { media: { type: string; url: string; caption?: string } }) {
  const fullUrl = useMemo(() => {
    if (!media.url) return "";
    if (/^https?:\/\//i.test(media.url)) return media.url;
    const clean = media.url.startsWith("/") ? media.url : `/${media.url}`;
    return `${API_ORIGIN}${clean}`;
  }, [media.url]);

  const type = String(media.type || "").toLowerCase();

  if (type === "audio") {
    return <SandboxAudioPlayer src={media.url} caption={media.caption} />;
  }

  if (type === "image") {
    return (
      <div className="mt-2 rounded-xl overflow-hidden border border-emerald-500/30 bg-black/40 shadow-xs max-w-xs">
        <a href={fullUrl} target="_blank" rel="noopener noreferrer" className="block group relative">
          <img
            src={fullUrl}
            alt={media.caption || "Imagem da Loja"}
            className="w-full max-h-48 object-cover rounded-t-xl group-hover:opacity-90 transition-opacity"
            onError={(e) => {
              (e.target as HTMLElement).style.display = "none";
            }}
          />
          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[11px] font-medium transition-opacity">
            Clique para ampliar
          </div>
        </a>
        {media.caption && (
          <p className="p-2 text-[10px] text-muted-foreground italic border-t border-border/40 bg-card/60">
            {media.caption}
          </p>
        )}
      </div>
    );
  }

  if (type === "video") {
    return (
      <div className="mt-2 rounded-xl overflow-hidden border border-emerald-500/30 bg-black/40 shadow-xs max-w-xs">
        <video controls src={fullUrl} className="w-full max-h-48 rounded-xl" />
        {media.caption && (
          <p className="p-2 text-[10px] text-muted-foreground italic border-t border-border/40 bg-card/60">
            {media.caption}
          </p>
        )}
      </div>
    );
  }

  return (
    <a
      href={fullUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 flex items-center gap-2 p-2 rounded-xl border border-border/60 bg-muted/30 hover:bg-muted/50 text-xs transition-colors"
    >
      <FileText className="h-4 w-4 text-emerald-400 shrink-0" />
      <span className="truncate flex-1 font-medium">{media.url.split("/").pop() || "Documento anexado"}</span>
      <span className="text-[10px] text-emerald-400 font-semibold shrink-0">Baixar</span>
    </a>
  );
}

function parseMediaFromResponse(replyText: string, resultObj?: any): {
  cleanText: string;
  media: { type: string; url: string; caption?: string } | null;
  quickReplyTitle?: string | null;
} {
  let cleanText = replyText || "";
  let media: { type: string; url: string; caption?: string } | null = null;
  let quickReplyTitle: string | null = null;

  // 1. Extração direta de send_media ou sendMedia do resultado
  const rawSm = resultObj?.send_media || resultObj?.sendMedia;
  if (rawSm?.value) {
    media = {
      type: String(rawSm.type || "audio").toLowerCase(),
      url: String(rawSm.value),
      caption: rawSm.caption,
    };
  }

  // 2. Extração de tags no texto: [Mídia Anexada Oficial da Loja: AUDIO -> /uploads/...]
  const mediaNoticeRegex = /\[Mídia Anexada Oficial da Loja:\s*([A-Za-z]+)\s*->\s*([^\]]+)\]/i;
  const matchNotice = cleanText.match(mediaNoticeRegex);
  if (matchNotice) {
    if (!media) {
      media = {
        type: matchNotice[1].toLowerCase(),
        url: matchNotice[2].trim(),
      };
    }
    cleanText = cleanText.replace(mediaNoticeRegex, "").trim();
  }

  // 3. Extração de tags de memória acoplada: [🎵 Áudio Anexado(a) da Memória: /uploads/... | "legenda"]
  const memoryMediaRegex = /\[(?:🎵 Áudio|📷 Imagem|🎬 Vídeo)\s+Anexado\(a\)\s+da\s+Memória:\s*([^\]|]+)(?:\s*\|\s*"([^"]*)")?\]/i;
  const matchMemory = cleanText.match(memoryMediaRegex);
  if (matchMemory) {
    if (!media) {
      const type = cleanText.includes("🎵 Áudio") ? "audio" : cleanText.includes("🎬 Vídeo") ? "video" : "image";
      media = {
        type,
        url: matchMemory[1].trim(),
        caption: matchMemory[2]?.trim(),
      };
    }
    cleanText = cleanText.replace(memoryMediaRegex, "").trim();
  }

  // 4. Extração de resposta rápida acoplada: [⚡ Resposta Rápida Acionada: "SCRIPT CIMENTO" (...)]
  const qrRegex = /\[⚡ Resposta Rápida Acionada:\s*"([^"]+)"[^\]]*\]/i;
  const matchQr = cleanText.match(qrRegex);
  if (matchQr) {
    quickReplyTitle = matchQr[1].trim();
    cleanText = cleanText.replace(qrRegex, "").trim();
  }

  cleanText = cleanText.replace(/\[Resposta Rápida Oficial Acoplada:\s*ID\s*[^\]]+\]/gi, "").trim();

  return { cleanText, media, quickReplyTitle };
}

class AvatarCard3DErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function FloatingCard3DAvatar({
  avatar,
  isAgentActive,
  isOperativeActive,
  webglAvailable,
}: {
  avatar: Partial<AgentAvatarConfig>;
  isAgentActive: boolean;
  isOperativeActive: boolean;
  webglAvailable: boolean;
}) {
  const fallback2D = (
    <ZaiAvatarRenderer
      avatar={avatar}
      state={isOperativeActive ? "WORKING" : "IDLE"}
      size="sm"
      cropFocus="full"
      showAura={false}
      showStatusBadge={false}
      showBrandingLayer={false}
    />
  );

  if (!webglAvailable) {
    return (
      <div data-floating-avatar="2d-fallback" className="h-full w-full flex items-center justify-center">
        {fallback2D}
      </div>
    );
  }

  return (
    <div data-floating-avatar="3d-stage" className="h-full w-full flex items-center justify-center">
      <AvatarCard3DErrorBoundary fallback={fallback2D}>
        <React.Suspense fallback={fallback2D}>
          <ZaiAvatar3D
            avatar={avatar}
            cameraPreset="full"
            movement3D={isAgentActive ? "pose" : "idle"}
            operationalState={isOperativeActive ? "WORKING" : "IDLE"}
            enableCameraControls={false}
            controlled
            fallback={fallback2D}
            className="h-full w-full"
          />
        </React.Suspense>
      </AvatarCard3DErrorBoundary>
    </div>
  );
}

const ALL_COLLAPSED_CARDS: Record<string, boolean> = {
  avatarStudio: true,
  objectiveTone: true,
  providers: true,
  knowledge: true,
  trainingSandbox: true,
  prompt: true,
  chatSandbox: true,
};

export default function AttendantsPage() {
  const { role } = useUserRole();
  const isAdmin = role === "admin" || role === "master";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: "attendants" | "copilot" =
    rawTab === "copilot" ? "copilot" : "attendants";

  useEffect(() => {
    if (rawTab === "memory" || rawTab === "evolution") {
      navigate("/memory", { replace: true });
    }
  }, [rawTab, navigate]);

  const handleTabChange = (tab: "attendants" | "copilot") => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tab === "attendants") {
        next.delete("tab");
      } else {
        next.set("tab", tab);
      }
      return next;
    });
  };

  const [agents, setAgents] = useState<any[]>([]);
  const portraitQueueRef = useRef<any[]>([]);
  const portraitAttemptedKeysRef = useRef(new Set<string>());
  const portraitSnapshotReadyKeysRef = useRef(new Set<string>());
  const portraitWebGLAvailableRef = useRef<boolean | null>(null);
  const [portraitTarget, setPortraitTarget] = useState<any | null>(null);
  const [stores, setStores] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingAgent, setPendingAgent] = useState<string | null>(null);
  const [aiStatus, setAIStatus] = useState<AIStatusResponse | null>(null);
  const liveSessions = useAppStore((state) => state.sessions);
  const activeSessionId = useAppStore((state) => state.activeSessionId);
  const progress = useAppStore((state) => state.aiProgressByConversationId);
  const requestVersion = useRef(0);
  const [selectedStoreFilter, setSelectedStoreFilter] = useState<string>("all");
  const selectedWhatsApp = searchParams.get("sessionId") || "";
  const attendanceSessionId = selectedWhatsApp || (activeSessionId && activeSessionId !== "all" ? activeSessionId : "");
  const attendanceConnection = sessions.find(s => (s.sessionId || s.id) === attendanceSessionId) || null;
  const selectedStoreForWhatsApp = stores.find((store) => store.numbers?.some((number: any) => number.sessionId === selectedWhatsApp)) || null;
  const [switchingAttendant, setSwitchingAttendant] = useState(false);
  const [commercialOpen, setCommercialOpen] = useState(searchParams.get("section") === "business");
  useEffect(() => { if (searchParams.get("section") === "business") setCommercialOpen(true); }, [searchParams]);
  const selectWhatsApp = (sessionId: string) => setSearchParams(current => {
    const next = new URLSearchParams(current);
    if (sessionId) next.set("sessionId", sessionId); else next.delete("sessionId");
    return next;
  });
  useEffect(() => {
    const storeId = searchParams.get("storeId");
    if (selectedWhatsApp || !storeId) return;
    const sessionId = stores.find(store => store.id === storeId)?.numbers?.[0]?.sessionId;
    if (sessionId) setSearchParams(current => { const next = new URLSearchParams(current); next.set("sessionId", sessionId); return next; }, { replace: true });
  }, [stores, searchParams, selectedWhatsApp, setSearchParams]);

  // Workspace Preview Drawer / Modal & Avatar Studio
  const [previewAgent, setPreviewAgent] = useState<any | null>(null);
  const [isConfigPanelOpen, setIsConfigPanelOpen] = useState<boolean>(false);
  const [isEvolutionQueueOpen, setIsEvolutionQueueOpen] = useState<boolean>(false);
  const [pendingQuestionsCount, setPendingQuestionsCount] = useState<number>(0);
  const [evolutionRefreshTick, setEvolutionRefreshTick] = useState<number>(0);
  const [metricsDatePreset, setMetricsDatePreset] = useState<AIMetricsDatePreset>("today");
  const [metricsStartDate, setMetricsStartDate] = useState<string>("");
  const [metricsEndDate, setMetricsEndDate] = useState<string>("");
  const [isLoadingMetrics, setIsLoadingMetrics] = useState<boolean>(false);
  const [avatarEditorAgent, setAvatarEditorAgent] = useState<any | null>(null);

  // Modals
  const [customizerAgent, setCustomizerAgent] = useState<any | null>(null);
  const [profileAgent, setProfileAgent] = useState<any | null>(null);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    setIsWizardOpen(true);
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete("new"); return next; }, { replace: true });
  }, [searchParams, setSearchParams]);

  // Reassign Number Modal
  const [reassignModalOpen, setReassignModalOpen] = useState(false);
  const [reassignAgent, setReassignAgent] = useState<any | null>(null);
  const [selectedSessionForReassign, setSelectedSessionForReassign] = useState<string>("");
  const [reassignActive, setReassignActive] = useState<boolean>(true);
  const [reassignStoreId, setReassignStoreId] = useState<string>("");
  const [isReassigning, setIsReassigning] = useState(false);

  // Store Assign & Transfer Modal
  const [storeAssignModalOpen, setStoreAssignModalOpen] = useState(false);
  const [storeAssignAgent, setStoreAssignAgent] = useState<any | null>(null);
  const [selectedStoreForAssign, setSelectedStoreForAssign] = useState<string>("");
  const [activateInNewStore, setActivateInNewStore] = useState(true);
  const [isStoreAssigning, setIsStoreAssigning] = useState(false);

  // Delete Confirmation Modal
  const [deleteConfirmModalOpen, setDeleteConfirmModalOpen] = useState(false);
  const [deleteConfirmAgent, setDeleteConfirmAgent] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Test sandbox & interactive console (Chat / Evolution / Real Sync)
  const [sandboxInput, setSandboxInput] = useState("");
  const [sandboxMessages, setSandboxMessages] = useState<SandboxChatMessage[]>([]);
  const [isTestingAgent, setIsTestingAgent] = useState(false);
  const [testingElapsedMs, setTestingElapsedMs] = useState(0);
  const [zaiUsage, setZaiUsage] = useState<{
    isAdmin: boolean;
    isUnlimited: boolean;
    countToday: number;
    limitToday: number | string;
    remainingToday: number | string;
    balanceCredits: number;
    canUse: boolean;
    message?: string;
  } | null>(null);
  const [isRechargingZai, setIsRechargingZai] = useState(false);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);

  // Treinamento interativo & absorção contínua de conhecimento (Studio Meia Tela)
  const [newInstruction, setNewInstruction] = useState("");
  const [isAbsorbing, setIsAbsorbing] = useState(false);
  const [absorbedHistory, setAbsorbedHistory] = useState<string[]>([]);

  const handleAbsorbInstruction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newInstruction.trim() || isAbsorbing || !previewAgent) return;

    const instructionText = newInstruction.trim();
    setIsAbsorbing(true);
    try {
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const dateStr = new Date().toLocaleDateString("pt-BR");
      const additionBlock = `\n\n[CONHECIMENTO ABSORVIDO EM ${dateStr} ${timestamp}]:\n- ${instructionText}`;
      const updatedPrompt = (agentPrompt || "").trim() + additionBlock;

      setAgentPrompt(updatedPrompt);
      setAbsorbedHistory((prev) => [instructionText, ...prev.slice(0, 9)]);
      setNewInstruction("");

      if (!previewAgent.isExample) {
        await apiService.updateAIAgent(previewAgent.key, {
          personality: updatedPrompt,
          prompt: updatedPrompt,
        });
      }

      notify.success(`✨ ${previewAgent.name} absorveu a informação! Pergunte no chat ao lado para testar.`);
    } catch (err: any) {
      notify.error(err?.message || "Não foi possível salvar o conhecimento absorvido.");
    } finally {
      setIsAbsorbing(false);
    }
  };

  const fetchZaiUsage = useCallback(async () => {
    try {
      const res = await apiService.getZaiUsage();
      if (res?.data) {
        setZaiUsage(res.data);
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    fetchZaiUsage();
  }, [fetchZaiUsage]);

  const [sessionMetrics, setSessionMetrics] = useState<AIMetricsResponse | null>(null);
  const [sandboxTab, setSandboxTab] = useState<"chat" | "evolution" | "sync">("chat");
  const [evolutionData, setEvolutionData] = useState<any>(null);
  const [realConversations, setRealConversations] = useState<any[]>([]);
  const [isSyncingAttendance, setIsSyncingAttendance] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const selectedAgentKey = useRef(previewAgent?.key);
  const testVersion = useRef(0);
  selectedAgentKey.current = previewAgent?.key;
  const sandboxScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sandboxScrollRef.current) {
      sandboxScrollRef.current.scrollTop = sandboxScrollRef.current.scrollHeight;
    }
  }, [sandboxMessages, isTestingAgent]);

  const fetchData = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoadError(null);
    try {
      const [agentsRes, storesRes, sessionsRes, statusRes] = await Promise.all([
        apiService.getAIAgents(),
        apiService.getStores(),
        apiService.getConnections({ throwOnError: true }),
        apiService.getAIStatus(true),
      ]);
      if (version !== requestVersion.current) return;
      if (agentsRes.success === false || storesRes.success === false) throw new Error("Não foi possível carregar os dados da operação.");
      const loadedAgents = agentsRes.agents || [];
      const cleanAgents = loadedAgents.filter((a: any) => !a.isPlatformAssistant && a.key !== "zaibot");
      setAgents(cleanAgents);

      if (storesRes.stores) {
        setStores(storesRes.stores);
      }

      const safeSessions = Array.isArray(sessionsRes) ? sessionsRes : [];
      setSessions(safeSessions);
      setAIStatus(statusRes.data || statusRes);
      setPreviewAgent((current: any) =>
        current
          ? cleanAgents.find((agent: any) => agent.key === current?.key) ||
            (current?.isExample ? current : null)
          : null
      );
    } catch (err: any) {
      if (
        err?.code === "AUTH_SESSION_CHANGED" ||
        err?.name === "AuthSessionChangedError" ||
        err?.message?.includes?.("sessão de acesso mudou")
      ) {
        if (version === requestVersion.current) {
          setTimeout(() => { void fetchData(); }, 150);
          return;
        }
      }
      if (version === requestVersion.current) setLoadError(err?.message || "Erro ao carregar atendentes.");
    } finally {
      if (version === requestVersion.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
    return () => { requestVersion.current += 1; };
  }, [fetchData]);

  const advancePortraitQueue = useCallback(() => {
    setPortraitTarget(portraitQueueRef.current.shift() || null);
  }, []);

  if (portraitWebGLAvailableRef.current === null) portraitWebGLAvailableRef.current = supportsWebGL();

  useEffect(() => {
    if (activeTab !== "attendants" || portraitTarget || agents.length === 0 || !portraitWebGLAvailableRef.current) return;
    const pending = agents.filter((agent) => {
      const key = String(agent.key || "").trim();
      const avatar = agent.avatarConfig || {};
      const snapshotVersion = getAvatar3DSnapshotVersion(avatar);
      const hasCurrentSnapshot = Boolean(avatar.snapshotDataUrl && avatar.snapshotVersion === snapshotVersion);
      return key && !agent.isExample && !hasCurrentSnapshot && !portraitAttemptedKeysRef.current.has(`${key}:${snapshotVersion}`);
    });
    if (!pending.length) return;
    portraitQueueRef.current = pending;
    setPortraitTarget(portraitQueueRef.current.shift() || null);
  }, [agents, activeTab, portraitTarget]);

  const handlePortraitSnapshot = useCallback(async (snapshotDataUrl: string) => {
    const target = portraitTarget;
    const key = String(target?.key || "").trim();
    const avatar = target?.avatarConfig || {};
    const snapshotVersion = getAvatar3DSnapshotVersion(avatar);
    const attemptKey = `${key}:${snapshotVersion}`;
    if (!key || portraitAttemptedKeysRef.current.has(attemptKey)) return;
    portraitAttemptedKeysRef.current.add(attemptKey);
    portraitSnapshotReadyKeysRef.current.add(attemptKey);
    const snapshotPatch = { snapshotDataUrl, snapshotVersion };
    setAgents((current) => current.map((agent) => agent.key === key
      ? { ...agent, avatarConfig: { ...(agent.avatarConfig || {}), ...snapshotPatch } }
      : agent));
    try {
      if (isAdmin) {
        const result = await apiService.updateAgentAvatar(key, { avatarConfig: snapshotPatch });
        if (result.success === false) throw new Error(result.message || "Não foi possível salvar o retrato.");
      }
    } catch (error) {
      console.warn("[Attendants] Não foi possível salvar o retrato 3D do atendente.", error);
    } finally {
      advancePortraitQueue();
    }
  }, [portraitTarget, advancePortraitQueue, isAdmin]);

  useEffect(() => {
    if (!portraitTarget || activeTab !== "attendants") return;
    const key = String(portraitTarget.key || "");
    const attemptKey = `${key}:${getAvatar3DSnapshotVersion(portraitTarget.avatarConfig || {})}`;
    const timeout = window.setTimeout(() => {
      if (portraitSnapshotReadyKeysRef.current.has(attemptKey)) return;
      if (portraitAttemptedKeysRef.current.has(attemptKey)) return;
      portraitAttemptedKeysRef.current.add(attemptKey);
      advancePortraitQueue();
    }, 15000);
    return () => window.clearTimeout(timeout);
  }, [portraitTarget, activeTab, advancePortraitQueue]);

  const getAssignedSession = (agent: any) => {
    if (selectedWhatsApp) {
      const saved = sessions.find(s => (s.sessionId || s.id) === selectedWhatsApp);
      const live = liveSessions.find(s => s.id === selectedWhatsApp);
      return saved ? { ...saved, sessionId: selectedWhatsApp, sessionName: saved.sessionName || selectedWhatsApp, status: live?.status || saved.status || "unknown" } : null;
    }
    const filteredStore = stores.find(store => store.id === selectedStoreFilter);
    const sessionId = agent?.sessionIds?.find((id: string) => filteredStore?.numbers?.some((number: any) => number.sessionId === id)) || agent?.sessionIds?.[0];
    if (!sessionId) return null;
    const saved = sessions.find((s) => s.sessionId === sessionId || s.id === sessionId);
    const live = liveSessions.find((s) => s.id === sessionId);
    return { ...saved, sessionId, sessionName: saved?.sessionName || sessionId, status: live?.status || saved?.status || "unknown" };
  };

  const getAssignedStore = (agent: any) => {
    if (!agent) return null;
    if (agent.sessionIds?.length) {
      for (const sessId of agent.sessionIds) {
        const found = stores.find((store) => store.numbers?.some((number: any) => (number.sessionId || number.id) === sessId));
        if (found) return found;
      }
    }
    const session = getAssignedSession(agent);
    if (session) {
      const found = stores.find((store) => store.numbers?.some((number: any) => (number.sessionId || number.id) === session.sessionId));
      if (found) return found;
    }
    if (agent.storeId) {
      const found = stores.find((store) => store.id === agent.storeId);
      if (found) return found;
    }
    return null;
  };

  const getPresence = (agent: any) => {
    const session = getAssignedSession(agent);
    if (agent.active === false) return { label: "Pausado", state: "WAITING" as const };
    if (!session) return { label: "Sem WhatsApp", state: "WAITING" as const };
    if (session.status !== "connected" && session.status !== "open") return { label: "WhatsApp desconectado", state: "OFFLINE" as const };
    if (aiStatus?.active === false || (aiStatus?.enabled ?? aiStatus?.ai) === false) return { label: "IA em espera", state: "WAITING" as const };
    const operation = Object.values(progress).find((item) => item.sessionId === session.sessionId && (!item.agentName || item.agentName === agent.name) && ["analyzing", "generating", "typing", "sending", "queued", "waiting"].includes(item.status));
    if (operation?.status === "typing" || operation?.status === "sending") return { label: "Conversando", state: "TYPING" as const };
    if (operation?.status === "analyzing" || operation?.status === "generating") return { label: "Preparando resposta", state: "WORKING" as const };
    return { label: "Aguardando conversa", state: "WAITING" as const };
  };

  const previewSession = getAssignedSession(previewAgent);
  const previewStore = getAssignedStore(previewAgent);
  const previewPresence = previewAgent ? getPresence(previewAgent) : null;

  useEffect(() => {
    let cancelled = false;
    setSandboxMessages([]);
    setSandboxInput("");
    testVersion.current += 1;
    setIsTestingAgent(false);
    return () => { cancelled = true; };
  }, [previewAgent?.key, previewSession?.sessionId]);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingMetrics(true);
    apiService
      .getAIMetrics({
        sessionId: previewSession?.sessionId || selectedWhatsApp || undefined,
        agentKey: previewAgent?.key || undefined,
        datePreset: metricsDatePreset,
        startDate: metricsDatePreset === "custom" && metricsStartDate ? metricsStartDate : undefined,
        endDate: metricsDatePreset === "custom" && metricsEndDate ? metricsEndDate : undefined,
      })
      .then((metrics) => {
        if (!cancelled) setSessionMetrics(metrics.data || metrics);
      })
      .catch(() => {
        if (!cancelled) setSessionMetrics(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMetrics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    previewAgent?.key,
    previewSession?.sessionId,
    selectedWhatsApp,
    metricsDatePreset,
    metricsStartDate,
    metricsEndDate,
  ]);

  useEffect(() => {
    let cancelled = false;
    if (typeof apiService.getAgentLearning !== "function") return;
    apiService
      .getAgentLearning(previewAgent?.key || "all")
      .then((res) => {
        if (!cancelled) {
          setPendingQuestionsCount(Array.isArray(res?.pending) ? res.pending.length : 0);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewAgent?.key, evolutionRefreshTick]);

  function formatTokens(tokens: number | null | undefined): string {
    if (tokens == null || !Number.isFinite(tokens)) return "—";
    if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
    if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
    return String(tokens);
  }

  // Modular Avatar Studio state (Cabelo, Rosto, Superior, Inferior, Calçados, Acessórios, Uniforme & Estilo)
  const [studioCategory, setStudioCategory] = useState<
    "hair" | "face" | "outfit" | "lower" | "footwear" | "accessories" | "style"
  >("hair");
  const [studioRotationY, setStudioRotationY] = useState<number>(0);
  const [studioMovement3D, setStudioMovement3D] = useState<"idle" | "walk" | "wave" | "pose" | "spin360">("idle");
  const [studioPoseId, setStudioPoseId] = useState<PoseId>("pose_executive");
  const [studioSpinSpeed, setStudioSpinSpeed] = useState<0.5 | 1 | 2>(1);
  const [studioSpinPaused, setStudioSpinPaused] = useState<boolean>(false);
  const [studioCameraPreset, setStudioCameraPreset] = useState<CameraPreset>("full");
  const [studioOperationalState, setStudioOperationalState] = useState<string | null>(null);
  const [isSavingAvatar, setIsSavingAvatar] = useState(false);
  const [isStudioDragging, setIsStudioDragging] = useState(false);
  const studioDragStartXRef = useRef<number>(0);
  const studioDragStartAngleRef = useRef<number>(0);
  const studioRotationYRef = useRef<number>(0);
  const studioMovement3DRef = useRef<string>("idle");
  const avatar3dRef = useRef<ZaiAvatar3DHandle | null>(null);
  studioRotationYRef.current = studioRotationY;
  studioMovement3DRef.current = studioMovement3D;

  useEffect(() => {
    setStudioRotationY(typeof previewAgent?.avatarConfig?.rotationY === "number" ? previewAgent.avatarConfig.rotationY : 0);
    setStudioMovement3D(previewAgent?.avatarConfig?.movement3D || "idle");
    setStudioPoseId((previewAgent?.avatarConfig?.poseId as PoseId) || "pose_executive");
    setStudioSpinPaused(false);
    setStudioOperationalState(null);
    setStudioCameraPreset("full");
  }, [previewAgent?.key]);

  const handleInlineStageMouseDown = (e: React.MouseEvent) => {
    setIsStudioDragging(true);
    studioDragStartXRef.current = e.clientX;
    studioDragStartAngleRef.current = studioRotationY;
  };

  const handleInlineStageTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      setIsStudioDragging(true);
      studioDragStartXRef.current = e.touches[0].clientX;
      studioDragStartAngleRef.current = studioRotationY;
    }
  };

  useEffect(() => {
    if (!isStudioDragging) return;

    let rafId: number | null = null;
    const handleMouseMove = (e: MouseEvent) => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const deltaX = e.clientX - studioDragStartXRef.current;
        const sensitivity = 0.85;
        const newAngle = Math.round((((studioDragStartAngleRef.current + deltaX * sensitivity) % 360) + 360) % 360);
        setStudioRotationY(newAngle);
      });
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          const deltaX = e.touches[0].clientX - studioDragStartXRef.current;
          const sensitivity = 0.85;
          const newAngle = Math.round((((studioDragStartAngleRef.current + deltaX * sensitivity) % 360) + 360) % 360);
          setStudioRotationY(newAngle);
        });
      }
    };

    const handleDragEnd = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setIsStudioDragging(false);
      setStudioRotationY((curr) => {
        handleUpdateAvatar({ rotationY: curr });
        return curr;
      });
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleDragEnd);
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleDragEnd);
    window.addEventListener("touchcancel", handleDragEnd);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleDragEnd);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleDragEnd);
      window.removeEventListener("touchcancel", handleDragEnd);
    };
  }, [isStudioDragging]);

  const handleUpdateSlot = useCallback((target: SlotUpdateTarget, itemId: string) => {
    const computeNextConfig = (agentItem: any): AgentAvatarConfig => {
      const baseConfig: AgentAvatarConfig = agentItem.avatarConfig || createAgentAvatar({
        agentId: agentItem.key || agentItem.name,
        name: agentItem.name,
        role: agentItem.role,
        storeId: previewStore?.id,
        storeDNA: previewStore ? buildStoreVisualDNA(previewStore) : undefined,
        gender: agentItem.character?.gender || (agentItem.name?.toLowerCase().includes("carlos") || agentItem.name?.toLowerCase().includes("joao") || agentItem.name?.toLowerCase().includes("joão") ? "male" : "female"),
      });
      return buildSlotUpdate(baseConfig, target, itemId);
    };

    setPreviewAgent((prev: any) => {
      if (!prev) return prev;
      const updatedConfig = computeNextConfig(prev);
      const updatedSprite = resolveBaseSpriteForAvatar(updatedConfig);
      updatedConfig.baseSpriteId = updatedSprite;
      return {
        ...prev,
        avatarConfig: updatedConfig,
        avatar: `/assets/avatar_factory/catalog/${updatedSprite}_clean.png`,
      };
    });

    setAgents((prev) => {
      if (!previewAgent || previewAgent.isExample) return prev;
      return prev.map((a) => {
        if (a.key !== previewAgent.key) return a;
        const updatedConfig = computeNextConfig(a);
        const updatedSprite = resolveBaseSpriteForAvatar(updatedConfig);
        updatedConfig.baseSpriteId = updatedSprite;
        return {
          ...a,
          avatarConfig: updatedConfig,
          avatar: `/assets/avatar_factory/catalog/${updatedSprite}_clean.png`,
        };
      });
    });
  }, [previewAgent?.key, previewAgent?.isExample, previewStore]);

  const handleUpdateAvatar = useCallback((overrides: Partial<AgentAvatarConfig>) => {
    const mergeAgent = (agentItem: any): AgentAvatarConfig => {
      const baseConfig: AgentAvatarConfig = agentItem.avatarConfig || createAgentAvatar({
        agentId: agentItem.key || agentItem.name,
        name: agentItem.name,
        role: agentItem.role,
        storeId: previewStore?.id,
        storeDNA: previewStore ? buildStoreVisualDNA(previewStore) : undefined,
        gender: agentItem.character?.gender || (agentItem.name?.toLowerCase().includes("carlos") || agentItem.name?.toLowerCase().includes("joao") || agentItem.name?.toLowerCase().includes("joão") ? "male" : "female"),
      });

      const updatedConfig: AgentAvatarConfig = { ...baseConfig, ...overrides };
      if (overrides.outfit) updatedConfig.clothing = overrides.outfit;
      if (overrides.clothing) updatedConfig.outfit = overrides.clothing;
      if (overrides.body) updatedConfig.base = overrides.body === "male" ? "male" : "female";
      if (overrides.base) updatedConfig.body = overrides.base === "male" ? "male" : "female";

      const updatedSprite = resolveBaseSpriteForAvatar(updatedConfig);
      updatedConfig.baseSpriteId = updatedSprite;
      updatedConfig.catalogSpriteId = updatedSprite;
      return updatedConfig;
    };

    setPreviewAgent((prev: any) => {
      if (!prev) return prev;
      const updatedConfig = mergeAgent(prev);
      return {
        ...prev,
        avatarConfig: updatedConfig,
        avatar: `/assets/avatar_factory/catalog/${updatedConfig.baseSpriteId}_clean.png`,
      };
    });

    setAgents((prev) => {
      if (!previewAgent || previewAgent.isExample) return prev;
      return prev.map((a) => {
        if (a.key !== previewAgent.key) return a;
        const updatedConfig = mergeAgent(a);
        return {
          ...a,
          avatarConfig: updatedConfig,
          avatar: `/assets/avatar_factory/catalog/${updatedConfig.baseSpriteId}_clean.png`,
        };
      });
    });
  }, [previewAgent?.key, previewAgent?.isExample, previewStore]);

  const handleSaveAvatar = useCallback(async () => {
    if (!previewAgent) return;
    if (previewAgent.isExample) {
      notify.info(`Este perfil é o modelo demonstrativo de ${previewAgent.name}. Clique em 'Criar Atendente' para criar um funcionário digital real para sua loja.`);
      setIsWizardOpen(true);
      return;
    }
    setIsSavingAvatar(true);
    try {
      const configToSave = previewAgent.avatarConfig || createAgentAvatar({
        agentId: previewAgent.key || previewAgent.name,
        name: previewAgent.name,
        role: previewAgent.role,
        storeId: previewStore?.id,
        storeDNA: previewStore ? buildStoreVisualDNA(previewStore) : undefined,
        gender: previewAgent.character?.gender || (previewAgent.name?.toLowerCase().includes("carlos") || previewAgent.name?.toLowerCase().includes("joao") || previewAgent.name?.toLowerCase().includes("joão") ? "male" : "female"),
      });
      const resolvedOutfit = previewAgent.avatarConfig?.outfit || previewAgent.avatarConfig?.clothing || configToSave.outfit || "outfit_01";
      const resolvedHair = previewAgent.avatarConfig?.hair || configToSave.hair || "hair_01";
      const resolvedFace = previewAgent.avatarConfig?.face || configToSave.face || "face_01";
      const resolvedStyle = previewAgent.avatarConfig?.style || configToSave.style || "style_vendas";
      const freshSnapshot = avatar3dRef.current?.captureSnapshot("portrait") || undefined;
      const capturedSnapshot = freshSnapshot || previewAgent.avatarConfig?.snapshotDataUrl;

      const configForSprite = {
        ...configToSave,
        ...previewAgent.avatarConfig,
        outfit: resolvedOutfit,
        clothing: resolvedOutfit,
        hair: resolvedHair,
        face: resolvedFace,
        style: resolvedStyle,
        poseId: studioPoseId,
        snapshotDataUrl: capturedSnapshot || undefined,
        ...(!freshSnapshot && previewAgent.avatarConfig?.snapshotVersion
          ? { snapshotVersion: previewAgent.avatarConfig.snapshotVersion }
          : {}),
        compositionVersion: 2,
        catalogSpriteId: undefined,
      };
      const snapshotVersion = freshSnapshot
        ? getAvatar3DSnapshotVersion(configForSprite)
        : previewAgent.avatarConfig?.snapshotVersion;
      if (snapshotVersion) configForSprite.snapshotVersion = snapshotVersion;
      const spriteId = resolveBaseSpriteForAvatar(configForSprite);
      const fullConfig: AgentAvatarConfig = {
        ...configForSprite,
        rotationY: previewAgent.avatarConfig?.rotationY ?? studioRotationYRef.current,
        movement3D: previewAgent.avatarConfig?.movement3D ?? studioMovement3DRef.current,
        catalogSpriteId: spriteId,
        baseSpriteId: spriteId,
      };
      const avatarUrl = `/assets/avatar_factory/catalog/${spriteId}_clean.png`;

      const res = await apiService.updateAgentAvatar(previewAgent.key, {
        avatarConfig: fullConfig,
        avatar: avatarUrl,
        appearance: {
          outfit: resolvedOutfit,
          hair: resolvedHair,
          face: resolvedFace,
          style: resolvedStyle,
        },
        character: {
          clothingStyle: resolvedOutfit,
        },
      });
      if (res?.success === false) throw new Error(res.message || "Falha ao salvar avatar");

      notify.success(`Avatar de ${previewAgent.name} salvo com sucesso!`);
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Não foi possível salvar o avatar.");
    } finally {
      setIsSavingAvatar(false);
    }
  }, [previewAgent, previewStore, studioPoseId, fetchData]);

  const activeHairItem = useMemo(() => {
    const hair = previewAgent?.avatarConfig?.hair;
    const gender = previewAgent?.avatarConfig?.body === "male" ? "male" : "female";
    const foundModular = AVATAR_HAIRS.find((h) => h.id === hair);
    if (foundModular) return resolveItemDisplayForGender(foundModular, gender);
    const foundLegacy = [...HAIRSTYLES_FEMALE, ...HAIRSTYLES_MALE].find((h) => h.id === hair);
    if (foundLegacy) return { title: (foundLegacy as any).label || foundLegacy.name };
    return { title: gender === "male" ? "Executivo Clássico" : "Rabo de Cavalo Executivo" };
  }, [previewAgent?.avatarConfig?.hair, previewAgent?.avatarConfig?.body]);

  const activeFaceItem = useMemo(() => {
    const face = previewAgent?.avatarConfig?.face;
    return AVATAR_FACES.find((f) => f.id === face) || { title: "Cordial & Empático" };
  }, [previewAgent?.avatarConfig?.face]);

  const activeOutfitItem = useMemo(() => {
    const outfit = previewAgent?.avatarConfig?.outfit || previewAgent?.avatarConfig?.clothing;
    const foundModular = AVATAR_OUTFITS.find((o) => o.id === outfit);
    if (foundModular) return foundModular;
    const foundLegacy = CLOTHING_STYLES.find((c) => c.id === outfit);
    if (foundLegacy) return { title: (foundLegacy as any).label || foundLegacy.name };
    return { title: "Polo ZAI" };
  }, [previewAgent?.avatarConfig?.outfit, previewAgent?.avatarConfig?.clothing]);

  const activeAccessoryItem = useMemo(() => {
    const cfg = previewAgent?.avatarConfig;
    if (cfg?.headset && cfg.headset !== "none") return "Headset Pro";
    if (cfg?.accessories?.badge && cfg.accessories.badge !== "none") return "Crachá ZAI";
    if (cfg?.glasses && cfg.glasses !== "none") return "Óculos";
    if (cfg?.workObject === "tablet_zai") return "Tablet";
    if (cfg?.accessories?.watch && cfg.accessories.watch !== "none") return "Smartwatch";
    return null;
  }, [previewAgent?.avatarConfig]);

  const activeStyleItem = useMemo(() => {
    const style = previewAgent?.avatarConfig?.style;
    return AVATAR_STYLES.find((s) => s.id === style) || { title: style || "Vendas" };
  }, [previewAgent?.avatarConfig?.style]);

  useEffect(() => {
    let cancelled = false;
    if (previewAgent?.key && typeof apiService.getAgentEvolution === "function") {
      apiService.getAgentEvolution(previewAgent.key)
        .then((res: any) => {
          if (!cancelled && res?.success) setEvolutionData(res.evolution);
        })
        .catch(() => {});
    }
    if (typeof apiService.getConversations === "function") {
      apiService.getConversations(false, { limit: 6 })
        .then((convs: any) => {
          if (!cancelled && Array.isArray(convs)) setRealConversations(convs);
        })
        .catch(() => {});
    }
    return () => { cancelled = true; };
  }, [previewAgent?.key]);

  const handleSyncRealAttendance = async () => {
    setIsSyncingAttendance(true);
    setSyncStatus(null);
    try {
      if (typeof apiService.syncManualAttendance === "function") {
        const res = await apiService.syncManualAttendance(300);
        const mined = res?.minedCount ?? 0;
        const xp = res?.xpGained ?? 0;
        setSyncStatus(`${mined} conversas sincronizadas • +${xp} XP`);
        notify.success(`${mined} atendimentos reais foram sincronizados!`);
      }
      if (previewAgent?.key && typeof apiService.getAgentEvolution === "function") {
        const evo = await apiService.getAgentEvolution(previewAgent.key);
        if (evo?.success) setEvolutionData(evo.evolution);
      }
      if (typeof apiService.getConversations === "function") {
        const latestConvs = await apiService.getConversations(true, { limit: 6 });
        if (Array.isArray(latestConvs)) setRealConversations(latestConvs);
      }
    } catch (err: any) {
      notify.error(err?.message || "Não foi possível sincronizar os atendimentos reais.");
    } finally {
      setIsSyncingAttendance(false);
    }
  };

  // Mode switcher: "complete" (Abas Expansíveis) vs "steps" (Passo a passo guiado)
  const [viewMode, setViewMode] = useState<"complete" | "steps">(
    searchParams.get("mode") === "steps" ? "steps" : "complete"
  );
  const [activeStep, setActiveStep] = useState<number>(1);
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({
    ...ALL_COLLAPSED_CARDS,
  });

  const openAgentConfig = useCallback((agent: any) => {
    setPreviewAgent(agent);
    setIsConfigPanelOpen(true);
    setCollapsedCards({ ...ALL_COLLAPSED_CARDS });
  }, []);

  const closeAgentConfig = useCallback(() => {
    setIsConfigPanelOpen(false);
    setPreviewAgent(null);
  }, []);

  const toggleCard = (cardKey: string) => {
    setCollapsedCards((prev) => ({
      ...prev,
      [cardKey]: !prev[cardKey],
    }));
  };

  const handleCardHeaderKeyDown = (event: React.KeyboardEvent<HTMLElement>, cardKey: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleCard(cardKey);
    }
  };

  const toggleAllCards = () => {
    const allCollapsed = Object.values(collapsedCards).every(Boolean);
    const nextVal = !allCollapsed;
    setCollapsedCards({
      avatarStudio: nextVal,
      objectiveTone: nextVal,
      providers: nextVal,
      knowledge: nextVal,
      trainingSandbox: nextVal,
      prompt: nextVal,
      chatSandbox: nextVal,
    });
  };

  // Agent Configuration State (Canonical AgentConfiguration + Model Router + Vault + Comparator)
  const [personalityPreset, setPersonalityPreset] = useState<string>("consultivo_amigavel");
  const [selectedObjective, setSelectedObjective] = useState<string>("fechamento");
  const [selectedTone, setSelectedTone] = useState<string>("friendly");
  const [responseStyle, setResponseStyle] = useState<string>("short_natural");
  const [temperature, setTemperature] = useState<number>(0.35);
  const [maxTokens, setMaxTokens] = useState<number>(480);
  const [routingMode, setRoutingMode] = useState<string>("AUTO");
  const [sharedCompanyScopes, setSharedCompanyScopes] = useState<string[]>([
    "commercial_rules",
    "products",
    "pricing_conditions",
  ]);
  const [agentPrompt, setAgentPrompt] = useState<string>("Atenda com clareza e acolhimento. Use apenas fatos comerciais confirmados no perfil da loja; quando faltar informação, peça confirmação ou encaminhe para uma pessoa.");
  const [promptTemplates, setPromptTemplates] = useState<any[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<string>("vps_engine");
  const [selectedModel, setSelectedModel] = useState<string>("qwen2.5:3b");
  const [credentialScope, setCredentialScope] = useState<"company" | "agent">("company");
  const [apiKey, setApiKey] = useState<string>("");
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [isSavingAgent, setIsSavingAgent] = useState<boolean>(false);
  const [isSavingCredential, setIsSavingCredential] = useState<boolean>(false);
  const [isTestingConnection, setIsTestingConnection] = useState<boolean>(false);
  const [connectionTestResult, setConnectionTestResult] = useState<any>(null);
  const [providerCatalog, setProviderCatalog] = useState<any[]>([]);
  const [savedCredentials, setSavedCredentials] = useState<any[]>([]);
  const [behaviorPersonalities, setBehaviorPersonalities] = useState<any[]>([...DEFAULT_PERSONALITY_CATALOG]);
  const [agentVersions, setAgentVersions] = useState<any[]>([]);
  const [isRollingBackVersion, setIsRollingBackVersion] = useState<string | number | null>(null);
  const [sandboxMode, setSandboxMode] = useState<"chat" | "compare">("chat");
  const [comparePrompt, setComparePrompt] = useState<string>("Quanto custa o produto e como posso pagar?");
  const [compareResults, setCompareResults] = useState<any[]>([]);
  const [isComparingVariants, setIsComparingVariants] = useState<boolean>(false);

  const loadEnterpriseAgentMetadata = useCallback(async (agentKey?: string) => {
    try {
      const jobs: Promise<void>[] = [];
      if (typeof apiService.getAgentBehaviorCatalog === "function") {
        jobs.push(
          apiService.getAgentBehaviorCatalog().then((res) => {
            if (Array.isArray(res?.personalities) && res.personalities.length > 0) {
              setBehaviorPersonalities(res.personalities);
            }
          }).catch(() => {})
        );
      }
      if (typeof apiService.getAvailableAIProviders === "function") {
        jobs.push(
          apiService.getAvailableAIProviders(agentKey).then((res) => {
            if (Array.isArray(res?.providers)) setProviderCatalog(res.providers);
          }).catch(() => {})
        );
      }
      if (typeof apiService.getAICredentials === "function") {
        jobs.push(
          apiService.getAICredentials(false).then((res) => {
            if (Array.isArray(res?.credentials)) setSavedCredentials(res.credentials);
          }).catch(() => {})
        );
      }
      if (agentKey && typeof apiService.getAgentVersions === "function") {
        jobs.push(
          apiService.getAgentVersions(agentKey, 12).then((res) => {
            if (Array.isArray(res?.versions)) setAgentVersions(res.versions);
          }).catch(() => setAgentVersions([]))
        );
      }
      await Promise.all(jobs);
    } catch (_) {}
  }, []);

  useEffect(() => {
    apiService.getPromptTemplates().then((result) => {
      const rows = Array.isArray(result) ? result : Array.isArray((result as any)?.data) ? (result as any).data : [];
      setPromptTemplates(rows.filter((template: any) => template.status === "published"));
    }).catch(() => setPromptTemplates([]));
  }, []);

  // Sync state & enterprise catalogs when previewAgent changes
  useEffect(() => {
    if (previewAgent) {
      setPersonalityPreset(previewAgent.personalityPreset || previewAgent.behaviorPreset || "consultivo_amigavel");
      setSelectedObjective(previewAgent.objective || "fechamento");
      setSelectedTone(previewAgent.tone || "friendly");
      setResponseStyle(previewAgent.responseStyle || "short_natural");
      if (typeof previewAgent.temperature === "number") setTemperature(previewAgent.temperature);
      if (typeof previewAgent.maxTokens === "number") setMaxTokens(previewAgent.maxTokens);
      setRoutingMode(previewAgent.routingMode || "AUTO");
      setSharedCompanyScopes(
        Array.isArray(previewAgent.knowledgeConfiguration?.sharedCompanyScopes)
          ? previewAgent.knowledgeConfiguration.sharedCompanyScopes
          : ["commercial_rules", "products", "pricing_conditions"]
      );
      if (previewAgent.personality || previewAgent.prompt) {
        setAgentPrompt(previewAgent.personality || previewAgent.prompt);
      }
      const normalizedProv = normalizeRouterProviderId(previewAgent.providerId || previewAgent.provider);
      setSelectedProvider(normalizedProv === "zai" ? "vps_engine" : normalizedProv);
      const rawModel = previewAgent.modelId || previewAgent.model;
      setSelectedModel(rawModel && rawModel !== "qwen2.5:0.5b" && rawModel !== "laya-system1" ? rawModel : "qwen2.5:3b");
      setCompareResults([]);
      if (!previewAgent.isExample) {
        void loadEnterpriseAgentMetadata(previewAgent.key);
      } else {
        setAgentVersions([]);
      }
    }
  }, [previewAgent?.key, previewAgent?.isExample, loadEnterpriseAgentMetadata]);

  const handleSaveCredentialOnly = async () => {
    if (!apiKey.trim()) {
      notify.info("Informe a chave de API que deseja criptografar no cofre.");
      return;
    }
    const routerProv = normalizeRouterProviderId(selectedProvider);
    if (routerProv === "zai" || routerProv === "ollama") {
      notify.info("Provedor ZAI / Ollama funciona sem chave de API.");
      return;
    }
    setIsSavingCredential(true);
    try {
      if (typeof apiService.saveAICredential === "function") {
        const res = await apiService.saveAICredential({
          scope: credentialScope,
          agentKey: credentialScope === "agent" ? previewAgent?.key : undefined,
          providerId: routerProv,
          apiKey: apiKey.trim(),
          defaultModel: selectedModel,
          enabled: true,
        });
        if (res?.success === false) throw new Error("Falha ao criptografar chave no cofre.");
      } else {
        await apiService.saveUserProvider({
          provider: selectedProvider,
          api_key: apiKey.trim(),
          model: selectedModel,
          enabled: true,
        });
      }
      setApiKey("");
      notify.success(`Chave criptografada no escopo ${credentialScope === "agent" ? `Atendente (${previewAgent?.name})` : "Empresa"} com sucesso!`);
      await loadEnterpriseAgentMetadata(previewAgent?.key);
    } catch (err: any) {
      notify.error(err?.message || "Erro ao salvar chave de API.");
    } finally {
      setIsSavingCredential(false);
    }
  };

  const handleRevokeSavedCredential = async (credId: number | string) => {
    if (typeof apiService.revokeAICredential !== "function") return;
    try {
      await apiService.revokeAICredential(credId);
      notify.success("Credencial revogada com segurança.");
      await loadEnterpriseAgentMetadata(previewAgent?.key);
    } catch (err: any) {
      notify.error(err?.message || "Erro ao revogar credencial.");
    }
  };

  const handleRollbackVersion = async (versionId: number | string) => {
    if (!previewAgent?.key || typeof apiService.rollbackAgentVersion !== "function") return;
    setIsRollingBackVersion(versionId);
    try {
      const res = await apiService.rollbackAgentVersion(previewAgent.key, versionId);
      if (res?.success === false) throw new Error(res?.message || "Falha ao restaurar versão.");
      notify.success("Versão anterior restaurada! Cache de IA invalidado.");
      await fetchData();
      await loadEnterpriseAgentMetadata(previewAgent.key);
    } catch (err: any) {
      notify.error(err?.message || "Não foi possível restaurar esta versão.");
    } finally {
      setIsRollingBackVersion(null);
    }
  };

  const handleSaveAgentConfig = async () => {
    if (!previewAgent) return;
    if (previewAgent.isExample) {
      notify.info(`Este perfil é o modelo demonstrativo de ${previewAgent.name}. Clique em 'Criar Atendente' para criar um funcionário digital real.`);
      setIsWizardOpen(true);
      return;
    }
    setIsSavingAgent(true);
    try {
      const routerProvider = normalizeRouterProviderId(selectedProvider);
      const payload: any = {
        personalityPreset,
        objective: selectedObjective,
        tone: selectedTone,
        responseStyle,
        temperature,
        maxTokens,
        routingMode,
        personality: agentPrompt,
        prompt: agentPrompt,
        provider: routerProvider,
        providerId: routerProvider,
        model: selectedModel,
        modelId: selectedModel,
        whatsappConnectionId: previewAgent.sessionIds?.[0] || null,
        knowledgeConfiguration: {
          inheritStoreKnowledge: previewAgent.inheritStoreProfile !== false,
          sharedCompanyScopes,
        },
      };
      const result = await apiService.updateAIAgent(previewAgent.key, payload);
      if (result.success === false) throw new Error("Não foi possível salvar as configurações do atendente.");

      if (apiKey.trim()) {
        if (typeof apiService.saveAICredential === "function") {
          const credRes = await apiService.saveAICredential({
            scope: credentialScope,
            agentKey: credentialScope === "agent" ? previewAgent.key : undefined,
            providerId: routerProvider,
            apiKey: apiKey.trim(),
            defaultModel: selectedModel,
            enabled: true,
          });
          if (credRes?.success === false) throw new Error("A chave do provedor não pôde ser salva.");
        } else {
          const provRes = await apiService.saveUserProvider({
            provider: selectedProvider,
            api_key: apiKey.trim(),
            model: selectedModel,
            enabled: true,
          });
          if (provRes.success === false) throw new Error("A chave do provedor não pôde ser salva.");
        }
        setApiKey("");
      }

      notify.success(`Configurações de ${previewAgent.name} salvas e versão registrada!`);
      await fetchData();
      await loadEnterpriseAgentMetadata(previewAgent.key);
    } catch (err: any) {
      notify.error(err?.message || "Erro ao salvar configurações do atendente.");
    } finally {
      setIsSavingAgent(false);
    }
  };

  const handleTestConnection = async () => {
    if (apiKey.trim()) {
      notify.info("Salve a chave de API antes de testar a conexão.");
      return;
    }
    setIsTestingConnection(true);
    setConnectionTestResult(null);
    const testQuery = "Olá! Gostaria de saber quais produtos, serviços e condições estão disponíveis hoje e como você pode me ajudar.";
    try {
      const userMsg: SandboxChatMessage = {
        id: generateUuid(),
        sender: "user",
        text: testQuery,
        cleanText: testQuery,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setSandboxMessages((prev) => [...prev, userMsg]);

      const response = await apiService.testAIMessage({
        message: testQuery,
        prompt: agentPrompt || previewAgent?.personality || undefined,
        agentKey: previewAgent?.key,
        agentName: previewAgent?.name,
        agent: previewAgent ? {
          ...previewAgent,
          personality: agentPrompt || previewAgent.personality,
          prompt: agentPrompt || previewAgent.prompt,
          personalityPreset,
          objective: selectedObjective,
          tone: selectedTone,
          responseStyle,
          temperature,
          maxTokens,
          routingMode,
          knowledgeConfiguration: {
            inheritStoreKnowledge: previewAgent.inheritStoreProfile !== false,
            sharedCompanyScopes,
          },
        } : undefined,
        personalityPreset,
        objective: selectedObjective,
        tone: selectedTone,
        responseStyle,
        temperature,
        maxTokens,
        routingMode,
        model: selectedModel,
        providerId: normalizeRouterProviderId(selectedProvider),
      });
      const res = response.result;
      if (!res) throw new Error(response.error || "O teste não retornou dados.");
      setConnectionTestResult(res);
      if (res.ok) {
        if (res.quotaInfo) {
          setZaiUsage(res.quotaInfo as any);
        }
        if (res.response) {
          const { cleanText, media, quickReplyTitle } = parseMediaFromResponse(res.response, res);
          const agentMsg: SandboxChatMessage = {
            id: generateUuid(),
            sender: "agent",
            text: res.response,
            cleanText: cleanText || res.response,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            media,
            quickReplyTitle,
            metrics: {
              responseTimeMs: res.responseTimeMs || 0,
              tokens: res.totalTokens || 0,
              provider: (res as any)?.telemetry?.providerDisplayName || res.provider || currentProviderDef.name || selectedProvider,
              model: (res as any)?.telemetry?.model || res.model || selectedModel,
              effectiveConfig: res.effectiveConfig,
              parameterWarnings: res.parameterWarnings,
              needsHuman: Boolean((res as any)?.needsHuman),
              circuitBreakerTriggered: Boolean((res as any)?.circuitBreakerTriggered),
              learningEventCreated: Boolean((res as any)?.learningEventCreated),
              learningQuestion: (res as any)?.learningQuestion,
              xpEarned: (res as any)?.xpEarned,
              telemetry: (res as any)?.telemetry,
            },
          };
          setSandboxMessages((prev) => [...prev, agentMsg]);
          if ((res as any)?.learningEventCreated) {
            setEvolutionRefreshTick((t) => t + 1);
          }
        }
        notify.success(`${currentProviderDef.name} validado com sucesso! ${previewAgent?.name || "Atendente"} respondeu em ${res.responseTimeMs || 0}ms.`);
      } else {
        notify.error(res.error || "Falha na conexão com o provedor.");
      }
    } catch (err: any) {
      notify.error(err?.message || "Não foi possível testar a conexão com o provedor.");
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleRunMultiPersonalityCompare = async () => {
    if (!previewAgent || isComparingVariants || typeof apiService.compareAgentBehaviors !== "function") return;
    const msg = comparePrompt.trim() || "Quanto custa o produto e como posso pagar?";
    setIsComparingVariants(true);
    setCompareResults([]);
    try {
      const routerProv = normalizeRouterProviderId(selectedProvider);
      const variants = behaviorPersonalities.slice(0, 4).map((p: any) => ({
        label: p.label,
        personalityPreset: p.id,
        objective: selectedObjective,
        tone: p.recommendedTone,
        responseStyle: p.recommendedResponseStyle || responseStyle,
        temperature: typeof p.recommendedTemperature === "number" ? p.recommendedTemperature : temperature,
        maxTokens,
        routingMode,
        providerId: routerProv,
        modelId: routingMode === "SPECIFIC" ? selectedModel : "auto",
      }));
      for (const singleVariant of variants) {
        try {
          const res = await apiService.compareAgentBehaviors({
            message: msg,
            agentKey: previewAgent.key,
            sessionId: previewAgent.sessionIds?.[0],
            variants: [singleVariant],
          });
          if (res?.success === false) {
            throw new Error("Falha ao comparar personalidades.");
          }
          const item = Array.isArray(res?.variants) ? res.variants[0] : null;
          if (item) {
            setCompareResults((prev) => [...prev, item]);
          }
        } catch (variantErr: any) {
          setCompareResults((prev) => [
            ...prev,
            {
              label: singleVariant.label,
              personalityPreset: singleVariant.personalityPreset,
              ok: false,
              error: variantErr?.message || "Tempo esgotado ao gerar variante.",
            },
          ]);
        }
      }
      await fetchZaiUsage();
    } catch (err: any) {
      notify.error(err?.message || "Não foi possível executar o comparador.");
    } finally {
      setIsComparingVariants(false);
    }
  };

  const currentObjectiveDef = resolveObjectiveDef(selectedObjective);
  const currentToneDef = TONE_OPTIONS.find((t) => t.id === selectedTone) || TONE_OPTIONS[0];
  const currentProviderDef = getProviderDef(selectedProvider);
  const activeCatalogProvider = useMemo(() => {
    const targetId = normalizeRouterProviderId(selectedProvider);
    return providerCatalog.find((p) => p.id === targetId) || null;
  }, [providerCatalog, selectedProvider]);
  const activeCatalogModelMeta = useMemo(() => {
    return activeCatalogProvider?.models?.find((m: any) => m.id === selectedModel) || null;
  }, [activeCatalogProvider, selectedModel]);

  const availableModels = useMemo(() => {
    if (!isAdmin) {
      return ["auto"];
    }
    const catalogIds = Array.isArray(activeCatalogProvider?.models)
      ? activeCatalogProvider.models.map((m: any) => m.id).filter(Boolean)
      : [];
    return Array.from(new Set([...catalogIds, ...currentProviderDef.models]));
  }, [isAdmin, activeCatalogProvider, currentProviderDef]);

  const handleSaveAll = async () => {
    await handleSaveAgentConfig();
    if (previewAgent && !previewAgent.isExample) {
      await handleSaveAvatar();
    }
  };

  // Filter attendants by store
  const belongsToStore = useCallback((agent: any, storeId: string) => {
    if (!storeId || storeId === "all") return true;
    if (agent.storeId && agent.storeId === storeId) return true;
    const store = stores.find(s => s.id === storeId);
    if (store?.numbers?.length && agent.sessionIds?.length) {
      return store.numbers.some((number: any) => agent.sessionIds.includes(number.sessionId || number.id));
    }
    return false;
  }, [stores]);
  const filteredAttendants = useMemo(() => {
    let list = agents;
    if (selectedWhatsApp) list = agents.filter(a => a.sessionIds?.includes(selectedWhatsApp));
    else if (selectedStoreFilter !== "all") list = agents.filter((a) => belongsToStore(a, selectedStoreFilter));

    if (list.length === 0 && !selectedWhatsApp && selectedStoreFilter === "all") {
      return EXAMPLE_ATTENDANTS;
    }
    return list;
  }, [agents, selectedStoreFilter, belongsToStore, selectedWhatsApp]);

  // Operational Cards Pagination (Max 4 cards per page to prevent infinite page growth)
  const [opCardPage, setOpCardPage] = useState(1);
  const OP_CARDS_PER_PAGE = 4;
  const totalOpCardPages = Math.max(1, Math.ceil(filteredAttendants.length / OP_CARDS_PER_PAGE));
  const paginatedOpCards = useMemo(() => {
    const start = (opCardPage - 1) * OP_CARDS_PER_PAGE;
    return filteredAttendants.slice(start, start + OP_CARDS_PER_PAGE);
  }, [filteredAttendants, opCardPage]);

  const assignmentConflicts = useMemo(() => sessions.flatMap(session => {
    const sessionId = session.sessionId || session.id;
    const responsible = agents.filter(agent => agent.sessionIds?.includes(sessionId));
    return responsible.length > 1 ? [{ sessionId, session, responsible }] : [];
  }), [sessions, agents]);
  const prevSelectedWhatsAppRef = useRef(selectedWhatsApp);
  useEffect(() => {
    const whatsappChanged = prevSelectedWhatsAppRef.current !== selectedWhatsApp;
    prevSelectedWhatsAppRef.current = selectedWhatsApp;
    if (selectedWhatsApp && (whatsappChanged || !previewAgent)) {
      const responsible = agents.filter(agent => agent.sessionIds?.includes(selectedWhatsApp));
      setPreviewAgent(responsible.length === 1 ? responsible[0] : null);
    }
  }, [selectedWhatsApp, agents, previewAgent]);
  const switchAttendant = async (agentKey: string) => {
    if (!selectedWhatsApp || !agentKey || switchingAttendant) return;
    setSwitchingAttendant(true);
    try {
      const result = await apiService.assignAttendantToConnection(selectedWhatsApp, agentKey);
      if (result.success === false) throw new Error("Não foi possível trocar o atendente.");
      await fetchData();
      notify.success("Atendente responsável atualizado. Os dados do WhatsApp foram preservados.");
    } catch (error) { notify.error(error instanceof Error ? error.message : "Falha ao trocar atendente."); }
    finally { setSwitchingAttendant(false); }
  };
  useEffect(() => {
    if (!selectedWhatsApp && selectedStoreFilter !== "all" && previewAgent && !filteredAttendants.some(agent => agent.key === previewAgent.key)) setPreviewAgent(filteredAttendants[0] || null);
  }, [selectedStoreFilter, filteredAttendants, previewAgent, selectedWhatsApp]);

  const handleToggleActive = async (agent: any) => {
    const nextState = agent.active === false;
    if (pendingAgent) return;
    setPendingAgent(agent.key);
    try {
      const result = await apiService.toggleAIAgent(agent.key, nextState);
      if (result.success === false) throw new Error("A alteração não foi salva.");
      setAgents((prev) => prev.map((a) => (a.key === agent.key ? { ...a, active: nextState, status: nextState ? "active" : "paused" } : a)));
      setPreviewAgent((current: any) => current?.key === agent.key ? { ...current, active: nextState, status: nextState ? "active" : "paused" } : current);
      notify.success(nextState ? `${agent.name} ativado(a)` : `${agent.name} pausado(a)`);
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Erro ao alternar status do atendente.");
    } finally {
      setPendingAgent(null);
    }
  };

  const handleDuplicate = async (agent: any) => {
    try {
      await apiService.cloneAIAgent(agent.key);
      notify.success(`Atendente duplicado(a) a partir de ${agent.name}!`);
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Erro ao duplicar atendente.");
    }
  };

  const handleOpenDeleteConfirm = (agent: any) => {
    setDeleteConfirmAgent(agent);
    setDeleteConfirmModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmAgent) return;
    setIsDeleting(true);
    try {
      await apiService.deleteAIAgent(deleteConfirmAgent.key);
      notify.success(`Atendente ${deleteConfirmAgent.name} removido(a) com sucesso.`);
      if (previewAgent?.key === deleteConfirmAgent.key) {
        setPreviewAgent(null);
      }
      setDeleteConfirmModalOpen(false);
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Erro ao excluir atendente.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDelete = async (agent: any) => {
    handleOpenDeleteConfirm(agent);
  };

  const handleOpenStoreAssign = (agent: any) => {
    setStoreAssignAgent(agent);
    setSelectedStoreForAssign(agent.storeId || "");
    setActivateInNewStore(true);
    setStoreAssignModalOpen(true);
  };

  const handleSaveStoreChange = async () => {
    if (!storeAssignAgent) return;
    setIsStoreAssigning(true);
    try {
      const nextStoreId = selectedStoreForAssign ? selectedStoreForAssign : null;
      const result = await apiService.updateAIAgent(storeAssignAgent.key, {
        storeId: nextStoreId,
        active: activateInNewStore,
        status: activateInNewStore ? "active" : "paused"
      });
      if (result.success === false) throw new Error("Não foi possível transferir o atendente.");

      const targetStoreName = stores.find((s) => s.id === nextStoreId)?.name || "Sem loja (Desvinculado)";
      notify.success(`${storeAssignAgent.name} vinculado(a) à loja "${targetStoreName}"${activateInNewStore ? " e ativado(a)" : ""}!`);
      setStoreAssignModalOpen(false);
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Erro ao trocar loja do atendente.");
    } finally {
      setIsStoreAssigning(false);
    }
  };

  const handleOpenReassign = (agent: any) => {
    setReassignAgent(agent);
    setSelectedSessionForReassign(agent.sessionIds?.[0] || "");
    setReassignActive(agent.active !== false);
    setReassignStoreId(agent.storeId || "");
    setReassignModalOpen(true);
  };

  const handleSaveReassign = async () => {
    if (!reassignAgent) return;
    setIsReassigning(true);
    try {
      // 1. Vincular ou desvincular conexão WhatsApp
      if (selectedSessionForReassign) {
        const result = await apiService.assignAttendantToConnection(selectedSessionForReassign, reassignAgent.key);
        if (result.success === false) throw new Error("Não foi possível salvar o vínculo com o WhatsApp.");
      } else {
        // Desvincular de todas as conexões
        if (reassignAgent.sessionIds?.length) {
          for (const sessionId of reassignAgent.sessionIds) {
            await apiService.assignAttendantToConnection(sessionId, null);
          }
        }
      }

      // 2. Atualizar status (Ativo/Pausado) e Loja vinculada
      const updatePayload: any = {
        active: reassignActive,
        status: reassignActive ? "active" : "paused",
        storeId: reassignStoreId ? reassignStoreId : null,
      };
      await apiService.updateAIAgent(reassignAgent.key, updatePayload);
      if (reassignActive !== (reassignAgent.active !== false)) {
        await apiService.toggleAIAgent(reassignAgent.key, reassignActive);
      }

      const statusMsg = reassignActive ? "Ativado" : "Pausado";
      const sessionMsg = selectedSessionForReassign ? `vinculado à conexão ${selectedSessionForReassign}` : "desvinculado (em espera)";
      notify.success(`${reassignAgent.name}: ${statusMsg} e ${sessionMsg}!`);

      setReassignModalOpen(false);
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Erro ao salvar alterações do atendente.");
    } finally {
      setIsReassigning(false);
    }
  };

  const handleSendTestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandboxInput.trim() || isTestingAgent) return;

    const userText = sandboxInput.trim();
    const testedAgentKey = previewAgent?.key;
    const version = ++testVersion.current;
    const startTime = Date.now();
    setSandboxInput("");

    const userMsg: SandboxChatMessage = {
      id: generateUuid(),
      sender: "user",
      text: userText,
      cleanText: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setSandboxMessages((prev) => [...prev, userMsg]);
    setIsTestingAgent(true);
    setTestingElapsedMs(0);

    const timerInterval = setInterval(() => {
      setTestingElapsedMs(Date.now() - startTime);
    }, 100);

    try {
      // Passar histórico acumulado para contexto comercial contínuo
      const historyPayload = sandboxMessages.map((m) => ({
        role: m.sender === "user" ? "user" : "assistant",
        content: m.text,
      }));

      const response = await apiService.testAIMessage({
        prompt: agentPrompt || previewAgent?.personality || undefined,
        message: userText,
        agentKey: previewAgent?.key,
        agentName: previewAgent?.name,
        agent: previewAgent ? {
          ...previewAgent,
          personality: agentPrompt || previewAgent.personality,
          prompt: agentPrompt || previewAgent.prompt,
          personalityPreset,
          objective: selectedObjective,
          tone: selectedTone,
          responseStyle,
          temperature,
          maxTokens,
          routingMode,
          knowledgeConfiguration: {
            inheritStoreKnowledge: previewAgent.inheritStoreProfile !== false,
            sharedCompanyScopes,
          },
        } : undefined,
        personalityPreset,
        objective: selectedObjective,
        tone: selectedTone,
        responseStyle,
        temperature,
        maxTokens,
        routingMode,
        sessionId: previewAgent?.sessionIds?.[0],
        providerId: normalizeRouterProviderId(selectedProvider),
        model: selectedModel,
        history: historyPayload,
      });

      clearInterval(timerInterval);
      const totalElapsedMs = Date.now() - startTime;
      setTestingElapsedMs(totalElapsedMs);

      if (response.result?.quotaInfo) {
        setZaiUsage(response.result.quotaInfo as any);
      }

      const reply = response.result?.response;
      if (response.success === false || !response.result?.ok || !reply) {
        const errorMsg = response.error || response.result?.error || "O teste não retornou uma resposta.";
        throw new Error(errorMsg);
      }

      if (selectedAgentKey.current !== testedAgentKey || version !== testVersion.current) return;

      const { cleanText, media, quickReplyTitle } = parseMediaFromResponse(reply, response.result);
      const isFast = response.result?.provider === "vps_fast_path";

      const agentMsg: SandboxChatMessage = {
        id: generateUuid(),
        sender: "agent",
        text: reply,
        cleanText: cleanText || reply,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        media,
        quickReplyTitle,
        metrics: {
          responseTimeMs: response.result?.responseTimeMs ?? totalElapsedMs,
          tokens: response.result?.totalTokens ?? 0,
          provider: isFast
            ? "Rota Rápida VPS"
            : ((response.result as any)?.telemetry?.providerDisplayName || response.result?.provider || getProviderDef(selectedProvider)?.name || selectedProvider),
          model: (response.result as any)?.telemetry?.model || response.result?.model || selectedModel,
          isFastPath: isFast,
          effectiveConfig: response.result?.effectiveConfig,
          parameterWarnings: response.result?.parameterWarnings,
          needsHuman: Boolean((response.result as any)?.needsHuman),
          circuitBreakerTriggered: Boolean((response.result as any)?.circuitBreakerTriggered),
          learningEventCreated: Boolean((response.result as any)?.learningEventCreated),
          learningQuestion: (response.result as any)?.learningQuestion,
          xpEarned: (response.result as any)?.xpEarned,
          telemetry: (response.result as any)?.telemetry,
        },
      };

      setSandboxMessages((prev) => [...prev, agentMsg]);
      if ((response.result as any)?.learningEventCreated) {
        setEvolutionRefreshTick((t) => t + 1);
      }
      await fetchZaiUsage();
    } catch (err: any) {
      clearInterval(timerInterval);
      if (selectedAgentKey.current !== testedAgentKey || version !== testVersion.current) return;

      const isQuotaExceeded = err?.response?.status === 402 || String(err?.message || "").includes("Limite diário gratuito");
      const errorText = isQuotaExceeded
        ? "⚠️ Limite diário gratuito do Provedor ZAI atingido (50/50). Adicione saldo à sua conta para continuar hoje."
        : `Serviço de IA indisponível: ${err?.message || "conexão recusada"}`;

      if (isQuotaExceeded) {
        fetchZaiUsage();
      }

      setSandboxMessages((prev) => [
        ...prev,
        {
          id: generateUuid(),
          sender: "agent",
          text: errorText,
          cleanText: errorText,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      clearInterval(timerInterval);
      if (version === testVersion.current) setIsTestingAgent(false);
    }
  };

  const STEPS = [
    { step: 1, title: "Identidade & Avatar", desc: "Personagem 3D modular", icon: TShirt },
    { step: 2, title: "Objetivo & Comportamento", desc: "Personalidade e versão", icon: Target },
    { step: 3, title: "Provedor & Modelo", desc: "Roteador e cofre API", icon: Cpu },
    { step: 4, title: "Conhecimento", desc: "Diretrizes e absorção", icon: Brain },
    { step: 5, title: "Testes", desc: "Chat e comparador 4x", icon: ChatCircleText },
  ];

  /* -------------------------------------------------------------
     RENDER SUB-SECTIONS (REUSABLE IN BOTH MODES)
  ------------------------------------------------------------- */
  const renderAvatarStudioSection = () => {
    if (!previewAgent) return null;
    const isExplicitMale = previewAgent.avatarConfig?.body === "male" || previewAgent.avatarConfig?.base === "male";
    const isExplicitFemale = previewAgent.avatarConfig?.body === "female" || previewAgent.avatarConfig?.base === "female";
    const nameLower = `${previewAgent.name || ""} ${previewAgent.key || ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const defaultGender: "male" | "female" = isExplicitMale
      ? "male"
      : isExplicitFemale
      ? "female"
      : nameLower.includes("carlos") || nameLower.includes("joao") || nameLower.includes("rafael") || nameLower.includes("pedro")
      ? "male"
      : "female";

    const savedAvatar = previewAgent.avatarConfig;
    let resolvedInlineAvatar = savedAvatar
      ? (savedAvatar.body || savedAvatar.base ? savedAvatar : { ...savedAvatar, body: defaultGender, base: defaultGender })
      : createAgentAvatar({
      agentId: previewAgent.key || previewAgent.name,
      name: previewAgent.name,
      role: previewAgent.role,
      storeId: previewStore?.id,
      storeDNA: previewStore ? buildStoreVisualDNA(previewStore) : undefined,
      gender: defaultGender,
    });
    const inlineGender: "male" | "female" =
      resolvedInlineAvatar.body === "male" || resolvedInlineAvatar.base === "male" ? "male" : "female";
    const inlineSpriteId = resolveBaseSpriteForAvatar(resolvedInlineAvatar);
    const isAgentActive =
      previewAgent.active !== false &&
      (aiStatus?.active !== false && (aiStatus?.enabled ?? aiStatus?.ai) !== false);

    return (
      <div className="space-y-4">
        {/* Top Header of Avatar Studio (Screenshot 4 Reference) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/40">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-foreground font-display flex items-center gap-2">
              <span>Avatar Studio ({previewAgent.name})</span>
            </h3>
            <p className="text-xs text-muted-foreground">
              Personalize a aparência e estilo do atendente.
            </p>
          </div>
          <Button
            variant="default"
            size="sm"
            onClick={handleSaveAvatar}
            disabled={isSavingAvatar}
            className="h-8 px-3.5 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs gap-1.5 cursor-pointer"
          >
            <FloppyDisk className="h-4 w-4" />
            <span>{isSavingAvatar ? "Salvando..." : "Salvar Avatar"}</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: 3D/2.5D Living Avatar Box (Col 5) */}
          <div className="lg:col-span-5 space-y-2.5">
          <div className="w-full h-[300px] sm:h-[330px] rounded-2xl overflow-hidden border border-border/60 shadow-inner relative flex flex-col items-center justify-center bg-gradient-to-b from-[#091120] to-[#040812] select-none">
            {/* Isometric Grid Floor Accent */}
            <div
              className="absolute inset-0 opacity-15 pointer-events-none"
              style={{
                backgroundImage: "radial-gradient(circle at 2px 2px, #10b981 1px, transparent 0)",
                backgroundSize: "20px 20px",
              }}
            />

            {/* Top Stage Header Bar: Info Chip on left, Controls on right */}
            <div className="absolute top-2.5 inset-x-2.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
              {/* Top-left Info Chip */}
              <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/80 border border-border/70 text-[10px] backdrop-blur-xs shadow-xs shrink-0">
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    isAgentActive ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                  )}
                />
                <span className="font-semibold text-foreground">{previewAgent.name}</span>
                <span className="text-muted-foreground text-[10px] font-mono">
                  ({inlineGender === "male" ? "Masculino" : "Feminino"})
                </span>
                <span className="text-muted-foreground">•</span>
                <span className="font-mono text-emerald-400 text-[9px]">
                  {isAgentActive ? "No PC · Trabalhando" : "Em pé · Parado"}
                </span>
              </div>

              {/* Top-right Dual Controls: Render Mode & Gender */}
              <div className="pointer-events-auto flex items-center gap-1.5 flex-wrap justify-end">
                <div className="flex items-center gap-1 p-0.5 rounded-full bg-black/80 border border-border/70 backdrop-blur-xs">
                  <button
                    type="button"
                    data-studio-gender="female"
                    onClick={() => {
                      handleUpdateSlot("gender", "female");
                      const currentHairDef = AVATAR_HAIRS.find((h) => h.id === resolvedInlineAvatar.hair);
                      if (currentHairDef && currentHairDef.gender === "male") {
                        handleUpdateSlot("hair_slot", "hair_01");
                      }
                    }}
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-mono font-bold transition-all cursor-pointer",
                      inlineGender === "female"
                        ? "bg-emerald-500/25 text-emerald-300 border border-emerald-500/50"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                    title="Personagem Feminina"
                  >
                    ♀ Fem
                  </button>
                  <button
                    type="button"
                    data-studio-gender="male"
                    onClick={() => {
                      handleUpdateSlot("gender", "male");
                      const currentHairDef = AVATAR_HAIRS.find((h) => h.id === resolvedInlineAvatar.hair);
                      if (currentHairDef && currentHairDef.gender === "female") {
                        handleUpdateSlot("hair_slot", "hair_05");
                      }
                    }}
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-mono font-bold transition-all cursor-pointer",
                      inlineGender === "male"
                        ? "bg-emerald-500/25 text-emerald-300 border border-emerald-500/50"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                    title="Personagem Masculino"
                  >
                    ♂ Masc
                  </button>
                </div>
              </div>
            </div>

            {/* Camera Quick Presets & 360 Angle Shortcuts (Bottom-Right inside stage) */}
            <div className="pointer-events-auto absolute bottom-2.5 right-2.5 z-20 flex items-center gap-1 flex-wrap justify-end">
              <div className="flex items-center gap-0.5 rounded-full bg-black/75 border border-border/70 p-0.5 backdrop-blur-xs">
                {([
                  { deg: 0, label: "Frente" },
                  { deg: 90, label: "Perfil" },
                  { deg: 180, label: "Costas" },
                ] as const).map((ang) => (
                  <button
                    key={ang.deg}
                    type="button"
                    data-studio-angle={ang.deg}
                    onClick={() => {
                      setStudioRotationY(ang.deg);
                      if (studioMovement3D === "spin360") setStudioMovement3D("idle");
                    }}
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[9px] font-mono transition-colors cursor-pointer",
                      studioRotationY === ang.deg && studioMovement3D !== "spin360"
                        ? "bg-cyan-500/25 text-cyan-300"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {ang.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5 rounded-full bg-black/75 border border-border/70 p-0.5 backdrop-blur-xs">
                {([
                  { id: "full", label: "Corpo" },
                  { id: "portrait", label: "Retrato" },
                  { id: "reset", label: "Resetar" },
                ] as const).map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    data-camera-preset={cam.id}
                    onClick={() => {
                      if (cam.id === "reset") {
                        setStudioCameraPreset("reset");
                        setStudioRotationY(0);
                        avatar3dRef.current?.resetCamera();
                      } else {
                        setStudioCameraPreset(cam.id);
                      }
                    }}
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[9px] font-mono transition-colors cursor-pointer",
                      studioCameraPreset === cam.id
                        ? "bg-emerald-500/25 text-emerald-300"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Centered Live Modular 3D/2.5D Character on Turntable / Workstation Scenario */}
            <div
              className={cn(
                "relative w-full h-[270px] sm:h-[300px] flex items-center justify-center my-auto select-none transition-colors",
                isStudioDragging ? "cursor-grabbing" : "cursor-grab"
              )}
              onMouseDown={!supportsWebGL() ? handleInlineStageMouseDown : undefined}
              onTouchStart={!supportsWebGL() ? handleInlineStageTouchStart : undefined}
              title="Arraste para orbitar 360° e role o mouse para zoom"
            >
              {/* Orbit Degree Indicator kept for tests/accessibility */}
              <div className="sr-only">
                <span>360° Orbit · {studioRotationY}°</span>
              </div>

              {/* Interactive Speech bubble when typing or test chat is in flight */}
              {isAgentActive && (previewPresence?.state === "TYPING" || isTestingAgent) && (
                <div className="absolute top-6 left-1/2 -translate-x-1/2 z-30 animate-bounce bg-emerald-500 text-black px-3 py-0.5 rounded-full text-[10px] font-black shadow-lg flex items-center gap-1.5 pointer-events-none">
                  <span className="w-1.5 h-1.5 rounded-full bg-black animate-ping" />
                  <span>💬 {previewAgent.name} respondendo ao cliente...</span>
                </div>
              )}

              {/* Semantic sprite marker kept in DOM for test selectors */}
              <img
                src={`/assets/avatar_factory/catalog/${inlineSpriteId}_clean.png`}
                alt={previewAgent.name || "Avatar do atendente"}
                data-studio-rotation={studioRotationY}
                data-studio-movement={studioMovement3D}
                className="sr-only"
                aria-hidden="true"
              />
              {(() => {
                const studioAvatar = {
                  ...resolvedInlineAvatar,
                  body: inlineGender,
                  base: inlineGender,
                  poseId: studioPoseId,
                  rotationY: studioRotationY,
                  movement3D: studioMovement3D,
                };
                const effectiveOpState =
                  studioOperationalState ||
                  (isAgentActive && studioMovement3D === "idle" && !isStudioDragging
                    ? (previewPresence?.state as string) === "TYPING" || (previewPresence?.state as string) === "TALKING"
                      ? previewPresence.state
                      : "WORKING"
                    : "WAITING");
                const flatAvatar = (
                  <ZaiAvatarRenderer
                    avatar={studioAvatar}
                    renderStyle={resolvedInlineAvatar.renderStyle || "3d_enterprise"}
                    state={effectiveOpState as any}
                    size="workspace"
                    rotationY={studioRotationY}
                    movement3D={studioMovement3D}
                    showStatusBadge={false}
                  />
                );
                if (!supportsWebGL()) return flatAvatar;
                return (
                  <React.Suspense fallback={flatAvatar}>
                    <ZaiAvatar3D
                      avatar={studioAvatar}
                      rotationY={studioRotationY}
                      movement3D={studioMovement3D}
                      operationalState={effectiveOpState}
                      poseId={studioPoseId}
                      spinContinuous={studioMovement3D === "spin360"}
                      spinSpeed={studioSpinSpeed * 0.95}
                      spinPaused={isStudioDragging || studioSpinPaused}
                      enableCameraControls
                      cameraPreset={studioCameraPreset}
                      onReady={(handle) => {
                        avatar3dRef.current = handle;
                      }}
                      fallback={flatAvatar}
                      className="absolute inset-0"
                    />
                  </React.Suspense>
                );
              })()}
            </div>
          </div>

          {/* 3D Movement Controls */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-muted/15 border border-border/50">
            {([
              { id: "walk", label: "Andar 3D" },
              { id: "wave", label: "Acenar 3D" },
              { id: "pose", label: "Posar 3D" },
              { id: "spin360", label: "⤾ Giro Contínuo" },
            ] as const).map((mv) => (
              <button
                key={mv.id}
                type="button"
                data-studio-movement={mv.id}
                data-avatar-3d-movement={mv.id}
                onClick={() => {
                  const nextMovement = studioMovement3D === mv.id ? "idle" : mv.id;
                  const nextRot = mv.id !== "spin360" && nextMovement !== "idle" && studioRotationY === 0 ? 15 : studioRotationY;
                  setStudioOperationalState(null);
                  setStudioMovement3D(nextMovement);
                  if (nextMovement === "spin360") setStudioSpinPaused(false);
                  setStudioRotationY(nextRot);
                  handleUpdateAvatar({ rotationY: nextRot, movement3D: nextMovement });
                }}
                className={cn(
                  "py-1 px-1 rounded-lg border text-[10px] font-mono transition-all cursor-pointer text-center",
                  studioMovement3D === mv.id
                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-bold"
                    : "bg-card/70 border-border/60 text-muted-foreground hover:text-foreground"
                )}
              >
                {mv.label}
              </button>
            ))}
          </div>

          {/* Giro Contínuo speed & pause/resume controls (does not affect camera) */}
          {studioMovement3D === "spin360" && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-muted/15 border border-emerald-500/30">
              <button
                type="button"
                data-spin-pause-toggle="1"
                onClick={() => setStudioSpinPaused((prev) => !prev)}
                className={cn(
                  "px-2.5 py-0.5 rounded-lg border text-[10px] font-mono cursor-pointer transition-colors",
                  studioSpinPaused
                    ? "bg-amber-500/20 border-amber-500/50 text-amber-300 font-semibold"
                    : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold"
                )}
              >
                {studioSpinPaused ? "▶ Retomar" : "⏸ Pausar"}
              </button>
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-mono text-muted-foreground mr-1">Velocidade:</span>
                {([0.5, 1, 2] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    data-spin-speed={spd}
                    onClick={() => setStudioSpinSpeed(spd)}
                    className={cn(
                      "px-2 py-0.5 rounded-lg border text-[10px] font-mono cursor-pointer transition-colors",
                      studioSpinSpeed === spd
                        ? "bg-emerald-500/25 border-emerald-500/50 text-emerald-300 font-bold"
                        : "bg-card/70 border-border/60 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Pose sub-selector when Posar 3D is active */}
          {studioMovement3D === "pose" && (
            <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-muted/15 border border-border/50">
              {POSE_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setStudioPoseId(p.id);
                    handleUpdateAvatar({ poseId: p.id, movement3D: "pose" });
                  }}
                  className={cn(
                    "px-2 py-0.5 rounded-lg border text-[10px] font-medium cursor-pointer transition-colors",
                    studioPoseId === p.id
                      ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                      : "bg-card/60 border-border/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}

          {/* Operational State Preview Chips */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-muted-foreground mr-1 font-mono">Estado IA:</span>
            {([
              { id: null, label: "Auto" },
              { id: "THINKING", label: "Pensando" },
              { id: "TYPING", label: "Digitando" },
              { id: "TALKING", label: "Atendendo" },
              { id: "SUCCESS", label: "Celebrando" },
              { id: "ERROR", label: "Alerta" },
              { id: "OFFLINE", label: "Offline" },
            ] as const).map((st) => (
              <button
                key={String(st.id || "auto")}
                type="button"
                onClick={() => {
                  setStudioOperationalState(st.id);
                  if (st.id) setStudioMovement3D("idle");
                }}
                className={cn(
                  "px-2 py-0.5 rounded-md border text-[9px] font-mono cursor-pointer transition-colors",
                  studioOperationalState === st.id
                    ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                    : "border-border/50 bg-background/50 text-muted-foreground hover:text-foreground"
                )}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* Action Row */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              Personalização em camadas • Salve para aplicar
            </span>
            <div className="flex items-center gap-2">
              {!previewAgent.isExample && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAvatarEditorAgent(previewAgent)}
                  className="h-8 text-xs rounded-xl px-2.5 border-border/70 text-muted-foreground hover:text-foreground cursor-pointer"
                  title="Abrir Studio Completo em Janela Expandida"
                >
                  <TShirt className="h-3.5 w-3.5 mr-1" />
                  <span>Estúdio Avançado</span>
                </Button>
              )}
              <Button
                variant="default"
                size="sm"
                onClick={handleSaveAvatar}
                disabled={isSavingAvatar}
                className={cn(
                  "h-8 text-xs rounded-xl px-3 gap-1.5 font-semibold shadow-xs cursor-pointer",
                  previewAgent.isExample
                    ? "bg-sky-600 hover:bg-sky-500 text-white"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white"
                )}
              >
                <FloppyDisk className="h-3.5 w-3.5" />
                <span>{isSavingAvatar ? "Salvando..." : "Salvar Avatar"}</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Right: Modular Slot Categories + Isolated Grids (Col 7) */}
        <div className="lg:col-span-7 space-y-3">
          {/* 5 Clean Tabs (Screenshot 4 Reference) */}
          <div className="grid grid-cols-5 gap-1.5 p-1 rounded-xl bg-muted/20 border border-border/60">
            {[
              { id: "hair" as const, label: "CABELO", icon: Scissors },
              { id: "face" as const, label: "ROSTO", icon: Smiley },
              { id: "outfit" as const, label: "ROUPA", icon: Shirt },
              { id: "accessories" as const, label: "ACESSÓRIOS", icon: Eyeglasses },
              { id: "style" as const, label: "ESTILO", icon: Sparkle },
            ].map((cat) => {
              const Icon = cat.icon;
              const isSelected = studioCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  data-studio-category={cat.id}
                  onClick={() => setStudioCategory(cat.id)}
                  className={cn(
                    "py-2 px-1 rounded-lg text-[10px] font-bold uppercase transition-all flex flex-col items-center justify-center gap-1 cursor-pointer",
                    isSelected
                      ? "bg-card text-emerald-400 border border-emerald-500/50 shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate max-w-full">{cat.label}</span>
                </button>
              );
            })}
          </div>

          {/* Morph & Palette Quick Strip (Pele & Cor do Cabelo sempre independentes) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-border/50 bg-muted/10">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-mono text-muted-foreground">Pele:</span>
              {SKIN_TONES.map((sk) => (
                <button
                  key={sk.id}
                  type="button"
                  data-skin-tone={sk.id}
                  onClick={() => handleUpdateSlot("skinTone", sk.id)}
                  className={cn(
                    "h-4 w-4 rounded-full border transition-transform cursor-pointer",
                    resolvedInlineAvatar.skin === sk.id
                      ? "border-emerald-400 ring-2 ring-emerald-500/50 scale-110"
                      : "border-white/20 hover:scale-105"
                  )}
                  style={{ backgroundColor: sk.hex }}
                  title={sk.name}
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-mono text-muted-foreground">Cor cabelo:</span>
              {HAIR_COLORS.slice(0, 7).map((hc) => (
                <button
                  key={hc.id}
                  type="button"
                  data-hair-color={hc.id}
                  onClick={() => handleUpdateSlot("hairColor", hc.id)}
                  className={cn(
                    "h-4 w-4 rounded-full border transition-transform cursor-pointer",
                    resolvedInlineAvatar.hairColor === hc.id
                      ? "border-emerald-400 ring-2 ring-emerald-500/50 scale-110"
                      : "border-white/20 hover:scale-105"
                  )}
                  style={{ backgroundColor: hc.hex }}
                  title={hc.name}
                />
              ))}
            </div>
          </div>

          {/* Interactive Isolated Slot Selection Grid (4-Column Layout from Screenshot 4) */}
          <div className="rounded-xl border border-border/60 bg-card/60 p-3 max-h-[320px] overflow-y-auto scrollbar-zai space-y-2.5">
            {studioCategory === "hair" && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {AVATAR_HAIRS.filter((h) => h.gender === "all" || h.gender === inlineGender).map((h) => {
                  const currentHair = resolvedInlineAvatar.hair;
                  const isSelected =
                    currentHair === h.id ||
                    (h.id === "hair_01" && currentHair === "female_ponytail_brunette") ||
                    (h.id === "hair_05" && currentHair === "male_short_fade");
                  const resolvedHairSprite = resolveItemSpriteForGender(h, inlineGender);
                  const display = resolveItemDisplayForGender(h, inlineGender);
                  return (
                    <button
                      key={h.id}
                      type="button"
                      data-avatar-item={h.id}
                      onClick={() => handleUpdateSlot("hair_slot", h.id)}
                      className={cn(
                        "relative flex flex-col items-center justify-center p-2 rounded-xl border transition-all text-center cursor-pointer select-none group",
                        isSelected
                          ? "border-emerald-500 bg-emerald-500/10 shadow-[0_0_12px_rgba(16,185,129,0.2)] ring-1 ring-emerald-500/60"
                          : "border-border/60 bg-[#091120]/60 hover:border-border hover:bg-[#091120]"
                      )}
                    >
                      {isSelected && (
                        <div className="absolute top-1.5 left-1.5 z-10 h-4 w-4 rounded-full bg-emerald-500 text-black flex items-center justify-center font-black text-[9px] shadow-xs">
                          ✓
                        </div>
                      )}
                      <div className="relative h-12 w-12 rounded-lg overflow-hidden flex items-center justify-center">
                        <AvatarItemPreview
                          spriteRef={resolvedHairSprite}
                          itemId={h.id}
                          gender={inlineGender}
                          hairColor={resolvedInlineAvatar.hairColor}
                          skinTone={resolvedInlineAvatar.skin}
                          baseAvatar={resolvedInlineAvatar}
                          focus="hair"
                          selected={isSelected}
                          size="sm"
                        />
                      </div>
                      <span className="text-[11px] font-bold text-foreground mt-1.5 truncate w-full">
                        {display.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {studioCategory === "face" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {AVATAR_FACES.map((f) => {
                    const isSelected = resolvedInlineAvatar.face === f.id;
                    const resolvedFaceSprite = resolveItemSpriteForGender(f, inlineGender);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-avatar-item={f.id}
                        onClick={() => handleUpdateSlot("face_slot", f.id)}
                        className={cn(
                          "relative flex flex-col items-center justify-center p-2 rounded-xl border transition-all text-center cursor-pointer select-none group",
                          isSelected
                            ? "border-emerald-500 bg-emerald-500/10 shadow-[0_0_12px_rgba(16,185,129,0.2)] ring-1 ring-emerald-500/60"
                            : "border-border/60 bg-[#091120]/60 hover:border-border hover:bg-[#091120]"
                        )}
                      >
                        {isSelected && (
                          <div className="absolute top-1.5 left-1.5 z-10 h-4 w-4 rounded-full bg-emerald-500 text-black flex items-center justify-center font-black text-[9px] shadow-xs">
                            ✓
                          </div>
                        )}
                        <div className="relative h-12 w-12 rounded-lg overflow-hidden flex items-center justify-center">
                          <AvatarItemPreview
                            spriteRef={inlineSpriteId || resolvedFaceSprite}
                            itemId={f.id}
                            gender={inlineGender}
                            hairColor={resolvedInlineAvatar.hairColor}
                            skinTone={resolvedInlineAvatar.skin}
                            baseAvatar={resolvedInlineAvatar}
                            focus="face"
                            selected={isSelected}
                            size="sm"
                          />
                        </div>
                        <span className="text-[11px] font-bold text-foreground mt-1.5 truncate w-full">
                          {f.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {inlineGender === "male" && (
                  <div className="pt-2 border-t border-border/40 space-y-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Barba & Bigode (camada independente)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {FACIAL_HAIR_OPTIONS.map((fh) => (
                        <button
                          key={fh.id}
                          type="button"
                          onClick={() => handleUpdateSlot("facialHair", fh.id)}
                          className={cn(
                            "px-2.5 py-1 rounded-lg border text-[10px] font-medium cursor-pointer transition-colors",
                            (resolvedInlineAvatar.facialHair || "none") === fh.id
                              ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                              : "border-border/60 bg-muted/15 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {fh.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {studioCategory === "outfit" && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {AVATAR_OUTFITS.map((o) => {
                  const isSelected = (resolvedInlineAvatar.outfit || resolvedInlineAvatar.clothing) === o.id || resolvedInlineAvatar.upperBody === o.id;
                  const resolvedOutfitSprite = resolveItemSpriteForGender(o, inlineGender);
                  return (
                    <button
                      key={o.id}
                      type="button"
                      data-avatar-item={o.id}
                      onClick={() => handleUpdateSlot("upper_body_slot", o.id)}
                      className={cn(
                        "relative flex flex-col items-center justify-center p-2 rounded-xl border transition-all text-center cursor-pointer select-none group",
                        isSelected
                          ? "border-emerald-500 bg-emerald-500/10 shadow-[0_0_12px_rgba(16,185,129,0.2)] ring-1 ring-emerald-500/60"
                          : "border-border/60 bg-[#091120]/60 hover:border-border hover:bg-[#091120]"
                      )}
                    >
                      {isSelected && (
                        <div className="absolute top-1.5 left-1.5 z-10 h-4 w-4 rounded-full bg-emerald-500 text-black flex items-center justify-center font-black text-[9px] shadow-xs">
                          ✓
                        </div>
                      )}
                      <div className="relative h-12 w-12 rounded-lg overflow-hidden flex items-center justify-center">
                        <AvatarItemPreview
                          spriteRef={resolvedOutfitSprite}
                          itemId={o.id}
                          gender={inlineGender}
                          hairColor={resolvedInlineAvatar.hairColor}
                          skinTone={resolvedInlineAvatar.skin}
                          baseAvatar={resolvedInlineAvatar}
                          focus="upper_body"
                          selected={isSelected}
                          size="sm"
                        />
                      </div>
                      <span className="text-[11px] font-bold text-foreground mt-1.5 truncate w-full">
                        {o.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {studioCategory === "lower" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SLOT_LOWER_BODY_ITEMS.map((lb) => {
                  const isSelected = (resolvedInlineAvatar.lowerBody || resolvedInlineAvatar.pants) === lb.id;
                  return (
                    <button
                      key={lb.id}
                      type="button"
                      data-avatar-item={lb.id}
                      onClick={() => handleUpdateSlot("lower_body_slot", lb.id)}
                      className={cn(
                        "p-2 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer select-none",
                        isSelected
                          ? "border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-xs"
                          : "border-border/60 bg-muted/15 hover:border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <AvatarItemPreview
                        itemId={lb.id}
                        gender={inlineGender}
                        hairColor={resolvedInlineAvatar.hairColor}
                        skinTone={resolvedInlineAvatar.skin}
                        baseAvatar={resolvedInlineAvatar}
                        focus="lower_body"
                        selected={isSelected}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate text-foreground">{lb.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{lb.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {studioCategory === "footwear" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SLOT_FOOTWEAR_ITEMS.map((fw) => {
                  const isSelected = (resolvedInlineAvatar.footwear || resolvedInlineAvatar.shoes) === fw.id;
                  return (
                    <button
                      key={fw.id}
                      type="button"
                      data-avatar-item={fw.id}
                      onClick={() => handleUpdateSlot("footwear_slot", fw.id)}
                      className={cn(
                        "p-2 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer select-none",
                        isSelected
                          ? "border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-xs"
                          : "border-border/60 bg-muted/15 hover:border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <AvatarItemPreview
                        itemId={fw.id}
                        gender={inlineGender}
                        hairColor={resolvedInlineAvatar.hairColor}
                        skinTone={resolvedInlineAvatar.skin}
                        baseAvatar={resolvedInlineAvatar}
                        focus="footwear"
                        selected={isSelected}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate text-foreground">{fw.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{fw.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {studioCategory === "accessories" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {AVATAR_ACCESSORIES.map((a) => {
                  const cfg: any = resolvedInlineAvatar;
                  const flags = resolveAccessoryFlags(cfg || {});
                  const anyEquipped = Object.values(flags).some(Boolean);
                  const subSlotMap: Record<string, { target: SlotUpdateTarget; value: string; active: boolean }> = {
                    acc_01: { target: "accessory_slot", value: "acc_01", active: !anyEquipped },
                    acc_02: { target: "headset", value: "acc_02", active: flags.headset || flags.earbud },
                    acc_03: { target: "badge", value: "acc_03", active: flags.badge || flags.badgeClip },
                    acc_04: { target: "eyewear", value: "acc_04", active: flags.glasses },
                    acc_05: { target: "prop", value: "acc_05", active: flags.tablet },
                    acc_06: { target: "wrist", value: "acc_06", active: flags.watch },
                    acc_07: { target: "eyewear", value: "acc_07", active: flags.sunglasses },
                    acc_08: { target: "prop", value: "acc_08", active: flags.coffee },
                    acc_09: { target: "prop", value: "acc_09", active: flags.boxes },
                    acc_10: { target: "prop", value: "acc_10", active: flags.laptop },
                    acc_11: { target: "back", value: "acc_11", active: flags.backpack },
                    acc_12: { target: "headwear", value: "acc_12", active: flags.hardhat || flags.cap },
                  };
                  const mapping = subSlotMap[a.id];
                  const isEquipped = Boolean(mapping?.active);

                  const focusType =
                    a.id === "acc_01"
                      ? "full"
                      : a.id === "acc_02" || a.id === "acc_04" || a.id === "acc_07" || a.id === "acc_12"
                      ? "accessory-head"
                      : "accessory-body";
                  const resolvedAccSprite = resolveItemSpriteForGender(a, inlineGender);

                  return (
                    <button
                      key={a.id}
                      type="button"
                      data-avatar-item={a.id}
                      onClick={() => {
                        if (!mapping) return;
                        if (a.id === "acc_01") {
                          handleUpdateSlot("accessory_slot", "acc_01");
                        } else {
                          handleUpdateSlot(mapping.target, isEquipped ? "none" : mapping.value);
                        }
                      }}
                      className={cn(
                        "p-2 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer select-none",
                        isEquipped
                          ? "border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-xs"
                          : "border-border/60 bg-muted/15 hover:border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <AvatarItemPreview
                        spriteRef={resolvedAccSprite || inlineSpriteId}
                        itemId={a.id}
                        gender={inlineGender}
                        hairColor={resolvedInlineAvatar.hairColor}
                        skinTone={resolvedInlineAvatar.skin}
                        baseAvatar={resolvedInlineAvatar}
                        focus={focusType}
                        selected={isEquipped}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate text-foreground">{a.title}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{a.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {studioCategory === "style" && (
              <div className="space-y-3">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
                    Uniforme & Identidade da Loja (apenas cores/detalhes do crachá)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {SLOT_UNIFORM_ITEMS.map((u) => {
                      const isSelected = resolvedInlineAvatar.uniform === u.id;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          data-avatar-item={u.id}
                          onClick={() => handleUpdateSlot("uniform_slot", u.id)}
                          className={cn(
                            "p-2 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer select-none",
                            isSelected
                              ? "border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-xs"
                              : "border-border/60 bg-muted/15 hover:border-border text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <AvatarItemPreview
                            itemId={u.id}
                            gender={inlineGender}
                            hairColor={resolvedInlineAvatar.hairColor}
                            skinTone={resolvedInlineAvatar.skin}
                            baseAvatar={resolvedInlineAvatar}
                            focus="uniform"
                            selected={isSelected}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate text-foreground">{u.name}</p>
                            <p className="text-[10px] text-muted-foreground truncate">{u.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 border-t border-border/40">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
                    Aura & Postura Visual (nunca altera cabelo ou roupa)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {AVATAR_STYLES.map((st) => {
                      const isSelected = resolvedInlineAvatar.style === st.id;
                      const resolvedStyleSprite = resolveItemSpriteForGender(st, inlineGender);
                      return (
                        <button
                          key={st.id}
                          type="button"
                          data-avatar-item={st.id}
                          onClick={() => handleUpdateSlot("style_slot", st.id)}
                          className={cn(
                            "p-2 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer select-none",
                            isSelected
                              ? "border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-xs"
                              : "border-border/60 bg-muted/15 hover:border-border text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <AvatarItemPreview
                            spriteRef={resolvedStyleSprite}
                            itemId={st.id}
                            gender={inlineGender}
                            hairColor={resolvedInlineAvatar.hairColor}
                            skinTone={resolvedInlineAvatar.skin}
                            baseAvatar={resolvedInlineAvatar}
                            focus="style"
                            selected={isSelected}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate text-foreground">{st.title}</p>
                            <p className="text-[10px] text-muted-foreground truncate">{st.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

  const renderObjectiveToneSection = () => {
    const activePersonalityDef = behaviorPersonalities.find((p) => p.id === personalityPreset) || behaviorPersonalities[0];
    return (
      <div className="space-y-5">
        {/* Canonical 4 Personalities Row */}
        <div className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                <span>Personalidade Operacional da IA</span>
              </h4>
              <p className="text-xs text-muted-foreground">
                Altera estruturalmente o raciocínio, comprimento e postura compilada no prompt real.
              </p>
            </div>
            <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/40 text-[10px]">
              {activePersonalityDef?.label || personalityPreset}
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {behaviorPersonalities.map((p) => {
              const isSelected = personalityPreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  data-personality-preset={p.id}
                  onClick={() => {
                    setPersonalityPreset(p.id);
                    if (p.recommendedTone) {
                      const toneMap: Record<string, string> = {
                        objetivo: "professional",
                        profissional: "professional",
                        acolhedor: "friendly",
                        tecnico: "consultative",
                      };
                      setSelectedTone(toneMap[p.recommendedTone] || p.recommendedTone);
                    }
                    if (p.recommendedResponseStyle) setResponseStyle(p.recommendedResponseStyle);
                    if (typeof p.recommendedTemperature === "number") setTemperature(p.recommendedTemperature);
                    notify.info(`Personalidade "${p.label}" aplicada.`);
                  }}
                  className={cn(
                    "p-3.5 rounded-2xl border text-left transition-all space-y-1.5 cursor-pointer select-none",
                    isSelected
                      ? "bg-emerald-500/10 border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.15)] ring-1 ring-emerald-500/40"
                      : "bg-background/60 border-border/70 hover:bg-card hover:border-emerald-500/30"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">{p.label}</span>
                    {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-3">
                    {p.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Left Column: Objetivo Central de Atendimento */}
          <div className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Target className="h-4 w-4 text-emerald-400" />
                  <span>Objetivo Central de Atendimento</span>
                </h4>
                <p className="text-xs text-muted-foreground">
                  Define o foco de conversão e a postura que a IA assumirá em cada conversa.
                </p>
              </div>
              <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/40 text-[10px]">
                {currentObjectiveDef.title}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {OBJECTIVES.map((obj) => {
                const Icon = obj.icon;
                const isSelected = selectedObjective === obj.id;
                return (
                  <div
                    key={obj.id}
                    role="button"
                    tabIndex={0}
                    data-objective-id={obj.id}
                    onClick={() => {
                      setSelectedObjective(obj.id);
                      notify.info(`Objetivo "${obj.title}" selecionado.`);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") setSelectedObjective(obj.id);
                    }}
                    className={cn(
                      "p-3.5 rounded-2xl border text-left cursor-pointer transition-all duration-200 space-y-2 flex flex-col justify-between select-none relative group",
                      isSelected
                        ? "bg-emerald-500/10 border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.15)] ring-1 ring-emerald-500/50"
                        : "bg-background/60 border-border/70 hover:bg-card hover:border-emerald-500/30"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={cn(
                            "h-8 w-8 rounded-xl flex items-center justify-center transition-colors shrink-0",
                            isSelected
                              ? "bg-emerald-500 text-white shadow-xs"
                              : "bg-muted/50 text-muted-foreground border border-border/50 group-hover:text-foreground"
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <span className="text-xs font-bold text-foreground block leading-tight">
                            {obj.title}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {isSelected ? "● Ativo agora" : "Foco comercial"}
                          </span>
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[9px] font-semibold px-2 py-0.5 rounded-full shrink-0 border",
                          isSelected
                            ? "border-emerald-500/40 text-emerald-300 bg-emerald-500/15"
                            : "border-border/70 text-muted-foreground bg-muted/20"
                        )}
                      >
                        {obj.badge}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2">
                      {obj.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Tom, Estilo, Temperatura, Max Tokens */}
          <div className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-emerald-400" />
                  <span>Tom de Atendimento & Parâmetros</span>
                </h4>
                <p className="text-xs text-muted-foreground">
                  Escolha a linguagem, densidade de resposta e limite real de saída.
                </p>
              </div>
              <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-300 bg-emerald-500/10">
                {currentToneDef.label}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {TONE_OPTIONS.map((t) => {
                const isSelected = selectedTone === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTone(t.id)}
                    className={cn(
                      "p-3 rounded-2xl text-left border text-xs transition-all duration-200 select-none cursor-pointer space-y-1",
                      isSelected
                        ? "border-emerald-500 bg-emerald-500/10 text-emerald-300 font-semibold shadow-[0_0_15px_rgba(16,185,129,0.12)] ring-1 ring-emerald-500/40"
                        : "border-border/70 bg-background/60 text-muted-foreground hover:bg-card hover:text-foreground hover:border-emerald-500/30"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground text-xs">{t.label}</span>
                      {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                    </div>
                    <p className="text-[10px] text-muted-foreground leading-relaxed line-clamp-2">
                      {t.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Fine Tuning Controls */}
            <div className="pt-2 border-t border-border/40 space-y-3">
              {/* Response Style 4-way Segmented Control */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">Estilo de Resposta</span>
                  <span className="text-[11px] font-mono text-emerald-400">
                    {responseStyle === "one_sentence"
                      ? "1 Frase (Ultra-direto)"
                      : responseStyle === "short_natural"
                      ? "Curto & Natural"
                      : responseStyle === "detailed"
                      ? "Detalhado & Comparativo"
                      : "Equilibrado"}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-background/60 border border-border/60">
                  {[
                    { id: "one_sentence", label: "1 Frase" },
                    { id: "short_natural", label: "Curto" },
                    { id: "balanced", label: "Equilibrado" },
                    { id: "detailed", label: "Detalhado" },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setResponseStyle(st.id)}
                      className={cn(
                        "py-1.5 rounded-lg text-[11px] font-semibold transition-all text-center cursor-pointer",
                        responseStyle === st.id
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                      )}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Model Temperature & Max Tokens */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">Temperatura</span>
                    <span className="text-[11px] font-mono text-emerald-400">
                      {temperature.toFixed(2)} {temperature < 0.4 ? "(Preciso)" : temperature > 0.7 ? "(Criativo)" : "(Equilibrado)"}
                    </span>
                  </div>
                  <Slider
                    value={[temperature]}
                    min={0}
                    max={1}
                    step={0.05}
                    onValueChange={(val) => setTemperature(val[0])}
                    disabled={activeCatalogModelMeta?.supportsTemperature === false}
                    className="py-1"
                  />
                  {activeCatalogModelMeta?.supportsTemperature === false ? (
                    <p className="text-[10px] text-amber-400">
                      Modelo selecionado ignora temperatura fixa no endpoint.
                    </p>
                  ) : (
                    <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                      <span>0.00 Focado</span>
                      <span>0.50</span>
                      <span>1.00 Criativo</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">Max Tokens</span>
                    <span className="text-[11px] font-mono text-emerald-400">
                      {maxTokens} tokens
                    </span>
                  </div>
                  <Slider
                    value={[maxTokens]}
                    min={180}
                    max={1200}
                    step={40}
                    onValueChange={(val) => setMaxTokens(val[0])}
                    className="py-1"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                    <span>180 Curto</span>
                    <span>480 Padrão</span>
                    <span>1200 Longo</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Version History & 1-Click Rollback */}
        <div className="p-4 rounded-2xl border border-border/70 bg-card/60 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-emerald-400" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                Histórico de Versões & Rollback ({previewAgent?.name})
              </h4>
            </div>
            <span className="text-[11px] font-mono text-muted-foreground">
              {agentVersions.length > 0 ? `${agentVersions.length} versão(ões)` : "Sem versões registradas"}
            </span>
          </div>

          {agentVersions.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto scrollbar-zai">
              {agentVersions.slice(0, 6).map((v: any) => (
                <div
                  key={v.id}
                  className="p-2.5 rounded-xl border border-border/60 bg-background/60 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] font-mono border-emerald-500/30 text-emerald-300 px-1.5 py-0">
                        v{v.version_number ?? v.id}
                      </Badge>
                      <span className="text-[11px] font-semibold text-foreground truncate">
                        {v.change_scope || "manual_save"}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                      {v.created_by || "sistema"} • {v.created_at ? new Date(v.created_at).toLocaleString("pt-BR") : "—"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isRollingBackVersion === v.id}
                    onClick={() => void handleRollbackVersion(v.id)}
                    className="h-7 px-2 text-[10px] rounded-lg border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 shrink-0 cursor-pointer"
                  >
                    <RotateCcw className={cn("h-3 w-3 mr-1", isRollingBackVersion === v.id && "animate-spin")} />
                    Restaurar
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderPromptSection = () => {
    return (
      <div className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-3.5 flex flex-col h-full min-w-0 max-w-full">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Sparkle weight="fill" className="h-4 w-4 text-emerald-400" />
              <span>Prompt & Treinamento Contínuo ({previewAgent?.name})</span>
            </h4>
            <p className="text-xs text-muted-foreground">
              Envie novas informações para a atendente absorver e evoluir o contexto de atendimento.
            </p>
          </div>
          <span className="text-[11px] font-mono text-muted-foreground bg-muted/30 px-2 py-0.5 rounded-md border border-border/50 shrink-0">
            {agentPrompt.length} caracteres
          </span>
        </div>

        {/* Console de Absorção de Informações / Treinamento Contínuo */}
        <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-950/20 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Sparkle weight="fill" className="h-3.5 w-3.5 text-emerald-400" />
              <span>Ensinar / Absorver Nova Informação</span>
            </div>
            <Badge variant="outline" className="text-[9px] border-emerald-500/40 text-emerald-300 bg-emerald-500/10 uppercase font-semibold">
              Aprendizado Ativo
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground leading-snug">
            Envie comandos, regras ou preços. <strong>{previewAgent?.name}</strong> absorve imediatamente e responde no chat ao lado.
          </p>
          <form onSubmit={handleAbsorbInstruction} className="flex gap-2">
            <Input
              placeholder={`Diga algo para ${previewAgent?.name} aprender (ex: Cimento CP II agora custa R$ 26,00 à vista)...`}
              value={newInstruction}
              onChange={(e) => setNewInstruction(e.target.value)}
              className="h-9 text-xs rounded-xl bg-background/80 border-border/80 flex-1"
              disabled={isAbsorbing}
            />
            <Button
              type="submit"
              size="sm"
              disabled={!newInstruction.trim() || isAbsorbing}
              className="h-9 px-3.5 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5 cursor-pointer shadow-xs shrink-0"
            >
              <Plus className={cn("h-3.5 w-3.5", isAbsorbing && "animate-spin")} />
              <span>{isAbsorbing ? "Absorvendo..." : "Absorver"}</span>
            </Button>
          </form>

          {/* Últimos conhecimentos absorvidos */}
          {absorbedHistory.length > 0 && (
            <div className="pt-1.5 border-t border-border/40 space-y-1">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">
                Informações Absorvidas Recentemente:
              </span>
              <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto scrollbar-zai">
                {absorbedHistory.map((item, idx) => (
                  <Badge key={idx} variant="outline" className="text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-300 py-0.5 px-2">
                    ✨ {item}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Textarea */}
        <div className="space-y-1.5 flex-1 flex flex-col">
          <div className="flex items-center justify-between">
            <label htmlFor="agent-prompt-textarea" className="text-xs font-semibold text-foreground">
              Diretrizes & Instruções Completas do Atendente
            </label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleSaveAgentConfig}
              disabled={isSavingAgent}
              className="h-6 text-[10px] text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 px-2 cursor-pointer"
            >
              <FloppyDisk className="h-3 w-3 mr-1" />
              Salvar Diretrizes
            </Button>
          </div>
          <Textarea
            id="agent-prompt-textarea"
            value={agentPrompt}
            onChange={(e) => setAgentPrompt(e.target.value)}
            rows={8}
            placeholder="Defina aqui como o atendente deve agir, políticas de preço, frete, formas de pagamento e comportamento..."
            className="rounded-xl text-xs font-mono bg-background/70 border-border/70 focus:border-emerald-500/60 leading-relaxed resize-y flex-1 min-h-[140px] scrollbar-zai"
          />
        </div>

        {/* Authorized Shared Company Knowledge Scopes (Multi-WhatsApp) */}
        <div className="p-2.5 rounded-xl border border-border/60 bg-background/50 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-foreground">
              Conhecimento Comercial Compartilhado (Multi-WhatsApp)
            </span>
            <Badge variant="outline" className="text-[9px] font-mono border-emerald-500/30 text-emerald-300">
              {sharedCompanyScopes.length} escopos ativos
            </Badge>
          </div>
          <p className="text-[10px] text-muted-foreground leading-snug">
            Permite compartilhar conhecimento oficial da empresa entre números sem misturar identidades ou históricos individuais.
          </p>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {([
              { id: "commercial_rules", label: "Regras Comerciais" },
              { id: "products", label: "Catálogo & Produtos" },
              { id: "pricing_conditions", label: "Preços & Condições" },
            ] as const).map((sc) => {
              const activeScope = sharedCompanyScopes.includes(sc.id);
              return (
                <button
                  key={sc.id}
                  type="button"
                  data-shared-scope={sc.id}
                  onClick={() =>
                    setSharedCompanyScopes((prev) =>
                      prev.includes(sc.id) ? prev.filter((item) => item !== sc.id) : [...prev, sc.id]
                    )
                  }
                  className={cn(
                    "px-2.5 py-1 rounded-lg border text-[10px] font-medium cursor-pointer transition-colors",
                    activeScope
                      ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300"
                      : "bg-card/60 border-border/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {activeScope ? "✓ " : ""}{sc.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Prompt Templates */}
        <div className="space-y-1.5 pt-1">
          <span className="text-[11px] font-semibold text-muted-foreground">Modelos Base de Atendimento:</span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {promptTemplates.map((tmpl) => (
              <button
                key={`${tmpl.id}:${tmpl.version_id}`}
                type="button"
                onClick={() => {
                  setAgentPrompt(tmpl.prompt_text);
                  notify.info(`Modelo "${tmpl.title}" aplicado ao prompt.`);
                }}
                className="p-2 rounded-xl border border-border/60 bg-background/60 hover:bg-card hover:border-emerald-500/40 text-left transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[11px] font-bold text-foreground group-hover:text-emerald-400 transition-colors">
                    {tmpl.title}
                  </span>
                  <Wand2 className="h-3 w-3 text-muted-foreground group-hover:text-emerald-400" />
                </div>
                <p className="text-[10px] text-muted-foreground line-clamp-1 leading-relaxed">
                  {tmpl.description || tmpl.niche}
                </p>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderProvidersSection = () => {
    const routerProvId = normalizeRouterProviderId(selectedProvider);
    const isManagedZaiOrOllama = routerProvId === "zai" || routerProvId === "ollama";
    const matchingCredentials = savedCredentials.filter((c: any) => c.provider_id === routerProvId && c.enabled !== false);
    const providerSelectOptions = [
      ...PROVIDER_OPTIONS,
      { id: "openrouter", name: "OpenRouter Gateway", defaultModel: "meta-llama/llama-3.3-70b-instruct:free", models: ["meta-llama/llama-3.3-70b-instruct:free"] },
      { id: "cloudflare", name: "Cloudflare Workers AI", defaultModel: "@cf/meta/llama-3.1-8b-instruct", models: ["@cf/meta/llama-3.1-8b-instruct"] },
    ];

    return (
      <div className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Cpu className="h-4 w-4 text-emerald-400" />
              <span>Motor de IA, Roteador & Cofre de API</span>
            </h4>
            <p className="text-xs text-muted-foreground">
              Escolha entre Provedor ZAI (zero chave), roteamento inteligente ou chave própria criptografada.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate("/settings?tab=ai-providers")}
                className="h-7 text-[10px] rounded-lg border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
              >
                <Shield className="h-3 w-3 mr-1" />
                Painel Master IA
              </Button>
            )}
            <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-300 bg-emerald-500/10 uppercase flex items-center gap-1.5 py-1 px-2.5">
              <ProviderLogo providerId={selectedProvider} className="h-3.5 w-3.5 shrink-0" />
              <span>{currentProviderDef.name}</span>
            </Badge>
          </div>
        </div>

        {/* Model Router Mode Selector */}
        <div className="p-3 rounded-xl border border-border/60 bg-background/50 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground">Modo do Model Router</span>
            <Badge variant="outline" className="text-[10px] font-mono border-emerald-500/40 text-emerald-300 bg-emerald-500/10">
              {routingMode}
            </Badge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {ROUTING_MODE_OPTIONS.map((rm) => {
              const isSelected = routingMode === rm.id;
              return (
                <button
                  key={rm.id}
                  type="button"
                  data-routing-mode={rm.id}
                  onClick={() => setRoutingMode(rm.id)}
                  title={rm.desc}
                  className={cn(
                    "p-2 rounded-xl border text-left transition-all cursor-pointer",
                    isSelected
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                      : "border-border/60 bg-card/50 text-muted-foreground hover:text-foreground"
                  )}
                >
                  <div className="text-[11px] font-bold font-mono">{rm.label}</div>
                  <div className="text-[9px] text-muted-foreground line-clamp-2 leading-tight mt-0.5">{rm.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Status / Cota do Provedor ZAI */}
        {isManagedZaiOrOllama && (
          isAdmin ? (
            <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 shrink-0">
                  <Crown className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-2 flex-wrap">
                    <span>Provedor ZAI Pronta-Entrega (Zero API Key)</span>
                    <Badge className="bg-emerald-500 text-black text-[9px] font-bold px-1.5 py-0">LIBERADO</Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Execução via runtime gerenciado/Ollama da VPS sem necessidade de chave de API do cliente.
                    {activeCatalogProvider?.models?.length ? ` • ${activeCatalogProvider.models.filter((m: any) => m.available).length} modelo(s) ativo(s)` : ""}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl border border-border/70 bg-card/60 space-y-2 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span className="text-xs font-bold text-foreground">Provedor ZAI (Sem API Key) — Cota Diária</span>
                </div>
                <span className="text-xs font-semibold text-emerald-400">
                  {zaiUsage ? `${zaiUsage.countToday} / ${zaiUsage.limitToday} mensagens grátis hoje` : "50 mensagens grátis/dia"}
                </span>
              </div>
              <div className="w-full bg-muted/40 h-2 rounded-full overflow-hidden">
                <div
                  className={cn(
                    "h-full transition-all",
                    zaiUsage?.remainingToday === 0 && (zaiUsage?.balanceCredits || 0) <= 0 ? "bg-destructive" : "bg-emerald-500"
                  )}
                  style={{ width: `${Math.min(100, ((zaiUsage?.countToday || 0) / (Number(zaiUsage?.limitToday) || 50)) * 100)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
                <span>
                  {zaiUsage?.remainingToday !== undefined ? `${zaiUsage.remainingToday} gratuitas restantes hoje` : "50 restantes"}
                  {Number(zaiUsage?.balanceCredits || 0) > 0 && ` • Saldo extra: R$ ${(Number(zaiUsage.balanceCredits)).toFixed(2)}`}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRechargeModalOpen(true)}
                  className="h-7 text-[11px] rounded-lg border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                >
                  + Adicionar Saldo
                </Button>
              </div>
            </div>
          )
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* Provider Select */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Provedor</label>
            <Select
              value={selectedProvider}
              onValueChange={(val) => {
                setSelectedProvider(val);
                const def = getProviderDef(val);
                const cat = providerCatalog.find((p) => p.id === normalizeRouterProviderId(val));
                const nextDefault = cat?.defaultModel || def?.defaultModel;
                if (nextDefault) setSelectedModel(nextDefault);
              }}
            >
              <SelectTrigger className="h-10 rounded-xl bg-background/70 border-border/70 text-xs">
                <div className="flex items-center gap-2 truncate">
                  <ProviderLogo providerId={selectedProvider} className="h-4 w-4 shrink-0" />
                  <span className="font-medium">{currentProviderDef.name}</span>
                </div>
              </SelectTrigger>
              <SelectContent>
                {providerSelectOptions.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    <div className="flex items-center gap-2">
                      <ProviderLogo providerId={p.id} className="h-4 w-4 shrink-0" />
                      <span className="font-medium">{p.name}</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Model Select */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-foreground">Modelo</label>
              {!isAdmin && (
                <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-amber-500/40 text-amber-400 bg-amber-500/10">
                  Modo Auto
                </Badge>
              )}
            </div>
            <Select
              value={isAdmin ? selectedModel : "auto"}
              onValueChange={(val) => {
                if (isAdmin) setSelectedModel(val);
              }}
              disabled={!isAdmin}
            >
              <SelectTrigger className="h-10 rounded-xl bg-background/70 border-border/70 text-xs">
                <SelectValue placeholder="Selecione o modelo" />
              </SelectTrigger>
              <SelectContent>
                {availableModels.map((m) => (
                  <SelectItem key={m} value={m} className="text-xs">
                    {m === "auto" ? "auto (Roteamento Otimizado)" : m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {activeCatalogModelMeta && (
              <p className="text-[10px] text-muted-foreground font-mono">
                Contexto: {Math.round((activeCatalogModelMeta.contextWindow || 32768) / 1000)}k •{" "}
                {activeCatalogModelMeta.category === "local"
                  ? "Local/Gratuito"
                  : `$${activeCatalogModelMeta.inputCostPer1M || 0}/1M in`}
              </p>
            )}
          </div>

          {/* Encrypted Vault Key Input with Company/Agent Scope */}
          {!isManagedZaiOrOllama && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <Lock className="h-3 w-3 text-emerald-400" />
                  <span>Chave Cofre AES-256</span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCredentialScope("company")}
                    className={cn(
                      "px-1.5 py-0.5 rounded text-[9px] font-mono cursor-pointer",
                      credentialScope === "company" ? "bg-emerald-500/20 text-emerald-300" : "text-muted-foreground"
                    )}
                  >
                    Empresa
                  </button>
                  <button
                    type="button"
                    onClick={() => setCredentialScope("agent")}
                    className={cn(
                      "px-1.5 py-0.5 rounded text-[9px] font-mono cursor-pointer",
                      credentialScope === "agent" ? "bg-emerald-500/20 text-emerald-300" : "text-muted-foreground"
                    )}
                  >
                    Atendente
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Input
                    type={showApiKey ? "text" : "password"}
                    placeholder={routerProvId === "openai" ? "sk-..." : "Cole a chave do provedor"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    autoComplete="new-password"
                    className="h-10 rounded-xl bg-background/70 border-border/70 text-xs pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                {apiKey.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveCredentialOnly}
                    disabled={isSavingCredential}
                    className="h-10 px-3 rounded-xl text-xs bg-emerald-600 hover:bg-emerald-500 text-white shrink-0 cursor-pointer"
                  >
                    {isSavingCredential ? "..." : "Salvar"}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Active Masked Vault Credentials for Selected Provider */}
        {matchingCredentials.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {matchingCredentials.map((cred: any) => (
              <div
                key={cred.id}
                className="flex items-center gap-2 px-2.5 py-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-[11px]"
              >
                <Key className="h-3 w-3 text-emerald-400" />
                <span className="font-mono text-foreground">{cred.key_hint || "••••"}</span>
                <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-border/70">
                  {cred.scope === "agent" ? `Atendente: ${cred.agent_key}` : cred.scope === "master" ? "Master" : "Empresa"}
                </Badge>
                {cred.scope !== "master" && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSavedCredential(cred.id)}
                    className="text-muted-foreground hover:text-destructive cursor-pointer ml-1"
                    title="Revogar credencial"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Test Connection Button & Result */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/40">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTestConnection}
              disabled={isTestingConnection}
              className="h-9 text-xs rounded-xl gap-2 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isTestingConnection && "animate-spin")} />
              <span>{isTestingConnection ? "Validando Conexão..." : "Testar Conexão com Provedor"}</span>
            </Button>
            {connectionTestResult && (
              <Badge
                variant="outline"
                className={cn(
                  "text-xs px-2.5 py-1",
                  connectionTestResult.ok
                    ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                    : "border-destructive/40 text-destructive bg-destructive/10"
                )}
              >
                {connectionTestResult.ok
                  ? `Sucesso • ${connectionTestResult.responseTimeMs || 0}ms`
                  : `Falha: ${connectionTestResult.error || "Erro de conexão"}`}
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Precedência: Atendente &gt; Empresa &gt; Master (nunca exposta no cliente).
          </p>
        </div>

        {/* Resposta Real da Atendente ao Testar Provedor */}
        {connectionTestResult && connectionTestResult.ok && connectionTestResult.response && (
          <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-950/20 space-y-2 mt-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Avatar className="h-6 w-6 border border-emerald-500/40">
                  <AvatarImage src={previewAgent.avatar} />
                  <AvatarFallback className="text-[10px] bg-emerald-900/50 text-emerald-200">
                    {previewAgent.name.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="text-xs font-semibold text-foreground">
                  Resposta Real de {previewAgent.name}:
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10">
                  ⏱️ {connectionTestResult.responseTimeMs || 0}ms
                </Badge>
                {connectionTestResult.totalTokens ? (
                  <Badge variant="outline" className="text-[10px] border-border/60 text-muted-foreground bg-muted/20">
                    🪙 {connectionTestResult.totalTokens} tokens
                  </Badge>
                ) : null}
              </div>
            </div>
            <p className="text-xs text-foreground/90 bg-background/50 p-2.5 rounded-lg border border-border/40 whitespace-pre-wrap leading-relaxed">
              {connectionTestResult.response}
            </p>
          </div>
        )}
      </div>
    );
  };

  const renderSandboxSection = () => {
    if (!previewAgent) return null;
    return (
      <div id="chat-sandbox-content" className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-3.5 flex flex-col h-full min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
              <ChatCircleText weight="bold" className="h-4 w-4 text-emerald-400" />
              <span>Testes ao Vivo & Comparador ({previewAgent.name})</span>
            </h4>
            <p className="text-xs text-muted-foreground">
              Inteligência real compilada ({personalityPreset}). Não envia mensagens a clientes reais.
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-background/70 border border-border/60">
              <button
                type="button"
                data-sandbox-mode="chat"
                onClick={() => setSandboxMode("chat")}
                className={cn(
                  "px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors",
                  sandboxMode === "chat" ? "bg-emerald-600 text-white" : "text-muted-foreground hover:text-foreground"
                )}
              >
                Chat ao Vivo
              </button>
              <button
                type="button"
                data-sandbox-mode="compare"
                onClick={() => setSandboxMode("compare")}
                className={cn(
                  "px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1",
                  sandboxMode === "compare" ? "bg-emerald-600 text-white" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <GitCompare className="h-3 w-3" />
                Comparar 4x
              </button>
            </div>
            <Badge variant="outline" className="text-[10px] font-bold text-emerald-400 border-emerald-500/30 bg-emerald-500/10 uppercase">
              AO VIVO
            </Badge>
          </div>
        </div>

        {sandboxMode === "compare" ? (
          <div className="space-y-3 flex-1 flex flex-col">
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                data-compare-input="1"
                value={comparePrompt}
                onChange={(e) => setComparePrompt(e.target.value)}
                placeholder="Ex: Quanto custa o produto e como posso pagar?"
                className="h-9 rounded-xl text-xs flex-1"
                disabled={isComparingVariants}
              />
              <Button
                type="button"
                size="sm"
                data-run-compare="1"
                onClick={() => void handleRunMultiPersonalityCompare()}
                disabled={isComparingVariants}
                className="h-9 px-3.5 rounded-xl text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer shrink-0 gap-1.5"
              >
                <GitCompare className={cn("h-3.5 w-3.5", isComparingVariants && "animate-spin")} />
                <span>{isComparingVariants ? "Comparando..." : "Comparar 4 Personalidades"}</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto scrollbar-zai pr-0.5">
              {compareResults.length === 0 ? (
                <div className="md:col-span-2 p-6 rounded-xl border border-dashed border-border/70 bg-background/40 text-center space-y-1.5">
                  <GitCompare className="h-6 w-6 text-emerald-400 mx-auto" />
                  <p className="text-xs font-semibold text-foreground">Comparador Lado a Lado (4 Personalidades)</p>
                  <p className="text-[11px] text-muted-foreground">
                    Executa a mesma pergunta simultaneamente em Executivo, Analítico, Consultivo e Operacional para comprovar diferenças reais de postura, tokens e latência.
                  </p>
                </div>
              ) : (
                compareResults.map((variant: any, idx: number) => (
                  <div
                    key={`${variant.personalityPreset || idx}-${idx}`}
                    data-compare-variant={variant.personalityPreset}
                    className="p-3 rounded-xl border border-border/70 bg-background/70 space-y-2 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/40 text-[10px]">
                          {variant.label || variant.personalityPreset}
                        </Badge>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {variant.ok ? `${variant.responseTimeMs || 0}ms` : "Falha"}
                        </span>
                      </div>
                      <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap">
                        {variant.ok ? variant.response : `Erro: ${variant.error || "indisponível"}`}
                      </p>
                    </div>
                    <div className="space-y-1.5 pt-2 border-t border-border/40 text-[9px] font-mono text-muted-foreground">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="px-1.5 py-0.5 rounded bg-muted/40">
                          {variant.provider || normalizeRouterProviderId(selectedProvider)} · {variant.model || selectedModel}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-muted/40">
                          {variant.routingMode || routingMode}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-muted/40">
                          {variant.totalTokens ?? 0} tokens
                        </span>
                        {typeof variant.estimatedCostUsd === "number" && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300">
                            ${variant.estimatedCostUsd.toFixed(5)}
                          </span>
                        )}
                      </div>
                      {variant.effectiveConfig && (
                        <div className="flex flex-wrap items-center gap-1 text-[8px] text-cyan-300/90">
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/10">
                            obj: {variant.effectiveConfig.objectiveId || selectedObjective}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/10">
                            tom: {variant.effectiveConfig.toneId || "—"}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/10">
                            estilo: {variant.effectiveConfig.responseStyleId || "—"}
                          </span>
                          {variant.effectiveConfig.temperature != null && (
                            <span className="px-1.5 py-0.5 rounded bg-cyan-500/10">
                              temp: {variant.effectiveConfig.temperature}
                            </span>
                          )}
                        </div>
                      )}
                      {Array.isArray(variant.parameterWarnings) && variant.parameterWarnings.length > 0 && (
                        <div className="text-[9px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-1.5 py-0.5">
                          ⚠ {variant.parameterWarnings[0]}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Quick test pills */}
            <div className="flex flex-wrap items-center gap-1.5 pb-1 min-w-0 w-full max-w-full">
              <span className="text-[10px] text-muted-foreground shrink-0 font-medium">Perguntas rápidas:</span>
              {[
                ...QUICK_TEST_PROMPTS,
                "Qual é o catálogo?",
              ].map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSandboxInput(q)}
                  disabled={isTestingAgent}
                  className="px-2.5 py-0.5 rounded-full text-[10px] bg-muted/40 hover:bg-emerald-500/15 text-muted-foreground hover:text-emerald-300 border border-border/60 shrink-0 transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Chat message box */}
            <div ref={sandboxScrollRef} className="h-[340px] rounded-xl border border-border/60 bg-background/50 p-3 overflow-y-auto space-y-3 text-xs scrollbar-zai">
              {sandboxMessages.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 text-muted-foreground space-y-1.5">
                  <Headset className="h-7 w-7 text-muted-foreground/60" />
                  <p className="text-xs font-semibold text-foreground">Ambiente de Teste Interativo</p>
                  <p className="text-[11px] max-w-xs">
                    Envie uma pergunta para testar as respostas de <strong>{previewAgent.name}</strong> com a inteligência e configurações reais salvas.
                  </p>
                </div>
              )}
              {sandboxMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs transition-all",
                    msg.sender === "user"
                      ? "ml-auto bg-emerald-600 text-white rounded-br-xs"
                      : "mr-auto bg-card border border-border/60 text-foreground rounded-bl-xs"
                  )}
                >
                  {/* Texto principal da mensagem sem tags de código cru */}
                  <div className="whitespace-pre-wrap">{msg.cleanText || msg.text}</div>

                  {/* Mídia Anexada (Áudio Player funcional / Imagem com zoom / Vídeo / Documento) */}
                  {msg.media && <SandboxMediaPreview media={msg.media} />}

                  {msg.sender === "agent" &&
                    (msg.metrics?.needsHuman ||
                      msg.metrics?.circuitBreakerTriggered ||
                      msg.metrics?.learningEventCreated ||
                      msg.metrics?.learningQuestion) && (
                      <div
                        data-testid="sandbox-escalation-badge"
                        className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-300"
                      >
                        <WarningCircle weight="fill" className="h-3.5 w-3.5 text-red-400 shrink-0" />
                        <span>
                          Escalação Humana / Tarja acionada no Inbox + Dúvida enviada à Fila de Evolução
                        </span>
                      </div>
                    )}

                  {/* Metadados e badges de performance e delay */}
                  {msg.sender === "agent" && msg.metrics && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 mt-2 border-t border-border/40 text-[10px] text-muted-foreground font-mono">
                      {/* Monotonic Latency */}
                      <span
                        className="flex items-center gap-1 text-emerald-400 font-semibold bg-emerald-500/10 px-1.5 py-0.5 rounded-md"
                        title={msg.metrics.telemetry ? `Inferência: ${msg.metrics.telemetry.inferenceTimeMs}ms • Contexto: ${msg.metrics.telemetry.contextTimeMs}ms • Total: ${msg.metrics.telemetry.totalLatencyMs}ms (Monotônico)` : undefined}
                      >
                        ⏱️ {(() => {
                          const ms = msg.metrics.telemetry?.totalLatencyMs ?? msg.metrics.responseTimeMs ?? 0;
                          return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(2)}s`;
                        })()}
                      </span>

                      {/* Real Tokens */}
                      <span
                        className="flex items-center gap-1 text-amber-400 font-semibold bg-amber-500/10 px-1.5 py-0.5 rounded-md"
                        title={msg.metrics.telemetry ? `Entrada: ${msg.metrics.telemetry.inputTokens} • Saída: ${msg.metrics.telemetry.outputTokens} • Total: ${msg.metrics.telemetry.totalTokens}` : undefined}
                      >
                        🪙 {(() => {
                          if (msg.metrics.telemetry) {
                            const methodTag = msg.metrics.telemetry.tokensMethod === "measured" ? "real" : "est.";
                            return `${msg.metrics.telemetry.totalTokens} tokens (${methodTag})`;
                          }
                          return msg.metrics.tokens && msg.metrics.tokens > 0 ? `${msg.metrics.tokens} tokens (est.)` : "tokens não disp.";
                        })()}
                      </span>

                      {/* Cost / Infrastructure Classification */}
                      {msg.metrics.telemetry?.costLabel && (
                        <span className={cn(
                          "px-1.5 py-0.5 rounded-md text-[9px] font-medium border",
                          msg.metrics.telemetry.executionType === "vps_local"
                            ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
                            : msg.metrics.telemetry.executionType === "free_api"
                            ? "text-blue-300 bg-blue-500/10 border-blue-500/30"
                            : msg.metrics.telemetry.executionType === "fallback"
                            ? "text-purple-300 bg-purple-500/10 border-purple-500/30"
                            : "text-amber-300 bg-amber-500/10 border-amber-500/30"
                        )}>
                          {msg.metrics.telemetry.costLabel}
                        </span>
                      )}

                      {/* Execution Type / Fallback Notice */}
                      {msg.metrics.telemetry?.executionTypeLabel && (
                        <span className="text-slate-300 bg-slate-500/15 px-1.5 py-0.5 rounded-md hidden sm:inline-flex">
                          {msg.metrics.telemetry.fallbackActivated ? "🔄 " : "🛡️ "}{msg.metrics.telemetry.executionTypeLabel}
                        </span>
                      )}

                      {/* Effective Provider & Model */}
                      <span className="flex items-center gap-1 text-cyan-300 bg-cyan-500/10 px-1.5 py-0.5 rounded-md hidden sm:inline-flex">
                        ⚡ {msg.metrics.provider} ({msg.metrics.model})
                      </span>

                      {/* Execution ID */}
                      {msg.metrics.telemetry?.executionId && (
                        <span
                          title={`Execution ID: ${msg.metrics.telemetry.executionId}`}
                          className="text-muted-foreground bg-muted/40 px-1 py-0.5 rounded text-[9px] hidden lg:inline-flex"
                        >
                          id: {msg.metrics.telemetry.executionId.slice(0, 12)}...
                        </span>
                      )}

                      {msg.metrics.effectiveConfig?.personalityId && (
                        <span className="text-slate-300 bg-slate-500/15 px-1.5 py-0.5 rounded-md hidden md:inline-flex">
                          {msg.metrics.effectiveConfig.personalityId} · {msg.metrics.effectiveConfig.objectiveId || "fechamento"} · T={msg.metrics.effectiveConfig.temperature ?? "—"}
                        </span>
                      )}
                      {Array.isArray(msg.metrics.parameterWarnings) && msg.metrics.parameterWarnings.length > 0 && (
                        <span className="text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded-md">
                          ⚠ {msg.metrics.parameterWarnings[0]}
                        </span>
                      )}
                      {msg.metrics.xpEarned && msg.metrics.xpEarned.total > 0 && (
                        <span
                          title={msg.metrics.xpEarned.reason}
                          className="flex items-center gap-1 text-purple-300 font-bold bg-gradient-to-r from-purple-500/20 to-indigo-500/20 border border-purple-500/40 px-2 py-0.5 rounded-md shadow-xs animate-in fade-in"
                        >
                          ✨ +{msg.metrics.xpEarned.total} XP • {msg.metrics.xpEarned.reason}
                        </span>
                      )}
                      {msg.quickReplyTitle && (
                        <span className="text-emerald-300 font-semibold bg-emerald-500/15 px-1.5 py-0.5 rounded-md truncate max-w-[200px]">
                          🎵 Resposta Rápida: {msg.quickReplyTitle}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {isTestingAgent && (
                <div className="mr-auto bg-card border border-emerald-500/40 text-foreground rounded-2xl rounded-bl-xs px-3.5 py-2 text-xs flex items-center gap-2.5 shadow-xs">
                  <div className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "0ms" }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "150ms" }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "300ms" }} />
                  </div>
                  <span className="font-medium text-emerald-300">{previewAgent.name} está digitando...</span>
                  <Badge variant="outline" className="text-[10px] font-mono border-emerald-500/40 text-emerald-400 bg-emerald-500/10 px-1.5 py-0">
                    ⏱️ {(testingElapsedMs / 1000).toFixed(1)}s
                  </Badge>
                </div>
              )}
            </div>

            {/* Input Composer */}
            <form onSubmit={handleSendTestMessage} className="flex items-center gap-2 pt-1">
              <Input
                placeholder={`Pergunte algo para ${previewAgent.name}...`}
                value={sandboxInput}
                onChange={(e) => setSandboxInput(e.target.value)}
                className="rounded-xl text-xs h-10 flex-1"
                disabled={isTestingAgent}
              />
              <Button
                type="submit"
                size="sm"
                disabled={!sandboxInput.trim() || isTestingAgent}
                className="h-10 rounded-xl text-xs bg-emerald-600 hover:bg-emerald-500 text-white px-5 font-semibold shadow-xs cursor-pointer"
              >
                Enviar
              </Button>
            </form>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <Header title="Atendente IA" />

      <main className="flex-1 p-4 md:p-6 max-w-7xl mx-auto w-full space-y-6">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <div
                className={cn(
                  "flex h-11 w-11 items-center justify-center rounded-2xl border transition-colors",
                  activeTab === "attendants"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-400"
                )}
              >
                {activeTab === "attendants" ? (
                  <Headset weight="fill" className="h-6 w-6" />
                ) : (
                  <img
                    src="/assets/mascot/zaibot_avatar.png"
                    alt="ZAIBOT"
                    className="h-8 w-8 rounded-xl object-cover shrink-0"
                  />
                )}
              </div>
              <div>
                <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground font-display flex items-center gap-2">
                  <span>{activeTab === "attendants" ? "Atendente IA" : "Assistente ZAI"}</span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px] uppercase font-bold",
                      activeTab === "attendants"
                        ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                        : "border-amber-500/30 text-amber-400 bg-amber-500/10"
                    )}
                  >
                    {activeTab === "attendants" ? "Operação de Atendimento" : "Copiloto da Plataforma"}
                  </Badge>
                </h1>
                <p className="hidden md:block text-xs md:text-sm text-muted-foreground">
                  {activeTab === "attendants"
                    ? "Loja, WhatsApp e atendimento em um só lugar."
                    : "Consulte a operação e gerencie os atendentes com dados do sistema."}
                </p>
              </div>
            </div>
          </div>
        </div>

        {loadError && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"><span>{loadError}</span><Button size="sm" variant="outline" onClick={() => void fetchData()}>Tentar novamente</Button></div>}

        {/* ROW 0: ATENDENTES DIGITAIS + NOVO ATENDENTE NA MESMA LINHA */}
        <section aria-label="Seleção de atendente" className="p-3 sm:p-3.5 rounded-2xl border border-border/70 bg-card/60 space-y-2 md:grid-cols-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-foreground font-display flex items-center gap-2">
                <span>Atendentes Digitais</span>
                <Badge variant="outline" className={cn(
                  "text-[10px] px-1.5 py-0.5 border font-semibold",
                  agents.filter((a) => a.active !== false && a.status !== "paused").length > 0
                    ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                    : "border-amber-500/30 text-amber-400 bg-amber-500/10"
                )}>
                  {agents.filter((a) => a.active !== false && a.status !== "paused").length} Ativo(s)
                </Badge>
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(previewAgent?.key ? `/memory?agentKey=${encodeURIComponent(previewAgent.key)}` : "/memory")}
                  className="h-7 text-[11px] rounded-xl gap-1.5 border-purple-500/30 text-purple-300 hover:bg-purple-500/10 cursor-pointer"
                >
                  <Brain className="h-3.5 w-3.5 text-purple-400 shrink-0" />
                  <span>Inteligência & Memória</span>
                  <ArrowRight className="h-3 w-3 shrink-0" />
                </Button>
              )}
              {/* Hidden native select kept for headless test and accessibility compatibility */}
              <div className="sr-only">
                <Label htmlFor="attendant-selector">Atendente selecionado</Label>
                <select
                  id="attendant-selector"
                  aria-label="Selecionar atendente"
                  value={previewAgent?.key || ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    const found = agents.find((agent) => (agent.key || agent.id) === value) || null;
                    if (found) openAgentConfig(found);
                    else closeAgentConfig();
                  }}
                >
                  <option value="">{isLoading ? "Carregando atendentes…" : "Selecione um atendente"}</option>
                  {agents.length > 0 && (
                    <optgroup label="Atendentes cadastrados">
                      {agents.map((agent) => (
                        <option key={agent.key || agent.id} value={agent.key || agent.id}>
                          {agent.name || agent.key}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* Attendants row with real attendants + [+ Novo Atendente] alongside */}
          <div className="flex items-stretch gap-3 overflow-x-auto pb-2 scrollbar-zai pt-1">
            {/* Real Registered Agents or Example Archetypes */}
            {(agents.length > 0 ? agents : EXAMPLE_ATTENDANTS).map((agent) => {
              const isSelected = previewAgent?.key === agent.key;
              const liveAvatar =
                isSelected && previewAgent?.avatarConfig
                  ? previewAgent.avatarConfig
                  : agent.avatarConfig ||
                    createAgentAvatar({
                      agentId: agent.key || agent.name,
                      name: agent.name,
                      role: agent.role,
                      gender: agent.character?.gender || (agent.name?.toLowerCase().includes("carlos") ? "male" : "female"),
                    });

              const agentSession = (Array.isArray(sessions) && sessions.length > 0 && Array.isArray(agent.sessionIds) && agent.sessionIds.length > 0)
                ? sessions.find((s) => s && agent.sessionIds.includes(s.sessionId || s.id))
                : null;
              const isSessionOnline = Boolean(agentSession && (agentSession.connected || agentSession.status === "connected"));
              const isAgentActive = agent.active !== false && agent.status !== "paused";
              const isOperativeActive = isAgentActive && isSessionOnline;

              return (
                <div
                  key={agent.key || agent.id}
                  data-attendant-card={agent.key || agent.id}
                  data-attendant-name={agent.name || ""}
                  onClick={() => openAgentConfig(agent)}
                  className={cn(
                    "flex flex-col items-center p-3 rounded-2xl border transition-all text-center w-[152px] sm:w-[168px] shrink-0 cursor-pointer select-none group",
                    isSelected
                      ? "border-emerald-500 bg-emerald-500/10 shadow-[0_0_15px_rgba(16,185,129,0.15)] ring-1 ring-emerald-500/50"
                      : "border-border/60 bg-card/70 hover:border-emerald-500/60 hover:bg-card/90"
                  )}
                >
                  {/* Floating 3D Avatar Visual */}
                  <div className="relative h-24 w-24 sm:h-28 sm:w-28 flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-105 bg-transparent">
                    <div className="pointer-events-none absolute inset-x-3 bottom-1 h-4 rounded-full bg-emerald-500/20 blur-md" />
                    <FloatingCard3DAvatar
                      avatar={liveAvatar}
                      isAgentActive={isAgentActive}
                      isOperativeActive={isOperativeActive}
                      webglAvailable={Boolean(portraitWebGLAvailableRef.current)}
                    />
                  </div>

                  {/* Accurate Agent Status Badge (Ativo / Pausado) */}
                  <div className="mt-1.5 flex items-center justify-center gap-1.5">
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        isAgentActive
                          ? "bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)]"
                          : "bg-amber-400"
                      )}
                    />
                    <span
                      className={cn(
                        "text-[11px] font-bold tracking-tight",
                        isAgentActive ? "text-emerald-400" : "text-amber-400"
                      )}
                    >
                      {isAgentActive ? "Ativo" : "Pausado"}
                    </span>
                  </div>

                  {/* Secondary subtle WhatsApp session indicator */}
                  <span className="text-[10px] font-mono text-muted-foreground truncate max-w-full mt-0.5">
                    {isSessionOnline ? "WhatsApp Online" : agentSession ? "WhatsApp Offline" : "Sem WhatsApp"}
                  </span>

                  {/* Name and Area */}
                  <span className="text-xs sm:text-sm font-bold text-foreground truncate w-full mt-1">
                    {agent.name}
                  </span>
                  <span className="text-[10px] sm:text-[11px] text-muted-foreground truncate w-full mt-0.5">
                    {agent.role || "Vendas / Comercial"}
                  </span>

                  {/* Edit Button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openAgentConfig(agent);
                    }}
                    className="mt-2.5 w-full py-1 px-2 rounded-lg border border-border/70 bg-card/90 hover:bg-card text-foreground text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                  >
                    <PencilSimple className="h-3 w-3 text-muted-foreground" />
                    <span>Editar</span>
                  </button>
                </div>
              );
            })}

            {/* Novo Atendente button styled as rectangular card alongside */}
            <button
              type="button"
              onClick={() => setIsWizardOpen(true)}
              className="flex flex-col items-center justify-center p-3 rounded-2xl border border-dashed border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/15 hover:border-emerald-500 text-emerald-400 hover:text-emerald-300 transition-all w-[152px] sm:w-[168px] shrink-0 cursor-pointer select-none group text-center"
              title="Criar novo atendente digital para a loja"
            >
              <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform mb-2">
                <Plus weight="bold" className="h-6 w-6 text-emerald-400" />
              </div>
              <span className="text-xs sm:text-sm font-bold block leading-tight truncate w-full">Novo Atendente</span>
              <span className="text-[10px] text-muted-foreground block truncate w-full mt-0.5">Adicionar funcionário</span>
            </button>
          </div>

          {/* Dados de IA + Filtro Personalizado de Data */}
          <div className="pt-2 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Dados de IA</span>
                {previewAgent && (
                  <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-300 bg-emerald-500/10">
                    {previewAgent.name}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtro de período dos Dados de IA">
                <div className="flex items-center gap-0.5 rounded-xl border border-border bg-background/60 p-1">
                  {([
                    { id: "today", label: "Hoje" },
                    { id: "7d", label: "7D" },
                    { id: "30d", label: "30D" },
                    { id: "all", label: "Geral" },
                  ] as const).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-metrics-preset={preset.id}
                      onClick={() => setMetricsDatePreset(preset.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                        metricsDatePreset === preset.id
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-metrics-preset="custom"
                    onClick={() => setMetricsDatePreset((prev) => (prev === "custom" ? "today" : "custom"))}
                    className={cn(
                      "flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                      metricsDatePreset === "custom"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Calendar className="h-3 w-3" />
                    <span>Personalizado</span>
                  </button>
                </div>

                {metricsDatePreset === "custom" && (
                  <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background/60 p-1">
                    <input
                      aria-label="Data inicial"
                      type="date"
                      value={metricsStartDate}
                      onChange={(e) => setMetricsStartDate(e.target.value)}
                      className="h-7 rounded-lg border-none bg-transparent px-2 text-xs text-foreground outline-none"
                    />
                    <span className="text-xs text-muted-foreground">até</span>
                    <input
                      aria-label="Data final"
                      type="date"
                      value={metricsEndDate}
                      onChange={(e) => setMetricsEndDate(e.target.value)}
                      className="h-7 rounded-lg border-none bg-transparent px-2 text-xs text-foreground outline-none"
                    />
                  </div>
                )}
              </div>
            </div>

            {(() => {
              const resolvedMetrics = (sessionMetrics as any)?.data || sessionMetrics;
              const repliesInPeriod = resolvedMetrics
                ? Number(
                    resolvedMetrics.repliesInPeriod ??
                    resolvedMetrics.repliesCount ??
                    resolvedMetrics.aiResponsesToday ??
                    resolvedMetrics.messagesToday ??
                    0,
                  )
                : 0;
              const tokensInPeriod = resolvedMetrics
                ? Number(
                    resolvedMetrics.tokensInPeriod ??
                    resolvedMetrics.totalTokens ??
                    resolvedMetrics.tokensToday ??
                    0,
                  )
                : 0;
              const providerBadgeLabel = resolvedMetrics?.providerLabel || "ZAI VPS";
              const periodSuffix =
                metricsDatePreset === "today"
                  ? "hoje"
                  : metricsDatePreset === "7d"
                  ? "(7D)"
                  : metricsDatePreset === "30d"
                  ? "(30D)"
                  : metricsDatePreset === "all"
                  ? "(Geral)"
                  : "(Período)";

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div data-testid="ai-metric-replies" className="p-3.5 sm:p-4 rounded-2xl border border-border/70 bg-card/60 flex items-center justify-between shadow-xs">
                    <div>
                      <span className="text-xs text-muted-foreground font-medium block">
                        Respostas IA {periodSuffix}
                      </span>
                      <span className="text-2xl font-bold font-display text-foreground tracking-tight mt-0.5 block">
                        {isLoadingMetrics && !resolvedMetrics ? "…" : repliesInPeriod.toLocaleString("pt-BR")}
                      </span>
                    </div>
                    <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                      <ChatCircleText weight="fill" className="h-5 w-5" />
                    </div>
                  </div>

                  <div data-testid="ai-metric-tokens" className="p-3.5 sm:p-4 rounded-2xl border border-border/70 bg-card/60 flex items-center justify-between shadow-xs">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs text-muted-foreground font-medium">Tokens {periodSuffix}</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold font-mono">
                          {providerBadgeLabel}
                        </span>
                      </div>
                      <span className="text-2xl font-bold font-display text-emerald-400 tracking-tight mt-0.5 block">
                        {isLoadingMetrics && !resolvedMetrics ? "…" : formatTokens(tokensInPeriod)}
                      </span>
                    </div>
                    <div className="h-10 w-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                      <Sparkle weight="fill" className="h-5 w-5" />
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Compact Collapsible Daily Evolution Questions Queue (User + Admin) */}
          <div className="rounded-2xl border border-border/60 bg-card/40 overflow-hidden">
            <button
              type="button"
              aria-expanded={isEvolutionQueueOpen}
              onClick={() => setIsEvolutionQueueOpen((prev) => !prev)}
              className="w-full px-4 py-3 text-left flex items-center justify-between gap-2 hover:bg-card/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <HelpCircle className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="text-sm font-semibold text-foreground truncate">
                  Fila de Perguntas Sem Resposta
                </span>
                <span className="hidden sm:inline text-xs text-muted-foreground">
                  • Evolução do Agente
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px] font-mono",
                    pendingQuestionsCount > 0
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
                  )}
                >
                  {pendingQuestionsCount} {pendingQuestionsCount === 1 ? "pendente" : "pendentes"}
                </Badge>
                {isEvolutionQueueOpen ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
            </button>

            {isEvolutionQueueOpen && (
              <div className="p-3 pt-0 border-t border-border/40">
                <EvolutionQuestionsQueuePanel
                  agentKey={previewAgent?.key || "all"}
                  agentName={previewAgent?.name}
                  compact
                  refreshSignal={evolutionRefreshTick}
                  onPendingCountChange={setPendingQuestionsCount}
                  onEventResolved={() => {
                    setEvolutionRefreshTick((t) => t + 1);
                  }}
                />
              </div>
            )}
          </div>

          {/* Unified Link Management Panel */}
          <details className="rounded-2xl border border-border/60 bg-card/30 mt-2">
            <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl flex items-center justify-between">
              <span className="flex items-center gap-2">
                <ArrowsLeftRight className="h-4 w-4 text-emerald-400" />
                <span>Gerenciar vínculos, lojas e atendentes cadastrados</span>
              </span>
              <span className="text-xs text-muted-foreground font-mono">({agents.length} cadastrados)</span>
            </summary>
            {/* Lista Completa de Atendentes */}
            <div className="p-3 pt-0 space-y-4">
              <div className="flex items-center justify-between pt-2 border-t border-border/40">
                <div>
                  <h3 className="text-sm font-bold text-foreground font-display">Atendentes Cadastrados</h3>
                  <p className="text-xs text-muted-foreground">Gerencie vínculos com WhatsApp, lojas e personalização visual.</p>
                </div>
                <Button onClick={() => setIsWizardOpen(true)} className="gap-2 rounded-xl text-xs h-7 bg-emerald-600 hover:bg-emerald-500 text-white">
                  <Plus weight="bold" className="h-3 w-3" />
                  <span>Novo Atendente</span>
                </Button>
              </div>

              {stores.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setSelectedStoreFilter("all")}
                    className={cn(
                      "px-3.5 py-1.5 rounded-xl border text-xs font-medium transition-all select-none whitespace-nowrap shrink-0",
                      selectedStoreFilter === "all"
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400 shadow-sm"
                        : "bg-card/50 border-border/60 text-muted-foreground hover:bg-card hover:text-foreground"
                    )}
                  >
                    Todas as Lojas ({agents.length})
                  </button>
                  {stores.map((st) => {
                    const isSelected = selectedStoreFilter === st.id;
                    const count = agents.filter((a) => belongsToStore(a, st.id)).length;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSelectedStoreFilter(st.id)}
                        className={cn(
                          "flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-medium transition-all select-none shrink-0",
                          isSelected
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400 shadow-sm"
                            : "bg-card/50 border-border/60 text-muted-foreground hover:bg-card hover:text-foreground"
                        )}
                      >
                        <Storefront className="h-3.5 w-3.5" />
                        <span>{st.name}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">({count})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {isLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[1, 2].map((i) => (
                    <div key={i} className="h-44 rounded-2xl bg-card/60 border border-border/50 animate-pulse" />
                  ))}
                </div>
              ) : filteredAttendants.length === 0 ? (
                <div className="text-center py-12 rounded-2xl border border-dashed border-border/80 bg-card/40 space-y-3">
                  <Headset weight="light" className="h-10 w-10 text-muted-foreground mx-auto" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold">{selectedWhatsApp ? "Nenhum atendente responsável por este WhatsApp" : "Nenhum atendente neste filtro"}</h3>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      Crie um atendente digital vinculado ao número do WhatsApp da sua loja.
                    </p>
                  </div>
                  <Button onClick={() => setIsWizardOpen(true)} className="gap-2 rounded-xl text-xs h-8">
                    <Plus weight="bold" className="h-3.5 w-3.5" />
                    <span>Criar Atendente</span>
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {paginatedOpCards.map((agent) => {
                    const isSelected = previewAgent?.key === agent.key;
                    const allAssignedSessions = (agent.sessionIds || []).filter((id: string) => {
                      if (selectedStoreFilter && selectedStoreFilter !== "all") {
                        const storeOfSession = stores.find((s) => s.numbers?.some((number: any) => number.sessionId === id));
                        if (storeOfSession && storeOfSession.id !== selectedStoreFilter) return false;
                      }
                      return true;
                    }).map((id: string) => {
                      const saved = sessions.find((s) => s.sessionId === id || s.id === id);
                      const live = liveSessions.find((s) => s.id === id);
                      return {
                        ...saved,
                        sessionId: id,
                        sessionName: saved?.sessionName || id,
                        status: live?.status || saved?.status || "unknown",
                        phone: saved?.phone_number || saved?.phone,
                      };
                    });
                    const assignedStore = (selectedStoreFilter && selectedStoreFilter !== "all")
                      ? stores.find((s) => s.id === selectedStoreFilter) || getAssignedStore(agent)
                      : getAssignedStore(agent);
                    const assignedSession = (selectedStoreFilter && selectedStoreFilter !== "all" && allAssignedSessions.length > 0)
                      ? allAssignedSessions[0]
                      : getAssignedSession(agent);
                    const isActive = agent.active !== false;
                    const isConnected = assignedSession?.status === "connected" || assignedSession?.status === "open";
                    const presence = getPresence(agent);
                    const storePrimaryColor = assignedStore?.settings?.primaryColor || assignedStore?.branding?.primaryColor || "#10b981";

                    return (
                      <Card
                        key={agent.key}
                        data-agent-key={agent.key}
                        onClick={() => openAgentConfig(agent)}
                        className={cn(
                          "rounded-2xl border transition-all duration-200 cursor-pointer overflow-hidden",
                          isSelected
                            ? "bg-card border-emerald-500/60 shadow-[0_0_20px_rgba(16,185,129,0.12)] ring-1 ring-emerald-500/40"
                            : "bg-card/75 border-border/70 hover:border-emerald-500/30 hover:bg-card/90"
                        )}
                      >
                        <CardContent className="p-4 space-y-3.5">
                          {/* Top: Avatar, Name, Role, Store & WhatsApp Chips, Active Status */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="relative shrink-0">
                                <div className="h-12 w-12 rounded-2xl border border-emerald-500/30 bg-[#091120] flex items-center justify-center overflow-hidden">
                                  <ZaiAvatarRenderer
                                    avatar={agent.avatarConfig || createAgentAvatar({
                                      agentId: agent.key || agent.name,
                                      name: agent.name,
                                      role: agent.role,
                                      gender: agent.character?.gender || (agent.name?.toLowerCase().includes("carlos") ? "male" : "female"),
                                    })}
                                    renderStyle="chibi_25d"
                                    state={isActive ? "WORKING" : "IDLE"}
                                    size="sm"
                                    cropFocus="portrait"
                                    showAura={false}
                                    showStatusBadge={false}
                                    showBrandingLayer={false}
                                  />
                                </div>
                                <span
                                  className={cn(
                                    "absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full ring-2 ring-card",
                                    isActive ? "bg-emerald-500 shadow-glow" : "bg-amber-500"
                                  )}
                                />
                              </div>

                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="font-display text-base font-bold text-foreground truncate">
                                    {agent.name}
                                  </h3>
                                  <Badge
                                    variant="outline"
                                    className="text-[11px] px-2 py-0 border-emerald-500/30 text-emerald-400 bg-emerald-500/10 font-medium"
                                  >
                                    {agent.role || "Especialista em Vendas"}
                                  </Badge>
                                </div>

                                {/* Integrated Store & WhatsApp Chips */}
                                <div className="flex items-center gap-2 flex-wrap pt-0.5">
                                  {/* Store Chip (Clickable to change store) */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenStoreAssign(agent);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-semibold border hover:opacity-80 transition-all cursor-pointer select-none"
                                    style={{
                                      borderColor: `${storePrimaryColor}55`,
                                      backgroundColor: `${storePrimaryColor}15`,
                                      color: storePrimaryColor,
                                    }}
                                    title="Clique para transferir ou vincular este atendente a uma loja"
                                  >
                                    <Storefront weight="fill" className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate max-w-[180px] font-semibold">{assignedStore?.name || "Sem loja vinculada"}</span>
                                    <ArrowsClockwise className="h-2.5 w-2.5 opacity-60 ml-0.5" />
                                  </button>

                                  {/* WhatsApp Chips (Support multiple numbers) */}
                                  {allAssignedSessions.length > 0 ? (
                                    allAssignedSessions.map((sess: any) => {
                                      const isConn = sess.status === "connected" || sess.status === "open";
                                      return (
                                        <div
                                          key={sess.sessionId}
                                          className={cn(
                                            "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-medium border",
                                            isConn
                                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                              : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                          )}
                                          title={`WhatsApp: ${sess.sessionName || sess.sessionId}`}
                                        >
                                          <WhatsappLogo
                                            weight="fill"
                                            className={cn("h-3.5 w-3.5 shrink-0", isConn ? "text-emerald-400" : "text-amber-400")}
                                          />
                                          <span className="truncate max-w-[150px]">
                                            {sess.phone || sess.sessionName || sess.sessionId}
                                          </span>
                                          <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", isConn ? "bg-emerald-400 animate-pulse" : "bg-amber-400")} />
                                        </div>
                                      );
                                    })
                                  ) : (
                                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-medium border border-border/60 bg-muted/30 text-muted-foreground">
                                      <WhatsappLogo weight="fill" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                      <span className="italic text-[11px]">Sem WhatsApp</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] uppercase font-bold px-2 py-0.5 shrink-0",
                                isActive
                                  ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/15"
                                  : "border-amber-500/40 text-amber-400 bg-amber-500/15"
                              )}
                            >
                              {presence.label}
                            </Badge>
                          </div>

                          {/* Summarized Visual KPI Chips */}
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            <div className="flex items-center gap-2 p-2 rounded-xl bg-background/50 border border-border/50">
                              <div className="p-1 rounded-lg bg-emerald-500/10 text-emerald-400 shrink-0">
                                <ChatCircleText weight="bold" className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0">
                                <span className="text-[10px] text-muted-foreground block truncate">WhatsApps</span>
                                <span className="text-xs font-bold text-foreground font-mono">{agent.sessionIds?.length ?? 0}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 p-2 rounded-xl bg-background/50 border border-border/50">
                              <div className="p-1 rounded-lg bg-cyan-500/10 text-cyan-400 shrink-0">
                                <Clock weight="bold" className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0">
                                <span className="text-[10px] text-muted-foreground block truncate">Conexão</span>
                                <span className="text-xs font-bold text-foreground">{assignedSession ? (isConnected ? "Online" : "Offline") : "—"}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 p-2 rounded-xl bg-background/50 border border-border/50">
                              <div className="p-1 rounded-lg bg-emerald-500/10 text-emerald-400 shrink-0">
                                <TrendUp weight="bold" className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0">
                                <span className="text-[10px] text-muted-foreground block truncate">Atendente</span>
                                <span className="text-xs font-bold text-foreground">{isActive ? "Habilitado" : "Pausado"}</span>
                              </div>
                            </div>
                          </div>

                          {/* Quick Actions Bar */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAvatarEditorAgent(agent);
                                }}
                                className="h-7 text-[11px] px-2.5 rounded-lg gap-1 border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 hover:text-emerald-200 font-semibold shadow-xs"
                                title="Abrir ZAI Avatar Studio para personalizar corpo, roupas, cabelo e loja DNA"
                              >
                                <TShirt weight="bold" className="h-3.5 w-3.5 text-emerald-400" />
                                <span>Avatar Studio</span>
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenReassign(agent);
                                }}
                                className="h-7 text-[11px] px-2 rounded-lg gap-1 border-border/60 hover:border-emerald-500/40 text-foreground"
                                title="Trocar ou vincular número WhatsApp"
                              >
                                <ArrowsLeftRight className="h-3 w-3 text-emerald-400" />
                                <span>{assignedSession ? "Trocar WhatsApp" : "Vincular WhatsApp"}</span>
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenStoreAssign(agent);
                                }}
                                className="h-7 text-[11px] px-2 rounded-lg gap-1 border-border/60 hover:border-emerald-500/40 text-foreground"
                                title="Transferir ou vincular a uma loja"
                              >
                                <Storefront weight="bold" className="h-3 w-3 text-emerald-400" />
                                <span>Trocar Loja</span>
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCustomizerAgent(agent);
                                }}
                                className="h-7 text-[11px] px-2 rounded-lg gap-1 border-border/60 text-muted-foreground hover:text-foreground"
                                title="Configurar personalidade e IA"
                              >
                                <Sliders className="h-3 w-3" />
                                <span>Configurar IA</span>
                              </Button>
                            </div>

                            <div className="flex items-center gap-1">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleActive(agent);
                                }}
                                className={cn(
                                  "h-7 text-[11px] px-2.5 rounded-lg gap-1 font-bold transition-all shadow-xs",
                                  isActive
                                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-amber-500/20 hover:border-amber-500/40 hover:text-amber-300"
                                    : "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-emerald-500/20 hover:border-emerald-500/40 hover:text-emerald-300"
                                )}
                                title={isActive ? "Clique para pausar o atendente" : "Clique para ativar o atendente"}
                                disabled={pendingAgent !== null}
                              >
                                {isActive ? <Pause className="h-3 w-3 text-emerald-400" /> : <Play className="h-3 w-3 text-amber-400" />}
                                <span>{isActive ? "Pausar" : "Ativar"}</span>
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDuplicate(agent);
                                }}
                                className="h-7 w-7 p-0 rounded-lg border-border/60 text-muted-foreground hover:text-foreground"
                                title="Duplicar atendente"
                              >
                                <Copy className="h-3 w-3" />
                              </Button>

                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDelete(agent);
                                }}
                                className="h-7 w-7 p-0 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                title="Excluir atendente"
                              >
                                <Trash className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}

              {totalOpCardPages > 1 && (
                <div className="flex justify-center pt-2">
                  <Pagination
                    currentPage={opCardPage}
                    totalPages={totalOpCardPages}
                    pageSize={OP_CARDS_PER_PAGE}
                    onPageChange={setOpCardPage}
                  />
                </div>
              )}

              {!selectedWhatsApp && assignmentConflicts.length > 0 && (
                <section role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
                  <p className="text-sm font-semibold text-amber-200">{assignmentConflicts.length} WhatsApp(s) têm mais de um atendente vinculado.</p>
                  <p className="text-xs text-muted-foreground">O atendimento pode ficar pausado até cada número ter um único responsável. Escolha um WhatsApp para revisar os vínculos; nada será alterado até você selecionar o responsável.</p>
                  <label className="sr-only" htmlFor="resolve-assignment-conflict">Escolher WhatsApp com conflito</label>
                  <select id="resolve-assignment-conflict" className="w-full rounded-xl border border-amber-500/30 bg-background p-2.5 text-sm" value="" onChange={event => selectWhatsApp(event.target.value)}>
                    <option value="" disabled>Revisar conflito de um WhatsApp…</option>
                    {assignmentConflicts.map(({ sessionId, session, responsible }) => (
                      <option key={sessionId} value={sessionId}>{session.sessionName || session.name || sessionId} · {responsible.map(agent => agent.name).join(", ")}</option>
                    ))}
                  </select>
                </section>
              )}
            </div>
          </details>
        </section>

        {/* UNIFIED STREAMLINED CONTROL BAR: ONLY VISIBLE WHEN EDITING AN AGENT OR COPILOT TAB */}
        {(activeTab === "copilot" || (isConfigPanelOpen && previewAgent)) && (
          <div className="p-2 sm:p-2.5 rounded-2xl border border-border/70 bg-card/80 backdrop-blur shadow-sm flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2 xl:gap-2.5">
            {/* Row 1 on Mobile: Navigation Submenus */}
            <div className="flex flex-wrap items-center gap-1.5 w-full xl:w-auto">
              <div className="p-0.5 rounded-xl bg-background/60 border border-border/60">
                <button
                  type="button"
                  onClick={() => handleTabChange("attendants")}
                  className={cn(
                    "flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all select-none cursor-pointer",
                    activeTab === "attendants"
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-card/40"
                  )}
                >
                  <Headset weight="fill" className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Atendente & Config</span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "ml-0.5 text-[9px] px-1 py-0 border-emerald-500/30",
                      activeTab === "attendants" ? "bg-emerald-500/30 text-emerald-200" : "text-muted-foreground"
                    )}
                  >
                    {agents.length}
                  </Badge>
                </button>
              </div>

              {isAdmin && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(previewAgent?.key ? `/memory?agentKey=${encodeURIComponent(previewAgent.key)}` : "/memory")}
                  className="h-8 text-xs rounded-xl gap-1.5 border-purple-500/30 text-purple-300 hover:bg-purple-500/10 cursor-pointer"
                >
                  <Brain className="h-3.5 w-3.5 text-purple-400 shrink-0" />
                  <span>Inteligência & Memória</span>
                  <ArrowRight className="h-3 w-3 shrink-0" />
                </Button>
              )}
            </div>

            {/* Row 2 on Mobile: View Mode Switcher + Action Buttons */}
            {activeTab === "attendants" && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 w-full xl:w-auto xl:ml-auto">
                {/* Mode Switcher */}
                <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-background/60 border border-border/60 shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewMode("steps")}
                    className={cn(
                      "flex items-center gap-1 px-2 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-all cursor-pointer",
                      viewMode === "steps"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                    )}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    <span className="hidden sm:inline">Modo Guiado</span>
                    <span className="sm:hidden">Guiado</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewMode("complete")}
                    className={cn(
                      "flex items-center gap-1 px-2 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-all cursor-pointer",
                      viewMode === "complete"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                    )}
                  >
                    <Layers className="h-3 w-3" />
                    <span className="hidden sm:inline">Modo Completo</span>
                    <span className="sm:hidden">Completo</span>
                  </button>
                </div>

                {viewMode === "complete" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={toggleAllCards}
                    className="h-7 text-xs rounded-lg gap-1 border-border/70 text-muted-foreground hover:text-foreground cursor-pointer px-2 shrink-0"
                  >
                    <ChevronsUpDown className="h-3 w-3" />
                    <span className="hidden md:inline">{Object.values(collapsedCards).every(Boolean) ? "Expandir Todas" : "Recolher Todas"}</span>
                  </Button>
                )}

                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={handleSaveAll}
                  disabled={isSavingAgent}
                  className="flex-1 sm:flex-initial h-7 text-xs rounded-lg px-2.5 sm:px-3 gap-1.5 font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs cursor-pointer justify-center"
                >
                  <FloppyDisk className="h-3.5 w-3.5 shrink-0" />
                  <span>{isSavingAgent ? "Salvando..." : "Salvar Alterações"}</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={closeAgentConfig}
                  className="h-7 text-xs rounded-lg px-2.5 gap-1 border-border/70 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  <X className="h-3.5 w-3.5 shrink-0" />
                  <span>Fechar edição</span>
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Tab Content: Views */}
        {activeTab === "copilot" ? (
          <div className="rounded-2xl border border-border/70 bg-card/85 backdrop-blur shadow-sm p-4 md:p-6">
            <ZaiPlatformAssistantView
              onOpenNewAgentWizard={() => setIsWizardOpen(true)}
              onRefreshAgents={fetchData}
            />
          </div>
        ) : (
          <>
            {/* UNIFIED ATENDENTE & CONFIGURAÇÃO WORKSPACE */}
            {isConfigPanelOpen && previewAgent ? (
              <div className="space-y-4">
                {/* RENDER CONTENT BASED ON VIEW MODE */}
                {viewMode === "steps" ? (
                  /* 6-STEP GUIDED WORKFLOW */
                  <div className="rounded-2xl border border-border/70 bg-card/85 backdrop-blur shadow-sm p-4 md:p-6 space-y-6">
                    {/* Horizontal 5 Steps Bar */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 border-b border-border/50 pb-4">
                      {STEPS.map((s) => {
                        const Icon = s.icon;
                        const isActive = activeStep === s.step;
                        const isDone = activeStep > s.step;
                        return (
                          <button
                            key={s.step}
                            type="button"
                            data-attendant-step={s.step}
                            onClick={() => setActiveStep(s.step)}
                            className={cn(
                              "p-2.5 rounded-xl border text-left transition-all flex items-center gap-2 select-none cursor-pointer",
                              isActive
                                ? "bg-emerald-500/15 border-emerald-500/60 shadow-[0_0_15px_rgba(16,185,129,0.12)] ring-1 ring-emerald-500/40 text-emerald-300"
                                : isDone
                                ? "bg-muted/20 border-emerald-500/30 text-emerald-400"
                                : "bg-muted/10 border-border/60 text-muted-foreground hover:bg-muted/20 hover:text-foreground"
                            )}
                          >
                            <div
                              className={cn(
                                "h-6 w-6 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0",
                                isActive
                                  ? "bg-emerald-500 text-white"
                                  : isDone
                                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {isDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : s.step}
                            </div>
                            <div className="min-w-0">
                              <span className="text-[11px] font-bold block truncate leading-tight">{s.title}</span>
                              <span className="text-[9px] text-muted-foreground hidden xl:block truncate">{s.desc}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Step Content */}
                    <div className="animate-in fade-in duration-200">
                      {activeStep === 1 && renderAvatarStudioSection()}
                      {activeStep === 2 && renderObjectiveToneSection()}
                      {activeStep === 3 && renderProvidersSection()}
                      {activeStep === 4 && renderPromptSection()}
                      {activeStep === 5 && renderSandboxSection()}
                    </div>

                    {/* Stepper Navigation Footer */}
                    <div className="flex items-center justify-between pt-4 border-t border-border/50">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={activeStep <= 1}
                        onClick={() => setActiveStep((prev) => Math.max(1, prev - 1))}
                        className="h-9 px-4 rounded-xl gap-2 text-xs cursor-pointer"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Passo Anterior</span>
                      </Button>

                      <span className="text-xs font-mono text-muted-foreground">
                        Passo {activeStep} de {STEPS.length}
                      </span>

                      {activeStep < STEPS.length ? (
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          onClick={() => setActiveStep((prev) => Math.min(STEPS.length, prev + 1))}
                          className="h-9 px-4 rounded-xl gap-2 text-xs bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          <span>Próximo Passo</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          onClick={handleSaveAll}
                          disabled={isSavingAgent}
                          className="h-9 px-4 rounded-xl gap-2 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                        >
                          <FloppyDisk className="h-3.5 w-3.5" />
                          <span>Salvar e Concluir</span>
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  /* COMPLETE MODE: 6 ACCORDION / COLLAPSIBLE CARDS */
                  <div className="space-y-4">
                    {/* Card 1: Identidade & Avatar */}
                    <Card className="rounded-2xl border-border/70 bg-card/85 backdrop-blur shadow-sm overflow-hidden">
                      <CardHeader
                        onClick={() => toggleCard("avatarStudio")}
                        onKeyDown={(event) => handleCardHeaderKeyDown(event, "avatarStudio")}
                        role="button"
                        tabIndex={0}
                        aria-expanded={!collapsedCards.avatarStudio}
                        aria-controls="avatar-studio-content"
                        className="p-3.5 sm:p-4 border-b border-border/40 bg-muted/10 flex flex-row items-center justify-between gap-2 cursor-pointer hover:bg-muted/20 transition-colors select-none"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                            <TShirt className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2 truncate">
                              <span>1. Identidade & Avatar Studio<span className="sr-only">Avatar Studio 2.5D</span></span>
                            </CardTitle>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-[10px] text-muted-foreground font-mono hidden sm:inline-flex">
                            {activeOutfitItem.title}
                          </Badge>
                          <span aria-hidden="true" className="h-7 w-7 flex items-center justify-center text-muted-foreground">
                            {collapsedCards.avatarStudio ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                          </span>
                        </div>
                      </CardHeader>
                      {!collapsedCards.avatarStudio && (
                        <CardContent id="avatar-studio-content" className="p-4 sm:p-5">
                          {renderAvatarStudioSection()}
                        </CardContent>
                      )}
                    </Card>

                    {/* Card 2: Objetivo & Comportamento */}
                    <Card className="rounded-2xl border-border/70 bg-card/85 backdrop-blur shadow-sm overflow-hidden">
                      <CardHeader
                        onClick={() => toggleCard("objectiveTone")}
                        onKeyDown={(event) => handleCardHeaderKeyDown(event, "objectiveTone")}
                        role="button"
                        tabIndex={0}
                        aria-expanded={!collapsedCards.objectiveTone}
                        aria-controls="objective-tone-content"
                        className="p-3.5 sm:p-4 border-b border-border/40 bg-muted/10 flex flex-row items-center justify-between gap-2 cursor-pointer hover:bg-muted/20 transition-colors select-none"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                            <Target className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2 truncate">
                              <span>2. Objetivo & Comportamento</span>
                              <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10 uppercase">
                                Personalidade & Versões
                              </Badge>
                            </CardTitle>
                            <CardDescription className="text-[11px] text-muted-foreground truncate">
                              Personalidade, objetivo central, estilo, maxTokens e histórico com rollback.
                            </CardDescription>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-[10px] text-emerald-300 border-emerald-500/40 bg-emerald-500/10 hidden sm:inline-flex">
                            {currentObjectiveDef.title} • {currentToneDef.label}
                          </Badge>
                          <span aria-hidden="true" className="h-7 w-7 flex items-center justify-center text-muted-foreground">
                            {collapsedCards.objectiveTone ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                          </span>
                        </div>
                      </CardHeader>
                      {!collapsedCards.objectiveTone && (
                        <CardContent id="objective-tone-content" className="p-4 sm:p-5">
                          {renderObjectiveToneSection()}
                        </CardContent>
                      )}
                    </Card>

                    {/* Card 3: Provedores & Modelos */}
                    <Card className="rounded-2xl border-border/70 bg-card/85 backdrop-blur shadow-sm overflow-hidden">
                      <CardHeader
                        onClick={() => toggleCard("providers")}
                        onKeyDown={(event) => handleCardHeaderKeyDown(event, "providers")}
                        role="button"
                        tabIndex={0}
                        aria-expanded={!collapsedCards.providers}
                        aria-controls="providers-content"
                        className="p-3.5 sm:p-4 border-b border-border/40 bg-muted/10 flex flex-row items-center justify-between gap-2 cursor-pointer hover:bg-muted/20 transition-colors select-none"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                            <Cpu className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2 truncate">
                              <span>3. Provedores de IA & Roteamento</span>
                              <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10 uppercase">
                                {routingMode}
                              </Badge>
                            </CardTitle>
                            <CardDescription className="text-[11px] text-muted-foreground truncate">
                              Provedor ZAI (zero chave), Model Router e cofre AES-256 por empresa ou atendente.
                            </CardDescription>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-[10px] text-muted-foreground font-mono hidden sm:inline-flex items-center gap-1.5 py-0.5 px-2">
                            <ProviderLogo providerId={selectedProvider} className="h-3.5 w-3.5 shrink-0" />
                            <span>{currentProviderDef.name} • {selectedModel}</span>
                          </Badge>
                          <span aria-hidden="true" className="h-7 w-7 flex items-center justify-center text-muted-foreground">
                            {collapsedCards.providers ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                          </span>
                        </div>
                      </CardHeader>
                      {!collapsedCards.providers && (
                        <CardContent id="providers-content" className="p-4 sm:p-5">
                          {renderProvidersSection()}
                        </CardContent>
                      )}
                    </Card>

                    {/* Card 4: Conhecimento */}
                    <Card className="rounded-2xl border-border/70 bg-card/85 backdrop-blur shadow-sm overflow-hidden">
                      <CardHeader
                        onClick={() => toggleCard("knowledge")}
                        onKeyDown={(event) => handleCardHeaderKeyDown(event, "knowledge")}
                        role="button"
                        tabIndex={0}
                        aria-expanded={!collapsedCards.knowledge}
                        aria-controls="knowledge-content"
                        className="p-3.5 sm:p-4 border-b border-border/40 bg-muted/10 flex flex-row items-center justify-between gap-2 cursor-pointer hover:bg-muted/20 transition-colors select-none"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                            <Brain className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2 truncate">
                              <span>4. Conhecimento & Instruções</span>
                              <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10 uppercase">
                                Diretrizes
                              </Badge>
                            </CardTitle>
                            <CardDescription className="text-[11px] text-muted-foreground truncate">
                              Prompt base, templates oficiais e absorção contínua de regras comerciais.
                            </CardDescription>
                          </div>
                        </div>
                        <span aria-hidden="true" className="h-7 w-7 flex items-center justify-center text-muted-foreground shrink-0">
                          {collapsedCards.knowledge ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                        </span>
                      </CardHeader>
                      {!collapsedCards.knowledge && (
                        <CardContent id="knowledge-content" className="p-4 sm:p-5">
                          {renderPromptSection()}
                        </CardContent>
                      )}
                    </Card>

                    {/* Card 5: Testes (Chat ao Vivo & Comparador Multi-Personalidade) */}
                    <Card className="rounded-2xl border-border/70 bg-card/85 backdrop-blur shadow-sm overflow-hidden">
                      <CardHeader
                        onClick={() => toggleCard("trainingSandbox")}
                        onKeyDown={(event) => handleCardHeaderKeyDown(event, "trainingSandbox")}
                        role="button"
                        tabIndex={0}
                        aria-expanded={!collapsedCards.trainingSandbox}
                        aria-controls="training-sandbox-content"
                        className="p-3.5 sm:p-4 border-b border-border/40 bg-muted/10 flex flex-row items-center justify-between gap-2 cursor-pointer hover:bg-muted/20 transition-colors select-none"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                            <ChatCircleText weight="bold" className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2 truncate">
                              <span>5. Testes ao Vivo & Comparador 4x</span>
                              <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10 uppercase">
                                Simulação Real
                              </Badge>
                            </CardTitle>
                            <CardDescription className="text-[11px] text-muted-foreground truncate">
                              Valide o atendimento ao vivo ou compare as 4 personalidades lado a lado.
                            </CardDescription>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-[10px] text-emerald-400 border-emerald-500/30 bg-emerald-500/10 font-bold uppercase hidden sm:inline-flex">
                            AO VIVO
                          </Badge>
                          <span aria-hidden="true" className="h-7 w-7 flex items-center justify-center text-muted-foreground">
                            {collapsedCards.trainingSandbox ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                          </span>
                        </div>
                      </CardHeader>
                      {!collapsedCards.trainingSandbox && (
                        <CardContent id="training-sandbox-content" className="p-4 sm:p-5">
                          {renderSandboxSection()}
                        </CardContent>
                      )}
                    </Card>
                  </div>
                )}
              </div>
            ) : null}

            {/* Store & WhatsApp Connection Selector: visible directly when URL targets a session/business, or inside collapsible when editing */}
            {(selectedWhatsApp || searchParams.get("section") === "business") ? (
              <>
                <section className="rounded-2xl border border-border/70 bg-card p-4 space-y-3.5 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-sm font-bold flex items-center gap-2 text-foreground font-display" htmlFor="attendant-whatsapp">
                      <div className="p-1 rounded-lg bg-emerald-500/15 text-emerald-400">
                        <WhatsappLogo weight="fill" className="h-4 w-4" />
                      </div>
                      <span>WhatsApp do atendimento</span>
                    </label>
                    {(() => {
                      const activeConn = attendanceConnection;
                      if (!activeConn) return null;
                      const isConn = activeConn.status === "connected" || activeConn.status === "open";
                      return (
                        <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-400 font-medium font-mono">
                          <span className={cn("h-1.5 w-1.5 rounded-full", isConn ? "bg-emerald-400 animate-pulse" : "bg-amber-400")} />
                          <span>{isConn ? "Online" : "Aguardando"}</span>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Active Connection Highlight Card */}
                  {(() => {
                    const activeConn = attendanceConnection;
                    if (!activeConn) return null;
                    const isConn = activeConn.status === "connected" || activeConn.status === "open";
                    return (
                      <div className="flex items-center justify-between p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center shrink-0 text-emerald-400 shadow-xs">
                            <WhatsappLogo weight="fill" className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-foreground truncate">
                                {activeConn.sessionName || activeConn.sessionId || activeConn.id || "main"}
                              </span>
                              <span className={cn("h-2 w-2 rounded-full", isConn ? "bg-emerald-400 animate-pulse ring-2 ring-emerald-500/30" : "bg-amber-400")} />
                            </div>
                            <p className="text-[11px] text-emerald-400 font-mono font-medium truncate mt-0.5">
                              {activeConn.phone || "—"}
                            </p>
                          </div>
                        </div>
                        <Badge variant="outline" className="text-[9px] border-emerald-500/40 text-emerald-300 bg-emerald-500/15 shrink-0 font-mono">
                          {isConn ? "WhatsApp Ativo" : "Desconectado"}
                        </Badge>
                      </div>
                    );
                  })()}

                  <select
                    id="attendant-whatsapp"
                    className="w-full rounded-xl border border-border/80 bg-background/80 p-3 text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none transition-all cursor-pointer"
                    value={selectedWhatsApp}
                    onChange={event => selectWhatsApp(event.target.value)}
                  >
                    <option value="">Todos os atendentes</option>
                    {sessions.map(session => (
                      <option key={session.sessionId || session.id} value={session.sessionId || session.id}>
                        {session.sessionName || session.sessionId || session.id}{session.phone ? ` · ${session.phone}` : ""}
                      </option>
                    ))}
                  </select>

                  {selectedWhatsApp && (
                    <>
                      <label className="block text-sm font-semibold" htmlFor="whatsapp-attendant">Trocar atendente responsável</label>
                      <select
                        id="whatsapp-attendant"
                        className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                        disabled={switchingAttendant}
                        value={filteredAttendants.length === 1 ? filteredAttendants[0].key : ""}
                        onChange={event => void switchAttendant(event.target.value)}
                      >
                        <option value="" disabled>Selecione um atendente</option>
                        {agents.map(agent => (
                          <option key={agent.key} value={agent.key}>
                            {agent.name}{agent.active === false ? " · Pausado" : " · Habilitado"}
                          </option>
                        ))}
                      </select>
                      <p className="text-xs text-muted-foreground">A troca preserva loja, histórico e memória deste número. As instruções de um atendente usado em vários números são compartilhadas.</p>
                      {filteredAttendants.length > 1 && (
                        <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                          Este WhatsApp tem vínculos antigos com mais de um atendente. Escolha acima o único responsável para regularizar o atendimento.
                        </p>
                      )}
                    </>
                  )}
                </section>
                {selectedWhatsApp && <details open={commercialOpen} onToggle={event => setCommercialOpen(event.currentTarget.open)} className="rounded-2xl border border-border bg-card p-4">
                  <summary className="cursor-pointer text-sm font-semibold">Loja e dados comerciais deste WhatsApp</summary>
                  <React.Suspense fallback={<p className="py-4 text-sm text-muted-foreground">Carregando dados comerciais…</p>}>
                    <CommercialPanel key={selectedWhatsApp} requestedMode="store" initialSessionId={selectedWhatsApp} onCommercialSaved={fetchData} lockSession />
                  </React.Suspense>
                </details>}
                {selectedWhatsApp && selectedStoreForWhatsApp && <StorePixPanel key={`pix-${selectedStoreForWhatsApp.id}`} storeId={selectedStoreForWhatsApp.id} storeName={selectedStoreForWhatsApp.name} />}
                {selectedWhatsApp && selectedStoreForWhatsApp && <StorePromptTemplatePanel key={selectedStoreForWhatsApp.id} storeId={selectedStoreForWhatsApp.id} />}
                {!selectedWhatsApp && searchParams.get("section") === "business" && <p className="text-sm text-muted-foreground">Selecione o WhatsApp acima para configurar a loja e os dados comerciais.</p>}
              </>
            ) : isConfigPanelOpen && previewAgent ? (
              <details className="rounded-2xl border border-border/70 bg-card/60 p-4">
                <summary className="cursor-pointer text-sm font-semibold flex items-center gap-2 text-foreground">
                  <WhatsappLogo weight="fill" className="h-4 w-4 text-emerald-400" />
                  <span>WhatsApp do atendimento & Vínculo de Loja</span>
                </summary>
                <div className="pt-4 space-y-3.5">
                  <select
                    id="attendant-whatsapp"
                    className="w-full rounded-xl border border-border/80 bg-background/80 p-3 text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none transition-all cursor-pointer"
                    value={selectedWhatsApp}
                    onChange={event => selectWhatsApp(event.target.value)}
                  >
                    <option value="">Todos os atendentes</option>
                    {sessions.map(session => (
                      <option key={session.sessionId || session.id} value={session.sessionId || session.id}>
                        {session.sessionName || session.sessionId || session.id}{session.phone ? ` · ${session.phone}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </details>
            ) : null}
          </>
        )}
      </main>

      {/* ================= MODAL: VINCULAR NÚMERO WHATSAPP ================= */}
      <Dialog open={reassignModalOpen} onOpenChange={setReassignModalOpen}>
        <DialogContent className="max-w-md border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <AgentAvatarPortrait
                avatarConfig={reassignAgent?.avatarConfig}
                name={reassignAgent?.name || "Atendente"}
                state={reassignAgent?.active === false ? "IDLE" : "WORKING"}
                className="h-11 w-11 rounded-xl border border-emerald-500/40 bg-black/40"
              />
              <div className="min-w-0">
                <DialogTitle className="font-display text-base truncate">
                  Vincular & Status — {reassignAgent?.name}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Ative, desative e vincule o atendente à Loja e ao WhatsApp.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {/* Status do Atendente: Ativar ou Pausar */}
            <div className="space-y-1.5 p-3 rounded-xl border border-border/70 bg-background/50">
              <Label className="text-xs font-semibold text-foreground flex items-center justify-between">
                <span>Status de Atendimento</span>
                <span className={cn("text-[10px] font-bold uppercase", reassignActive ? "text-emerald-400" : "text-amber-400")}>
                  {reassignActive ? "Habilitado (Ativo)" : "Desabilitado (Pausado)"}
                </span>
              </Label>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReassignActive(true)}
                  className={cn(
                    "flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer",
                    reassignActive
                      ? "bg-emerald-500/20 border-emerald-500/60 text-emerald-300 ring-1 ring-emerald-500/40 shadow-xs"
                      : "bg-background/40 border-border/60 text-muted-foreground hover:bg-card hover:text-foreground"
                  )}
                >
                  <Play className="h-3.5 w-3.5 text-emerald-400" />
                  <span>ATIVADO</span>
                </button>

                <button
                  type="button"
                  onClick={() => setReassignActive(false)}
                  className={cn(
                    "flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer",
                    !reassignActive
                      ? "bg-amber-500/20 border-amber-500/60 text-amber-300 ring-1 ring-amber-500/40 shadow-xs"
                      : "bg-background/40 border-border/60 text-muted-foreground hover:bg-card hover:text-foreground"
                  )}
                >
                  <Pause className="h-3.5 w-3.5 text-amber-400" />
                  <span>PAUSADO</span>
                </button>
              </div>
              <p className="text-[10px] text-muted-foreground pt-0.5">
                {reassignActive
                  ? "✓ O atendente responderá automaticamente aos clientes deste WhatsApp."
                  : "⚠ Atendente pausado. Mensagens recebidas não serão respondidas pela IA."}
              </p>
            </div>

            {/* Vínculo de Loja */}
            {stores.length > 0 && (
              <div className="space-y-1.5 p-3 rounded-xl border border-border/70 bg-background/50">
                <Label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Storefront className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Loja de Atendimento</span>
                  </span>
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {stores.find((s) => s.id === reassignStoreId)?.name || "Sem loja"}
                  </span>
                </Label>
                <select
                  value={reassignStoreId}
                  onChange={(e) => setReassignStoreId(e.target.value)}
                  className="w-full h-8 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                >
                  <option value="">Sem Loja Específica (Standby / Isolado)</option>
                  {stores.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.segment || "Geral"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-2">
              <Label className="text-xs font-semibold">Selecione o Número / Conexão</Label>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setSelectedSessionForReassign("")}
                  className={cn(
                    "w-full text-left p-3 rounded-xl border text-xs transition-all",
                    selectedSessionForReassign === ""
                      ? "bg-card border-emerald-500/50 text-foreground ring-1 ring-emerald-500/30"
                      : "bg-background/40 border-border/50 text-muted-foreground hover:bg-card"
                  )}
                >
                  <p className="font-semibold text-foreground">Nenhum número (Deixar em espera)</p>
                  <p className="text-[11px] text-muted-foreground">Remove os vínculos com WhatsApp. Vincule um número antes de ativar o atendimento.</p>
                </button>

                {sessions.map((sess) => {
                  const id = sess.sessionId || sess.id;
                  const isSelected = selectedSessionForReassign === id;
                  const isConnected = sess.status === "connected" || sess.connected;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelectedSessionForReassign(id)}
                      className={cn(
                        "w-full text-left p-3 rounded-xl border text-xs transition-all flex items-center justify-between gap-3",
                        isSelected
                          ? "bg-card border-emerald-500/50 text-foreground ring-1 ring-emerald-500/30"
                          : "bg-background/40 border-border/50 text-muted-foreground hover:bg-card"
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <WhatsappLogo weight="fill" className="h-3.5 w-3.5 text-emerald-400" />
                          <p className="font-semibold text-foreground truncate">{sess.sessionName || sess.name || id}</p>
                        </div>
                        <p className="text-[11px] text-muted-foreground font-mono">{sess.phone || id}</p>
                      </div>

                      <Badge variant="outline" className={cn("text-[9px] uppercase font-bold", isConnected ? "text-emerald-400 border-emerald-500/30" : "text-muted-foreground")}>
                        {isConnected ? "Conectado" : "Offline"}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setReassignModalOpen(false)} className="rounded-xl">
              Cancelar
            </Button>
            <Button
              onClick={handleSaveReassign}
              disabled={isReassigning}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              {isReassigning ? "Salvando..." : "Salvar Vínculo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ================= MODAL: VINCULAR OU TROCAR DE LOJA ================= */}
      <Dialog open={storeAssignModalOpen} onOpenChange={setStoreAssignModalOpen}>
        <DialogContent className="max-w-md border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="h-11 w-11 rounded-xl bg-emerald-950/40 border border-emerald-500/40 flex items-center justify-center shrink-0">
                <Storefront weight="fill" className="h-6 w-6 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-display text-base truncate">
                  Trocar / Vincular Loja — {storeAssignAgent?.name}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Transfira o atendente entre lojas ou deixe-o em standby.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label className="text-xs font-semibold">Selecione a Loja de Operação</Label>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setSelectedStoreForAssign("")}
                  className={cn(
                    "w-full text-left p-3 rounded-xl border text-xs transition-all",
                    selectedStoreForAssign === ""
                      ? "bg-card border-emerald-500/50 text-foreground ring-1 ring-emerald-500/30"
                      : "bg-background/40 border-border/50 text-muted-foreground hover:bg-card"
                  )}
                >
                  <p className="font-semibold text-foreground">Sem Loja (Desvinculado / Standby)</p>
                  <p className="text-[11px] text-muted-foreground">O atendente fica pausado e não opera em nenhuma loja específica.</p>
                </button>

                {stores.map((st) => {
                  const isSelected = selectedStoreForAssign === st.id;
                  const storeColor = st.settings?.primaryColor || st.branding?.primaryColor || "#10b981";
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSelectedStoreForAssign(st.id)}
                      className={cn(
                        "w-full text-left p-3 rounded-xl border text-xs transition-all flex items-center justify-between gap-3",
                        isSelected
                          ? "bg-card border-emerald-500/50 text-foreground ring-1 ring-emerald-500/30"
                          : "bg-background/40 border-border/50 text-muted-foreground hover:bg-card"
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Storefront weight="fill" className="h-3.5 w-3.5" style={{ color: storeColor }} />
                          <p className="font-semibold text-foreground truncate">{st.name}</p>
                        </div>
                        <p className="text-[11px] text-muted-foreground">{st.segment || "Comércio Geral"}</p>
                      </div>

                      <Badge
                        variant="outline"
                        className="text-[9px] uppercase font-bold shrink-0"
                        style={{ borderColor: `${storeColor}60`, color: storeColor }}
                      >
                        {isSelected ? "Selecionada" : "Disponível"}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Ativação na nova loja */}
            <div className="p-3 rounded-xl border border-border/60 bg-background/50 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-foreground block">Ativar atendente nesta loja</span>
                <span className="text-[11px] text-muted-foreground block">
                  Desativa da loja anterior e ativa na nova loja automaticamente.
                </span>
              </div>
              <input
                type="checkbox"
                id="activate-new-store"
                checked={activateInNewStore}
                onChange={(e) => setActivateInNewStore(e.target.checked)}
                className="h-4 w-4 rounded border-border text-emerald-500 focus:ring-emerald-400 cursor-pointer"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setStoreAssignModalOpen(false)} className="rounded-xl">
              Cancelar
            </Button>
            <Button
              onClick={handleSaveStoreChange}
              disabled={isStoreAssigning}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              {isStoreAssigning ? "Salvando..." : "Salvar Vínculo de Loja"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ================= MODAL: CONFIRMAÇÃO DE EXCLUSÃO DE ATENDENTE ================= */}
      <Dialog open={deleteConfirmModalOpen} onOpenChange={setDeleteConfirmModalOpen}>
        <DialogContent className="max-w-md border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="h-11 w-11 rounded-xl bg-destructive/20 border border-destructive/40 flex items-center justify-center shrink-0">
                <Trash2 className="h-5 w-5 text-destructive" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-display text-base text-destructive truncate">
                  Excluir Atendente Digital
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Esta ação é irreversível e removerá as configurações do atendente.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="py-3 space-y-2">
            <p className="text-xs text-foreground/90 leading-relaxed">
              Tem certeza que deseja remover o atendente <strong>{deleteConfirmAgent?.name}</strong>?
            </p>
            <p className="text-[11px] text-muted-foreground">
              Os vínculos com WhatsApp e personalizações associadas serão desfeitas.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setDeleteConfirmModalOpen(false)} className="rounded-xl">
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="rounded-xl bg-destructive hover:bg-destructive/90 text-white"
            >
              {isDeleting ? "Excluindo..." : "Sim, Excluir Atendente"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ================= MODAL: RECARGA DE SALDO PROVEDOR ZAI ================= */}
      <Dialog open={rechargeModalOpen} onOpenChange={setRechargeModalOpen}>
        <DialogContent className="max-w-md bg-card border-border/80 text-foreground p-5 rounded-2xl">
          <DialogHeader className="space-y-1.5">
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Zap className="h-5 w-5 text-emerald-400" />
              <span>Adicionar Saldo — Provedor ZAI</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Sua conta comum possui 50 mensagens gratuitas por dia. Adicione créditos para continuar respondendo após a cota diária.
            </DialogDescription>
          </DialogHeader>

          <div className="py-3 space-y-3">
            <div className="p-3 rounded-xl border border-border/60 bg-background/50 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Status de Uso Hoje:</span>
              <span className="font-bold text-foreground">
                {zaiUsage?.countToday || 0}/{zaiUsage?.limitToday || 50} gratuitas utilizadas
              </span>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Selecione o Pacote de Recarga:</Label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { amount: 10, label: "R$ 10", desc: "+200 respostas" },
                  { amount: 25, label: "R$ 25", desc: "+550 respostas", popular: true },
                  { amount: 50, label: "R$ 50", desc: "+1200 respostas" },
                ].map((pkg) => (
                  <button
                    key={pkg.amount}
                    type="button"
                    onClick={async () => {
                      setIsRechargingZai(true);
                      try {
                        const res = await apiService.rechargeZaiUsage(pkg.amount);
                        if (res?.data) setZaiUsage(res.data);
                        notify.success(`Recarga de ${pkg.label} efetuada com sucesso!`);
                        setRechargeModalOpen(false);
                      } catch (err: any) {
                        notify.error(err?.message || "Erro ao recarregar saldo.");
                      } finally {
                        setIsRechargingZai(false);
                      }
                    }}
                    disabled={isRechargingZai}
                    className={cn(
                      "p-3 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center gap-1",
                      pkg.popular
                        ? "border-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300"
                        : "border-border/60 bg-card/70 hover:bg-muted/30 text-foreground"
                    )}
                  >
                    <span className="text-sm font-bold">{pkg.label}</span>
                    <span className="text-[10px] text-muted-foreground">{pkg.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="flex items-center justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRechargeModalOpen(false)}
              className="text-xs rounded-xl"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ================= MODAL: CUSTOMIZER ================= */}
      {customizerAgent && (
        <AgentCustomizerModal
          open={Boolean(customizerAgent)}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              setCustomizerAgent(null);
            }
          }}
          agent={customizerAgent}
          onSave={async (updated) => {
            const result = await apiService.updateAIAgent(customizerAgent.key, updated);
            if (result.success === false) throw new Error("Não foi possível salvar o atendente.");
            setCustomizerAgent(null);
            await fetchData();
          }}
        />
      )}

      {/* ================= MODAL: PROFILE ================= */}
      {profileAgent && (
        <AgentProfileModal
          open={Boolean(profileAgent)}
          onOpenChange={(isOpen) => {
            if (!isOpen) setProfileAgent(null);
          }}
          agent={profileAgent}
          onUpdated={fetchData}
        />
      )}

      {/* ================= MODAL: NOVO ATENDENTE COM HERANÇA ================= */}
      {isWizardOpen && (
        <NewAgentWizardModal
          isOpen={isWizardOpen}
          onClose={() => {
            setIsWizardOpen(false);
          }}
          onSuccess={() => {
            setIsWizardOpen(false);
            void fetchData();
          }}
        />
      )}

      {/* ================= MODAL: ZAI AVATAR STUDIO MODULAR ================= */}
      {avatarEditorAgent && (
        <AvatarEditorModal
          open={Boolean(avatarEditorAgent)}
          onOpenChange={(isOpen) => {
            if (!isOpen) setAvatarEditorAgent(null);
          }}
          agent={avatarEditorAgent}
          store={getAssignedStore(avatarEditorAgent)}
          runtimeState={getPresence(avatarEditorAgent).state}
          onSave={(updatedAvatar) => {
            const spriteId = updatedAvatar.baseSpriteId || resolveBaseSpriteForAvatar(updatedAvatar);
            const avatarUrl = `/assets/avatar_factory/catalog/${spriteId}_clean.png`;
            const fullConfig = { ...updatedAvatar, baseSpriteId: spriteId, catalogSpriteId: spriteId };
            setAgents((prev) =>
              prev.map((a) =>
                a.key === avatarEditorAgent.key
                  ? { ...a, avatarConfig: fullConfig, avatar: avatarUrl }
                  : a
              )
            );
            if (previewAgent?.key === avatarEditorAgent.key) {
              setPreviewAgent((prev: any) => ({
                ...prev,
                avatarConfig: fullConfig,
                avatar: avatarUrl,
              }));
            }
            fetchData();
          }}
        />
      )}

      {activeTab === "attendants" && portraitTarget && portraitWebGLAvailableRef.current && (
        <div
          aria-hidden="true"
          data-avatar-thumbnail-worker="true"
          className="pointer-events-none fixed -left-[10000px] top-0 -z-50 h-[320px] w-[320px] opacity-0"
        >
          <AvatarCard3DErrorBoundary fallback={null}>
            <ZaiAvatar3D
              avatar={portraitTarget.avatarConfig || {}}
              cameraPreset="portrait"
              operationalState="WAITING"
              enableCameraControls={false}
              controlled
              onSnapshotReady={handlePortraitSnapshot}
              fallback={null}
              className="h-full w-full"
            />
          </AvatarCard3DErrorBoundary>
        </div>
      )}
    </div>
  );
}

