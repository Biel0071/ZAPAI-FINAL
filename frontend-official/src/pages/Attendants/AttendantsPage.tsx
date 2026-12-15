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
import { apiService, API_ORIGIN, type AIMetricsDatePreset, type AIMetricsResponse, type AIStatusResponse, type OperationalReasoningPayload } from "@/core/services/apiService";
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
  requiresApiKey?: boolean;
  operationalReasoning?: OperationalReasoningPayload | null;
  media?: {
    type: string;
    url: string;
    caption?: string;
  } | null;
  quickReplyTitle?: string | null;
  metrics?: {
    responseTimeMs: number;
    apiLatencyMs?: number;
    configuredMinSec?: number;
    configuredMaxSec?: number;
    totalDispatchMs?: number;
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
      topP?: number;
      routingMode?: string;
      profileFamily?: string;
      routingPolicy?: string;
      layaDecision?: {
        decision?: string;
        selectedModel?: string;
        latencyMs?: number;
        confidence?: number;
        engine?: string;
      };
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
      executionType?: "api_platform" | "vps_local" | "free_api" | "paid_api" | "fallback";
      executionTypeLabel?: string;
      infrastructureNote?: string;
      fallbackActivated?: boolean;
      profileFamily?: string | null;
      routingPolicy?: string | null;
      effectiveTopP?: number | null;
      layaDecision?: {
        decision?: string;
        selectedModel?: string;
        latencyMs?: number;
        confidence?: number;
        engine?: string;
      } | null;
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
  const [connectionOverview, setConnectionOverview] = useState<any[]>([]);
  const [togglingConnectionId, setTogglingConnectionId] = useState<string | null>(null);
  const [assigningConnectionId, setAssigningConnectionId] = useState<string | null>(null);
  const [metricsScopeFilter, setMetricsScopeFilter] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingAgent, setPendingAgent] = useState<string | null>(null);
  const [aiStatus, setAIStatus] = useState<AIStatusResponse | null>(null);
  const liveSessions = useAppStore((state) => state.sessions);
  const activeSessionId = useAppStore((state) => state.activeSessionId);
  const progress = useAppStore((state) => state.aiProgressByConversationId);
  const requestVersion = useRef(0);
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

  // Delete Confirmation Modal
  const [deleteConfirmModalOpen, setDeleteConfirmModalOpen] = useState(false);
  const [deleteConfirmAgent, setDeleteConfirmAgent] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Test sandbox & interactive console (Chat / Evolution / Real Sync)
  const [sandboxInput, setSandboxInput] = useState("");
  const [sandboxMessages, setSandboxMessages] = useState<SandboxChatMessage[]>([]);
  const [isTestingAgent, setIsTestingAgent] = useState(false);
  const [testingElapsedMs, setTestingElapsedMs] = useState(0);
  const [pendingSandboxCount, setPendingSandboxCount] = useState(0);
  const [inspectedSandboxMsgId, setInspectedSandboxMsgId] = useState<string | null>(null);
  const [activeOperationalState, setActiveOperationalState] = useState<any | null>(null);
  const [isResumePanelOpen, setIsResumePanelOpen] = useState(false);
  const [isLoadingResumable, setIsLoadingResumable] = useState(false);
  const [resumableSessions, setResumableSessions] = useState<{ sandboxSessions: any[]; storeConversations: any[] }>({
    sandboxSessions: [],
    storeConversations: [],
  });
  const [responseDelayMinSec, setResponseDelayMinSec] = useState<number>(0);
  const [responseDelayMaxSec, setResponseDelayMaxSec] = useState<number>(0);
  const [simulateCadenceInSandbox, setSimulateCadenceInSandbox] = useState<boolean>(true);
  const [cadenceHoldState, setCadenceHoldState] = useState<{
    apiElapsedMs: number;
    targetTotalMs: number;
    remainingMs: number;
    minSec: number;
    maxSec: number;
  } | null>(null);
  const sandboxInputRef = useRef<HTMLInputElement | null>(null);
  const apiKeyInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSandboxTextsRef = useRef<string[]>([]);
  const sandboxHistoryBaseRef = useRef<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const sandboxClientSessionIdRef = useRef<string>(`sandbox_${Date.now()}`);
  const lastSandboxUserMsgIdRef = useRef<string | null>(null);
  const testingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cadenceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cadenceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstDebounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstFirstSentAtRef = useRef<number | null>(null);
  const pendingDispatchFlushRef = useRef<(() => void) | null>(null);

  const clearCadenceTimers = useCallback(() => {
    if (burstDebounceTimeoutRef.current) {
      clearTimeout(burstDebounceTimeoutRef.current);
      burstDebounceTimeoutRef.current = null;
    }
    if (cadenceIntervalRef.current) {
      clearInterval(cadenceIntervalRef.current);
      cadenceIntervalRef.current = null;
    }
    if (cadenceTimeoutRef.current) {
      clearTimeout(cadenceTimeoutRef.current);
      cadenceTimeoutRef.current = null;
    }
    pendingDispatchFlushRef.current = null;
    setCadenceHoldState(null);
  }, []);

  useEffect(() => {
    return () => {
      if (testingTimerRef.current) {
        clearInterval(testingTimerRef.current);
        testingTimerRef.current = null;
      }
      if (burstDebounceTimeoutRef.current) {
        clearTimeout(burstDebounceTimeoutRef.current);
        burstDebounceTimeoutRef.current = null;
      }
      if (cadenceIntervalRef.current) {
        clearInterval(cadenceIntervalRef.current);
        cadenceIntervalRef.current = null;
      }
      if (cadenceTimeoutRef.current) {
        clearTimeout(cadenceTimeoutRef.current);
        cadenceTimeoutRef.current = null;
      }
      pendingDispatchFlushRef.current = null;
    };
  }, []);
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
          absorbedInstruction: instructionText,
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
      const [agentsRes, storesRes, sessionsRes, statusRes, overviewRes] = await Promise.all([
        apiService.getAIAgents(),
        apiService.getStores(),
        apiService.getConnections({ throwOnError: true }),
        apiService.getAIStatus(true),
        typeof apiService.getConnectionsOverview === "function"
          ? apiService.getConnectionsOverview()
          : Promise.resolve({ success: true, connections: [] }),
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
      setConnectionOverview(Array.isArray(overviewRes?.connections) ? overviewRes.connections : []);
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
    const sessionId = agent?.sessionIds?.[0];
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

  const getPresence = (agent: any, sessionOverride?: any, activeOverride?: boolean) => {
    const session = sessionOverride || getAssignedSession(agent);
    const activeFlag = activeOverride !== undefined ? activeOverride : agent.active !== false;
    if (!activeFlag) return { label: "Pausado", state: "WAITING" as const };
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
    apiService.abortTestAIMessage?.();
    clearCadenceTimers();
    burstFirstSentAtRef.current = null;
    setSandboxMessages([]);
    setSandboxInput("");
    setActiveOperationalState(null);
    setInspectedSandboxMsgId(null);
    setIsResumePanelOpen(false);
    pendingSandboxTextsRef.current = [];
    sandboxHistoryBaseRef.current = [];
    sandboxClientSessionIdRef.current = `sandbox_${previewAgent?.key || "agent"}_${Date.now()}`;
    setPendingSandboxCount(0);
    testVersion.current += 1;
    setIsTestingAgent(false);
    return () => { cancelled = true; };
  }, [previewAgent?.key, previewSession?.sessionId, clearCadenceTimers]);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingMetrics(true);
    const scopedSessionId = metricsScopeFilter.startsWith("session:")
      ? metricsScopeFilter.slice("session:".length)
      : metricsScopeFilter.startsWith("agent:")
        ? undefined
        : (previewSession?.sessionId || selectedWhatsApp || undefined);
    const scopedAgentKey = metricsScopeFilter.startsWith("agent:")
      ? metricsScopeFilter.slice("agent:".length)
      : metricsScopeFilter.startsWith("session:")
        ? undefined
        : (previewAgent?.key || undefined);
    apiService
      .getAIMetrics({
        sessionId: scopedSessionId,
        agentKey: scopedAgentKey,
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
    metricsScopeFilter,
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
    if (agent?.key) {
      setMetricsScopeFilter(`agent:${agent.key}`);
    }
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
  const [selectedModel, setSelectedModel] = useState<string>("auto");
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
            if (Array.isArray(res?.versions)) {
              const seen = new Set<string>();
              const uniqueVersions = res.versions.filter((v: any) => {
                const dedupKey = v?.version_number != null ? `v:${v.version_number}` : `id:${v?.id}`;
                if (seen.has(dedupKey)) return false;
                seen.add(dedupKey);
                return true;
              });
              setAgentVersions(uniqueVersions);
            }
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
      setSelectedProvider("vps_engine");
      const rawModel = previewAgent.modelId || previewAgent.model;
      setSelectedModel(rawModel && rawModel !== "qwen2.5:0.5b" && rawModel !== "laya-system1" ? rawModel : "auto");
      const hasDelayProfile = Boolean(previewAgent.delayProfile && (previewAgent.delayProfile.minMs !== undefined || previewAgent.delayProfile.maxMs !== undefined));
      const minMs = Number(previewAgent.delayProfile?.minMs);
      const maxMs = Number(previewAgent.delayProfile?.maxMs);
      const minSec = hasDelayProfile && Number.isFinite(minMs) && minMs >= 0 ? Math.round(minMs / 1000) : 0;
      const maxSec = hasDelayProfile && Number.isFinite(maxMs) && maxMs >= minSec * 1000 ? Math.round(maxMs / 1000) : minSec;
      setResponseDelayMinSec(minSec);
      setResponseDelayMaxSec(maxSec);
      if (!previewAgent.isExample) {
        void loadEnterpriseAgentMetadata(previewAgent.key);
      } else {
        setAgentVersions([]);
      }
    }
  }, [previewAgent?.key, previewAgent?.isExample, loadEnterpriseAgentMetadata]);

  const handleSaveCredentialOnly = async () => {
    if (!apiKey.trim()) {
      notify.info("Informe a chave de API da API Platform que deseja criptografar no cofre.");
      return;
    }
    const routerProv = "zai";
    setIsSavingCredential(true);
    try {
      if (typeof apiService.saveAICredential === "function") {
        const res = await apiService.saveAICredential({
          scope: credentialScope,
          agentKey: credentialScope === "agent" ? previewAgent?.key : undefined,
          providerId: routerProv,
          apiKey: apiKey.trim(),
          defaultModel: selectedModel || "auto",
          enabled: true,
        });
        if (res?.success === false) throw new Error("Falha ao criptografar chave no cofre.");
      } else {
        await apiService.saveUserProvider({
          provider: "api_platform",
          api_key: apiKey.trim(),
          model: selectedModel || "auto",
          enabled: true,
        });
      }
      setApiKey("");
      notify.success(`Chave da API Platform criptografada no escopo ${credentialScope === "agent" ? `Atendente (${previewAgent?.name})` : "Empresa"} com sucesso!`);
      await loadEnterpriseAgentMetadata(previewAgent?.key);
    } catch (err: any) {
      notify.error(err?.message || "Erro ao salvar chave da API Platform.");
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
      const routerProvider = "zai";
      const safeMinSec = Math.max(0, Math.min(Number(responseDelayMinSec) || 0, Number(responseDelayMaxSec) || 0));
      const safeMaxSec = Math.max(safeMinSec, Number(responseDelayMaxSec) || safeMinSec);
      const payload: any = {
        personalityPreset,
        objective: selectedObjective,
        tone: selectedTone,
        responseStyle,
        temperature,
        maxTokens,
        routingMode,
        delayProfile: {
          minMs: safeMinSec * 1000,
          maxMs: safeMaxSec * 1000,
        },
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
        ...(previewAgent?.storeId ? { storeId: String(previewAgent.storeId) } : {}),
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
        if ((res as any)?.operationalState) {
          setActiveOperationalState((res as any).operationalState);
        }
        if (res.response) {
          const { cleanText, media, quickReplyTitle } = parseMediaFromResponse(res.response, res);
          const reasoningPayload = (res as any)?.operationalReasoning || null;
          const agentMsg: SandboxChatMessage = {
            id: generateUuid(),
            sender: "agent",
            text: res.response,
            cleanText: cleanText || res.response,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            media,
            quickReplyTitle,
            operationalReasoning: reasoningPayload,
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
    return Array.from(new Set(["auto", ...catalogIds, ...currentProviderDef.models]));
  }, [isAdmin, activeCatalogProvider, currentProviderDef]);

  const handleSaveAll = async () => {
    await handleSaveAgentConfig();
    if (previewAgent && !previewAgent.isExample) {
      await handleSaveAvatar();
    }
  };

  // Filter attendants by store
  const filteredAttendants = useMemo(() => {
    let list = agents;
    if (selectedWhatsApp) list = agents.filter(a => a.sessionIds?.includes(selectedWhatsApp));
    if (list.length === 0 && !selectedWhatsApp) {
      return EXAMPLE_ATTENDANTS;
    }
    return list;
  }, [agents, selectedWhatsApp]);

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

  const handleToggleConnectionAI = async (sessionId: string, nextActive: boolean) => {
    if (togglingConnectionId === sessionId || typeof apiService.setConnectionAIActive !== "function") return;
    const prevSnapshot = connectionOverview;
    setTogglingConnectionId(sessionId);
    setConnectionOverview((prev) =>
      prev.map((row) => (row.sessionId === sessionId ? { ...row, aiActive: nextActive } : row))
    );
    try {
      const res = await apiService.setConnectionAIActive(sessionId, nextActive);
      if (res?.success === false) throw new Error("Não foi possível alterar o status deste WhatsApp.");
      notify.success(nextActive ? "Atendimento da IA ativado neste WhatsApp." : "Atendimento da IA pausado neste WhatsApp.");
      await fetchData();
    } catch (err: any) {
      setConnectionOverview(prevSnapshot);
      notify.error(err?.message || "Erro ao alternar status deste WhatsApp.");
    } finally {
      setTogglingConnectionId(null);
    }
  };

  const handleAssignConnectionAttendant = async (sessionId: string, agentKey: string) => {
    if (assigningConnectionId === sessionId) return;
    setAssigningConnectionId(sessionId);
    try {
      const res = await apiService.assignAttendantToConnection(sessionId, agentKey || null);
      if (res?.success === false) throw new Error("Não foi possível vincular o atendente.");
      notify.success("Atendente responsável atualizado neste WhatsApp.");
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Erro ao trocar atendente do WhatsApp.");
    } finally {
      setAssigningConnectionId(null);
    }
  };

  const handleChangeConnectionStore = async (sessionId: string, storeId: string) => {
    if (assigningConnectionId === sessionId || typeof apiService.setConnectionStore !== "function") return;
    setAssigningConnectionId(sessionId);
    try {
      const res = await apiService.setConnectionStore(sessionId, storeId || null);
      if (res?.success === false) throw new Error("Não foi possível vincular a loja.");
      notify.success("Loja vinculada ao WhatsApp atualizada.");
      await fetchData();
    } catch (err: any) {
      notify.error(err?.message || "Erro ao vincular loja ao WhatsApp.");
    } finally {
      setAssigningConnectionId(null);
    }
  };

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

  const focusApiPlatformConfig = useCallback(() => {
    setCollapsedCards((prev) => ({ ...prev, providers: false }));
    setTimeout(() => {
      apiKeyInputRef.current?.focus();
    }, 60);
  }, []);

  const handleSendTestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandboxInput.trim()) return;

    // Cancel any scheduled debounce/cadence hold & in-flight test request so fragmented messages recompile into one unified reply
    clearCadenceTimers();
    apiService.abortTestAIMessage?.();

    const userText = sandboxInput.trim();
    const testedAgentKey = previewAgent?.key;
    const version = ++testVersion.current;
    if (!burstFirstSentAtRef.current) {
      burstFirstSentAtRef.current = Date.now();
    }
    const burstAnchorTime = burstFirstSentAtRef.current;
    setSandboxInput("");
    sandboxInputRef.current?.focus();

    if (pendingSandboxTextsRef.current.length === 0) {
      sandboxHistoryBaseRef.current = sandboxMessages.map((m) => ({
        role: m.sender === "user" ? "user" : "assistant",
        content: m.text,
      }));
    }
    pendingSandboxTextsRef.current = [...pendingSandboxTextsRef.current, userText];
    const combinedUserText = pendingSandboxTextsRef.current.join("\n");
    setPendingSandboxCount(pendingSandboxTextsRef.current.length);

    const userMsg: SandboxChatMessage = {
      id: generateUuid(),
      sender: "user",
      text: userText,
      cleanText: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    lastSandboxUserMsgIdRef.current = userMsg.id;

    setSandboxMessages((prev) => [...prev, userMsg]);
    setIsTestingAgent(true);
    setTestingElapsedMs(Date.now() - burstAnchorTime);

    if (testingTimerRef.current) {
      clearInterval(testingTimerRef.current);
      testingTimerRef.current = null;
    }
    testingTimerRef.current = setInterval(() => {
      setTestingElapsedMs(Date.now() - burstAnchorTime);
    }, 100);

    await (async () => {
      burstDebounceTimeoutRef.current = null;
      if (selectedAgentKey.current !== testedAgentKey || version !== testVersion.current) return;

      const apiStartedAt = Date.now();
      let scheduledCadenceHold = false;
      try {
        const historyPayload = sandboxHistoryBaseRef.current;

        const response = await apiService.testAIMessage({
          prompt: agentPrompt || previewAgent?.personality || undefined,
          message: combinedUserText,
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
          providerId: "zai",
          model: selectedModel,
          history: historyPayload,
          timeoutMs: 55000,
          targetMaxLatencyMs: Number(responseDelayMaxSec) > 0 ? Number(responseDelayMaxSec) * 1000 : 25000,
          clientSessionId: sandboxClientSessionIdRef.current,
          ...(previewAgent?.storeId ? { storeId: String(previewAgent.storeId) } : {}),
        });

        if (selectedAgentKey.current !== testedAgentKey || version !== testVersion.current) return;

        if (testingTimerRef.current) {
          clearInterval(testingTimerRef.current);
          testingTimerRef.current = null;
        }
        const totalElapsedSoFarMs = Date.now() - burstAnchorTime;
        const wallApiElapsedMs = Date.now() - apiStartedAt;
        setTestingElapsedMs(totalElapsedSoFarMs);

        if (response.result?.quotaInfo) {
          setZaiUsage(response.result.quotaInfo as any);
        }

        const reply = response.result?.response;
        const missingKeyErr = Boolean(response.result?.requiresApiKey || (response as any)?.requiresApiKey || (response as any)?.errorCode === "API_PLATFORM_KEY_REQUIRED" || response.result?.errorCode === "API_PLATFORM_KEY_REQUIRED");
        if (response.success === false || !response.result?.ok || !reply) {
          const errorMsg = response.result?.error || response.error || "Motor API Platform indisponível.";
          const thrown: any = new Error(errorMsg);
          thrown.requiresApiKey = missingKeyErr;
          throw thrown;
        }

        const apiLatencyMs = response.result?.responseTimeMs ?? wallApiElapsedMs;
        const safeMinSec = Math.max(0, Math.min(Number(responseDelayMinSec) || 0, Number(responseDelayMaxSec) || 0));
        const safeMaxSec = Math.max(safeMinSec, Number(responseDelayMaxSec) || safeMinSec);
        const minMs = safeMinSec * 1000;
        const maxMs = safeMaxSec * 1000;
        const targetTotalMs = maxMs > 0 ? Math.floor(minMs + Math.random() * (maxMs - minMs + 1)) : 0;
        const remainingWaitMs = simulateCadenceInSandbox ? Math.max(0, targetTotalMs - totalElapsedSoFarMs) : 0;

        const { cleanText, media, quickReplyTitle } = parseMediaFromResponse(reply, response.result);

        const commitReply = (totalDispatchMs: number) => {
          if (selectedAgentKey.current !== testedAgentKey || version !== testVersion.current) return;
          clearCadenceTimers();
          const reasoningPayload = (response.result as any)?.operationalReasoning || null;
          const nextOpState = (response.result as any)?.operationalState || null;
          if (nextOpState) {
            setActiveOperationalState(nextOpState);
          }
          const agentMsg: SandboxChatMessage = {
            id: generateUuid(),
            sender: "agent",
            text: reply,
            cleanText: cleanText || reply,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            media,
            quickReplyTitle,
            operationalReasoning: reasoningPayload,
            metrics: {
              responseTimeMs: apiLatencyMs,
              apiLatencyMs,
              configuredMinSec: safeMinSec,
              configuredMaxSec: safeMaxSec,
              totalDispatchMs,
              tokens: response.result?.totalTokens ?? 0,
              provider: (response.result as any)?.telemetry?.providerDisplayName || "API Platform",
              model: (response.result as any)?.telemetry?.model || response.result?.model || selectedModel,
              isFastPath: false,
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

          pendingSandboxTextsRef.current = [];
          burstFirstSentAtRef.current = null;
          setPendingSandboxCount(0);
          const pairedUserId = lastSandboxUserMsgIdRef.current;
          setSandboxMessages((prev) => {
            const updatedPrev = reasoningPayload && pairedUserId
              ? prev.map((m) => (m.id === pairedUserId ? { ...m, operationalReasoning: reasoningPayload } : m))
              : prev;
            return [...updatedPrev, agentMsg];
          });
          setIsTestingAgent(false);
          if ((response.result as any)?.learningEventCreated) {
            setEvolutionRefreshTick((t) => t + 1);
          }
          void fetchZaiUsage();
        };

        if (remainingWaitMs > 0) {
          scheduledCadenceHold = true;
          const holdStartedAt = Date.now();
          pendingDispatchFlushRef.current = () => {
            commitReply(totalElapsedSoFarMs + (Date.now() - holdStartedAt));
          };
          setCadenceHoldState({
            apiElapsedMs: apiLatencyMs,
            targetTotalMs,
            remainingMs: remainingWaitMs,
            minSec: safeMinSec,
            maxSec: safeMaxSec,
          });
          cadenceIntervalRef.current = setInterval(() => {
            const left = Math.max(0, remainingWaitMs - (Date.now() - holdStartedAt));
            setCadenceHoldState((prev) => (prev ? { ...prev, remainingMs: left } : null));
          }, 100);
          cadenceTimeoutRef.current = setTimeout(() => {
            pendingDispatchFlushRef.current?.();
          }, remainingWaitMs);
        } else {
          commitReply(totalElapsedSoFarMs);
        }
      } catch (err: any) {
        if (selectedAgentKey.current !== testedAgentKey || version !== testVersion.current) return;
        const errCode = String(err?.code || "").toUpperCase();
        if (errCode === "ERR_CANCELED" || err?.name === "CanceledError" || err?.name === "AbortError" || String(err?.message || "").toLowerCase().includes("aborted")) {
          return;
        }

        clearCadenceTimers();
        if (testingTimerRef.current) {
          clearInterval(testingTimerRef.current);
          testingTimerRef.current = null;
        }

        const needsKey = Boolean(err?.requiresApiKey || err?.response?.data?.requiresApiKey || err?.response?.data?.errorCode === "API_PLATFORM_KEY_REQUIRED" || String(err?.message || "").toLowerCase().includes("api key") || String(err?.message || "").toLowerCase().includes("chave da api platform"));
        const isQuotaExceeded = err?.response?.status === 402 || String(err?.message || "").includes("Limite diário gratuito");
        const errorText = needsKey
          ? `API Platform não ativada: ${err?.message || "insira sua API Key para ligar o motor de IA."}`
          : isQuotaExceeded
            ? "⚠️ Limite diário atingido. Verifique o saldo da sua conta API Platform."
            : `Motor API Platform indisponível: ${err?.message || "conexão recusada"}`;

        if (isQuotaExceeded) {
          fetchZaiUsage();
        }

        pendingSandboxTextsRef.current = [];
        burstFirstSentAtRef.current = null;
        setPendingSandboxCount(0);
        setSandboxMessages((prev) => [
          ...prev,
          {
            id: generateUuid(),
            sender: "agent",
            text: errorText,
            cleanText: errorText,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            requiresApiKey: needsKey,
          },
        ]);
      } finally {
        if (version === testVersion.current && !scheduledCadenceHold) {
          if (testingTimerRef.current) {
            clearInterval(testingTimerRef.current);
            testingTimerRef.current = null;
          }
          setIsTestingAgent(false);
        }
      }
    })();
  };

  const STEPS = [
    { step: 1, title: "Identidade & Avatar", desc: "Personagem 3D modular", icon: TShirt },
    { step: 2, title: "Objetivo & Comportamento", desc: "Personalidade e tom", icon: Target },
    { step: 3, title: "Provedor & Modelo", desc: "Roteador e cofre API", icon: Cpu },
    { step: 4, title: "Conhecimento", desc: "Diretrizes e histórico", icon: Brain },
    { step: 5, title: "Testes", desc: "Chat ao vivo", icon: ChatCircleText },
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

        {/* Histórico do Agente (Versões & Rollback) diretamente abaixo das instruções */}
        <div
          data-testid="agent-version-history-panel"
          className="p-3.5 rounded-xl border border-border/70 bg-background/50 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-emerald-400" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                Histórico do Agente ({previewAgent?.name})
              </h4>
            </div>
            <span className="text-[11px] font-mono text-muted-foreground">
              {agentVersions.length > 0 ? `${agentVersions.length} versão(ões)` : "Sem versões registradas"}
            </span>
          </div>

          {agentVersions.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto scrollbar-zai">
              {agentVersions.slice(0, 6).map((v: any) => (
                <div
                  key={v.id}
                  data-agent-version-row={v.version_number ?? v.id}
                  className="p-2.5 rounded-xl border border-border/60 bg-card/60 flex items-center justify-between gap-2 text-xs"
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
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Ao salvar alterações no texto ou configurações acima, cada revisão fica salva aqui para restauração rápida.
            </p>
          )}
        </div>
      </div>
    );
  };

  const renderProvidersSection = () => {
    const matchingCredentials = savedCredentials.filter(
      (c: any) => (c.provider_id === "zai" || c.provider_id === "api_platform") && c.enabled !== false && !c.revoked_at
    );
    const hasApiPlatformKey = Boolean(activeCatalogProvider?.hasCredential || matchingCredentials.length > 0);
    const providerSelectOptions = PROVIDER_OPTIONS.filter((p) => p.id === "vps_engine");

    return (
      <div className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Cpu className="h-4 w-4 text-emerald-400" />
              <span>Motor Único: API Platform & Cofre AES-256</span>
            </h4>
            <p className="text-xs text-muted-foreground">
              Mensagens, transcrição de áudio recebido e envio de áudio funcionam exclusivamente via API Platform mediante API Key ativa.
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
            <Badge
              variant="outline"
              className={cn(
                "text-[10px] uppercase flex items-center gap-1.5 py-1 px-2.5",
                hasApiPlatformKey
                  ? "border-emerald-500/40 text-emerald-300 bg-emerald-500/10"
                  : "border-amber-500/50 text-amber-300 bg-amber-500/10"
              )}
            >
              <ProviderLogo providerId="vps_engine" className="h-3.5 w-3.5 shrink-0" />
              <span>API Platform • {hasApiPlatformKey ? "Ativa" : "Sem API Key"}</span>
            </Badge>
          </div>
        </div>

        {/* Model Router Mode Selector (Admin) */}
        {isAdmin ? (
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
        ) : (
          <div className="p-3 rounded-xl border border-border/60 bg-background/50 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Roteamento multi-modelo automático definido pelo Administrador
            </span>
            <Badge variant="outline" className="text-[10px] font-mono border-emerald-500/40 text-emerald-300 bg-emerald-500/10">
              AUTO
            </Badge>
          </div>
        )}

        {/* Status da API Platform */}
        {hasApiPlatformKey ? (
          <div
            data-testid="api-platform-connected-banner"
            className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3 shadow-xs"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 shrink-0">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-emerald-300 flex items-center gap-2 flex-wrap">
                  <span>Provedor Conectado automaticamente para Admin</span>
                  <Badge className="bg-emerald-500 text-black text-[9px] font-bold px-1.5 py-0">CONECTADO • MULTI-MODELO</Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Motor oficial autenticado com seleção automática do melhor modelo e colaboração entre modelos ativa (credencial protegida no servidor).
                  {activeCatalogProvider?.models?.length ? ` • ${activeCatalogProvider.models.filter((m: any) => m.available).length} modelo(s) disponível(is)` : ""}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div
            data-testid="api-platform-missing-banner"
            className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 shadow-xs"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-amber-500/20 text-amber-300 shrink-0">
                <AlertCircle className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-amber-300 flex items-center gap-2 flex-wrap">
                  <span>Chave da API Platform obrigatória — IA desativada</span>
                  <Badge className="bg-amber-500 text-black text-[9px] font-bold px-1.5 py-0">INATIVA (SEM KEY)</Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Sem chave válida da API Platform, mensagens, transcrição de áudio e envio de áudio ficam bloqueados sem fallback local.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className={cn("grid grid-cols-1 gap-3", !hasApiPlatformKey && isAdmin ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2")}>
          {/* Provider Select */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Provedor Motor</label>
            <Select
              value="vps_engine"
              onValueChange={() => {
                setSelectedProvider("vps_engine");
              }}
            >
              <SelectTrigger className="h-10 rounded-xl bg-background/70 border-border/70 text-xs">
                <div className="flex items-center gap-2 truncate">
                  <ProviderLogo providerId="vps_engine" className="h-4 w-4 shrink-0" />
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
              <label className="text-xs font-semibold text-foreground">Modelo API Platform</label>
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
                    {m === "auto" ? "auto (Seleção Automática & Multi-Modelo)" : m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {activeCatalogModelMeta && (
              <p className="text-[10px] text-muted-foreground font-mono">
                Contexto: {Math.round((activeCatalogModelMeta.contextWindow || 32768) / 1000)}k • API Platform
              </p>
            )}
          </div>

          {/* Encrypted Vault Key Input (somente Admin quando não há credencial conectada) */}
          {!hasApiPlatformKey && isAdmin && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <Lock className="h-3 w-3 text-emerald-400" />
                  <span>Chave da API Platform (Cofre AES-256)</span>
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
                    ref={apiKeyInputRef}
                    type={showApiKey ? "text" : "password"}
                    placeholder="ap_..."
                    aria-label="Chave da API Platform"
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
    const totalSandboxTokens = sandboxMessages.reduce(
      (sum, msg) => sum + (msg.sender === "agent" ? (msg.metrics?.telemetry?.totalTokens ?? msg.metrics?.tokens ?? 0) : 0),
      0
    );
    const lastAgentReply = [...sandboxMessages].reverse().find((m) => m.sender === "agent");
    const lastLatencyMs = lastAgentReply?.metrics?.telemetry?.totalLatencyMs ?? lastAgentReply?.metrics?.responseTimeMs ?? null;
    const matchingSandboxCredentials = savedCredentials.filter(
      (c: any) => (c.provider_id === "zai" || c.provider_id === "api_platform") && c.enabled !== false && !c.revoked_at
    );
    const hasApiPlatformKey = Boolean(activeCatalogProvider?.hasCredential || matchingSandboxCredentials.length > 0);
    const safeMinWindow = Math.max(0, Math.min(Number(responseDelayMinSec) || 0, Number(responseDelayMaxSec) || 0));
    const safeMaxWindow = Math.max(safeMinWindow, Number(responseDelayMaxSec) || safeMinWindow);

    return (
      <div id="chat-sandbox-content" className="p-4 rounded-2xl border border-border/70 bg-card/70 space-y-3.5 flex flex-col h-full min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
              <ChatCircleText weight="bold" className="h-4 w-4 text-emerald-400" />
              <span>Chat ao Vivo ({previewAgent.name})</span>
            </h4>
            <p className="text-xs text-muted-foreground">
              Motor único API Platform ({personalityPreset}). Não envia mensagens a clientes reais.
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge
              variant="outline"
              data-testid="sandbox-timer-summary"
              className="text-[10px] font-mono border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
            >
              ⏱️ {isTestingAgent
                ? `${(testingElapsedMs / 1000).toFixed(1)}s`
                : lastLatencyMs != null
                  ? (lastLatencyMs < 1000 ? `${lastLatencyMs}ms` : `${(lastLatencyMs / 1000).toFixed(2)}s`)
                  : "0.0s"}
            </Badge>
            <Badge
              variant="outline"
              data-testid="sandbox-tokens-summary"
              className="text-[10px] font-mono border-amber-500/30 bg-amber-500/10 text-amber-300"
            >
              🪙 {totalSandboxTokens} tokens
            </Badge>
            <Badge variant="outline" className="text-[10px] font-bold text-emerald-400 border-emerald-500/30 bg-emerald-500/10 uppercase">
              Chat ao Vivo · AO VIVO
            </Badge>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="sandbox-continue-conversation"
              onClick={async () => {
                const nextOpen = !isResumePanelOpen;
                setIsResumePanelOpen(nextOpen);
                if (nextOpen && typeof apiService.listSandboxSessions === "function") {
                  setIsLoadingResumable(true);
                  try {
                    const res = await apiService.listSandboxSessions({
                      storeId: previewAgent?.storeId ? String(previewAgent.storeId) : undefined,
                      sessionId: previewAgent?.sessionIds?.[0],
                      agentKey: previewAgent?.key,
                    });
                    setResumableSessions({
                      sandboxSessions: Array.isArray(res?.sandboxSessions) ? res.sandboxSessions : [],
                      storeConversations: Array.isArray(res?.storeConversations) ? res.storeConversations : [],
                    });
                  } catch {
                    notify.error("Não foi possível listar conversas existentes.");
                  } finally {
                    setIsLoadingResumable(false);
                  }
                }
              }}
              className="h-6 px-2 text-[10px] rounded-lg border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
            >
              Continuar conversa existente
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="sandbox-reset-conversation"
              onClick={() => {
                const previousClientSessionId = sandboxClientSessionIdRef.current;
                apiService.abortTestAIMessage?.();
                clearCadenceTimers();
                burstFirstSentAtRef.current = null;
                setSandboxMessages([]);
                setActiveOperationalState(null);
                setInspectedSandboxMsgId(null);
                setIsResumePanelOpen(false);
                pendingSandboxTextsRef.current = [];
                sandboxHistoryBaseRef.current = [];
                sandboxClientSessionIdRef.current = `sandbox_${previewAgent?.key || "agent"}_${Date.now()}`;
                setPendingSandboxCount(0);
                testVersion.current += 1;
                setIsTestingAgent(false);
                setTestingElapsedMs(0);
                if (typeof apiService.resetSandboxSession === "function") {
                  apiService.resetSandboxSession({
                    clientSessionId: previousClientSessionId,
                    storeId: previewAgent?.storeId ? String(previewAgent.storeId) : undefined,
                  }).catch(() => {});
                }
              }}
              className="h-6 px-2 text-[10px] rounded-lg border-border/70 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Reiniciar simulação
            </Button>
          </div>
        </div>

        {/* Picker for Continuing an Existing Conversation or Saved Simulation */}
        {isResumePanelOpen && (
          <div
            data-testid="sandbox-resume-panel"
            className="p-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/5 space-y-2 text-[11px]"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-emerald-300">
                Selecione uma simulação salva ou conversa da loja (clonagem segura no sandbox)
              </span>
              <button
                type="button"
                onClick={() => setIsResumePanelOpen(false)}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {isLoadingResumable ? (
              <div className="text-muted-foreground py-1">Carregando conversas...</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                {resumableSessions.sandboxSessions.map((item) => (
                  <button
                    key={item.clientSessionId}
                    type="button"
                    data-testid={`resume-sandbox-${item.clientSessionId}`}
                    onClick={async () => {
                      if (typeof apiService.loadSandboxSession !== "function") return;
                      try {
                        const loaded = await apiService.loadSandboxSession({
                          clientSessionId: item.clientSessionId,
                          storeId: previewAgent?.storeId ? String(previewAgent.storeId) : undefined,
                          agentKey: previewAgent?.key,
                          agentName: previewAgent?.name,
                        });
                        sandboxClientSessionIdRef.current = loaded.clientSessionId;
                        const mappedMsgs: SandboxChatMessage[] = (loaded.messages || []).map((m: any, idx: number) => ({
                          id: String(m.id || `loaded_${idx}_${Date.now()}`),
                          sender: m.role === "assistant" || m.sender === "agent" ? "agent" : "user",
                          text: String(m.content || m.text || ""),
                          cleanText: String(m.content || m.text || ""),
                          timestamp: m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
                          operationalReasoning: m.operationalReasoning || null,
                        }));
                        setSandboxMessages(mappedMsgs);
                        sandboxHistoryBaseRef.current = mappedMsgs.map((m) => ({
                          role: m.sender === "user" ? "user" : "assistant",
                          content: m.text,
                        }));
                        setActiveOperationalState(loaded.operationalState || null);
                        setInspectedSandboxMsgId(null);
                        setIsResumePanelOpen(false);
                      } catch {
                        notify.error("Falha ao carregar simulação selecionada.");
                      }
                    }}
                    className="text-left p-2 rounded-lg border border-border/60 bg-background/60 hover:border-emerald-500/50 transition-colors cursor-pointer"
                  >
                    <div className="font-semibold text-foreground truncate">
                      Simulação · {item.cartItemsCount || 0} item(ns) · {item.messageCount || 0} msgs
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      {item.summary || item.clientSessionId}
                    </div>
                  </button>
                ))}
                {resumableSessions.storeConversations.map((conv) => (
                  <button
                    key={String(conv.conversationId)}
                    type="button"
                    data-testid={`resume-whatsapp-${conv.conversationId}`}
                    onClick={async () => {
                      if (typeof apiService.loadSandboxSession !== "function") return;
                      try {
                        const loaded = await apiService.loadSandboxSession({
                          conversationId: conv.conversationId,
                          storeId: previewAgent?.storeId ? String(previewAgent.storeId) : undefined,
                          agentKey: previewAgent?.key,
                          agentName: previewAgent?.name,
                        });
                        sandboxClientSessionIdRef.current = loaded.clientSessionId;
                        const mappedMsgs: SandboxChatMessage[] = (loaded.messages || []).map((m: any, idx: number) => ({
                          id: String(m.id || `conv_${idx}_${Date.now()}`),
                          sender: m.role === "assistant" || m.sender === "agent" ? "agent" : "user",
                          text: String(m.content || m.text || ""),
                          cleanText: String(m.content || m.text || ""),
                          timestamp: m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
                          operationalReasoning: m.operationalReasoning || null,
                        }));
                        setSandboxMessages(mappedMsgs);
                        sandboxHistoryBaseRef.current = mappedMsgs.map((m) => ({
                          role: m.sender === "user" ? "user" : "assistant",
                          content: m.text,
                        }));
                        setActiveOperationalState(loaded.operationalState || null);
                        setInspectedSandboxMsgId(null);
                        setIsResumePanelOpen(false);
                      } catch {
                        notify.error("Falha ao clonar conversa para o sandbox.");
                      }
                    }}
                    className="text-left p-2 rounded-lg border border-border/60 bg-background/60 hover:border-cyan-500/50 transition-colors cursor-pointer"
                  >
                    <div className="font-semibold text-foreground truncate">
                      WhatsApp: {conv.name || conv.phone}
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      {conv.lastMessage || conv.funnelStage}
                    </div>
                  </button>
                ))}
                {resumableSessions.sandboxSessions.length === 0 && resumableSessions.storeConversations.length === 0 && (
                  <div className="col-span-full text-muted-foreground py-1">
                    Nenhuma simulação anterior ou conversa encontrada para esta loja.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Active Operational Memory Bar */}
        {activeOperationalState && (
          <div
            data-testid="sandbox-operational-state-bar"
            className="p-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 flex flex-wrap items-center gap-2 text-[10px] font-mono"
          >
            <span className="font-bold text-cyan-300">
              🏪 {activeOperationalState.storeName || previewStore?.name || "Loja isolada"}
            </span>
            <span className="text-foreground bg-background/60 px-2 py-0.5 rounded-md border border-border/50">
              🛒 Carrinho:{" "}
              {Array.isArray(activeOperationalState.cartItems) && activeOperationalState.cartItems.length > 0
                ? activeOperationalState.cartItems.map((i: any) => `${i.quantity}x ${i.name}`).join(" + ")
                : "vazio"}
            </span>
            {Number(activeOperationalState.totals?.orderTotalCents || 0) > 0 && (
              <span className="text-emerald-300 font-bold bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/30">
                💰 Total: R$ {(Number(activeOperationalState.totals.orderTotalCents) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            )}
            {activeOperationalState.delivery?.mode && (
              <span className="text-sky-300 bg-sky-500/10 px-2 py-0.5 rounded-md">
                🚚 {activeOperationalState.delivery.mode === "pickup" ? "Retirada" : "Entrega"}
                {activeOperationalState.delivery.cep ? ` (${activeOperationalState.delivery.cep})` : ""}
              </span>
            )}
            {Array.isArray(activeOperationalState.pendingQuestions) && activeOperationalState.pendingQuestions.length > 0 && (
              <span className="text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-md">
                ⏳ Pendente: {activeOperationalState.pendingQuestions[0]?.topic || activeOperationalState.pendingQuestions[0]}
              </span>
            )}
          </div>
        )}

        {/* Missing API Platform Key Warning */}
        {!hasApiPlatformKey && (
          <div
            data-testid="sandbox-missing-key-warning"
            className="p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 text-amber-200 min-w-0">
              <Key className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="truncate sm:whitespace-normal">
                API Key não configurada — a IA não responderá até ativar a API Platform.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={focusApiPlatformConfig}
              className="h-7 px-2.5 text-[11px] rounded-lg border-amber-500/40 text-amber-200 hover:bg-amber-500/20 shrink-0 cursor-pointer"
            >
              Configurar API Key
            </Button>
          </div>
        )}

        {/* Operator Response Cadence Controls */}
        <div className="p-2.5 rounded-xl border border-border/60 bg-background/50 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground flex items-center gap-1.5">
              <Timer className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Tempo do operador:</span>
            </span>
            <div className="flex items-center gap-1">
              <Input
                type="number"
                min={0}
                max={300}
                aria-label="Tempo mínimo de resposta (s)"
                value={responseDelayMinSec}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(300, Number(e.target.value) || 0));
                  setResponseDelayMinSec(val);
                  if (val > responseDelayMaxSec) setResponseDelayMaxSec(val);
                }}
                className="h-7 w-14 text-[11px] font-mono px-2 rounded-lg"
              />
              <span className="text-muted-foreground">s a</span>
              <Input
                type="number"
                min={0}
                max={300}
                aria-label="Tempo máximo de resposta (s)"
                value={responseDelayMaxSec}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(300, Number(e.target.value) || 0));
                  setResponseDelayMaxSec(val);
                  if (val < responseDelayMinSec) setResponseDelayMinSec(val);
                }}
                className="h-7 w-14 text-[11px] font-mono px-2 rounded-lg"
              />
              <span className="text-muted-foreground">s</span>
            </div>
            <Badge
              variant="outline"
              data-testid="sandbox-cadence-badge"
              className="text-[10px] font-mono border-cyan-500/30 text-cyan-300 bg-cyan-500/10"
            >
              Janela: {safeMinWindow}s–{safeMaxWindow}s
            </Badge>
          </div>
          <button
            type="button"
            aria-pressed={simulateCadenceInSandbox}
            onClick={() => setSimulateCadenceInSandbox((v) => !v)}
            className={cn(
              "px-2.5 py-1 rounded-lg border text-[10px] font-semibold transition-colors cursor-pointer",
              simulateCadenceInSandbox
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-border/60 bg-muted/30 text-muted-foreground"
            )}
          >
            {simulateCadenceInSandbox ? "Simular espera: ON" : "Simular espera: OFF"}
          </button>
        </div>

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
                  onClick={() => {
                    setSandboxInput(q);
                    sandboxInputRef.current?.focus();
                  }}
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
                    Envie uma pergunta para testar as respostas de <strong>{previewAgent.name}</strong> via API Platform com o tempo de resposta configurado.
                  </p>
                </div>
              )}
              {sandboxMessages.map((msg) => {
                const isInspectable = Boolean(msg.operationalReasoning);
                const isInspected = isInspectable && inspectedSandboxMsgId === msg.id;
                const reasoning = msg.operationalReasoning;
                return (
                <div
                  key={msg.id}
                  onClick={() => {
                    if (isInspectable) {
                      setInspectedSandboxMsgId((prev) => (prev === msg.id ? null : msg.id));
                    }
                  }}
                  data-testid={msg.sender === "agent" ? "sandbox-agent-message" : "sandbox-user-message"}
                  className={cn(
                    "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs transition-all",
                    isInspectable && "cursor-pointer hover:ring-1 hover:ring-cyan-400/50",
                    isInspected && "ring-2 ring-cyan-400/70",
                    msg.sender === "user"
                      ? "ml-auto bg-emerald-600 text-white rounded-br-xs"
                      : msg.requiresApiKey
                        ? "mr-auto bg-amber-500/10 border border-amber-500/40 text-amber-100 rounded-bl-xs"
                        : "mr-auto bg-card border border-border/60 text-foreground rounded-bl-xs"
                  )}
                >
                  {/* Texto principal da mensagem sem tags de código cru */}
                  <div className="whitespace-pre-wrap">{msg.cleanText || msg.text}</div>

                  {msg.sender === "agent" && msg.requiresApiKey && (
                    <div className="mt-2 flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={focusApiPlatformConfig}
                        className="h-7 px-2.5 text-[11px] rounded-lg border-amber-500/50 text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                      >
                        <Key className="h-3 w-3 mr-1" />
                        Inserir API Key
                      </Button>
                    </div>
                  )}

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

                      {typeof msg.metrics.configuredMaxSec === "number" && msg.metrics.configuredMaxSec > 0 && (
                        <span className="flex items-center gap-1 text-cyan-300 bg-cyan-500/10 px-1.5 py-0.5 rounded-md">
                          ⏳ API {(Number(msg.metrics.apiLatencyMs ?? msg.metrics.responseTimeMs ?? 0) / 1000).toFixed(1)}s • Janela {msg.metrics.configuredMinSec ?? 0}s–{msg.metrics.configuredMaxSec}s • Disparo {(Number(msg.metrics.totalDispatchMs ?? msg.metrics.responseTimeMs ?? 0) / 1000).toFixed(1)}s
                        </span>
                      )}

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
                          msg.metrics.telemetry.executionType === "api_platform" || msg.metrics.telemetry.executionType === "vps_local"
                            ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
                            : msg.metrics.telemetry.executionType === "free_api"
                            ? "text-blue-300 bg-blue-500/10 border-blue-500/30"
                            : "text-amber-300 bg-amber-500/10 border-amber-500/30"
                        )}>
                          {msg.metrics.telemetry.costLabel}
                        </span>
                      )}

                      {/* Execution Type */}
                      {msg.metrics.telemetry?.executionTypeLabel && (
                        <span className="text-slate-300 bg-slate-500/15 px-1.5 py-0.5 rounded-md hidden sm:inline-flex">
                          🛡️ {msg.metrics.telemetry.executionTypeLabel}
                        </span>
                      )}

                      {/* Effective Provider & Multi-Model */}
                      <span className="flex items-center gap-1 text-cyan-300 bg-cyan-500/10 px-1.5 py-0.5 rounded-md hidden sm:inline-flex">
                        ⚡ {msg.metrics.provider} ({Array.isArray(msg.metrics.telemetry?.modelsUsed) && msg.metrics.telemetry.modelsUsed.length > 1 ? msg.metrics.telemetry.modelsUsed.join(" + ") : msg.metrics.model})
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
                          {typeof (msg.metrics.telemetry?.effectiveTopP ?? msg.metrics.effectiveConfig?.topP) === "number"
                            ? ` · top_p=${msg.metrics.telemetry?.effectiveTopP ?? msg.metrics.effectiveConfig?.topP}`
                            : ""}
                        </span>
                      )}
                      {(msg.metrics.telemetry?.layaDecision || msg.metrics.effectiveConfig?.layaDecision) && (
                        <span
                          title={`Triagem LAYA (${(msg.metrics.telemetry?.layaDecision || msg.metrics.effectiveConfig?.layaDecision)?.engine || "LAYA-System1"})`}
                          className="text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.5 rounded-md hidden md:inline-flex"
                        >
                          LAYA: {(msg.metrics.telemetry?.layaDecision || msg.metrics.effectiveConfig?.layaDecision)?.decision || "standard"}
                          {typeof (msg.metrics.telemetry?.layaDecision || msg.metrics.effectiveConfig?.layaDecision)?.latencyMs === "number"
                            ? ` (${(msg.metrics.telemetry?.layaDecision || msg.metrics.effectiveConfig?.layaDecision)?.latencyMs}ms)`
                            : ""}
                        </span>
                      )}
                      {msg.metrics.telemetry?.memoryStats && (
                        <span
                          title={`Memória Evolutiva Ativa — Loja: ${msg.metrics.telemetry.memoryStats.companySharedUsed || 0} • Agente: ${msg.metrics.telemetry.memoryStats.agentUsed || 0} • Turnos compactados: ${msg.metrics.telemetry.memoryStats.compactedTurns || 0}`}
                          className="text-teal-300 bg-teal-500/15 border border-teal-500/30 px-1.5 py-0.5 rounded-md hidden md:inline-flex"
                        >
                          🧠 Loja({msg.metrics.telemetry.memoryStats.companySharedUsed || 0}) · Agente({msg.metrics.telemetry.memoryStats.agentUsed || 0})
                          {(msg.metrics.telemetry.memoryStats.compactedTurns || 0) > 0
                            ? ` · Resumo(${msg.metrics.telemetry.memoryStats.compactedTurns}t)`
                            : ""}
                        </span>
                      )}
                      {msg.metrics.telemetry?.continuity && (
                        <span
                          title={`Etapa: ${msg.metrics.telemetry.continuity.stageLabel || "Atendimento"} • Perfil do cliente: ${msg.metrics.telemetry.storePersonality?.customerStyleLabel || "Padrão"} • DNA evolutivo: ${msg.metrics.telemetry.storePersonality?.interactionsLearned || 0} interações`}
                          className="text-sky-300 bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 rounded-md hidden md:inline-flex"
                        >
                          🎯 {msg.metrics.telemetry.continuity.stageLabel || "Atendimento"}
                          {msg.metrics.telemetry.storePersonality?.customerStyleLabel
                            ? ` · ${msg.metrics.telemetry.storePersonality.customerStyleLabel}`
                            : ""}
                          {(msg.metrics.telemetry.continuity.burstLinesCount || 1) > 1
                            ? ` · 📨 ${msg.metrics.telemetry.continuity.burstLinesCount} msgs agrupadas`
                            : ""}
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
                      {isInspectable && (
                        <button
                          type="button"
                          data-testid="sandbox-inspect-toggle"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectedSandboxMsgId((prev) => (prev === msg.id ? null : msg.id));
                          }}
                          className="ml-auto text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 px-2 py-0.5 rounded-md cursor-pointer"
                        >
                          {isInspected ? "Ocultar raciocínio" : "🔍 Inspecionar raciocínio"}
                        </button>
                      )}
                    </div>
                  )}

                  {isInspected && reasoning && (
                    <div
                      data-testid="sandbox-reasoning-inspector"
                      onClick={(e) => e.stopPropagation()}
                      className="mt-2.5 rounded-xl border border-cyan-500/40 bg-slate-950/85 p-3 text-[11px] text-slate-200 space-y-2 font-sans"
                    >
                      <div className="flex items-center justify-between border-b border-cyan-500/25 pb-1.5">
                        <span className="font-bold text-cyan-300">
                          Modo de Inspeção do Raciocínio Operacional
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {reasoning.retrievedContext?.storeName || "Loja"} · {reasoning.executionTelemetry?.model || "auto"}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5">
                        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
                          <div className="font-semibold text-cyan-200">1. O que o cliente escreveu</div>
                          <div className="text-slate-300 mt-0.5">{reasoning.clientWrote}</div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
                          <div className="font-semibold text-cyan-200">2. O que a {previewAgent?.name || "Camila"} entendeu</div>
                          <div className="text-slate-300 mt-0.5 space-y-0.5">
                            <div>
                              Operação: <strong>{reasoning.understood?.operationLabel}</strong> ({reasoning.understood?.intent})
                            </div>
                            <div>
                              Produtos: {reasoning.understood?.recognizedProducts?.length ? reasoning.understood.recognizedProducts.join(", ") : "Nenhum item novo citado"}
                            </div>
                            <div>
                              Quantidades:{" "}
                              {reasoning.understood?.recognizedQuantities?.length
                                ? reasoning.understood.recognizedQuantities.map((q) => `${q.quantity} ${q.unitLabel} de ${q.name}`).join("; ")
                                : "Sem alteração numérica"}
                            </div>
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
                          <div className="font-semibold text-cyan-200">3. Contexto anterior recuperado</div>
                          <div className="text-slate-300 mt-0.5 space-y-0.5">
                            <div>Loja vinculada: {reasoning.retrievedContext?.storeName || "Padrão"}</div>
                            <div>
                              Carrinho anterior:{" "}
                              {reasoning.retrievedContext?.priorCartItems?.length
                                ? reasoning.retrievedContext.priorCartItems.map((i) => `${i.quantity}x ${i.name} (${i.lineTotal})`).join(", ")
                                : "Vazio"}
                            </div>
                            {reasoning.retrievedContext?.rollingSummary && (
                              <div className="text-slate-400">{reasoning.retrievedContext.rollingSummary}</div>
                            )}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
                          <div className="font-semibold text-cyan-200">4. Informação adicionada ou alterada</div>
                          <div className="text-slate-300 mt-0.5 space-y-0.5">
                            <div>
                              Adicionados: {reasoning.stateDelta?.addedItems?.length ? reasoning.stateDelta.addedItems.join(", ") : "—"} | Alterados: {reasoning.stateDelta?.updatedItems?.length ? reasoning.stateDelta.updatedItems.join(", ") : "—"}
                            </div>
                            <div>
                              Mantidos: {reasoning.stateDelta?.keptItems?.length ? reasoning.stateDelta.keptItems.join(", ") : "—"} | Removidos: {reasoning.stateDelta?.removedItems?.length ? reasoning.stateDelta.removedItems.join(", ") : "—"}
                            </div>
                            <div>
                              Estado atualizado: {reasoning.stateDelta?.updatedState?.cartItems?.length ? reasoning.stateDelta.updatedState.cartItems.map((i: any) => `${i.quantity}x ${i.name} (${i.lineTotal})`).join(" + ") : "Vazio"} ({reasoning.stateDelta?.updatedState?.orderTotalFormatted || "R$ 0,00"})
                            </div>
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
                          <div className="font-semibold text-cyan-200">5. Ferramenta chamada & Telemetria API Platform</div>
                          <div className="text-slate-300 mt-0.5">
                            Ferramentas: {reasoning.toolsCalled?.length ? reasoning.toolsCalled.join(" -> ") : "Pipeline padrão"}
                          </div>
                          <div className="text-slate-400 font-mono text-[10px] mt-0.5">
                            Modelo: {reasoning.executionTelemetry?.model} · Tokens: {reasoning.executionTelemetry?.totalTokens ?? 0} · Latência: {reasoning.executionTelemetry?.latencyMs ?? 0}ms
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
                          <div className="font-semibold text-cyan-200">6. Validação que autorizou ou impediu a resposta</div>
                          <div className={cn("font-semibold mt-0.5", reasoning.validation?.authorized ? "text-emerald-300" : "text-red-300")}>
                            {reasoning.validation?.statusLabel}
                          </div>
                          <div className="text-slate-300 mt-0.5">{reasoning.validation?.reason}</div>
                          {reasoning.validation?.escalationReason && (
                            <div className="text-red-300 mt-0.5">Motivo de escalação: {reasoning.validation.escalationReason}</div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                );
              })}
              {isTestingAgent && cadenceHoldState ? (
                <div
                  data-testid="sandbox-cadence-countdown"
                  className="mr-auto w-full max-w-[92%] bg-card border border-cyan-500/40 text-foreground rounded-2xl rounded-bl-xs px-3.5 py-2.5 text-xs space-y-2 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-cyan-200">
                      API respondeu em {(cadenceHoldState.apiElapsedMs / 1000).toFixed(1)}s • Janela configurada: {cadenceHoldState.minSec}s–{cadenceHoldState.maxSec}s (meta: {(cadenceHoldState.targetTotalMs / 1000).toFixed(1)}s) • Disparando em {(cadenceHoldState.remainingMs / 1000).toFixed(1)}s...
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => pendingDispatchFlushRef.current?.()}
                      className="h-6 px-2 text-[10px] rounded-lg border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/15 cursor-pointer"
                    >
                      Disparar agora
                    </Button>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-muted/50 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 transition-all duration-100"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            5,
                            cadenceHoldState.targetTotalMs > 0
                              ? ((cadenceHoldState.targetTotalMs - cadenceHoldState.remainingMs) / cadenceHoldState.targetTotalMs) * 100
                              : 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              ) : isTestingAgent ? (
                <div className="mr-auto bg-card border border-emerald-500/40 text-foreground rounded-2xl rounded-bl-xs px-3.5 py-2 text-xs flex items-center gap-2.5 shadow-xs">
                  <div className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "0ms" }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "150ms" }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "300ms" }} />
                  </div>
                  <span className="font-medium text-emerald-300">
                    {pendingSandboxCount > 1
                      ? `${previewAgent.name} agrupando e recompilando ${pendingSandboxCount} mensagens para resposta única`
                      : `${previewAgent.name} está digitando`}...
                  </span>
                  <Badge variant="outline" className="text-[10px] font-mono border-emerald-500/40 text-emerald-400 bg-emerald-500/10 px-1.5 py-0">
                    ⏱️ {(testingElapsedMs / 1000).toFixed(1)}s
                  </Badge>
                </div>
              ) : null}
            </div>

            {/* Input Composer */}
            <form onSubmit={handleSendTestMessage} className="flex items-center gap-2 pt-1">
              <Input
                ref={sandboxInputRef}
                placeholder={`Pergunte algo para ${previewAgent.name}...`}
                value={sandboxInput}
                onChange={(e) => setSandboxInput(e.target.value)}
                className="rounded-xl text-xs h-10 flex-1"
              />
              <Button
                type="submit"
                size="sm"
                disabled={!sandboxInput.trim()}
                className="h-10 rounded-xl text-xs bg-emerald-600 hover:bg-emerald-500 text-white px-5 font-semibold shadow-xs cursor-pointer"
              >
                Enviar
              </Button>
            </form>
          </>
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
                {(() => {
                  const activeAgentCount = agents.filter((agent) => {
                    const conns = connectionOverview.filter((c) => c.attendant?.key === agent.key);
                    if (conns.length > 0) return conns.some((c) => c.aiActive);
                    return agent.active !== false && agent.status !== "paused";
                  }).length;
                  return (
                    <Badge variant="outline" className={cn(
                      "text-[10px] px-1.5 py-0.5 border font-semibold",
                      activeAgentCount > 0
                        ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                        : "border-amber-500/30 text-amber-400 bg-amber-500/10"
                    )}>
                      {activeAgentCount} Ativo(s)
                    </Badge>
                  );
                })()}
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

              const agentConnections = connectionOverview.filter((c) => c.attendant?.key === agent.key);
              const totalWhatsApps = agentConnections.length > 0
                ? agentConnections.length
                : (Array.isArray(agent.sessionIds) ? agent.sessionIds.length : 0);
              const activeWhatsApps = agentConnections.length > 0
                ? agentConnections.filter((c) => c.aiActive).length
                : (agent.active !== false && agent.status !== "paused" ? totalWhatsApps : 0);
              const isAgentActive = agentConnections.length > 0
                ? activeWhatsApps > 0
                : (agent.active !== false && agent.status !== "paused");

              const liveForAgent = (Array.isArray(liveSessions) && Array.isArray(agent.sessionIds) && agent.sessionIds.length > 0)
                ? liveSessions.find((s) => s && agent.sessionIds.includes(s.id))
                : null;
              const connOnline = agentConnections.some((c) => {
                const live = liveSessions.find((s) => s.id === c.sessionId);
                return live ? (live.status === "connected" || Boolean(live.connected)) : Boolean(c.isOnline);
              });
              const agentSession = liveForAgent || ((Array.isArray(sessions) && sessions.length > 0 && Array.isArray(agent.sessionIds) && agent.sessionIds.length > 0)
                ? sessions.find((s) => s && agent.sessionIds.includes(s.sessionId || s.id))
                : null);
              const isSessionOnline = connOnline || Boolean(
                agentSession && (agentSession.connected || agentSession.status === "connected" || agentSession.status === "open")
              );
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
                    {totalWhatsApps > 0
                      ? `Ativo em ${activeWhatsApps} de ${totalWhatsApps} WhatsApps · ${isSessionOnline ? "WhatsApp Online" : "WhatsApp Offline"}`
                      : "Sem WhatsApp"}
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

              {isLoading ? (
                <div className="space-y-2.5" data-testid="whatsapp-connections-list">
                  {[1, 2].map((i) => (
                    <div key={i} className="h-20 rounded-2xl bg-card/60 border border-border/50 animate-pulse" />
                  ))}
                </div>
              ) : (() => {
                const overviewRows = (connectionOverview.length > 0 || !isAdmin)
                  ? connectionOverview
                  : sessions.map((sess: any) => {
                      const sid = sess.sessionId || sess.id;
                      const matchedAgent = agents.find((a) => Array.isArray(a.sessionIds) && a.sessionIds.includes(sid));
                      const matchedStore = stores.find((st) => st.numbers?.some((n: any) => n.sessionId === sid))
                        || (matchedAgent?.storeId ? stores.find((st) => st.id === matchedAgent.storeId) : null);
                      const connAssign = Array.isArray(matchedAgent?.connectionAssignments)
                        ? matchedAgent.connectionAssignments.find((ca: any) => ca.session_id === sid)
                        : null;
                      return {
                        sessionId: sid,
                        name: sess.sessionName || sess.name || sid,
                        phone: sess.phone_number || sess.phone || "",
                        status: sess.status || "disconnected",
                        isOnline: sess.status === "connected" || sess.status === "open" || Boolean(sess.connected),
                        store: matchedStore ? { id: matchedStore.id, name: matchedStore.name } : null,
                        attendant: matchedAgent ? { key: matchedAgent.key, name: matchedAgent.name, role: matchedAgent.role, avatarConfig: matchedAgent.avatarConfig } : null,
                        aiActive: matchedAgent ? (connAssign?.ai_active ?? matchedAgent.active !== false) : false,
                      };
                    });

                if (overviewRows.length === 0) {
                  return (
                    <div data-testid="whatsapp-connections-list" className="text-center py-10 rounded-2xl border border-dashed border-border/80 bg-card/40 space-y-3">
                      <WhatsappLogo weight="light" className="h-10 w-10 text-muted-foreground mx-auto" />
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold">Nenhum WhatsApp conectado</h3>
                        <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                          Cada loja opera com seu próprio WhatsApp. Conecte um número para vincular um atendente.
                        </p>
                      </div>
                      <Button variant="outline" onClick={() => navigate("/connections")} className="gap-2 rounded-xl text-xs h-8">
                        <WhatsappLogo weight="bold" className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Ir para Conexões</span>
                      </Button>
                    </div>
                  );
                }

                return (
                  <div className="space-y-4">
                    <div data-testid="whatsapp-connections-list" className="space-y-2.5">
                      {overviewRows.map((row: any) => {
                        const sid = row.sessionId;
                        const live = liveSessions.find((s) => s.id === sid);
                        const liveStatus = live?.status || row.status || "disconnected";
                        const isOnline = liveStatus === "connected" || liveStatus === "open" || Boolean(live?.connected) || Boolean(row.isOnline);
                        const linkedAgentObj = row.attendant?.key
                          ? agents.find((a) => a.key === row.attendant.key) || row.attendant
                          : null;
                        const linkedStoreObj = row.store?.id
                          ? stores.find((s) => s.id === row.store.id) || row.store
                          : null;
                        const isRowActive = Boolean(row.aiActive);
                        const isToggling = togglingConnectionId === sid;
                        const isAssigning = assigningConnectionId === sid;

                        return (
                          <div
                            key={sid}
                            data-testid={`connection-row-${sid}`}
                            className={cn(
                              "rounded-2xl border p-3.5 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-3",
                              previewSession?.sessionId === sid
                                ? "bg-card border-emerald-500/50 ring-1 ring-emerald-500/30"
                                : "bg-card/75 border-border/70 hover:border-emerald-500/30"
                            )}
                          >
                            {/* Left: WhatsApp Status, Name, Number, Store & Attendant */}
                            <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                              <div className="relative shrink-0 mt-0.5 sm:mt-0">
                                <div className="h-10 w-10 rounded-xl border border-emerald-500/30 bg-[#091120] flex items-center justify-center overflow-hidden">
                                  {linkedAgentObj ? (
                                    <ZaiAvatarRenderer
                                      avatar={linkedAgentObj.avatarConfig || createAgentAvatar({
                                        agentId: linkedAgentObj.key || linkedAgentObj.name,
                                        name: linkedAgentObj.name,
                                        role: linkedAgentObj.role,
                                        gender: linkedAgentObj.character?.gender || (linkedAgentObj.name?.toLowerCase().includes("carlos") ? "male" : "female"),
                                      })}
                                      renderStyle="chibi_25d"
                                      state={isRowActive ? "WORKING" : "IDLE"}
                                      size="sm"
                                      cropFocus="portrait"
                                      showAura={false}
                                      showStatusBadge={false}
                                      showBrandingLayer={false}
                                    />
                                  ) : (
                                    <WhatsappLogo weight="fill" className={cn("h-5 w-5", isOnline ? "text-emerald-400" : "text-muted-foreground")} />
                                  )}
                                </div>
                                <span
                                  className={cn(
                                    "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-card",
                                    isOnline ? "bg-emerald-500" : "bg-amber-500"
                                  )}
                                  title={isOnline ? "WhatsApp Online" : "WhatsApp Offline"}
                                />
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-display text-sm font-bold text-foreground truncate">
                                    {row.name || sid}
                                  </span>
                                  {row.phone && (
                                    <span className="text-[11px] font-mono text-muted-foreground">
                                      {row.phone}
                                    </span>
                                  )}
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      "text-[10px] px-1.5 py-0 font-semibold",
                                      isOnline
                                        ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                                        : "border-amber-500/40 text-amber-400 bg-amber-500/10"
                                    )}
                                  >
                                    {isOnline ? "Online" : "Offline"}
                                  </Badge>
                                  {linkedAgentObj?.key && (() => {
                                    const fullAgent = agents.find((a) => a.key === linkedAgentObj.key);
                                    if (!fullAgent) return null;
                                    const rowPresence = getPresence(fullAgent, { sessionId: sid, status: liveStatus }, isRowActive);
                                    return (
                                      <Badge
                                        variant="outline"
                                        data-testid={`connection-presence-${sid}`}
                                        className={cn(
                                          "text-[10px] px-1.5 py-0 font-medium",
                                          isRowActive && isOnline
                                            ? "border-cyan-500/40 text-cyan-300 bg-cyan-500/10"
                                            : "border-border/60 text-muted-foreground bg-background/50"
                                        )}
                                      >
                                        {rowPresence.label}
                                      </Badge>
                                    );
                                  })()}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                  <span data-testid={`connection-store-${sid}`} className="inline-flex items-center gap-1 truncate max-w-[220px]">
                                    <Storefront weight="fill" className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                    <span className="truncate">{linkedStoreObj?.name || "Sem loja vinculada"}</span>
                                  </span>
                                  <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                                    <Headset weight="fill" className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                                    <span className="truncate">{linkedAgentObj?.name || "Sem atendente"}</span>
                                  </span>
                                  {row.ownerUsername && (
                                    <span className="text-[11px] text-muted-foreground/80">
                                      Dono: {row.ownerUsername}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Right: Admin selectors + Toggle + Configure */}
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {isAdmin && (
                                <>
                                  <select
                                    aria-label={`Atendente do WhatsApp ${row.name || sid}`}
                                    value={row.attendant?.key || ""}
                                    disabled={isAssigning}
                                    onChange={(e) => void handleAssignConnectionAttendant(sid, e.target.value)}
                                    className="h-8 rounded-xl border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer w-full sm:w-auto sm:max-w-[170px]"
                                  >
                                    <option value="">Sem atendente</option>
                                    {agents.map((ag: any) => (
                                      <option key={ag.key} value={ag.key}>
                                        {ag.name}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    aria-label={`Loja do WhatsApp ${row.name || sid}`}
                                    value={row.store?.id || ""}
                                    disabled={isAssigning}
                                    onChange={(e) => void handleChangeConnectionStore(sid, e.target.value)}
                                    className="h-8 rounded-xl border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer w-full sm:w-auto sm:max-w-[170px]"
                                  >
                                    <option value="">Sem loja</option>
                                    {stores.map((st: any) => (
                                      <option key={st.id} value={st.id}>
                                        {st.name}
                                      </option>
                                    ))}
                                  </select>
                                </>
                              )}

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                data-testid={`connection-ai-toggle-${sid}`}
                                disabled={isToggling || !row.attendant?.key}
                                onClick={() => void handleToggleConnectionAI(sid, !isRowActive)}
                                className={cn(
                                  "h-8 px-3 rounded-xl text-xs font-bold gap-1.5 transition-all",
                                  isRowActive
                                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-amber-500/15 hover:border-amber-500/40 hover:text-amber-300"
                                    : "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-emerald-500/15 hover:border-emerald-500/40 hover:text-emerald-300"
                                )}
                                title={!row.attendant?.key ? "Vincule um atendente para ativar" : (isRowActive ? "Pausar IA neste WhatsApp" : "Ativar IA neste WhatsApp")}
                              >
                                {isRowActive ? <Play weight="fill" className="h-3 w-3 text-emerald-400" /> : <Pause weight="fill" className="h-3 w-3 text-amber-400" />}
                                <span>{isRowActive ? "Ativo" : "Pausado"}</span>
                              </Button>

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!linkedAgentObj}
                                onClick={() => {
                                  if (linkedAgentObj) {
                                    selectWhatsApp(sid);
                                    openAgentConfig(linkedAgentObj);
                                  }
                                }}
                                className="h-8 px-2.5 rounded-xl text-xs gap-1 border-border/60 text-muted-foreground hover:text-foreground"
                                title="Configurar IA deste atendente"
                              >
                                <Sliders className="h-3.5 w-3.5" />
                                <span>Configurar IA</span>
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Compact Attendants Management Strip (Admin only) */}
                    {isAdmin && agents.length > 0 && (
                      <div className="pt-2 border-t border-border/40 space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Atendentes Cadastrados ({agents.length})
                        </p>
                        <div className="space-y-1.5">
                          {agents.map((agent: any) => {
                            const anyActive = connectionOverview.some(
                              (c) => c.attendant?.key === agent.key && c.aiActive
                            ) || agent.active !== false;
                            return (
                              <div
                                key={agent.key}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/40 px-3 py-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-xs font-semibold text-foreground truncate">{agent.name}</span>
                                  <span className="text-[11px] text-muted-foreground truncate">
                                    ({agent.role || "Especialista"})
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={pendingAgent !== null}
                                    onClick={() => handleToggleActive(agent)}
                                    className="h-7 px-2 rounded-lg text-[11px] gap-1 border-border/60"
                                  >
                                    {anyActive ? <Pause className="h-3 w-3 text-amber-400" /> : <Play className="h-3 w-3 text-emerald-400" />}
                                    <span>{anyActive ? "Pausar tudo" : "Ativar tudo"}</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setAvatarEditorAgent(agent)}
                                    className="h-7 px-2 rounded-lg text-[11px] gap-1 border-emerald-500/40 text-emerald-300"
                                  >
                                    <TShirt className="h-3 w-3" />
                                    <span>Avatar Studio</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleDuplicate(agent)}
                                    className="h-7 w-7 p-0 rounded-lg border-border/60 text-muted-foreground hover:text-foreground"
                                    title="Duplicar atendente"
                                  >
                                    <Copy className="h-3 w-3" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleDelete(agent)}
                                    className="h-7 w-7 p-0 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                    title="Excluir atendente"
                                  >
                                    <Trash className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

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
              <div data-testid="attendant-details-panel" className="space-y-4">
                {/* Dados & Evolução da Atendente Selecionada (visíveis ao clicar na atendente) */}
                <div className="p-4 rounded-2xl border border-emerald-500/25 bg-card/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Dados de IA</span>
                      <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-300 bg-emerald-500/10">
                        {previewAgent.name}
                      </Badge>
                      {isAdmin && (
                        <select
                          aria-label="Escopo dos Dados de IA"
                          value={metricsScopeFilter}
                          onChange={(e) => setMetricsScopeFilter(e.target.value)}
                          className="h-7 rounded-lg border border-border bg-background/80 px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                        >
                          <option value="all">Todos</option>
                          {sessions.map((sess: any) => {
                            const sid = sess.sessionId || sess.id;
                            const label = sess.sessionName || sess.name || sid;
                            const phone = sess.phone_number || sess.phone;
                            return (
                              <option key={`session:${sid}`} value={`session:${sid}`}>
                                WhatsApp: {label}{phone ? ` (${phone})` : ""}
                              </option>
                            );
                          })}
                          {agents.map((ag: any) => (
                            <option key={`agent:${ag.key}`} value={`agent:${ag.key}`}>
                              Atendente: {ag.name}
                            </option>
                          ))}
                        </select>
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
                    const providerBadgeLabel = resolvedMetrics?.providerLabel || "API Platform";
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

                  {/* Fila de Perguntas Sem Resposta da Atendente */}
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
                          • Evolução de {previewAgent.name}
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
                </div>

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
                              API Platform (mensagens, transcrição e áudio) e cofre AES-256.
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

                    {/* Card 5: Chat de Testes ao Vivo */}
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
                              <span>5. Testes ao Vivo</span>
                              <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10 uppercase">
                                Simulação Real
                              </Badge>
                            </CardTitle>
                            <CardDescription className="text-[11px] text-muted-foreground truncate">
                              Converse ao vivo para validar respostas, timer de latência e tokens gastos.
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
            ) : null}
          </>
        )}
      </main>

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

