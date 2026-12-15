/* apiService — FIX applied 2026-05-25T16:59 — error:null guard */
import { AuthSessionChangedError, assertRequestAuthScope, getCache, getRequestAuthScope, invalidateCache, setCache } from "@/core/lib/requestCache";
import { buildApiHeaders } from "@/core/lib/apiGuard";
import { reportFrontendIssue } from "@/core/runtime/services/frontendHealthService";
import { slog } from "@/core/runtime/logs/structuredLogger";
import { notify } from "@/core/services/notifyService";
import { API_BASE_URL, API_ORIGIN } from "@/core/lib/backendConfig";
import { ADMIN_AUTH_CHANGED_EVENT, clearAdminAuthSession, loadAdminAuthSession } from "@/core/lib/adminAuthSession";
import { generateUuid } from "@/core/lib/utils";
import axios from "axios";

export { API_ORIGIN };

const CACHE_TTL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 45_000;
const MAX_GET_RETRIES = 3;
const INITIAL_BACKOFF_MS = 700;
const ENDPOINT_404_COOLDOWN_MS = 120_000;

const unavailableGetEndpoints = new Map<string, number>();
const pendingGetRequests = new Map<string, Promise<unknown>>();

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: REQUEST_TIMEOUT_MS,
});

function resolveApiErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const payload = error.response?.data;
    if (typeof payload === "string" && payload.trim()) return payload;
    if (payload && typeof payload === "object") {
      const detail = (payload as Record<string, unknown>).message ?? (payload as Record<string, unknown>).error;
      if (typeof detail === "string" && detail.trim()) return detail;
    }

    if (error.code === "ECONNABORTED") return "A API demorou para responder. Tente novamente.";
    if (!error.response) return "Sem conexão com o backend no momento.";
    return `Falha na API (${error.response.status}).`;
  }

  return error instanceof Error ? error.message : "Erro inesperado de comunicação com API.";
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.code === "ERR_CANCELED") return Promise.reject(error);
    const message = resolveApiErrorMessage(error);
    notify.error(message);

    if (message.toLowerCase().includes("demorou") || message.toLowerCase().includes("timeout")) {
      reportFrontendIssue({
        type: "api_timeout",
        message,
        service: "axios-interceptor",
        level: "warning",
      });
    } else {
      reportFrontendIssue({
        type: "unexpected_error",
        message,
        service: "axios-interceptor",
        level: "error",
      });
    }

    return Promise.reject(error);
  },
);

function resolveAxiosEndpoint(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  const normalized = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  return normalized.startsWith("/api/") ? normalized.slice(4) : normalized;
}

const recentRequests = new Map<string, { at: number; promise: Promise<unknown> }>();

function dedupeRequest<T>(key: string, load: () => Promise<T>, windowMs = 3000): Promise<T> {
  const now = Date.now();
  const cached = recentRequests.get(key);
  if (cached && now - cached.at < windowMs) return cached.promise as Promise<T>;
  const promise = load();
  recentRequests.set(key, { at: now, promise });
  promise.catch(() => recentRequests.delete(key));
  return promise;
}

export type PixKeyType = "cpf" | "cnpj" | "phone" | "email" | "evp";

export interface StorePixSettingsInput {
  enabled: boolean;
  keyType: PixKeyType;
  key: string;
  merchantName: string;
  merchantCity: string;
}

export interface StorePixSettings extends StorePixSettingsInput {
  updatedAt: string | null;
}

export type StorePixPayloadResponse =
  | { configured: false; storeId: string | null }
  | { configured: true; storeId: string; pix: StorePixSettings; payload: string; amount: number | null };

export interface Conversation {
  name?: string;
  contactPhone?: string;
  unreadCount?: number;
  id: string;
  chatId?: string;
  companyId?: string;
  contactId?: string;
  sessionId?: string;
  contactName: string;
  avatar?: string;
  isGroup?: boolean;
  lastMessage: string;
  lastMessageAt?: string | null;
  lastMessageFromMe?: boolean;
  lastMessageStatus?: ChatMessage["status"];
  updatedAt: string;
  phone: string;
  unread?: number;
  status?: "online" | "offline" | "typing" | "open" | "archived" | "pending_human" | "closed_won" | "intervencao_humana" | string;
  tags?: string[];
  whatsappLabels?: string[];
  whatsapp_labels?: string[];
  pinnedQuickReplies?: string[];
  pinned_quick_replies?: string[];
  isAI?: boolean;
  lastMessageType?: "text" | "image" | "video" | "audio" | "file" | "sticker" | "product" | "order" | string;
  aiEnabled?: boolean;
  ai_enabled?: boolean;
  ai_reactivate_at?: string | null;
  aiReactivateAt?: string | null;
  aiPausedUntil?: string | null;
  summary?: string;
  notes?: string;
  funnel_stage?: string;
  funnelStage?: string;
  controlMode?: string;
  humanActive?: boolean;
  assignedAgentName?: string;
  agent_name?: string;
  mappedPhone?: string | null;
  mapped_phone?: string | null;
  isBlocked?: boolean;
  assigned_to?: string;
  lid?: string;
  needsHuman?: boolean;
  needs_human?: boolean;
  is_pinned?: boolean;
  pinned?: boolean;
  pinned_at?: string | null;
  archived?: boolean;
  archived_at?: string | null;
  hasContextToken?: boolean;
  contextTokenMeta?: {
    version?: number;
    prunedMessagesCount?: number;
    from?: string | null;
    to?: string | null;
    byteLength?: number;
    updatedAt?: string | null;
  } | null;
}

export interface ConversationContextCapsule {
  active: boolean;
  tokenPreview: string;
  byteLength: number;
  prunedMessagesCount: number;
  from: string | null;
  to: string | null;
  intent: string;
  stage: string;
  commercial: Record<string, string>;
  facts: Record<string, { value: string; label?: string; category?: string; importance?: number }>;
  highlights: Array<{ r: "c" | "a"; d?: string; t: string }>;
  summary: string;
}

export interface ChatMessage {
  id: string;
  conversationId?: string;
  chatId?: string;
  content: string;
  text?: string;
  caption?: string;
  fromMe: boolean;
  createdAt?: string;
  timestamp?: string | number;
  status?: "pending" | "sending" | "sent" | "server_ack" | "device_ack" | "delivered" | "read" | "played" | "failed" | "retry" | "error" | "blocked" | "received";
  ack?: number;
  direction?: "incoming" | "outgoing" | string;
  phone?: string;
  sessionId?: string;
  sender?: string;
  type?: string;
  product?: any;
  isAI?: boolean;
  aiProvider?: string;
  aiModel?: string;
  aiAgentName?: string;
  aiResponseTimeMs?: number;
  aiPromptTokens?: number;
  aiCompletionTokens?: number;
  aiTotalTokens?: number;
  mediaType?: "image" | "video" | "audio" | "file" | "sticker" | "document" | "media" | "product" | "order" | "text";
  mediaPath?: string;
  mediaUrl?: string;
  url?: string;
  fileName?: string | null;
  filename?: string | null;
  mimeType?: string | null;
  mimetype?: string | null;
  emoji?: string;
  whatsappMessageId?: string | null;
  transcription?: string | null;
  analysis_json?: Record<string, any> | null;
}

export interface Contact {
  profilePicUrl?: string;
  avatarUrl?: string;
  profilePictureUrl?: string;
  profile_picture_url?: string;
  avatar?: string;
  id: string;
  name: string;
  phone: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  remoteJid?: string;
  lid?: string;
  isGroup?: boolean;
  conversationId?: string;
  sessionId?: string;
  tags?: string[];
  lead_temperature?: string;
  funnel_stage?: string;
  lastMessage?: string;
  unread?: number;
}

export interface AnalyticsSummary {
  responseRate: number;
  resolvedConversations: number;
  averageServiceTime: number;
  aiErrors: number;
  topWords: string[];
}

export interface DashboardSummaryDeal {
  id: number | string;
  name: string;
  phone: string;
  funnel_stage: string;
  lead_temperature: string;
  status: string;
  lastMessageAt: string | null;
}

export interface DashboardSummaryMappedLead {
  id: number | string;
  name: string;
  phone: string;
  mapped_phone?: string | null;
  address: string;
  ddd?: string | null;
  stateCode?: string | null;
  stateName?: string | null;
  region?: string | null;
  funnel_stage: string;
  lat: number;
  lng: number;
  hasExactCoords: boolean;
  lastMessageAt?: string | null;
}

export interface DashboardSummaryResponse {
  sessionId: string;
  dateRange: string;
  summary: {
    totalConversations: number;
    activeQueue: number;
    inboxActiveTotal?: number;
    baseArchivedTotal?: number;
    baseTotalContacts?: number;
    baseIndividualContacts?: number;
    baseGroupsCount?: number;
    contactsCount: number;
    hotLeadsCount: number;
    closedLeadsCount: number;
    temperatures: { hot: number; warm: number; cold: number };
    baseTemperatures?: { hot: number; warm: number; cold: number };
    hourlyData: Array<{ block: string; label: string; volume: number }>;
    topDeals: DashboardSummaryDeal[];
  };
  map: {
    totalMapped: number;
    preciseMappedCount?: number;
    activeStates: number;
    identifiedDdds: number;
    identifiedCities?: number;
    topRegionLabel: string;
    regionRows: Array<{ id: string; label: string; meta: string; count: number; share: number; lat?: number; lng?: number }>;
    stateRows: Array<{ id: string; label: string; meta: string; count: number; share: number; lat?: number; lng?: number }>;
    dddRows: Array<{ id: string; label: string; meta: string; count: number; share: number; lat?: number; lng?: number }>;
    cityRows?: Array<{ id: string; label: string; meta: string; count: number; share: number; lat?: number; lng?: number }>;
    points: Array<{ id: string; label: string; count: number; lat: number; lng: number }>;
    leadPins: Array<{
      id: string;
      name: string;
      phone: string;
      address: string;
      lat: number;
      lng: number;
      funnelStage: string;
      ddd?: string;
      stateCode?: string;
      stateName?: string;
      region?: string;
      city?: string;
      cep?: string;
      neighborhood?: string;
      street?: string;
      precision?: string;
      hasExactCoords?: boolean;
      conversationId?: string | number;
    }>;
    mappedLeads: DashboardSummaryMappedLead[];
  };
}

export interface MetricsSummary {
  activeSessionsCount?: number;
  messagesCount?: number;
  messagesToday?: number;
  tokensToday?: number;
  todayMessages?: number;
  totalMessages?: number;
  messages?: number;
  activeChats?: number;
  openConversations?: number;
  inboxQueue?: number;
  totalConversations?: number;
  chats?: number;
  aiResponses?: number;
  ai?: number;
  botResponses?: number;
  newLeads?: number;
  leads?: number;
  aiMemories?: number;
}

export interface AIAutomationScope {
  mode: "all" | "selected";
  sessionId: string | null;
  phones: string[];
}

export interface AIStatusResponse {
  aiOn?: boolean;
  data?: AIStatusResponse;
  enabled?: boolean;
  active?: boolean;
  status?: string;
  ai?: boolean;
  tenantId?: string;
  provider?: string | null;
  model?: string | null;
  automationScope?: AIAutomationScope | null;
  automationScopeError?: string | null;
}

export interface AILogEntry {
  id?: string | number;
  timestamp: string;
  conversationId?: string;
  provider?: string;
  model?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export type AIMetricsDatePreset = "today" | "7d" | "30d" | "all" | "custom";

export interface AIMetricsQueryOptions {
  sessionId?: string | null;
  agentKey?: string | null;
  datePreset?: AIMetricsDatePreset;
  startDate?: string;
  endDate?: string;
}

export interface AIMetricsResponse {
  data?: AIMetricsResponse;
  repliesInPeriod?: number;
  tokensInPeriod?: number;
  repliesCount?: number;
  totalTokens?: number;
  aiResponsesToday?: number;
  providerLabel?: string;
  tokensToday?: number;
  tokens30d?: number;
  tokensTotal?: number;
  promptTokensToday?: number;
  completionTokensToday?: number;
  messagesToday?: number;
  conversationsToday?: number;
  leadsToday?: number;
  tokensPerConversation?: Record<string, number>;
  memoryFacts?: number;
  aiMemories?: number;
  estimatedCostUsd?: number | null;
  estimatedCostToday?: number | null;
  avgLatencyMs?: number | null;
}

export interface OperationalReasoningPayload {
  clientWrote: string;
  understood: {
    operation: string;
    operationLabel: string;
    intent: string;
    recognizedProducts: string[];
    recognizedQuantities: Array<{ name: string; quantity: number; unitLabel: string; hasExplicitQuantity?: boolean }>;
    explicitHumanRequest?: boolean;
  };
  retrievedContext: {
    storeId: string | null;
    storeName: string;
    agentKey: string | null;
    agentName: string;
    priorCartItems: Array<{ name: string; quantity: number; lineTotal: string }>;
    delivery: Record<string, any>;
    payment: Record<string, any>;
    pendingQuestions: any[];
    rollingSummary: string;
  };
  stateDelta: {
    previousState: any;
    updatedState: any;
    addedItems: string[];
    updatedItems: string[];
    removedItems: string[];
    keptItems: string[];
    resolvedPendingQuestions?: string[];
  };
  toolsCalled: string[];
  executionTelemetry: {
    provider: string;
    model: string;
    modelsUsed?: string[];
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    latencyMs?: number;
  };
  validation: {
    authorized: boolean;
    statusLabel: string;
    reason: string;
    escalationTriggered: boolean;
    escalationReason?: string | null;
    requiresPriceValidation?: boolean;
    quoteDefinitive?: boolean;
    loopSanitized?: boolean;
    rulesApplied?: string[];
  };
  activeCartSummary?: string[];
}

export interface AIConnectionTestResult {
  analysis?: { funnel_stage?: string; tags_to_add?: string[]; address?: string; phone?: string; coordinates?: { lat: number; lng: number }; [key: string]: unknown };
  ok: boolean;
  provider?: string;
  model?: string;
  status?: string;
  response?: string;
  responseTimeMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  error?: string;
  errorCode?: string | null;
  requiresApiKey?: boolean;
  httpStatus?: number | null;
  fullPrompt?: string;
  memoriesUsed?: string;
  rulesTriggered?: string;
  needsHuman?: boolean;
  circuitBreakerTriggered?: boolean;
  learningEventCreated?: boolean;
  learningQuestion?: string;
  send_media?: { type?: string; value?: string; caption?: string };
  sendMedia?: { type?: string; value?: string; caption?: string };
  trigger_quick_reply?: string | number;
  routingMode?: string;
  credentialScope?: string;
  estimatedCostUsd?: number;
  fallbackActivated?: boolean;
  parameterWarnings?: string[];
  storeId?: string | null;
  operationalState?: any;
  operationalReasoning?: OperationalReasoningPayload | null;
  effectiveConfig?: {
    personalityId?: string;
    objectiveId?: string;
    toneId?: string;
    responseStyleId?: string;
    temperature?: number;
    maxTokens?: number;
    routingMode?: string;
    [key: string]: unknown;
  };
  quotaInfo?: {
    isAdmin?: boolean;
    isUnlimited?: boolean;
    countToday?: number;
    limitToday?: number | string;
    remainingToday?: number | string;
    balanceCredits?: number;
    canUse?: boolean;
    message?: string;
  };
}

export interface SessionInfo {
  isBanned?: boolean;
  raw?: { isBanned?: boolean; status?: string };
  id: string;
  name?: string;
  sessionName?: string;
  phone?: string;
  whatsappName?: string | null;
  whatsAppName?: string | null;
  connected?: boolean;
  status?: string;
  webhookUrl?: string | null;
  queueCount?: number;
  aiAgentName?: string | null;
  lastActivity?: string | null;
}

export interface CampaignContact {
  id: string;
  name?: string;
  phone?: string;
  status?: string;
}

export interface CampaignMessage {
  id?: string;
  type: "text" | "image" | "audio" | "video" | "file" | "document" | "sticker";
  content: string;
  mediaUrl?: string | null;
  mediaPath?: string | null;
  fileName?: string | null;
  mimetype?: string | null;
  ptt?: boolean;
  delaySeconds?: number;
}

export interface CampaignSettings {
  allowOutsideHours?: boolean;
  intervalSeconds?: number;
  pauseEvery?: number;
  pauseSeconds?: number;
  typingDelaySeconds?: number;
  startAt?: string | null;
  flowId?: string | null;
  sessionId?: string | null;
  shuffleEnabled?: boolean;
  warmupMessages?: number;
  warmupDelayMultiplier?: number;
  dailyLimit?: number | null;
  hourlyLimit?: number | null;
  randomDelayMin?: number | null;
  randomDelayMax?: number | null;
}

export interface CampaignQueue {
  items?: CampaignContact[];
  total: number;
  processed: number;
  sent: number;
  failed: number;
  paused: boolean;
}

export interface CampaignRecord {
  id: string;
  name: string;
  status: string;
  selectedContacts: CampaignContact[];
  messages: CampaignMessage[];
  settings: CampaignSettings;
  queue: CampaignQueue;
  tags: string[];
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ImproveRequest {
  customerQuestion: string;
  aiResponse: string;
  status: "closed" | "lost";
}

export interface ImproveResponse {
  suggestion?: string;
  improvedResponse?: string;
}

export interface PromptVersion {
  id?: string;
  content?: string;
  savedAt?: string;
}

export interface PromptSettings {
  prompt?: string;
  versions?: PromptVersion[];
}

export interface BusinessHoursSettings {
  openTime: string;
  closeTime: string;
  timezone: string;
  autoReplyOutsideHours: boolean;
}

export interface AbsenceMessageSettings {
  enabled: boolean;
  message: string;
}

export interface QueueSettings {
  batchSize: number;
  delaySeconds: number;
  reactivationMessage: string;
  customersWaiting?: number;
  messagesSentToday?: number;
}

export interface QueueProcessResponse {
  success?: boolean;
  messagesSent?: number;
}

export type RuntimeHealthState = "online" | "offline";

export interface RuntimeSessionHealth {
  runtime: RuntimeHealthState;
  sessions: RuntimeHealthState;
  activeSessions: number;
  totalSessions: number;
}

export interface SessionStatusResponse {
  connected: boolean;
  lastUpdate?: number;
}

export interface MemorySettings {
  enabled: boolean;
  rememberLastOrder: boolean;
  rememberPreferences: boolean;
}

export interface MemoryEntry {
  id?: string;
  contact_id: string;
  phone?: string;
  name: string;
  intent: string;
  sentiment: string;
  tags: string[];
  summary: string;
  metrics?: {
    totalMessages?: number;
    audioRequests?: number;
    [key: string]: unknown;
  };
  messages?: Array<{
    role: "user" | "assistant" | "system";
    content: string;
    timestamp?: string;
  }>;
  last_updated?: string;
}

export interface MemoryAnalytics {
  totalContacts: number;
  totalMessages: number;
  totalAudioRequests: number;
  sentiments: {
    positive: number;
    negative: number;
    neutral: number;
  };
  intents: Record<string, number>;
  topTags: Array<{ tag: string; count: number }>;
}

export interface MemoryEvolutionOverview {
  success: boolean;
  dataOrigin?: { companyId?: string; source?: string; lastUpdatedAt?: string | null };
  accumulated?: { conversationsTotal?: number; activeMemories?: number; objectionsIdentified?: number; strategiesActive?: number };
  periodMetrics?: { conversationsAnalyzed?: number; recentLearnings?: number; aiTurnsExecuted?: number; customerContinuedTurns?: number };
  pending?: { identifiedLearnings?: number; awaitingApproval?: number; totalPendingAnalysis?: number };
  applied?: { provenImprovements?: number; activePlaybooks?: number };
}

export interface CognitiveEvolutionEvent {
  id: string | number;
  title: string;
  patternType?: string;
  beforeBehavior?: string | null;
  afterBehavior?: string;
  stage: string;
  status?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CognitiveEvolutionVersion {
  id: string | number;
  reason?: string;
  version_number?: number | null;
  change_scope?: string | null;
  created_at?: string | null;
  summary?: { tone?: string | null; [key: string]: unknown } | null;
  evidence?: { distinctConversations?: number; experienceEventIds?: number[] } | null;
}

export interface CognitiveExperienceEvent {
  id: string | number;
  conversationId: string | number;
  customerUtterance?: string | null;
  intentDetected?: string | null;
  strategyApplied?: string | null;
  aiReply?: string | null;
  customerReplied?: boolean;
  humanIntervened?: boolean;
  humanCorrectionText?: string | null;
  feedbackRating?: string | null;
  feedbackCategory?: string | null;
  createdAt?: string | null;
  title: string;
}

export interface CognitiveEvolutionResponse {
  success: boolean;
  identified: CognitiveEvolutionEvent[];
  pendingApproval: CognitiveEvolutionEvent[];
  applied: CognitiveEvolutionEvent[];
  history: CognitiveEvolutionEvent[];
  versions: CognitiveEvolutionVersion[];
  events: CognitiveExperienceEvent[];
  counts: { identified: number; pendingApproval: number; applied: number; rolledBackOrRejected: number };
}

export interface AdvancedAISettings {
  temperature: number;
  maxTokens: number;
  responseDelaySeconds: number;
  autoFollowUp: boolean;
  providers?: Array<{
    id: string;
    name?: string;
    model?: string;
    active?: boolean;
  }>;
}

export interface PersistedMessagePayload {
  id: string;
  key?: { id?: string };
  conversationId?: string;
  content?: string;
  text?: string;
  fromMe?: boolean;
  sent?: boolean;
  from?: string;
  createdAt?: string;
  timestamp?: string;
  status?: "sent" | "delivered" | "read";
  caption?: string;
  mediaType?: "image" | "video" | "audio" | "file" | "sticker";
  type?: "text" | "image" | "video" | "audio" | "file" | "sticker" | "document" | "media" | "product" | "order";
  mediaPath?: string | null;
  mediaUrl?: string | null;
  url?: string | null;
}

export interface OutboundQueueItem {
  id: string;
  payload: any;
  state: "queued" | "processing" | "failed" | "dead_letter" | "completed";
  attempts: number;
  nextAttemptAt?: string;
  lastFailure?: any;
  createdAt: string;
  updatedAt: string;
}

export interface MessageSendResponse {
  success: boolean;
  messageId?: string;
  message?: any;
  error?: string;
  [key: string]: unknown;
}

type ProxyRequest = {
  endpoint: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
};

function isEndpointTemporarilyUnavailable(endpoint: string): boolean {
  const unavailableUntil = unavailableGetEndpoints.get(endpoint);
  if (!unavailableUntil) return false;

  if (Date.now() >= unavailableUntil) {
    unavailableGetEndpoints.delete(endpoint);
    return false;
  }

  return true;
}

function updateEndpointCooldown(endpoint: string) {
  unavailableGetEndpoints.set(endpoint, Date.now() + ENDPOINT_404_COOLDOWN_MS);
}

const RETRYABLE_GET_ENDPOINTS = [
  /^\/api\/health(?:\?|$)/,
  /^\/api\/system\/runtime\/status(?:\?|$)/,
  /^\/api\/session-status(?:\?|$)/,
  /^\/session-status(?:\?|$)/,
  /^\/sessions(?:\?|$)/,
  /^\/api\/conversations(?:\?|$)/,
  /^\/api\/messages(?:\/|\?|$)/,
];

type RawConversation = {
  id?: string;
  conversationId?: string;
  conversation_id?: string;
  chatId?: string;
  chat_id?: string;
  jid?: string;
  remoteJid?: string;
  remote_jid?: string;
  companyId?: string;
  company_id?: string;
  contactId?: string;
  contact_id?: string;
  sessionId?: string;
  session_id?: string;
  contactName?: string;
  name?: string;
  pushName?: string;
  avatar?: string;
  profilePictureUrl?: string;
  profile_picture_url?: string;
  isGroup?: boolean;
  lastMessage?: string;
  last_message?: string;
  lastMessageAt?: string | number | null;
  last_message_at?: string | number | null;
  updatedAt?: string;
  updated_at?: string;
  timestamp?: string | number;
  phone?: string;
  unread?: number;
  unread_count?: number;
  unreadCount?: number;
  status?: "online" | "offline" | "typing";
  tags?: string[];
  whatsappLabels?: string[];
  whatsapp_labels?: string[];
  pinnedQuickReplies?: string[];
  pinned_quick_replies?: string[];
  isAI?: boolean;
  lastMessageType?: "text" | "image" | "video" | "audio" | "file" | "sticker" | "document" | "media" | "product" | "order";
  messageType?: "text" | "image" | "video" | "audio" | "file" | "sticker" | "document" | "media" | "product" | "order";
  mediaType?: "image" | "video" | "audio" | "file" | "sticker" | "document" | "media" | "product" | "order";
  aiEnabled?: boolean;
  ai_enabled?: boolean;
  summary?: string;
  notes?: string;
  funnel_stage?: string;
  controlMode?: string;
  humanActive?: boolean;
  assigned_to?: string;
  agent_name?: string;
  assignedAgentName?: string;
  mappedPhone?: string | null;
  mapped_phone?: string | null;
  is_pinned?: boolean;
  pinned?: boolean;
  pinned_at?: string | null;
  archived?: boolean;
  archived_at?: string | null;
  hasContextToken?: boolean;
  contextTokenMeta?: {
    version?: number;
    prunedMessagesCount?: number;
    from?: string | null;
    to?: string | null;
    byteLength?: number;
    updatedAt?: string | null;
  } | null;
}

export interface ConversationContextCapsule {
  active: boolean;
  tokenPreview: string;
  byteLength: number;
  prunedMessagesCount: number;
  from: string | null;
  to: string | null;
  intent: string;
  stage: string;
  commercial: Record<string, string>;
  facts: Record<string, { value: string; label?: string; category?: string; importance?: number }>;
  highlights: Array<{ r: "c" | "a"; d?: string; t: string }>;
  summary: string;
};

type RawMessage = {
  id?: string;
  conversationId?: string;
  conversation_id?: string;
  chatId?: string;
  chat_id?: string;
  remoteJid?: string;
  jid?: string;
  content?: string;
  text?: string;
  body?: string;
  caption?: string;
  fromMe?: boolean;
  sent?: boolean;
  createdAt?: string;
  created_at?: string;
  time?: string;
  timestamp?: string | number;
  status?: "pending" | "sending" | "sent" | "server_ack" | "device_ack" | "delivered" | "read" | "played" | "failed" | "retry";
  ack?: number;
  isAI?: boolean;
  mediaType?: "image" | "video" | "audio" | "file" | "sticker" | "document" | "media" | "product" | "order";
  type?: "text" | "image" | "video" | "audio" | "file" | "sticker" | "document" | "media" | "product" | "order";
  mediaPath?: string;
  media_path?: string;
  mediaUrl?: string;
  media_url?: string;
  fileUrl?: string;
  file_url?: string;
  url?: string;
  thumbnail?: string;
  fileName?: string;
  filename?: string;
  name?: string;
  originalName?: string;
  mimeType?: string;
  mimetype?: string;
  emoji?: string;
};

const LEGACY_MEDIA_PLACEHOLDERS = new Set([
  "[image]",
  "[video]",
  "[audio]",
  "[media]",
  "[file]",
  "[document]",
  "[sticker]",
]);

function sanitizeLegacyPlaceholder(value: unknown, mediaType?: string | null): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) return "";
  if (!LEGACY_MEDIA_PLACEHOLDERS.has(normalized.toLowerCase())) return normalized;

  const normalizedType = String(mediaType ?? "").trim().toLowerCase();
  if (normalizedType === "image") return "Imagem";
  if (normalizedType === "video") return "Vídeo";
  if (normalizedType === "audio") return "Áudio";
  if (normalizedType === "sticker") return "Sticker";
  if (normalizedType === "document" || normalizedType === "file" || normalizedType === "media") return "Documento";
  return "";
}

type RawSession = {
  id?: string;
  sessionId?: string;
  session_id?: string;
  name?: string;
  sessionName?: string;
  session_name?: string;
  phone?: string;
  phoneNumber?: string;
  phone_number?: string;
  connected?: boolean;
  status?: string;
};

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const smartResponseCache = new Map<string, CacheEntry<unknown>>();
const activeRequests = new Set<AbortController>();
const SMART_CACHE_TTL_MS = 3000;

export function clearSmartCache() {
  smartResponseCache.clear();
}

function resetAuthenticatedTransport() {
  clearSmartCache();
  pendingGetRequests.clear();
  unavailableGetEndpoints.clear();
  for (const controller of activeRequests) controller.abort();
  activeRequests.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener(ADMIN_AUTH_CHANGED_EVENT, resetAuthenticatedTransport);
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === "zapai_admin_auth_session") resetAuthenticatedTransport();
  });
}

function isCacheableGetEndpoint(endpoint: string): boolean {
  return (
    endpoint.includes("/health") ||
    endpoint.includes("/session-status") ||
    endpoint.includes("/sessions") ||
    endpoint.includes("/stickers") ||
    endpoint.includes("/agents") ||
    endpoint.includes("/metrics") ||
    endpoint.includes("/ai/status") ||
    endpoint.includes("/ai/metrics") ||
    endpoint.includes("/quick-replies") ||
    endpoint.includes("/tags")
  );
}

async function executeRequest<T>({ endpoint, method, body, headers: extraHeaders, timeoutMs = REQUEST_TIMEOUT_MS }: ProxyRequest, authScope: string, signal: AbortSignal): Promise<T> {
  assertRequestAuthScope(authScope);
  if (!API_BASE_URL) {
    throw new Error("API_ORIGIN_UNAVAILABLE: configure VITE_API_URL para o backend oficial");
  }

  const normalizedEndpoint = (() => {
    if (!/^https?:\/\//i.test(endpoint)) return endpoint;

    try {
      const parsed = new URL(endpoint);
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return endpoint;
    }
  })();

  const shouldRetry = method === "GET" && RETRYABLE_GET_ENDPOINTS.some((pattern) => pattern.test(normalizedEndpoint));

  if (method === "GET" && isEndpointTemporarilyUnavailable(normalizedEndpoint)) {
    throw new Error(`HTTP_404:Endpoint temporarily unavailable (${normalizedEndpoint})`);
  }

  let attempt = 0;

  while (attempt <= MAX_GET_RETRIES) {
    try {
      assertRequestAuthScope(authScope);
      slog.info("api", `${method} ${endpoint}`, { route: endpoint });

      const apiHeaders = { ...await buildApiHeaders(normalizedEndpoint), ...(extraHeaders || {}) };
      assertRequestAuthScope(authScope);
      const correlationId = `web_${generateUuid()}`;

      const requestHeaders =
        method === "GET"
          ? {
              ...Object.fromEntries(Object.entries(apiHeaders).filter(([key]) => key.toLowerCase() !== "content-type")),
              "x-correlation-id": correlationId,
            }
          : { ...apiHeaders, "x-correlation-id": correlationId };

      slog.info("api", `trace ${correlationId}`, { route: endpoint, correlationId });

      const response = await api.request({
        url: resolveAxiosEndpoint(endpoint),
        method,
        headers: requestHeaders,
        data: method === "GET" ? undefined : body ?? {},
        timeout: timeoutMs,
        signal,
        validateStatus: () => true,
      });
      assertRequestAuthScope(authScope);

      const raw =
        typeof response.data === "string"
          ? response.data
          : response.data == null
            ? ""
            : JSON.stringify(response.data);
      const parsed = raw
        ? (() => {
            try {
              return JSON.parse(raw) as unknown;
            } catch {
              return raw;
            }
          })()
          : {};

      if (response.status < 200 || response.status >= 300) {
        const details =
          parsed && typeof parsed === "object"
            ? String((parsed as Record<string, unknown>).error ?? (parsed as Record<string, unknown>).message ?? raw ?? "Request failed")
            : String(raw || "Request failed");

        if (response.status === 401) {
          clearAdminAuthSession();
        }

        slog.apiRequest(endpoint, response.status, {
          error: details,
          suggestion: response.status === 400 ? "Verificar payload ou query params enviados" : response.status === 404 ? "Endpoint não existe no backend" : undefined,
        });

        if (response.status === 404 && method === "GET") {
          updateEndpointCooldown(normalizedEndpoint);
        }

        throw new Error(`HTTP_${response.status}:${details || "Request failed"}`);
      }

      if (parsed && typeof parsed === "object" && "error" in (parsed as Record<string, unknown>)) {
        const errorValue = (parsed as Record<string, unknown>).error;
        if (typeof errorValue === "string" && errorValue.trim()) {
          throw new Error(errorValue);
        }
      }

      slog.apiRequest(endpoint, response.status);

      // Auto-unwrap backend envelope: { success: true, data: [...] } or { ok: true, data: [...] } or { status: "success", data: [...] }
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        "data" in (parsed as Record<string, unknown>) &&
        ("success" in (parsed as Record<string, unknown>) ||
         "ok" in (parsed as Record<string, unknown>) ||
         (parsed as Record<string, unknown>).status === "success")
      ) {
        return (parsed as Record<string, unknown>).data as T;
      }

      return parsed as T;
    } catch (error) {
      if (error instanceof AuthSessionChangedError) throw error;
      if ((error as { code?: string; name?: string })?.code === "ERR_CANCELED" || (error as { name?: string })?.name === "CanceledError" || (error as { name?: string })?.name === "AbortError") {
        throw error;
      }
      const errorMessage = error instanceof Error ? error.message.toLowerCase() : "";
      // A current 401 signs its own user out. An obsolete response is rejected
      // before status handling and must never clear a newer user's login.
      if (!errorMessage.startsWith("http_401:")) assertRequestAuthScope(authScope);
      const isEndpointNotFound = errorMessage.includes("http_404") || errorMessage.includes("not found");

      if (!isEndpointNotFound) {
        slog.warn("api", `Request failed: ${endpoint}`, {
          route: endpoint,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }

      const isCorsOrFetchBlock =
        errorMessage.includes("failed to fetch") ||
        errorMessage.includes("cors") ||
        errorMessage.includes("access-control-allow-origin") ||
        errorMessage.includes("networkerror");

      const retriable =
        errorMessage.includes("timeout") ||
        errorMessage.includes("503") ||
        errorMessage.includes("502");

      const shouldAttemptAgain = shouldRetry && retriable && attempt < MAX_GET_RETRIES;
      if (shouldAttemptAgain) {
        const backoffMs = INITIAL_BACKOFF_MS * 2 ** attempt;
        await new Promise((resolve) => window.setTimeout(resolve, backoffMs));
        attempt += 1;
        continue;
      }

      if (errorMessage.includes("timeout")) {
        reportFrontendIssue({
          type: "api_timeout",
          message: `API timeout on ${endpoint}`,
          service: "backend-api",
          level: "warning",
        });
      } else if (!isCorsOrFetchBlock && !isEndpointNotFound) {
        reportFrontendIssue({
          type: "socket_disconnection",
          message: "Backend indisponível no momento. Tentando reconectar automaticamente.",
          service: "backend-api",
          level: "warning",
        });
      }

      throw error;
    }
  }

  throw new Error("Falha de comunicação com o backend");
}

function executeAuthenticatedRequest<T>(params: ProxyRequest, authScope: string): Promise<T> {
  const controller = new AbortController();
  const externalSignal = params.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  activeRequests.add(controller);
  return executeRequest<T>(params, authScope, controller.signal)
    .finally(() => {
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
      activeRequests.delete(controller);
    });
}

async function request<T>(params: ProxyRequest): Promise<T> {
  const authScope = getRequestAuthScope();
  if (params.method !== "GET") {
    clearSmartCache();
    return executeAuthenticatedRequest<T>(params, authScope);
  }

  const normalizedEndpoint = (() => {
    if (!/^https?:\/\//i.test(params.endpoint)) return params.endpoint;

    try {
      const parsed = new URL(params.endpoint);
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return params.endpoint;
    }
  })();

  const scopedEndpoint = `${normalizedEndpoint}::auth:${authScope}`;
  if (isCacheableGetEndpoint(normalizedEndpoint)) {
    const cached = smartResponseCache.get(scopedEndpoint);
    if (cached && Date.now() - cached.timestamp < SMART_CACHE_TTL_MS) {
      return cached.data as T;
    }
  }

  const requestKey = `${scopedEndpoint}::${params.timeoutMs ?? REQUEST_TIMEOUT_MS}`;
  const pending = pendingGetRequests.get(requestKey);

  if (pending) return pending as Promise<T>;

  const nextRequest = executeAuthenticatedRequest<T>(params, authScope)
    .then((result) => {
      assertRequestAuthScope(authScope);
      if (isCacheableGetEndpoint(normalizedEndpoint)) {
        smartResponseCache.set(scopedEndpoint, { data: result, timestamp: Date.now() });
      }
      return result;
    })
    .finally(() => {
      pendingGetRequests.delete(requestKey);
    });

  pendingGetRequests.set(requestKey, nextRequest);
  return nextRequest;
}

function resolvePublicUrlFromApiBase(): string {
  if (API_ORIGIN) return API_ORIGIN;
  return "";
}

function normalizeIdentifier(value: string | number | null | undefined): string | undefined {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function extractChatIdentifier(value: string | number | null | undefined): string | undefined {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return undefined;
  if (raw.includes("@g.us") || raw.includes("@lid")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 14 && !digits.startsWith("55")) return `${digits}@lid`;
  return digits || undefined;
}

export function normalizeConversation(item: RawConversation, index: number = 0): Conversation {
  const normalizedType = item.lastMessageType ?? item.messageType ?? item.mediaType ?? "text";
  const lastMessageAt = item.lastMessageAt ?? item.last_message_at ?? item.timestamp ?? item.updatedAt ?? item.updated_at ?? null;
  const contactId = normalizeIdentifier((item.contactId ?? item.contact_id) as string | number | undefined);
  const sessionId = normalizeIdentifier((item.sessionId ?? item.session_id) as string | number | undefined);
  const resolvedPhone =
    extractChatIdentifier(item.phone) ??
    extractChatIdentifier(item.chatId) ??
    extractChatIdentifier(item.chat_id) ??
    extractChatIdentifier(item.jid) ??
    extractChatIdentifier(item.remoteJid) ??
    extractChatIdentifier(item.remote_jid) ??
    "";
  const stableFallbackId = [contactId, sessionId, resolvedPhone].filter(Boolean).join("-");

  return {
    id:
      normalizeIdentifier((item.id ?? item.conversationId ?? item.conversation_id) as string | number | undefined) ??
      (stableFallbackId || `conversation-${index}`),
    chatId: normalizeIdentifier((item.chatId ?? item.chat_id ?? item.remoteJid ?? item.remote_jid) as string | number | undefined) ?? resolvedPhone,
    companyId: item.companyId ?? item.company_id,
    contactId,
    sessionId,
    contactName: (() => {
      const cName = String(item.name ?? "").trim();
      const cContact = String(item.contactName ?? "").trim();
      if (cName && (cName.length > cContact.length || cContact.length <= 2)) return cName;
      return cContact || cName || (item.pushName as string) || resolvedPhone || "Contato";
    })(),
    avatar: item.avatar ?? item.profilePictureUrl ?? item.profile_picture_url,
    isGroup: Boolean(
      item.isGroup ||
      resolvedPhone.includes("@g.us") ||
      String(item.remoteJid ?? item.remote_jid ?? item.chatId ?? item.chat_id ?? item.jid ?? "").toLowerCase().includes("@g.us")
    ),
    lastMessage: sanitizeLegacyPlaceholder(item.lastMessage ?? item.last_message ?? "", String(normalizedType)),
    lastMessageAt: lastMessageAt == null ? null : String(lastMessageAt),
    updatedAt: item.updatedAt ?? item.updated_at ?? new Date().toISOString(),
    phone: resolvedPhone,
    unread: item.unread ?? item.unread_count ?? item.unreadCount ?? 0,
    status: item.status ?? "offline",
    tags: item.tags ?? [],
    whatsappLabels: Array.isArray(item.whatsappLabels)
      ? item.whatsappLabels.map(String)
      : (Array.isArray(item.whatsapp_labels) ? item.whatsapp_labels.map(String) : []),
    pinnedQuickReplies: Array.isArray(item.pinnedQuickReplies)
      ? item.pinnedQuickReplies.map(String)
      : (Array.isArray(item.pinned_quick_replies) ? item.pinned_quick_replies.map(String) : []),
    pinned_quick_replies: Array.isArray(item.pinnedQuickReplies)
      ? item.pinnedQuickReplies.map(String)
      : (Array.isArray(item.pinned_quick_replies) ? item.pinned_quick_replies.map(String) : []),
    isAI: item.isAI ?? false,
    lastMessageType:
      normalizedType === "image" || normalizedType === "video" || normalizedType === "audio" || normalizedType === "file" || normalizedType === "sticker" || normalizedType === "document" || normalizedType === "media" || normalizedType === "product" || normalizedType === "order"
        ? (normalizedType === "document" || normalizedType === "media" ? "file" : normalizedType)
        : "text",
    aiEnabled: item.aiEnabled ?? item.ai_enabled ?? true,
    summary: item.summary ?? "",
    notes: item.notes ?? "",
    funnel_stage: item.funnel_stage,
    controlMode: item.controlMode,
    humanActive: item.humanActive,
    assignedAgentName: item.agent_name ?? item.assigned_to ?? item.assignedAgentName ?? null,
    agent_name: item.agent_name ?? item.assigned_to ?? item.assignedAgentName ?? null,
    mappedPhone: item.mappedPhone ?? item.mapped_phone ?? null,
    mapped_phone: item.mapped_phone ?? item.mappedPhone ?? null,
    is_pinned: Boolean(item.is_pinned ?? item.pinned),
    pinned: Boolean(item.is_pinned ?? item.pinned),
    pinned_at: item.pinned_at ? String(item.pinned_at) : null,
    archived: Boolean(item.archived || (item.status as unknown as string) === "archived"),
    archived_at: item.archived_at ? String(item.archived_at) : null,
  };
}

function normalizeMessage(item: RawMessage, index: number, defaultConversationId?: string): ChatMessage {
  const normalizedMediaType = item.mediaType ?? item.type ?? (item as any).media_type;
  let mediaPath = item.mediaPath ?? item.media_path;
  let mediaUrl = item.url ?? item.mediaUrl ?? item.media_url ?? item.fileUrl ?? item.file_url;

  // Prevent mixed content errors when serving over HTTPS
  if (typeof mediaUrl === "string" && mediaUrl.startsWith("http://209.50.241.22")) {
    mediaUrl = mediaUrl.replace(/^http:\/\/209\.50\.241\.22(:1000)?/, "");
  }
  if (typeof mediaPath === "string" && mediaPath.startsWith("http://209.50.241.22")) {
    mediaPath = mediaPath.replace(/^http:\/\/209\.50\.241\.22(:1000)?/, "");
  }

  const isProduct = normalizedMediaType === "product" || item.type === "product" || (item as any).media_type === "product";
  const source = `${mediaPath ?? ""} ${mediaUrl ?? ""}`.toLowerCase();
  const contentStr = String(item.content ?? item.text ?? item.body ?? item.caption ?? "").toLowerCase();

  let inferredMediaType: "image" | "video" | "audio" | "file" | "sticker" | "product" | undefined = undefined;

  if (isProduct) {
    inferredMediaType = "product";
  } else if (contentStr.includes("[image]")) {
    inferredMediaType = "image";
  } else if (contentStr.includes("[video]")) {
    inferredMediaType = "video";
  } else if (contentStr.includes("[audio]")) {
    inferredMediaType = "audio";
  } else if (contentStr.includes("[sticker]")) {
    inferredMediaType = "sticker";
  } else if (contentStr.includes("[document]") || contentStr.includes("[file]")) {
    inferredMediaType = "file";
  } else if (/\.(webp)($|\?|#)/.test(source) || source.includes("sticker")) {
    inferredMediaType = "sticker";
  } else if (/\.(png|jpe?g|gif|bmp|svg)($|\?|#)/.test(source)) {
    inferredMediaType = "image";
  } else if (/\.(mp4|mov|avi|mkv|webm|m4v)($|\?|#)/.test(source)) {
    inferredMediaType = "video";
  } else if (/\.(mp3|wav|ogg|m4a|aac|opus)($|\?|#)/.test(source)) {
    inferredMediaType = "audio";
  }

  if (!inferredMediaType) {
    if (
      normalizedMediaType === "image" ||
      normalizedMediaType === "video" ||
      normalizedMediaType === "audio" ||
      normalizedMediaType === "file" ||
      normalizedMediaType === "sticker" ||
      normalizedMediaType === "product"
    ) {
      inferredMediaType = normalizedMediaType as any;
    } else if (normalizedMediaType === "document" || normalizedMediaType === "media") {
      inferredMediaType = "file";
    } else if (mediaPath || mediaUrl) {
      inferredMediaType = "file";
    }
  }

  return {
    id: normalizeIdentifier(item.id as string | number | undefined) ?? `message-${index}`,
    conversationId: normalizeIdentifier((item.conversationId ?? item.conversation_id) as string | number | undefined) ?? defaultConversationId,
    chatId: normalizeIdentifier((item.chatId ?? item.chat_id) as string | number | undefined) ?? extractChatIdentifier(item.remoteJid ?? item.jid),
    content: sanitizeLegacyPlaceholder(item.content ?? item.text ?? item.body ?? item.caption ?? "", inferredMediaType),
    caption: item.caption,
    fromMe: item.fromMe ?? item.sent ?? false,
    createdAt: item.createdAt ?? item.created_at ?? item.time ?? (item.timestamp == null ? "" : String(item.timestamp)),
    timestamp: item.timestamp ?? item.time ?? item.createdAt ?? item.created_at,
    status: item.status ?? "sent",
    isAI: item.isAI ?? false,
    mediaType: inferredMediaType,
    mediaPath,
    mediaUrl,
    url: mediaUrl ?? mediaPath,
    fileName: item.fileName ?? item.filename ?? item.name ?? item.originalName ?? null,
    filename: item.filename ?? item.fileName ?? item.name ?? item.originalName ?? null,
    mimeType: item.mimeType ?? item.mimetype ?? null,
    mimetype: item.mimetype ?? item.mimeType ?? null,
    emoji: item.emoji,
  };
}

function withQuery(endpoint: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  });
  const queryString = query.toString();
  return queryString ? `${endpoint}?${queryString}` : endpoint;
}

function normalizeSessionName(name: string): string {
  return name.trim().replace(/\s+/g, "_").toLowerCase();
}

function normalizeSessionInfo(item: RawSession, index: number): SessionInfo {
  const sessionName = item.name ?? item.sessionName ?? item.session_name;
  const rawId = normalizeIdentifier((item.sessionId ?? item.session_id ?? item.id) as string | number | undefined);
  // Session names are display labels and may differ from the registry key used
  // by backend routes. Always preserve the real session id when it is present.
  const identifier = normalizeSessionName(rawId ?? sessionName ?? `session-${index}`);

  return {
    id: identifier,
    name: sessionName ?? identifier,
    phone: item.phone ?? item.phoneNumber ?? item.phone_number,
    connected: item.connected,
    status: item.status,
    webhookUrl: (item as any).webhookUrl || null,
    queueCount: (item as any).queueCount || 0,
    aiAgentName: (item as any).aiAgentName || null,
    lastActivity: (item as any).lastActivity || null,
  };
}

function normalizeCampaignContact(item: unknown, index: number): CampaignContact {
  const raw = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
  const id = normalizeIdentifier((raw.id ?? raw.contactId ?? raw.contact_id ?? raw.phone) as string | number | undefined) ?? `contact-${index}`;
  return {
    id,
    name: typeof raw.name === "string" ? raw.name : typeof raw.contactName === "string" ? raw.contactName : undefined,
    phone: typeof raw.phone === "string" ? raw.phone : undefined,
    status: typeof raw.status === "string" ? raw.status : undefined,
  };
}

function normalizeCampaignMessage(item: unknown, index: number): CampaignMessage {
  const raw = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
  const type = String(raw.type ?? "text").trim().toLowerCase();
  return {
    id: typeof raw.id === "string" ? raw.id : `message-${index}`,
    type: type === "image" || type === "audio" || type === "video" || type === "file" || type === "document" || type === "sticker" ? type : "text",
    content: String(raw.content ?? raw.text ?? raw.caption ?? "").trim(),
    mediaUrl: typeof raw.mediaUrl === "string" ? raw.mediaUrl : typeof raw.media_url === "string" ? raw.media_url : typeof raw.mediaPath === "string" ? raw.mediaPath : null,
    mediaPath: typeof raw.mediaPath === "string" ? raw.mediaPath : typeof raw.mediaUrl === "string" ? raw.mediaUrl : typeof raw.media_url === "string" ? raw.media_url : null,
    fileName: typeof raw.fileName === "string" ? raw.fileName : typeof raw.filename === "string" ? raw.filename : null,
    mimetype: typeof raw.mimetype === "string" ? raw.mimetype : typeof raw.mimeType === "string" ? raw.mimeType : null,
    ptt: raw.ptt === true,
    delaySeconds: Number(raw.delaySeconds ?? raw.delay_seconds ?? 0),
  };
}

function normalizeCampaignRecord(item: unknown, index: number): CampaignRecord {
  const raw = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
  const selectedContacts = Array.isArray(raw.selectedContacts)
    ? raw.selectedContacts.map(normalizeCampaignContact)
    : Array.isArray(raw.selected_contacts)
      ? raw.selected_contacts.map(normalizeCampaignContact)
      : [];
  const messages = Array.isArray(raw.messages) ? raw.messages.map(normalizeCampaignMessage) : [];
  const settingsRaw = raw.settings && typeof raw.settings === "object" ? (raw.settings as Record<string, unknown>) : {};
  const queueRaw = raw.queue && typeof raw.queue === "object" ? (raw.queue as Record<string, unknown>) : {};

  return {
    id: String(raw.id ?? `campaign-${index}`),
    name: String(raw.name ?? "Nova campanha").trim(),
    status: String(raw.status ?? "draft").trim(),
    selectedContacts,
    messages,
    settings: {
      intervalSeconds: Number(settingsRaw.intervalSeconds ?? raw.intervalSeconds ?? 10),
      pauseEvery: Number(settingsRaw.pauseEvery ?? raw.pauseEvery ?? 10),
      pauseSeconds: Number(settingsRaw.pauseSeconds ?? raw.pauseSeconds ?? 60),
      typingDelaySeconds: Number(settingsRaw.typingDelaySeconds ?? raw.typingDelaySeconds ?? 3),
      startAt: typeof settingsRaw.startAt === "string" ? settingsRaw.startAt : typeof settingsRaw.scheduledAt === "string" ? settingsRaw.scheduledAt : typeof raw.scheduledFor === "string" ? raw.scheduledFor : null,
      flowId: typeof settingsRaw.flowId === "string" ? settingsRaw.flowId : null,
      sessionId: typeof settingsRaw.sessionId === "string" ? settingsRaw.sessionId : null,
      shuffleEnabled: Boolean(settingsRaw.shuffleEnabled ?? true),
      warmupMessages: Number(settingsRaw.warmupMessages ?? 5),
      warmupDelayMultiplier: Number(settingsRaw.warmupDelayMultiplier ?? 3),
      dailyLimit: settingsRaw.dailyLimit === null || settingsRaw.dailyLimit === undefined ? null : Number(settingsRaw.dailyLimit),
      hourlyLimit: settingsRaw.hourlyLimit === null || settingsRaw.hourlyLimit === undefined ? null : Number(settingsRaw.hourlyLimit),
      randomDelayMin: settingsRaw.randomDelayMin === null || settingsRaw.randomDelayMin === undefined ? null : Number(settingsRaw.randomDelayMin),
      randomDelayMax: settingsRaw.randomDelayMax === null || settingsRaw.randomDelayMax === undefined ? null : Number(settingsRaw.randomDelayMax),
    },
    queue: {
      total: Number(queueRaw.total ?? selectedContacts.length ?? 0),
      processed: Number(queueRaw.processed ?? 0),
      sent: Number(queueRaw.sent ?? raw.sent ?? 0),
      failed: Number(queueRaw.failed ?? 0),
      paused: Boolean(queueRaw.paused ?? false),
    },
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    startedAt: typeof raw.startedAt === "string" ? raw.startedAt : null,
    completedAt: typeof raw.completedAt === "string" ? raw.completedAt : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : undefined,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

function parseSessionStatusPayload(payload: unknown): RawSession[] {
  if (Array.isArray(payload)) return payload as RawSession[];
  if (!payload || typeof payload !== "object") return [];
  const raw = payload as Record<string, unknown>;
  const candidates = [raw.sessions, raw.data, raw.items, raw.results];
  const list = candidates.find((item) => Array.isArray(item));
  return Array.isArray(list) ? (list as RawSession[]) : [];
}

function resolveConnectedFromStatusPayload(payload: unknown): boolean | null {
  if (!payload || typeof payload !== "object") return null;
  const raw = payload as Record<string, unknown>;

  if (typeof raw.connected === "boolean") return raw.connected;

  if (typeof raw.status === "string") {
    const normalized = raw.status.toLowerCase();
    if (["connected", "online", "active", "open", "running"].includes(normalized)) return true;
    if (["disconnected", "offline", "inactive", "closed", "stopped"].includes(normalized)) return false;
  }

  const data = raw.data;
  if (data && typeof data === "object") {
    const nested = data as Record<string, unknown>;
    if (typeof nested.connected === "boolean") return nested.connected;
    if (typeof nested.status === "string") {
      const normalized = nested.status.toLowerCase();
      if (["connected", "online", "active", "open", "running"].includes(normalized)) return true;
      if (["disconnected", "offline", "inactive", "closed", "stopped"].includes(normalized)) return false;
    }
  }

  return null;
}

function isSessionConnected(session: SessionInfo): boolean {
  const normalizedStatus = (session.status ?? "").toLowerCase();
  return Boolean(session.connected || ["connected", "online", "active", "open", "running"].includes(normalizedStatus));
}

function resolveRuntimeFromHealthPayload(payload: unknown): RuntimeHealthState {
  if (!payload || typeof payload !== "object") return "offline";
  return "online";
}

function is404Error(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return message.includes("http_404") || message.includes("not found");
}

export const apiService = {
  async getHealth() {
    return dedupeRequest("health", () => request<any>({ endpoint: "/api/health", method: "GET" }));
  },

  async getAdminUsers(): Promise<{ id: number; username: string; email: string | null; role: string }[]> {
    const res = await request<{ ok: boolean; data: any[] }>({
      endpoint: "/api/admin/users",
      method: "GET",
    });
    return res?.data ?? [];
  },

  async getCompanyEntitlements(headers?: Record<string, string>): Promise<{ company: { id: string; name: string; responsible_name?: string | null }; legacyAccess: boolean; modules: string[]; numberLimit: number | null; license: { plan: string; expires_at: string | null } | null }> {
    return request({ endpoint: "/api/company/entitlements", method: "GET", headers });
  },

  async updateCompanyProfile(payload: { name: string; responsibleName: string }, headers?: Record<string, string>): Promise<{ company: { id: string; name: string; responsible_name: string | null } }> {
    return request({ endpoint: "/api/company", method: "PATCH", body: payload, headers });
  },

  async redeemCompanyLicense(token: string, headers?: Record<string, string>): Promise<{ redeemed: boolean; licenseId: number }> {
    return request({ endpoint: "/api/licenses/redeem", method: "POST", body: { token }, headers });
  },

  async updateAdminUser(id: number, payload: { email?: string; role?: string; password?: string }): Promise<any> {
    const res = await request<{ ok: boolean; data: any }>({
      endpoint: `/api/admin/users/${id}`,
      method: "PATCH",
      body: payload,
    });
    return res?.data;
  },

  async createAdminUser(payload: { username: string; email?: string; password: string; role?: string }): Promise<any> {
    const res = await request<{ ok: boolean; data: any }>({ endpoint: "/api/admin/users", method: "POST", body: payload });
    return res?.data;
  },

  async deleteAdminUser(id: number): Promise<any> {
    const res = await request<{ ok: boolean; data: any }>({ endpoint: `/api/admin/users/${id}`, method: "DELETE" });
    return res?.data;
  },

  async getUserModulePermissions(id: number): Promise<Array<{ module: string; enabled: boolean }>> {
    const res = await request<{ userId: number; permissions: Array<{ module: string; enabled: boolean }> }>({ endpoint: `/api/company/users/${id}/modules`, method: "GET" });
    return res?.permissions ?? [];
  },

  async getCompanyUserModulePermissions(headers?: Record<string, string>): Promise<Array<{ user_id: number; module: string; enabled: boolean }>> {
    const res = await request<{ permissions: Array<{ user_id: number; module: string; enabled: boolean }> }>({ endpoint: "/api/company/users/modules", method: "GET", headers });
    return res?.permissions ?? [];
  },

  async setUserModulePermission(id: number, module: "inbox" | "contacts" | "campaigns", enabled: boolean, headers?: Record<string, string>): Promise<void> {
    await request({ endpoint: `/api/company/users/${id}/modules/${module}`, method: "PUT", body: { enabled }, headers });
  },

  async getPublicUrl() {
    const cacheKey = "public-url";
    const cached = getCache<{ publicUrl: string }>(cacheKey);
    if (cached?.publicUrl?.trim()) return cached;

    const resolved = { publicUrl: resolvePublicUrlFromApiBase() };
    setCache(cacheKey, resolved, CACHE_TTL_MS);
    return resolved;
  },

  async getRuntimeSessionHealth(): Promise<RuntimeSessionHealth> {
    const [healthResult, runtimeStatusResult, sessionsStatusResult] = await Promise.allSettled([
      (async () => {
        const candidates = ["/api/health"];
        for (const endpoint of candidates) {
          try {
            return await request<Record<string, unknown>>({ endpoint, method: "GET" });
          } catch (error) {
            if (!is404Error(error)) throw error;
          }
        }
        throw new Error("HTTP_404:No runtime endpoint configured");
      })(),
      Promise.resolve<Record<string, unknown>>({}),
      (async () => {
        const sessionEndpoints = ["/api/session-status"];
        for (const endpoint of sessionEndpoints) {
          try {
            return await request<unknown>({ endpoint, method: "GET" });
          } catch {
            // try next endpoint
          }
        }
        throw new Error("Falha ao obter status das sessões");
      })(),
    ]);

    const runtimePayload =
      healthResult.status === "fulfilled"
        ? healthResult.value
        : runtimeStatusResult.status === "fulfilled"
          ? runtimeStatusResult.value
          : null;

    const runtime =
      runtimePayload
        ? resolveRuntimeFromHealthPayload(runtimePayload)
        : "offline";

    const sessions =
      sessionsStatusResult.status === "fulfilled"
        ? parseSessionStatusPayload(sessionsStatusResult.value).map(normalizeSessionInfo)
        : [];

    const safeSessions = Array.isArray(sessions) ? sessions : [];
    let totalSessions = safeSessions.length;
    let activeSessions = safeSessions.filter((s) => s && isSessionConnected(s)).length;

    if (sessionsStatusResult.status === "fulfilled" && totalSessions === 0) {
      const connected = resolveConnectedFromStatusPayload(sessionsStatusResult.value);
      if (connected !== null) {
        totalSessions = 1;
        activeSessions = connected ? 1 : 0;
      }
    }

    if (totalSessions === 0 && healthResult.status === "fulfilled") {
      const healthData = healthResult.value as Record<string, unknown>;
      const data = (healthData.data ?? healthData) as Record<string, unknown>;
      const system = (data.system ?? data) as Record<string, unknown>;
      const sessionsInfo = system.sessions as Record<string, unknown> | undefined;
      const whatsapp = system.whatsapp as Record<string, unknown> | undefined;

      if (sessionsInfo) {
        totalSessions = Number(sessionsInfo.total ?? 0) || 0;
        activeSessions = Number(sessionsInfo.connected ?? 0) || 0;
      }
      if (totalSessions === 0 && whatsapp?.connected) {
        totalSessions = 1;
        activeSessions = 1;
      }
    }

    const sessionState: RuntimeHealthState =
      activeSessions > 0 ? "online" : "offline";

    return {
      runtime,
      sessions: sessionState,
      activeSessions,
      totalSessions,
    };
  },

  async getSessionStatus(): Promise<SessionStatusResponse> {
    const payload = await request<unknown>({ endpoint: "/api/session-status", method: "GET" });

    if (Array.isArray(payload)) {
      const sessions = payload.map((item, index) => normalizeSessionInfo((item ?? {}) as RawSession, index));
      return {
        connected: sessions.some(isSessionConnected),
        lastUpdate: Date.now(),
      };
    }

    if (payload && typeof payload === "object") {
      const raw = payload as Record<string, unknown>;
      const connectedFromStatus = resolveConnectedFromStatusPayload(raw);
      if (connectedFromStatus !== null) {
        return {
          connected: connectedFromStatus,
          lastUpdate: typeof raw.lastUpdate === "number" ? raw.lastUpdate : Date.now(),
        };
      }

      const sessions = parseSessionStatusPayload(raw).map(normalizeSessionInfo);
      if (sessions.length > 0) {
        return {
          connected: sessions.some(isSessionConnected),
          lastUpdate: Date.now(),
        };
      }
    }

    return { connected: false, lastUpdate: Date.now() };
  },

  async getConversations(forceRefresh = false, options?: { limit?: number; offset?: number; sessionId?: string; search?: string; filter?: string }) {
    const authScope = getRequestAuthScope();
    const normalizedSessionId = String(options?.sessionId ?? "").trim();
    const normalizedSearch = String(options?.search ?? "").trim();
    const normalizedFilter = String(options?.filter ?? "").trim();
    const cacheKey = [
      "conversations",
      options?.limit ? `limit:${options.limit}` : "",
      Number.isFinite(options?.offset) ? `offset:${options?.offset}` : "",
      normalizedSessionId ? `session:${normalizedSessionId}` : "",
      normalizedSearch ? `search:${encodeURIComponent(normalizedSearch)}` : "",
      normalizedFilter ? `filter:${normalizedFilter}` : "",
    ].filter(Boolean).join(":");
    if (!forceRefresh) {
      const cached = getCache<Conversation[]>(cacheKey, authScope);
      if (cached) return cached;
    }

    const endpoints = [withQuery("/api/conversations", {
      limit: options?.limit,
      offset: options?.offset,
      sessionId: normalizedSessionId,
      search: normalizedSearch,
      filter: normalizedFilter || undefined,
    })];

    let normalized: Conversation[] = [];
    let lastError: unknown = new Error("Falha ao carregar conversas");
    for (const endpoint of endpoints) {
      try {
        const data = await request<RawConversation[]>({ endpoint, method: "GET" });
        normalized = Array.isArray(data) ? data.map(normalizeConversation) : [];
        break;
      } catch (error) {
        lastError = error;
        if (!is404Error(error)) throw error;
      }
    }

    if (normalized.length === 0 && lastError instanceof Error && is404Error(lastError)) {
      return [];
    }

    setCache(cacheKey, normalized, CACHE_TTL_MS, authScope);
    return normalized;
  },

  async getConversationCounts(options?: { sessionId?: string }) {
    const normalizedSessionId = String(options?.sessionId ?? "").trim();
    const endpoint = withQuery("/api/conversations/counts", { sessionId: normalizedSessionId || undefined });
    return request<{ total: number; active: number; archived: number; unread: number; ai_active: number }>({
      endpoint,
      method: "GET",
    });
  },

  async markConversationRead(conversationId: string) {
    const endpoint = `/api/conversations/${encodeURIComponent(conversationId)}/read`;
    const response = await request<{ success: boolean }>({ endpoint: endpoint, method: "POST" });
    invalidateCache("conversations");
    return response;
  },

  async syncConversationHistory(conversationId: string) {
    const endpoint = `/api/conversations/${encodeURIComponent(conversationId)}/sync-history`;
    return request<{ success: boolean; chatJid?: string; requestedKey?: string; message?: string }>({
      endpoint,
      method: "POST",
    });
  },

  async getMessages(conversationId: string, options?: { limit?: number; before?: string | number; beforeId?: string }) {
    const primaryEndpoint = withQuery(`/api/conversations/${encodeURIComponent(conversationId)}/messages`, {
      limit: options?.limit,
      before: options?.before,
      beforeId: options?.beforeId,
    });

    const data = await request<RawMessage[] | { messages?: RawMessage[]; data?: RawMessage[] | { messages?: RawMessage[] } }>({ endpoint: primaryEndpoint, method: "GET" });
    const nestedData = !Array.isArray(data) && data?.data ? data.data : null;
    const entries = Array.isArray(data)
      ? data
      : Array.isArray(data?.messages)
        ? data.messages
        : Array.isArray(nestedData)
          ? nestedData
          : nestedData && typeof nestedData === "object" && Array.isArray(nestedData.messages)
            ? nestedData.messages
            : [];
    return entries.map((item, index) => normalizeMessage(item, index, String(conversationId)));
  },

  async getStickers(): Promise<{ id: string; url: string; name: string }[]> {
    const res = await request<{ stickers: any[]; success: boolean }>({
      endpoint: "/api/stickers",
      method: "GET",
    });
    return res?.stickers ?? [];
  },

  async sendMessage(payload: { phone: string; chatId?: string; text: string; conversationId?: string; contactId?: string; sessionId?: string; requestId?: string }) {
    const response = await request<MessageSendResponse>({ endpoint: "/api/send-message", method: "POST", body: payload, timeoutMs: 45000 });
    invalidateCache("conversations");
    return response;
  },

  async sendMediaMessage(payload: {
    phone: string;
    chatId?: string;
    caption?: string;
    fileName: string;
    mimeType: string;
    mediaType: "image" | "video" | "audio" | "file" | "sticker" | "product" | "catalog";
    ptt?: boolean;
    dataBase64?: string;
    mediaPath?: string;
    title?: string;
    price?: number | string;
    productId?: string;
    description?: string;
    conversationId?: string;
    contactId?: string;
    sessionId?: string;
    requestId?: string;
  }) {
    const normalizedCaption = (payload.caption ?? "").trim();
    const normalizedBase64 = String(payload.dataBase64 ?? "").trim();
    const normalizedPhone = extractChatIdentifier(payload.phone) ?? "";
    const normalizedChatId = extractChatIdentifier(payload.chatId ?? payload.phone) ?? normalizedPhone;

    if (!normalizedBase64 && !payload.mediaPath) {
      throw new Error("Arquivo de mídia inválido. Tente selecionar o arquivo novamente.");
    }

    if (!normalizedPhone) {
      throw new Error("Telefone inválido para envio de mídia.");
    }

    const mediaTypeMap: Record<string, "image" | "video" | "audio" | "document" | "sticker" | "product"> = {
      image: "image",
      video: "video",
      audio: "audio",
      file: "document",
      sticker: "sticker",
      product: "product",
      catalog: "product",
    };
    const mappedType = mediaTypeMap[payload.mediaType] ?? (payload.mediaType === "product" ? "product" : "document");

    const requestBody: Record<string, unknown> = {
      chatId: normalizedChatId.includes("@") ? normalizedChatId : `${normalizedChatId}@s.whatsapp.net`,
      type: mappedType,
      file: normalizedBase64 || undefined,
      mediaPath: payload.mediaPath || `upload://${payload.fileName}`,
      caption: normalizedCaption,
      fileName: payload.fileName,
      mimeType: payload.mimeType,
      mimetype: payload.mimeType,
      ptt: payload.ptt !== undefined ? payload.ptt : mappedType === "audio",
      title: payload.title,
      price: payload.price,
      productId: payload.productId,
      description: payload.description,
      conversationId: payload.conversationId,
      contactId: payload.contactId,
      sessionId: payload.sessionId,
      requestId: payload.requestId,
    };

    const candidateEndpoints = ["/api/send-media", "/send-media"];
    let lastError: unknown = new Error("Falha ao enviar mídia");

    for (const endpoint of candidateEndpoints) {
      try {
        const response = await request<MessageSendResponse>({
          endpoint,
          method: "POST",
          body: requestBody,
          timeoutMs: 45_000,
        });
        invalidateCache("conversations");
        return response;
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message.toLowerCase() : "";
        const recoverableError =
          message.includes("404") ||
          message.includes("route not found") ||
          message.includes("cannot post") ||
          message.includes("<!doctype") ||
          message.includes("413") ||
          message.includes("request entity too large") ||
          message.includes("request_error");

        if (!recoverableError) {
          throw error;
        }
      }
    }

    throw lastError;
  },

  async getContacts(forceRefresh = false, sessionId?: string | null, scope: "recent" | "all" = "recent") {
    const authScope = getRequestAuthScope();
    const cleanSession = sessionId ? String(sessionId).trim() : null;
    const normalizedScope = scope === "all" ? "all" : "recent";
    const cacheKey = cleanSession ? `contacts:${cleanSession}:${normalizedScope}` : `contacts:${normalizedScope}`;
    if (!forceRefresh) {
      const cached = getCache<Contact[]>(cacheKey, authScope);
      if (cached) return cached;
    }

    const params = new URLSearchParams();
    if (cleanSession) params.set("sessionId", cleanSession);
    params.set("scope", normalizedScope);
    params.set("limit", "25000");
    const data = await request<Contact[]>({ endpoint: `/api/contacts?${params.toString()}`, method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  deleteContact(id: string) {
    return request<{ success: boolean }>({
      endpoint: `/api/contacts/${id}`,
      method: "DELETE",
    });
  },

  getAnalytics: (sessionId?: string | null) =>
    request<AnalyticsSummary>({
      endpoint: `/api/analytics${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ""}`,
      method: "GET",
    }),

  async getDashboardSummary(params?: {
    sessionId?: string | null;
    dateRange?: string;
    startDate?: string;
    endDate?: string;
    timeStart?: string;
    timeEnd?: string;
  }) {
    const endpoint = withQuery("/api/analytics/dashboard-summary", {
      sessionId: params?.sessionId && params.sessionId !== "all" ? params.sessionId : undefined,
      dateRange: params?.dateRange || undefined,
      startDate: params?.startDate || undefined,
      endDate: params?.endDate || undefined,
      timeStart: params?.timeStart || undefined,
      timeEnd: params?.timeEnd || undefined,
    });
    return request<DashboardSummaryResponse>({ endpoint, method: "GET" });
  },

  async recalculateCustomerGeo(sessionId?: string | null) {
    return request<{
      ok: boolean;
      totalProcessed: number;
      upgradedCount: number;
      byPrecision: Record<string, number>;
    }>({
      endpoint: "/api/analytics/recalculate-geo",
      method: "POST",
      body: {
        sessionId: sessionId && sessionId !== "all" ? sessionId : undefined,
      },
    });
  },

  async getMetrics(sessionId?: string | null, window?: { start: string; end: string }) {
    const params = new URLSearchParams();
    if (sessionId) params.set('sessionId', sessionId);
    if (window) { params.set('start', window.start); params.set('end', window.end); }
    const queryParam = params.size ? `?${params.toString()}` : "";
    const candidateEndpoints = [`/api/metrics${queryParam}`];
    let lastError: unknown = new Error("Falha ao carregar métricas");

    for (const endpoint of candidateEndpoints) {
      try {
        const data = await request<MetricsSummary & Record<string, unknown>>({ endpoint, method: "GET" });
        if (endpoint.includes("admin/master/overview") || endpoint.includes("/api/dashboard")) {
          const raw = data as Record<string, unknown>;
          const metrics = (raw.metrics ?? raw.data ?? raw) as Record<string, unknown>;
          return {
            messagesToday: Number(metrics.messagesToday ?? metrics.todayMessages ?? metrics.totalMessages ?? metrics.messages ?? 0),
            activeChats: Number(metrics.activeChats ?? metrics.chats ?? metrics.onlineUsers ?? 0),
            aiResponses: Number(metrics.aiResponses ?? metrics.ai ?? metrics.botResponses ?? 0),
            newLeads: Number(metrics.newLeads ?? metrics.leads ?? 0),
          } as MetricsSummary;
        }

        return data;
      } catch (error) {
        lastError = error;
        if (!is404Error(error)) throw error;
      }
    }

    try {
      const health = await request<Record<string, unknown>>({ endpoint: `/api/health${queryParam}`, method: "GET" });
      const data = (health as Record<string, unknown>).data as Record<string, unknown> | undefined;
      const system = (data?.system ?? data) as Record<string, unknown> | undefined;
      const metrics = system?.metrics as Record<string, unknown> | undefined;
      const sessions = system?.sessions as Record<string, unknown> | undefined;
      if (metrics || sessions) {
        return {
          totalMessages: Number(metrics?.messagesProcessed ?? 0),
          activeChats: Number(sessions?.connected ?? 0),
        } as MetricsSummary;
      }
    } catch {
      // ignore
    }

    throw lastError;
  },

  async getAIStatus(forceRefresh = false) {
    const authScope = getRequestAuthScope();
    const cacheKey = "ai-status";
    if (!forceRefresh) {
      const cached = getCache<AIStatusResponse>(cacheKey, authScope);
      if (cached) return cached;
    }

    const data = await request<AIStatusResponse>({ endpoint: "/ai/status", method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  async updateAIStatus(aiEnabled: boolean, automationScope?: string) {
    invalidateCache("ai-status");
    return request<{ ai: boolean; enabled: boolean; tenantId: string; automationScope?: string }>({
      endpoint: "/ai/toggle",
      method: "POST",
      body: { aiEnabled, ...(automationScope ? { automationScope } : {}) },
    });
  },

  async getAILogs(sessionId?: string | null) {
    const queryParam = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return request<{ logs?: AILogEntry[] }>({ endpoint: `/ai/logs${queryParam}`, method: "GET" });
  },

  async getAIMetrics(
    sessionIdOrOptions?: string | null | AIMetricsQueryOptions,
    extraOptions?: AIMetricsQueryOptions,
  ): Promise<AIMetricsResponse> {
    const opts: AIMetricsQueryOptions =
      sessionIdOrOptions && typeof sessionIdOrOptions === "object"
        ? { ...sessionIdOrOptions, ...extraOptions }
        : {
            sessionId: typeof sessionIdOrOptions === "string" ? sessionIdOrOptions : undefined,
            ...extraOptions,
          };
    const params = new URLSearchParams();
    if (opts.sessionId) params.set("sessionId", opts.sessionId);
    if (opts.agentKey) params.set("agentKey", opts.agentKey);
    if (opts.datePreset) params.set("datePreset", opts.datePreset);
    if (opts.startDate) params.set("startDate", opts.startDate);
    if (opts.endDate) params.set("endDate", opts.endDate);
    const qs = params.toString();
    const raw = await request<AIMetricsResponse>({ endpoint: `/ai/metrics${qs ? `?${qs}` : ""}`, method: "GET" });
    const payload = (raw && typeof raw === "object" && raw.data ? raw.data : raw) || {};
    const repliesInPeriod = Number(
      payload.repliesInPeriod ?? payload.repliesCount ?? payload.aiResponsesToday ?? payload.messagesToday ?? 0,
    );
    const tokensInPeriod = Number(
      payload.tokensInPeriod ?? payload.totalTokens ?? payload.tokensToday ?? 0,
    );
    const messagesToday = Number(
      payload.messagesToday ?? payload.aiResponsesToday ?? payload.repliesCount ?? repliesInPeriod,
    );
    const tokensToday = Number(
      payload.tokensToday ?? payload.totalTokens ?? tokensInPeriod,
    );
    const providerLabel = payload.providerLabel || "ZAI VPS";
    return {
      ...payload,
      ...(raw?.data ? { data: { ...payload, repliesInPeriod, tokensInPeriod, messagesToday, tokensToday, providerLabel } } : {}),
      repliesInPeriod,
      tokensInPeriod,
      messagesToday,
      tokensToday,
      providerLabel,
    };
  },

  getAiMetrics(
    sessionIdOrOptions?: string | null | AIMetricsQueryOptions,
    extraOptions?: AIMetricsQueryOptions,
  ): Promise<AIMetricsResponse> {
    return this.getAIMetrics(sessionIdOrOptions, extraOptions);
  },

  getZaiUsage: () =>
    request<{ success: boolean; data?: { isAdmin: boolean; isUnlimited: boolean; countToday: number; limitToday: number | string; remainingToday: number | string; balanceCredits: number; canUse: boolean; message?: string } }>({
      endpoint: "/ai/usage/zai",
      method: "GET",
    }),

  rechargeZaiUsage: (amount: number = 25) =>
    request<{ success: boolean; data?: any; message?: string }>({
      endpoint: "/ai/usage/zai/recharge",
      method: "POST",
      body: { amount },
    }),

  abortTestAIMessage: (() => {
    return () => {
      if ((apiService as any)._activeTestController) {
        (apiService as any)._activeTestController.abort();
        (apiService as any)._activeTestController = null;
      }
    };
  })(),

  testAIMessage: (payload: {
      message: string;
      prompt?: string;
      model?: string;
      providerId?: string;
      routingMode?: string;
      personalityPreset?: string;
      objective?: string;
      tone?: string;
      agentKey?: string;
      agentName?: string;
      agent?: any;
      sessionId?: string;
      temperature?: number;
      maxTokens?: number;
      responseStyle?: string;
      history?: any[];
      maxWords?: number;
      timeoutMs?: number;
      targetMaxLatencyMs?: number;
      clientSessionId?: string;
      storeId?: string;
    }) => {
      if ((apiService as any)._activeTestController) {
        (apiService as any)._activeTestController.abort();
      }
      const controller = new AbortController();
      (apiService as any)._activeTestController = controller;
      return request<{ success?: boolean; result?: AIConnectionTestResult; error?: string }>({
        endpoint: "/ai/test",
        method: "POST",
        body: payload,
        timeoutMs: Math.min(Math.max(Number(payload?.timeoutMs) || 55_000, 15_000), 65_000),
        signal: controller.signal,
      }).finally(() => {
        if ((apiService as any)._activeTestController === controller) {
          (apiService as any)._activeTestController = null;
        }
      });
    },

  listSandboxSessions: (params?: { storeId?: string; sessionId?: string; agentKey?: string }) =>
    request<{ success: boolean; sandboxSessions: any[]; storeConversations: any[] }>({
      endpoint: "/ai/test/sessions",
      method: "GET",
      params,
    }),

  resetSandboxSession: (payload: { clientSessionId: string; storeId?: string; sessionId?: string }) =>
    request<{ success: boolean; newClientSessionId: string }>({
      endpoint: "/ai/test/sessions/reset",
      method: "POST",
      body: payload,
    }),

  loadSandboxSession: (payload: {
    clientSessionId?: string;
    conversationId?: string | number;
    storeId?: string;
    sessionId?: string;
    agentKey?: string;
    agentName?: string;
  }) =>
    request<{ success: boolean; clientSessionId: string; sessionId: string; messages: any[]; operationalState: any }>({
      endpoint: "/ai/test/sessions/load",
      method: "POST",
      body: payload,
    }),

  compareAgentBehaviors: (payload: {
    message: string;
    agentKey?: string | null;
    sessionId?: string | null;
    history?: any[];
    variants?: Array<{
      label?: string;
      agentName?: string;
      personalityPreset: string;
      objective?: string;
      tone?: string;
      responseStyle?: string;
      temperature?: number;
      maxTokens?: number;
      routingMode?: string;
      providerId?: string;
      modelId?: string;
      prompt?: string;
    }>;
  }) =>
    request<{ success: boolean; message: string; variants: any[] }>({
      endpoint: "/ai/test/compare",
      method: "POST",
      body: payload,
      timeoutMs: 170_000,
    }),

  refinePrompt: (payload: { currentPrompt: string; instruction: string }) =>
    request<{ success?: boolean; refinedPrompt?: string; error?: string }>({
      endpoint: "/ai/refine-prompt",
      method: "POST",
      body: payload,
      timeoutMs: 45_000,
    }),

  analyzeConversation: (conversationId: string) =>
    request<{ success: boolean; data?: any; error?: string }>({
      endpoint: "/ai/analyze-conversation",
      method: "POST",
      body: { conversationId },
      timeoutMs: 30_000,
    }),

  aiCompose: (payload: {
    conversationId: string;
    contactName: string;
    contactPhone?: string;
    instruction?: string;
    currentDraft?: string;
    action?: string;
    recentMessages?: Array<{ role: string; content: string }>;
    sessionId?: string;
    prewarm?: boolean;
  }) =>
    request<{
      message: string;
      detectedContext?: {
        product?: string;
        capacity?: string;
        deliveryCity?: string;
        intent?: string;
        summary?: string;
      };
      suggestions?: string[];
      success?: boolean;
      error?: string;
    }>({
      endpoint: "/ai/compose",
      method: "POST",
      body: payload,
      timeoutMs: 45_000,
    }),

  sendAssistantFeedback: (payload: {
    agentKey?: string;
    customerQuestion?: string;
    aiResponse?: string;
    humanAnswer?: string;
    contactPhone?: string;
    contactName?: string;
    conversationId?: string;
  }) =>
    request<{ success: boolean; eventId?: number; status?: string }>({
      endpoint: "/ai/learning/feedback",
      method: "POST",
      body: payload,
      timeoutMs: 15_000,
    }),

  evolveAgent: (payload: { agentKey: string; instruction: string; apply?: boolean; changes?: any; sourceDescription?: string }) =>
    request<{ success: boolean; preview?: any; agent?: any; error?: string }>({
      endpoint: "/ai/agent-evolve",
      method: "POST",
      body: payload,
      timeoutMs: 90_000,
    }),

  getAgentLearning: (agentKey: string = "all") =>
    request<{ success: boolean; pending: any[]; stats: any }>({
      endpoint: `/ai/agent-learning/${encodeURIComponent(agentKey || "all")}`,
      method: "GET",
    }),

  answerLearningEvent: (id: number, answer: string) =>
    request<{ success: boolean; event: any }>({
      endpoint: `/ai/agent-learning/${id}/answer`,
      method: "POST",
      body: { answer },
    }),

  applyLearningAnswer: (id: number, answer?: string, targetField?: string) =>
    request<{ success: boolean; targetField: string; formattedContent: string }>({
      endpoint: `/ai/agent-learning/${id}/apply`,
      method: "POST",
      body: { answer, ...(targetField ? { targetField } : {}) },
      timeoutMs: 45_000,
    }),

  ignoreLearningEvent: (id: number) =>
    request<{ success: boolean; event: any }>({
      endpoint: `/ai/agent-learning/${id}/ignore`,
      method: "POST",
    }),

  getAgentEvolution: (agentKey: string) =>
    dedupeRequest(`agent-evolution:${agentKey}`, () => request<{
      success: boolean;
      history: any[];
      stats: any;
      evolution: {
        score: number;
        level: string;
        goal: { current: number; target: number; percentage: number };
        components: { answers: number; refinements: number; coverage: number; queue: number };
      };
      memoryGraph: { nodes: Array<{ id: string; type: string; label: string; weight: number }>; edges: Array<{ source: string; target: string; relation: string }> };
      humanStats?: {
        level: number;
        levelTitle: string;
        totalXp: number;
        currentLevelMinXp: number;
        nextLevelXp: number;
        progressPct: number;
        evolutionScore: number;
        totalHumanMessages: number;
        humanSamplesLearned: number;
        activePlaybooks: number;
        naturalnessScore: number;
        conversionsCount: number;
        objectionsLearned: number;
        successRate: number;
        totalAnalyzed: number;
      };
      agentProfile?: any;
    }>({
      endpoint: `/ai/agent-evolution/${encodeURIComponent(agentKey)}`,
      method: "GET",
    })),

  getAgentEvolutionProfile: (agentKey: string = "camila") =>
    request<{
      success: boolean;
      data: any;
    }>({
      endpoint: `/ai/evolution/agent-profile?agentKey=${encodeURIComponent(agentKey)}`,
      method: "GET",
    }),

  syncManualAttendance: (limit: number = 300) =>
    request<{
      success: boolean;
      pairsFound?: number;
      newSamplesLearned?: number;
      minedCount?: number;
      xpGained?: number;
      topicsDiscovered?: Record<string, number>;
      durationMs?: number;
      agentLevel?: any;
      error?: string;
    }>({
      endpoint: "/ai/agent-evolve/sync-manual",
      method: "POST",
      body: { limit },
    }),

  getLearnedPatterns: () =>
    request<{
      success: boolean;
      data: Array<{
        id: number;
        topic: string;
        topicLabel: string;
        customerUtterance: string;
        referenceReply: string;
        recommendedCta: string;
        naturalnessRating: string | null;
        learnedAt: string;
      }>;
    }>({
      endpoint: "/ai/agent-evolve/learned-patterns",
      method: "GET",
    }),

  getConversationScores: (params?: {
    agentKey?: string;
    limit?: number;
    offset?: number;
    search?: string;
    algorithm?: string;
    minXp?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.agentKey) searchParams.set("agentKey", params.agentKey);
    if (params?.limit) searchParams.set("limit", String(params.limit));
    if (params?.offset) searchParams.set("offset", String(params.offset));
    if (params?.search) searchParams.set("search", params.search);
    if (params?.algorithm && params.algorithm !== "todos") searchParams.set("algorithm", params.algorithm);
    if (params?.minXp !== undefined && params.minXp !== null) searchParams.set("minXp", String(params.minXp));
    const qs = searchParams.toString();
    return request<{
      success: boolean;
      data: {
        totalConversations: number;
        totalEarnedXp: number;
        averageScore: number;
        totalConversions: number;
        totalSheets: number;
        algorithmDistribution: Array<{ algorithm_code: string; count: number; total_xp: number }>;
        scores: Array<{
          conversationId: number;
          contactName: string;
          contactPhone: string;
          algorithmCode: string;
          algorithmName: string;
          conversationStyle: string;
          algorithm: { code: string; name: string; style: string };
          cadastralXp: number;
          productXp: number;
          sheetXp: number;
          conversionXp: number;
          qualityXp: number;
          totalXp: number;
          milestones: {
            cadastral: { xp: number; max: number; achieved: boolean; details: string; nameConfirmed?: boolean; addressConfirmed?: boolean; phoneConfirmed?: boolean };
            product: { xp: number; max: number; achieved: boolean; details: string };
            sheet: { xp: number; max: number; achieved: boolean; details: string };
            conversion: { xp: number; max: number; achieved: boolean; details: string };
            quality: { xp: number; max: number; achieved: boolean; details: string; zeroRepetitions?: boolean; zeroDelirium?: boolean };
          };
          breakdown: { cadastralXp: number; productXp: number; sheetXp: number; conversionXp: number; qualityXp: number };
          evaluationSummary: string;
          funnelStage: string;
          hasOrderSheet: boolean;
          evaluatedAt: string;
          updatedAt: string;
        }>;
      };
    }>({
      endpoint: `/ai/evolution/conversation-scores${qs ? `?${qs}` : ""}`,
      method: "GET",
    });
  },

  sweepConversationScores: (limit: number = 50, agentKey?: string) =>
    request<{ success: boolean; scoredCount?: number; totalChecked?: number; error?: string }>({
      endpoint: "/ai/evolution/conversation-scores/sweep",
      method: "POST",
      body: { limit, agentKey },
    }),

  getAgentEvolutionMetrics: (agentKey: string = "camila") =>
    request<{
      success: boolean;
      data: {
        agentLevel: any;
        summary: {
          totalConversations: number;
          totalEarnedXp: number;
          averageScore: number;
          totalConversions: number;
          totalSheets: number;
          algorithmDistribution: Array<{ algorithm_code: string; count: number; total_xp: number }>;
        };
        recentScores: any[];
      };
    }>({
      endpoint: `/ai/evolution/agent-evolution-metrics?agentKey=${encodeURIComponent(agentKey)}`,
      method: "GET",
    }),

  detectAgentGaps: (agentKey: string) =>
    request<{ success: boolean; createdCount: number }>({
      endpoint: `/ai/agent-detect-gaps/${encodeURIComponent(agentKey)}`,
      method: "POST",
    }),

  transcribeAudio: (mediaUrl?: string | null, companyIdOrOpts?: string | { companyId?: string; messageId?: string | number; fileName?: string | null }) => {
    const opts = typeof companyIdOrOpts === "string" ? { companyId: companyIdOrOpts } : (companyIdOrOpts || {});
    const cleanUrl = typeof mediaUrl === "string" && mediaUrl.trim() ? mediaUrl.trim() : undefined;
    return request<{ text: string; messageId?: string | number; saved?: boolean; cached?: boolean; provider?: string }>({
      endpoint: "/ai/transcribe",
      method: "POST",
      body: {
        ...(cleanUrl ? { mediaUrl: cleanUrl } : {}),
        companyId: opts.companyId,
        messageId: opts.messageId,
        ...(opts.fileName ? { fileName: opts.fileName } : {}),
      },
      timeoutMs: 120_000,
    });
  },

  testAIProviders: () =>
    request<{ success?: boolean; results?: AIConnectionTestResult[]; error?: string }>({
      endpoint: "/ai/providers/test",
      method: "POST",
    }),

  getConversationInsights: (conversationId: string) =>
    request<Record<string, unknown>>({
      endpoint: `/api/conversations/${encodeURIComponent(conversationId)}/insights`,
      method: "GET",
    }),

  getConversationRuntime: (conversationId: string) =>
    request<{ conversationId: string; runtime?: { controlMode?: string; aiPausedUntil?: string | null }; success?: boolean }>({
      endpoint: `/api/conversations/${encodeURIComponent(conversationId)}/runtime`,
      method: "GET",
    }),

  async enableAI() {
    const data = await request<AIStatusResponse>({ endpoint: "/ai/enable", method: "POST" });
    invalidateCache("ai-status");
    return data;
  },

  async disableAI() {
    const data = await request<AIStatusResponse>({ endpoint: "/ai/disable", method: "POST" });
    invalidateCache("ai-status");
    return data;
  },

  async saveAIAutomationScope(automationScope: AIAutomationScope) {
    const data = await request<AIStatusResponse>({ endpoint: "/ai/toggle", method: "POST", body: { automationScope } });
    invalidateCache("ai-status");
    return data;
  },

  improveAIResponse: (payload: ImproveRequest) => request<ImproveResponse>({ endpoint: "/ai/improve", method: "POST", body: payload }),

  async getAIPrompt(forceRefresh = false) {
    const authScope = getRequestAuthScope();
    const cacheKey = "ai-prompt";
    if (!forceRefresh) {
      const cached = getCache<PromptSettings>(cacheKey, authScope);
      if (cached) return cached;
    }

    const data = await request<PromptSettings>({ endpoint: "/ai/prompt", method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  async saveAIPrompt(prompt: string) {
    const data = await request<{ success?: boolean }>({ endpoint: "/ai/prompt", method: "POST", body: { prompt } });
    invalidateCache("ai-prompt");
    return data;
  },

  async getAIAgents() {
    return request<{ success: boolean; agents: any[] }>({ endpoint: "/config/ai-agents", method: "GET" });
  },

  async getAgentBehaviorCatalog() {
    return request<{
      success: boolean;
      personalities: Array<{ id: string; label: string; summary: string; recommendedTone: string; recommendedResponseStyle: string; recommendedTemperature: number }>;
      objectives: Array<{ id: string; label: string; summary: string }>;
      tones: Array<{ id: string; label: string }>;
      responseStyles: Array<{ id: string; label: string; maxWords: number; maxSentences: number; suggestedMaxTokens: number }>;
    }>({ endpoint: "/config/ai-agents/behavior-catalog", method: "GET" });
  },

  async getAgentVersions(key: string, limit = 25) {
    return request<{ success: boolean; versions: any[] }>({
      endpoint: `/config/ai-agents/${encodeURIComponent(key)}/versions?limit=${limit}`,
      method: "GET",
    });
  },

  async rollbackAgentVersion(key: string, versionId: number | string) {
    return request<{ success: boolean; agent: any; message?: string }>({
      endpoint: `/config/ai-agents/${encodeURIComponent(key)}/versions/${encodeURIComponent(String(versionId))}/rollback`,
      method: "POST",
    });
  },

  async getAvailableAIProviders(agentKey?: string, refresh = false) {
    const qs = new URLSearchParams();
    if (agentKey) qs.set("agentKey", agentKey);
    if (refresh) qs.set("refresh", "1");
    return request<{ success: boolean; routingModes: string[]; policy: any; ollama: any; providers: any[]; credentials: any[] }>({
      endpoint: `/config/ai-providers/available${qs.toString() ? `?${qs.toString()}` : ""}`,
      method: "GET",
    });
  },

  async getAICredentials(includeMaster = false) {
    return request<{ success: boolean; credentials: any[]; auditLogs: any[] }>({
      endpoint: `/config/ai-credentials${includeMaster ? "?includeMaster=1" : ""}`,
      method: "GET",
    });
  },

  async saveAICredential(payload: { scope?: "company" | "agent" | "master"; agentKey?: string; providerId: string; apiKey: string; defaultModel?: string; label?: string; enabled?: boolean }) {
    return request<{ success: boolean; credential: any }>({ endpoint: "/config/ai-credentials", method: "POST", body: payload });
  },

  async revokeAICredential(id: number | string) {
    return request<{ success: boolean; credential: any }>({ endpoint: `/config/ai-credentials/${encodeURIComponent(String(id))}`, method: "DELETE" });
  },

  async testAICredential(payload: { providerId: string; modelId?: string; apiKey?: string; scope?: string; agentKey?: string; credentialId?: number | string | null }) {
    return request<{ success: boolean; ok: boolean; providerId: string; modelId: string; healthStatus: string; latencyMs?: number; error?: string; response?: string }>({
      endpoint: "/config/ai-credentials/test",
      method: "POST",
      body: payload,
      timeoutMs: 30_000,
    });
  },

  async updateAIRouterPolicy(payload: { defaultMode?: string; fallbackEnabled?: boolean; zaiEnabled?: boolean; dailyZaiLimit?: number; preferredProviders?: string[] }) {
    return request<{ success: boolean; policy: any }>({ endpoint: "/config/ai-router/policy", method: "PUT", body: payload });
  },

  async getMasterAIProvidersCatalog(companyId = "default", refresh = false) {
    const qs = new URLSearchParams({ companyId });
    if (refresh) qs.set("refresh", "1");
    return request<{ success: boolean; routingModes: string[]; policy: any; ollama: any; providers: any[]; credentials: any[] }>({
      endpoint: `/admin/master/ai-providers/catalog?${qs.toString()}`,
      method: "GET",
    });
  },

  async saveMasterAICredential(payload: { scope?: "master" | "company" | "agent"; companyId?: string; agentKey?: string; providerId: string; apiKey: string; defaultModel?: string; label?: string; enabled?: boolean }) {
    return request<{ success: boolean; credential: any }>({ endpoint: "/admin/master/ai-providers/credentials", method: "POST", body: payload });
  },

  async revokeMasterAICredential(id: number | string, companyId = "default") {
    return request<{ success: boolean; credential: any }>({ endpoint: `/admin/master/ai-providers/credentials/${encodeURIComponent(String(id))}?companyId=${encodeURIComponent(companyId)}`, method: "DELETE" });
  },

  async testMasterAIProvider(payload: { providerId: string; modelId?: string; apiKey?: string; scope?: string; companyId?: string; credentialId?: number | string | null }) {
    return request<{ success: boolean; ok: boolean; providerId: string; modelId: string; healthStatus: string; latencyMs?: number; error?: string; response?: string }>({
      endpoint: "/admin/master/ai-providers/test",
      method: "POST",
      body: payload,
      timeoutMs: 30_000,
    });
  },

  async updateMasterAIRouterPolicy(payload: { companyId?: string; defaultMode?: string; fallbackEnabled?: boolean; zaiEnabled?: boolean; dailyZaiLimit?: number; preferredProviders?: string[] }) {
    return request<{ success: boolean; policy: any }>({ endpoint: "/admin/master/ai-providers/router-policy", method: "PUT", body: payload });
  },

  async getMasterAIAuditLog(companyId = "default", limit = 80) {
    return request<{ success: boolean; logs: any[] }>({ endpoint: `/admin/master/ai-providers/audit-log?companyId=${encodeURIComponent(companyId)}&limit=${limit}`, method: "GET" });
  },

  async getMemoryEvolutionOverview(params: { agentKey?: string | null; sessionId?: string | null; period?: string; start?: string; end?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.agentKey) qs.set("agentKey", params.agentKey);
    if (params.sessionId) qs.set("sessionId", params.sessionId);
    if (params.period) qs.set("period", params.period);
    if (params.start) qs.set("start", params.start);
    if (params.end) qs.set("end", params.end);
    return request<MemoryEvolutionOverview>({ endpoint: `/ai/memory-evolution/overview?${qs.toString()}`, method: "GET" });
  },

  async listEnterpriseMemories(params: { agentKey?: string | null; sessionId?: string | null; category?: string | null; memoryLayer?: string | null; includeArchived?: boolean; search?: string; status?: string; scope?: string; limit?: number } = {}) {
    const qs = new URLSearchParams();
    if (params.agentKey) qs.set("agentKey", params.agentKey);
    if (params.sessionId) qs.set("sessionId", params.sessionId);
    if (params.category) qs.set("category", params.category);
    if (params.memoryLayer) qs.set("memoryLayer", params.memoryLayer);
    if (params.includeArchived) qs.set("includeArchived", "true");
    if (params.search) qs.set("search", params.search);
    if (params.status) qs.set("status", params.status);
    if (params.scope) qs.set("scope", params.scope);
    if (params.limit) qs.set("limit", String(params.limit));
    return request<{ success: boolean; categories: Record<string, string>; layerLabels?: Record<string, string>; items: any[]; categoryCounts: Record<string, { total: number; active: number }> }>({
      endpoint: `/ai/memory-evolution/memories?${qs.toString()}`,
      method: "GET",
    });
  },

  async createEnterpriseMemory(payload: { agentKey?: string; sessionId?: string | null; memoryScope?: "agent" | "session" | "company_shared"; category: string; title: string; content: string; confidence?: number }) {
    return request<{ success: boolean; memory: any }>({ endpoint: "/ai/memory-evolution/memories", method: "POST", body: payload });
  },

  async updateEnterpriseMemory(id: number | string, payload: { title?: string; content?: string; category?: string; memoryScope?: string; status?: "active" | "disabled" }) {
    return request<{ success: boolean; memory: any }>({ endpoint: `/ai/memory-evolution/memories/${encodeURIComponent(String(id))}`, method: "PATCH", body: payload });
  },

  async archiveEnterpriseMemory(id: number | string, archived = true) {
    return request<{ success: boolean; memory: any }>({
      endpoint: `/ai/memory-evolution/memories/${encodeURIComponent(String(id))}/archive`,
      method: "POST",
      body: { archived },
    });
  },

  async runIntelligenceWorkers() {
    return request<{ success: boolean; companyId: string; steps: Record<string, any> }>({
      endpoint: "/ai/memory-evolution/workers/run",
      method: "POST",
    });
  },

  async deleteEnterpriseMemory(id: number | string) {
    return request<{ success: boolean }>({ endpoint: `/ai/memory-evolution/memories/${encodeURIComponent(String(id))}`, method: "DELETE" });
  },

  async getCognitiveEvolution(agentKey?: string | null, limit = 60, sessionId?: string | null) {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (agentKey) qs.set("agentKey", agentKey);
    if (sessionId) qs.set("sessionId", sessionId);
    return request<CognitiveEvolutionResponse>({
      endpoint: `/ai/memory-evolution/cognitive?${qs.toString()}`,
      method: "GET",
    });
  },

  async approveEvolutionProposal(id: number | string) {
    return request<{ success: boolean; proposal: any }>({ endpoint: `/ai/memory-evolution/proposals/${encodeURIComponent(String(id))}/approve`, method: "POST" });
  },

  async rejectEvolutionProposal(id: number | string) {
    return request<{ success: boolean; proposal: any }>({ endpoint: `/ai/memory-evolution/proposals/${encodeURIComponent(String(id))}/reject`, method: "POST" });
  },

  async rollbackEvolutionProposal(id: number | string) {
    return request<{ success: boolean; proposal: any }>({ endpoint: `/ai/memory-evolution/proposals/${encodeURIComponent(String(id))}/rollback`, method: "POST" });
  },

  async getResultsAndConversations(params: { agentKey?: string | null; sessionId?: string | null; period?: string; start?: string; end?: string; search?: string; limit?: number } = {}) {
    const qs = new URLSearchParams();
    if (params.agentKey) qs.set("agentKey", params.agentKey);
    if (params.sessionId) qs.set("sessionId", params.sessionId);
    if (params.period) qs.set("period", params.period);
    if (params.start) qs.set("start", params.start);
    if (params.end) qs.set("end", params.end);
    if (params.search) qs.set("search", params.search);
    if (params.limit) qs.set("limit", String(params.limit));
    return request<{ success: boolean; period: any; metrics: any; byAlgorithm: any[]; conversations: any[] }>({
      endpoint: `/ai/memory-evolution/results?${qs.toString()}`,
      method: "GET",
    });
  },

  async explainConversationDecision(conversationId: number | string) {
    return request<{ success: boolean; [key: string]: any }>({
      endpoint: `/ai/memory-evolution/conversations/${encodeURIComponent(String(conversationId))}/explain`,
      method: "GET",
    });
  },

  async createAIAgent(payload: any) {
    return request<{ success: boolean; agent: any }>({ endpoint: "/config/ai-agents", method: "POST", body: payload });
  },

  async getPromptTemplates() {
    return request<any[]>({ endpoint: "/ai/prompt-templates", method: "GET" });
  },

  async updateAIAgent(key: string, payload: any) {
    return request<{ success: boolean; agent: any }>({ endpoint: `/config/ai-agents/${encodeURIComponent(key)}`, method: "PUT", body: payload });
  },

  async toggleAIAgent(key: string, active: boolean) {
    return request<{ success: boolean; agent: any }>({ endpoint: `/config/ai-agents/${encodeURIComponent(key)}/active`, method: "PATCH", body: { active } });
  },

  async deleteAIAgent(key: string) {
    return request<{ success: boolean; agent: any }>({ endpoint: `/config/ai-agents/${encodeURIComponent(key)}`, method: "DELETE" });
  },

  async cloneAIAgent(key: string) {
    return request<{ success: boolean; agent: any }>({ endpoint: `/config/ai-agents/${encodeURIComponent(key)}/clone`, method: "POST" });
  },

  async updateAgentAvatar(key: string, payload: any) {
    return request<{ success: boolean; agent: any; message?: string }>({
      endpoint: `/config/ai-agents/${encodeURIComponent(key)}/avatar`,
      method: "PUT",
      body: payload,
    });
  },

  async equipAgentItem(key: string, slot: string, item: string) {
    return request<{ success: boolean; agent: any; message?: string }>({
      endpoint: `/config/ai-agents/${encodeURIComponent(key)}/equip`,
      method: "POST",
      body: { slot, item },
    });
  },

  async unequipAgentItem(key: string, slot: string) {
    return request<{ success: boolean; agent: any; message?: string }>({
      endpoint: `/config/ai-agents/${encodeURIComponent(key)}/unequip`,
      method: "POST",
      body: { slot },
    });
  },

  async getStores() {
    return request<{ success: boolean; stores: any[] }>({ endpoint: "/stores", method: "GET" });
  },

  async getStore(storeId: string) {
    return request<{ success: boolean; store: any }>({ endpoint: `/stores/${encodeURIComponent(storeId)}`, method: "GET" });
  },

  async getStoreVisualDNA(storeId: string) {
    return request<{ success: boolean; visualDNA: any }>({ endpoint: `/stores/${encodeURIComponent(storeId)}/visual-dna`, method: "GET" });
  },

  async updateStoreVisualDNA(storeId: string, visualDNA: any) {
    return request<{ success: boolean; visualDNA: any; message?: string }>({
      endpoint: `/stores/${encodeURIComponent(storeId)}/visual-dna`,
      method: "PUT",
      body: { visualDNA },
    });
  },

  async createStore(payload: any) {
    return request<{ success: boolean; id: string; message?: string }>({ endpoint: "/stores", method: "POST", body: payload });
  },

  async updateStore(storeId: string, payload: any) {
    return request<{ success: boolean; store: any }>({ endpoint: `/stores/${encodeURIComponent(storeId)}`, method: "PUT", body: payload });
  },

  async deleteStore(storeId: string) {
    return request<{ success: boolean; message?: string }>({ endpoint: `/stores/${encodeURIComponent(storeId)}`, method: "DELETE" });
  },

  async getStorePixSettings(storeId: string) {
    return request<{ pix: StorePixSettings | null }>({ endpoint: `/stores/${encodeURIComponent(storeId)}/payment-settings`, method: "GET" });
  },

  async saveStorePixSettings(storeId: string, pix: StorePixSettingsInput) {
    return request<{ success: boolean; pix: StorePixSettings; payload: string }>({
      endpoint: `/stores/${encodeURIComponent(storeId)}/payment-settings`,
      method: "PUT",
      body: { pix },
    });
  },

  async removeStorePixSettings(storeId: string) {
    return request<{ success: boolean }>({ endpoint: `/stores/${encodeURIComponent(storeId)}/payment-settings/pix`, method: "DELETE" });
  },

  async getSessionPix(params: { sessionId?: string; storeId?: string; amount?: number }) {
    const query = new URLSearchParams();
    if (params.sessionId) query.set("sessionId", params.sessionId);
    if (params.storeId) query.set("storeId", params.storeId);
    if (params.amount && params.amount > 0) query.set("amount", String(params.amount));
    return request<StorePixPayloadResponse>({ endpoint: `/stores/payment/pix?${query.toString()}`, method: "GET" });
  },

  async getConnections(options?: { throwOnError?: boolean }): Promise<any[]> {
    try {
      const res = await request<any>({ endpoint: "/connections", method: "GET" });
      if (Array.isArray(res)) return res;
      if (res && Array.isArray(res.sessions)) return res.sessions;
      if (res && Array.isArray((res as any).connections)) return (res as any).connections;
      return [];
    } catch (error) {
      if (options?.throwOnError) throw error;
      return [];
    }
  },

  async assignAttendantToConnection(sessionId: string, agentKey: string | null) {
    return request<{ success: boolean; assignedAgent?: any; sessionId: string }>({
      endpoint: `/connections/${encodeURIComponent(sessionId)}/attendant`,
      method: "POST",
      body: { agentKey },
    });
  },

  async getConnectionsOverview() {
    try {
      const res = await request<any>({ endpoint: "/connections/overview", method: "GET" });
      const payload = Array.isArray(res?.connections) ? res : (res?.data && typeof res.data === "object" ? res.data : res);
      return {
        success: payload?.success !== false && res?.success !== false,
        connections: Array.isArray(payload?.connections) ? payload.connections : [],
      };
    } catch {
      return { success: false, connections: [] };
    }
  },

  async setConnectionAIActive(sessionId: string, active: boolean) {
    return request<{ success: boolean; sessionId: string; active: boolean; attendantKey?: string }>({
      endpoint: `/connections/${encodeURIComponent(sessionId)}/ai-active`,
      method: "PATCH",
      body: { active },
    });
  },

  async setConnectionStore(sessionId: string, storeId: string | null) {
    return request<{ success: boolean; sessionId: string; storeId: string | null; storeName?: string | null }>({
      endpoint: `/connections/${encodeURIComponent(sessionId)}/store`,
      method: "PUT",
      body: { storeId },
    });
  },

  async applyAgentTemplateToConnection(sessionId: string, sourceAgentKey: string, copyStore = true) {
    return request<{ success: boolean; agent: any; storeId: string | null }>({
      endpoint: `/connections/${encodeURIComponent(sessionId)}/apply-template`,
      method: "POST",
      body: { sourceAgentKey, copyStore },
    });
  },

  async setConnectionOwner(sessionId: string, userId: number | null) {
    return request<{ success: boolean; sessionId: string; ownerUserId: number | null }>({
      endpoint: `/connections/${encodeURIComponent(sessionId)}/owner`,
      method: "PUT",
      body: { userId },
    });
  },

  async getAIEvolution() {
    return request<{ success: boolean; evolution: any[] }>({ endpoint: "/config/ai/evolution", method: "GET" });
  },

  async getPipelineLogs() {
    return request<{ success: boolean; logs: any[] }>({ endpoint: "/config/ai/pipeline-logs", method: "GET" });
  },

  async getBusinessHours(forceRefresh = false) {
    const authScope = getRequestAuthScope();
    const cacheKey = "business-hours";
    if (!forceRefresh) {
      const cached = getCache<BusinessHoursSettings>(cacheKey, authScope);
      if (cached) return cached;
    }

    const data = await request<BusinessHoursSettings>({ endpoint: "/config/business-hours", method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  async saveBusinessHours(payload: BusinessHoursSettings) {
    const data = await request<{ success?: boolean }>({ endpoint: "/config/business-hours", method: "POST", body: payload });
    invalidateCache("business-hours");
    return data;
  },

  async getAbsenceMessage(forceRefresh = false) {
    const authScope = getRequestAuthScope();
    const cacheKey = "absence-message";
    if (!forceRefresh) {
      const cached = getCache<AbsenceMessageSettings>(cacheKey, authScope);
      if (cached) return cached;
    }

    const data = await request<AbsenceMessageSettings>({ endpoint: "/config/absence-message", method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  async saveAbsenceMessage(payload: AbsenceMessageSettings) {
    const data = await request<{ success?: boolean }>({ endpoint: "/config/absence-message", method: "POST", body: payload });
    invalidateCache("absence-message");
    return data;
  },

  async getQueueStats(forceRefresh = false) {
    const authScope = getRequestAuthScope();
    const cacheKey = "queue-stats";
    if (!forceRefresh) {
      const cached = getCache<QueueSettings>(cacheKey, authScope);
      if (cached) return cached;
    }

    const data = await request<QueueSettings>({ endpoint: "/queue", method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  processQueue: (payload: Pick<QueueSettings, "batchSize" | "delaySeconds" | "reactivationMessage">) =>
    request<QueueProcessResponse>({ endpoint: "/queue/process", method: "POST", body: payload }),

  async getMemorySettings(forceRefresh = false) {
    const authScope = getRequestAuthScope();
    const cacheKey = "memory-settings";
    if (!forceRefresh) {
      const cached = getCache<MemorySettings>(cacheKey, authScope);
      if (cached) return cached;
    }

    const data = await request<MemorySettings>({ endpoint: "/ai/memory", method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  async saveMemorySettings(payload: MemorySettings) {
    const data = await request<{ success?: boolean }>({ endpoint: "/ai/memory", method: "POST", body: payload });
    invalidateCache("memory-settings");
    return data;
  },

  getMemoryAnalytics: (sessionId?: string) =>
    request<{ success: boolean; data: MemoryAnalytics }>({ endpoint: `/ai/memory/analytics?sessionId=${encodeURIComponent(sessionId || "")}`, method: "GET" }),

  searchMemory: (query: string, sessionId?: string) =>
    request<{ success: boolean; data: MemoryEntry[] }>({ endpoint: `/ai/memory/search?q=${encodeURIComponent(query)}&sessionId=${encodeURIComponent(sessionId || "")}`, method: "GET" }),
  getMemoryGraph: (agentKey?: string, limit?: number, sessionId?: string) =>
    request<{
      success: boolean;
      data: {
        nodes: Array<{ id: string; type: string; label: string; weight: number; properties?: Record<string, any> }>;
        edges: Array<{ source: string; target: string; relation: string; weight?: number }>;
        stats: {
          episodes: number;
          concepts: number;
          contacts: number;
          topics: number;
          products: number;
          objections: number;
          preferences: number;
          habits: number;
          insights: number;
          totalNodes: number;
          totalEdges: number;
        };
      };
    }>({
      endpoint: `/ai/memory/graph?agentKey=${encodeURIComponent(agentKey || 'camila')}${limit ? `&limit=${limit}` : ''}${sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : ''}`,
      method: "GET",
    }),
  getMemoryByContact: (contactId: string, sessionId?: string) =>
    request<{ success: boolean; data?: any }>({ endpoint: `/ai/conversation-memory/${encodeURIComponent(contactId)}?sessionId=${encodeURIComponent(sessionId || "")}`, method: "GET" }),

  getWebhooks: () =>
    request<{ tenantId?: string; webhooks?: Array<Record<string, unknown>> }>({ endpoint: "/api/integrations/webhooks", method: "GET" }),

  flushMemory: (sessionId?: string) =>
    request<{ success: boolean; data: { flushed: number } }>({ endpoint: "/ai/memory/flush", method: "POST", body: {sessionId} }),


  async getAdvancedAISettings(forceRefresh = false) {
    const authScope = getRequestAuthScope();
    const cacheKey = "advanced-ai";
    if (!forceRefresh) {
      const cached = getCache<AdvancedAISettings>(cacheKey, authScope);
      if (cached) return cached;
    }

    const data = await request<AdvancedAISettings>({ endpoint: "/config/advanced-ai", method: "GET" });
    setCache(cacheKey, data, CACHE_TTL_MS, authScope);
    return data;
  },

  async saveAdvancedAISettings(payload: AdvancedAISettings) {
    const data = await request<{ success?: boolean }>({ endpoint: "/config/advanced-ai", method: "POST", body: payload });
    invalidateCache("advanced-ai");
    invalidateCache("ai-status");
    return data;
  },

  startSession: (input: string | { name: string }) => {
    const rawName = typeof input === "string" ? input : input.name;
    const normalized = normalizeSessionName(rawName);
    return request<{ success?: boolean; sessionId?: string; qr?: string }>({
      endpoint: "/session/start",
      method: "POST",
      body: { name: normalized, sessionId: normalized },
    });
  },
  restartSession: (sessionId: string) =>
    request<{ success?: boolean; sessionId?: string; qr?: string }>({ endpoint: "/session/restart", method: "POST", body: { sessionId: normalizeSessionName(sessionId) } }),
  reconnectSession: (sessionId: string) =>
    request<{ success?: boolean; sessionId?: string; qr?: string }>({ endpoint: `/session/${encodeURIComponent(normalizeSessionName(sessionId))}/reconnect`, method: "POST" }),
  checkNumber: (sessionId: string, phone: string) =>
    request<{ ok: boolean; exists: boolean; jid?: string }>({
      endpoint: `/sessions/${encodeURIComponent(normalizeSessionName(sessionId))}/check-number/${encodeURIComponent(phone)}`,
      method: "GET"
    }),
  logoutSession: (sessionId: string) =>
    request<{ success?: boolean; sessionId?: string }>({ endpoint: "/session/logout", method: "POST", body: { sessionId: normalizeSessionName(sessionId) } }),
  createSession: (sessionId: string) =>
    request<{ success?: boolean; sessionId?: string; qr?: string }>({ endpoint: "/session/start", method: "POST", body: { sessionId: normalizeSessionName(sessionId), name: normalizeSessionName(sessionId) } }),
  recoverSessions: () =>
    request<{ success?: boolean; recovered?: string[] }>({ endpoint: "/sessions/recover", method: "POST" }),
  
  async listSessions() {
    const endpoints = ["/api/sessions/status", "/sessions"];
    for (const endpoint of endpoints) {
      try {
        const data = await request<unknown>({ endpoint, method: "GET" });
        if (endpoint.includes("admin/master/overview") || endpoint.includes("/api/dashboard")) {
          const raw = data as Record<string, unknown>;
          const candidate = raw.sessions ?? (raw.data as Record<string, unknown> | undefined)?.sessions ?? [];
          return parseSessionStatusPayload(candidate).map(normalizeSessionInfo);
        }
        const raw = data as Record<string, unknown>;
        const nested = raw.data as Record<string, unknown> | undefined;
        if (nested?.sessions && Array.isArray(nested.sessions)) {
          const sessionsList = parseSessionStatusPayload(nested.sessions).map(normalizeSessionInfo);
          if (nested.status === "connected" || nested.connected === true) {
            const targetId = String(nested.sessionId || "main").toLowerCase();
            for (const s of sessionsList) {
              if (String(s.id).toLowerCase() === targetId || String(s.name).toLowerCase().includes("principal")) {
                s.status = "connected";
                s.connected = true;
              }
            }
          }
          return sessionsList;
        }
        return parseSessionStatusPayload(data).map(normalizeSessionInfo);
      } catch (error) {
        if (!is404Error(error)) throw error;
      }
    }

    throw new Error("Falha ao carregar sessões");
  },

  deleteSession: (sessionId: string) =>
    request<{ success?: boolean }>({ endpoint: `/session/${encodeURIComponent(normalizeSessionName(sessionId))}`, method: "DELETE" }),
  removeSession: (sessionId: string) =>
    request<{ success?: boolean }>({ endpoint: `/sessions/${encodeURIComponent(normalizeSessionName(sessionId))}`, method: "DELETE" }),
  purgeSession: (sessionId: string) =>
    request<{ success?: boolean; purged?: { session: boolean; conversations: number; contacts: number; aiMemory: number } }>({
      endpoint: `/session/${encodeURIComponent(normalizeSessionName(sessionId))}/purge?purgeData=true`,
      method: "DELETE",
    }),
  
  getSessionQr: (sessionId: string) =>
    request<{ qr?: string; status?: string }>({ endpoint: `/sessions/${encodeURIComponent(normalizeSessionName(sessionId))}/qr`, method: "GET" }),
  async getSessionStatusDetails(sessionId: string) {
    return request<{
      sessionId: string;
      sessionName: string;
      status: string;
      connected: boolean;
      systemConnected: boolean;
      retryCount: number;
      health: string;
      qrReady: boolean;
      lastError: string | null;
      logs: Array<{
        event: string;
        level: string;
        message: string;
        timestamp: string;
      }>;
    }>({
      endpoint: `/sessions/${encodeURIComponent(normalizeSessionName(sessionId))}/status`,
      method: "GET",
    });
  },
  async updateConversationAI(phone: string, aiEnabled: boolean) {
    return request<Conversation>({
      endpoint: `/conversations/${encodeURIComponent(phone)}/ai`,
      method: "PATCH",
      body: { aiEnabled },
    });
  },

  getCampaigns: async (sessionId?: string) => {
    const qs = sessionId && sessionId !== "all" ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    const data = await request<unknown>({ endpoint: `/api/campaigns${qs}`, method: "GET" });
    const entries = Array.isArray(data)
      ? data
      : data && typeof data === "object" && Array.isArray((data as { data?: unknown[] }).data)
        ? (data as { data?: unknown[] }).data ?? []
        : [];
    return entries.map(normalizeCampaignRecord);
  },
  createCampaign: (payload: Partial<CampaignRecord> & Record<string, unknown>) =>
    request<CampaignRecord>({ endpoint: "/api/campaigns", method: "POST", body: payload }),
  parseContext: async (formData: FormData) => axios.post(`${API_BASE_URL}/campaigns/parse-context`, formData, {
    headers: {
      ...await buildApiHeaders(),
      "Content-Type": "multipart/form-data",
    }
  }).then(res => res.data as { success: boolean; text: string; error?: string }),
  updateCampaign: (campaignId: string, payload: Partial<CampaignRecord> & Record<string, unknown>) =>
    request<CampaignRecord>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}`, method: "PUT", body: payload }),
  deleteCampaign: (campaignId: string) =>
    request<{ success?: boolean }>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}`, method: "DELETE" }),
  startCampaignDispatch: (campaignId: string, options?: { mode?: 'safe' | 'balanced' | 'fast' }) =>
    request<Record<string, unknown>>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}/start`, method: "POST", body: options || {} }),
  getCampaignMaturationStats: (sessionId?: string) => {
    const qs = sessionId && sessionId !== "all" ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return request<{ success?: boolean; data?: any }>({ endpoint: `/api/campaigns/maturation${qs}`, method: "GET" });
  },
  pauseCampaignDispatch: (campaignId: string) =>
    request<Record<string, unknown>>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}/pause`, method: "POST" }),
  resumeCampaignDispatch: (campaignId: string) =>
    request<Record<string, unknown>>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}/resume`, method: "POST" }),
  cancelCampaignDispatch: (campaignId: string) =>
    request<Record<string, unknown>>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}/cancel`, method: "POST" }),
  getCampaignDispatchStatus: (campaignId: string) =>
    request<Record<string, unknown>>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}/status`, method: "GET" }),
  getCampaignAnalysis: (campaignId: string) =>
    request<Record<string, unknown>>({ endpoint: `/api/campaigns/${encodeURIComponent(campaignId)}/analysis`, method: "GET" }),
  generateCampaignAI: (prompt: string, temperature?: string) =>
    request<Record<string, unknown>>({ endpoint: "/api/campaigns/generate-ai", method: "POST", body: { prompt, temperature } }),
  estimateAudience: (filters: Record<string, unknown>) =>
    request<Record<string, unknown>>({ endpoint: "/api/campaigns/preview-audience", method: "POST", body: filters }),
  getAIFollowupPlan: (conversationId: string, phone?: string) =>
    request<Record<string, unknown>>({ endpoint: "/api/ai/followup-plan", method: "POST", body: { conversationId, phone } }),
  getAIRecoveryApproach: (conversationId: string, phone?: string, lastTopic?: string) =>
    request<Record<string, unknown>>({ endpoint: "/api/ai/recovery-approach", method: "POST", body: { conversationId, phone, lastTopic } }),
  getZapflowVoices: () =>
    request<Record<string, unknown>>({ endpoint: "/api/ai/voices", method: "GET" }),
  saveVoiceProfile: (agentId: string, voiceId: string, params: Record<string, unknown>) =>
    request<Record<string, unknown>>({ endpoint: "/api/ai/voices/profiles", method: "POST", body: { agentId, voiceId, params } }),
  testVoiceSynthesis: (voiceId: string, text?: string, params?: Record<string, unknown>) =>
    request<Record<string, unknown>>({ endpoint: "/api/ai/voices/test-synthesis", method: "POST", body: { voiceId, text, params } }),
  getLeadKnowledgeGraph: (leadId: string) =>
    request<{ data?: { nodes: Array<{id: string; label: string; category: string; type: "lead" | "product" | "campaign" | "order" | "agent" | "memory"; details: string}>; edges: Array<{source: string; target: string; label: string}> } }>({ endpoint: `/api/ai/lead-knowledge-graph/${encodeURIComponent(leadId)}`, method: "GET" }),
  getLeadReactivationAnalysis: () =>
    request<Record<string, unknown>>({ endpoint: "/api/ai/lead-reactivation-analysis", method: "GET" }),
  reactivateLeads: (actions: Array<{ conversationId: string | number; action: string; message?: string }>) =>
    request<Record<string, unknown>>({ endpoint: "/api/ai/reactivate-leads", method: "POST", body: { actions } }),

  getBlockedContacts: () =>
    request<Record<string, unknown>>({ endpoint: "/api/contacts/blocked", method: "GET" }),
  blockContact: (phone: string) =>
    request<Record<string, unknown>>({ endpoint: `/api/contacts/${encodeURIComponent(phone)}/block`, method: "POST" }),
  unblockContact: (phone: string) =>
    request<Record<string, unknown>>({ endpoint: `/api/contacts/${encodeURIComponent(phone)}/unblock`, method: "POST" }),
  patchConversation: (conversationId: string, payload: { status?: string; lead_temperature?: string; funnel_stage?: string; tags?: string[]; name?: string; notes?: string; is_pinned?: boolean; pinned?: boolean; archived?: boolean; phone?: string; unread_count?: number; unreadCount?: number; is_muted?: boolean; muted?: boolean; pinnedQuickReplies?: string[]; pinned_quick_replies?: string[]; whatsappLabels?: string[]; whatsapp_labels?: string[] }) =>
    request<Record<string, unknown>>({ endpoint: `/api/conversations/${encodeURIComponent(conversationId)}`, method: "PATCH", body: payload }),
  updateConversationMeta: (conversationId: string, payload: { status?: string; lead_temperature?: string; funnel_stage?: string; tags?: string[]; name?: string; notes?: string; is_pinned?: boolean; pinned?: boolean; archived?: boolean; phone?: string; unread_count?: number; unreadCount?: number; is_muted?: boolean; muted?: boolean; pinnedQuickReplies?: string[]; pinned_quick_replies?: string[]; whatsappLabels?: string[]; whatsapp_labels?: string[] }) =>
    request<Record<string, unknown>>({ endpoint: `/api/conversations/${encodeURIComponent(conversationId)}`, method: "PATCH", body: payload }),
  createConversation: (payload: { phone: string; name?: string; sessionId?: string }) => {
    invalidateCache("conversations");
    return request<Conversation>({ endpoint: "/api/conversations", method: "POST", body: payload });
  },
  async deleteConversation(conversationId: string) {
    const data = await request<{ success?: boolean }>({ endpoint: `/api/conversations/${encodeURIComponent(conversationId)}`, method: "DELETE" });
    invalidateCache("conversations");
    return data;
  },
  deleteMessage: (messageId: string, scope: "local" | "everyone" = "local") =>
    request<{ success?: boolean; messageId?: string; scope?: "local" | "everyone"; revokedOnWhatsApp?: boolean }>({
      endpoint: `/api/messages/${encodeURIComponent(messageId)}`,
      method: "DELETE",
      body: { scope },
    }),
  forwardMessage: (messageId: string, payload: { phone: string; conversationId?: string; sessionId?: string }) =>
    request<Record<string, unknown>>({ endpoint: `/api/messages/${encodeURIComponent(messageId)}/forward`, method: "POST", body: payload }),

  getOutboundQueuePending: (limit?: number) =>
    request<{ items: OutboundQueueItem[] }>({ endpoint: withQuery("/api/outbound-queue/pending", { limit }), method: "GET" }),

  getOutboundQueueDeadLetters: (limit?: number) =>
    request<{ items: OutboundQueueItem[] }>({ endpoint: withQuery("/api/outbound-queue/dlq", { limit }), method: "GET" }),

  reprocessDeadLetter: (id: string, testing?: boolean) =>
    request<{ item: OutboundQueueItem }>({ endpoint: `/api/outbound-queue/dlq/${encodeURIComponent(id)}/reprocess`, method: "POST", body: { testing } }),

  async getQuickReplies(sessionId?: string) {
    try {
      const endpoint = withQuery("/api/quick-replies", {
        sessionId: sessionId && sessionId !== "current" ? sessionId : undefined,
      });
      const data = await request<any[]>({ endpoint, method: "GET" });
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },
  async getQuickReplyCategories() {
    return request<Record<string, { emoji: string; color: string }>>({ endpoint: "/api/quick-replies/categories", method: "GET" });
  },
  async saveQuickReplyCategory(category: string, appearance: { emoji: string; color: string }) {
    return request<Record<string, { emoji: string; color: string }>>({ endpoint: "/api/quick-replies/categories", method: "PUT", body: { category, ...appearance } });
  },
  async createQuickReply(payload: any) {
    return request<any>({ endpoint: "/api/quick-replies", method: "POST", body: payload });
  },
  async importWhatsappQuickReplies(entries: Array<{ shortcut: string; message: string }>) {
    return request<{ success: boolean; created: number; updated: number; skipped: number }>({ endpoint: "/api/quick-replies/import-whatsapp", method: "POST", body: { entries } });
  },
  async syncWhatsappQuickReplies(sessionId?: string, forceResync = false) {
    return request<{
      success: boolean;
      connected?: boolean;
      reason?: string;
      via?: string;
      extracted: number;
      created: number;
      updated: number;
      skipped: number;
    }>({
      endpoint: "/api/quick-replies/sync-whatsapp",
      method: "POST",
      body: { sessionId: sessionId || "main", forceResync },
      timeoutMs: 45_000,
    });
  },
  async updateQuickReply(id: string, payload: any) {
    return request<any>({ endpoint: `/api/quick-replies/${encodeURIComponent(id)}`, method: "PUT", body: payload });
  },
  async deleteQuickReply(id: string) {
    return request<any>({ endpoint: `/api/quick-replies/${encodeURIComponent(id)}`, method: "DELETE" });
  },
  async executeQuickReplyFlow(id: string, payload: { phone: string; sessionId?: string; conversationId?: string; overrideDelayMs?: number; sendId?: string; steps?: any[] }) {
    return request<{ success: boolean; stepsCount: number; flowRunId?: string }>({
      endpoint: `/api/quick-replies/${encodeURIComponent(id)}/execute`,
      method: "POST",
      body: payload,
    });
  },
  async cancelQuickReplyFlow(phone: string, context: { conversationId: string; sessionId?: string }) {
    return request<{ success: boolean; cancelled: boolean }>({
      endpoint: "/api/quick-replies/cancel-flow",
      method: "POST",
      body: { phone, ...context },
    });
  },
  async pauseQuickReplyFlow(phone: string, context: { conversationId: string; sessionId?: string }) {
    return request<{ success: boolean; paused: number }>({
      endpoint: "/api/quick-replies/pause-flow",
      method: "POST",
      body: { phone, ...context },
    });
  },
  async resumeQuickReplyFlow(phone: string, context: { conversationId: string; sessionId?: string }) {
    return request<{ success: boolean; resumed: number }>({
      endpoint: "/api/quick-replies/resume-flow",
      method: "POST",
      body: { phone, ...context },
    });
  },
  async getActiveQuickReplyFlow(phone: string, context: { conversationId: string; sessionId?: string }) {
    return request<any>({
      endpoint: withQuery(`/api/quick-replies/active-flow/${encodeURIComponent(phone)}`, context),
      method: "GET",
    });
  },
  async analyzeMediaWithAI(payload: { fileName: string; fileType: string; agentName?: string; companyDesc?: string }) {
    return request<{ success: boolean; descricao_ia: string; descricao_humana: string }>({
      endpoint: "/api/ai/analyze-media",
      method: "POST",
      body: payload,
    });
  },
  async generateFollowUpPrompt(payload: { agentName?: string; sector?: string; objective?: string; company?: string; products?: string }) {
    return request<{ success: boolean; prompt: string; error?: string }>({
      endpoint: "/api/ai/generate-followup-prompt",
      method: "POST",
      body: payload,
    });
  },
  async getUserProviders() {
    return request<{ success: boolean; providers: any[] }>({ endpoint: "/config/user-providers", method: "GET" });
  },
  async getAIProviders() {
    return this.getUserProviders();
  },
  async saveUserProvider(payload: { provider: string; api_key: string; model?: string; enabled?: boolean; settings?: Record<string, unknown> }) {
    return request<{ success: boolean; provider: any }>({ endpoint: "/config/user-providers", method: "POST", body: payload });
  },
  async testVoice(text: string, voiceId: string) {
    return request<{ success: boolean; url: string }>({
      endpoint: "/api/ai/voices/test",
      method: "POST",
      body: { text, voiceId },
    });
  },
  async restartAI() {
    return request<{ success: boolean; message: string }>({
      endpoint: "/config/ai/restart",
      method: "POST",
    });
  },
  async deployVPS() {
    return request<{ success: boolean; message: string }>({
      endpoint: "/config/ai/deploy-vps",
      method: "POST",
    });
  },
  async fetchTestSuites() {
    return request<{ success: boolean; data: any[] }>({
      endpoint: "/api/tests/suites",
      method: "GET",
    });
  },
  async runTestSuites(suiteIds?: string[]) {
    return request<{ success: boolean; data: any }>({
      endpoint: "/api/tests/run",
      method: "POST",
      body: { suiteIds },
    });
  },
  async generateTestScripts(suiteId?: string) {
    return request<{ success: boolean; data: any[] }>({
      endpoint: "/api/tests/generate",
      method: "POST",
      body: { suiteId },
    });
  },
  async fetchTestGraph() {
    return request<{ success: boolean; data: any }>({
      endpoint: "/api/tests/graph",
      method: "GET",
    });
  },
  async fetchTestHistory() {
    return request<{ success: boolean; data: any[] }>({
      endpoint: "/api/tests/history",
      method: "GET",
    });
  },
  async fetchOperationsMetrics(companyId?: string) {
    const query = companyId ? `?companyId=${encodeURIComponent(companyId)}` : "";
    return request<{ success: boolean; data: any }>({
      endpoint: `/api/operations/metrics${query}`,
      method: "GET",
    });
  },
  async getExecutiveAIInsights(companyId?: string) {
    const query = companyId ? `?companyId=${encodeURIComponent(companyId)}` : "";
    return request<{ success: boolean; data: any }>({
      endpoint: `/api/ai/executive-insights${query}`,
      method: "GET",
    });
  },
  async getProducts(params?: { category?: string; search?: string }) {
    const searchParams = new URLSearchParams();
    if (params?.category) searchParams.set("category", params.category);
    if (params?.search) searchParams.set("search", params.search);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return request<{ success: boolean; data: any[] }>({
      endpoint: `/api/products${query}`,
      method: "GET",
    });
  },
  async createProduct(payload: any) {
    return request<{ success: boolean; data: any; error?: string }>({
      endpoint: "/api/products",
      method: "POST",
      body: payload,
    });
  },
  async updateProduct(id: string, payload: any) {
    return request<{ success: boolean; data: any; error?: string }>({
      endpoint: `/api/products/${encodeURIComponent(id)}`,
      method: "PUT",
      body: payload,
    });
  },
  async deleteProduct(id: string) {
    return request<{ success: boolean; id: string; error?: string }>({
      endpoint: `/api/products/${encodeURIComponent(id)}`,
      method: "DELETE",
    });
  },
  async uploadProductImage(fileOrBase64: File | string) {
    if (typeof fileOrBase64 === "string") {
      return request<{ success: boolean; url: string; fileName: string }>({
        endpoint: "/api/products/upload-image",
        method: "POST",
        body: { image: fileOrBase64 },
      });
    }

    const formData = new FormData();
    formData.append("image", fileOrBase64);
    const session = loadAdminAuthSession();
    const token = session?.token || "";
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/products/upload-image`, {
      method: "POST",
      headers,
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Falha ao enviar imagem do produto");
    }
    return await res.json() as { success: boolean; url: string; fileName: string };
  },
  async syncWhatsAppCatalog(sessionId?: string) {
    return request<{ success: boolean; synced: number; waFetched?: number; total: number; data: any[]; message?: string }>({
      endpoint: "/api/catalog/sync",
      method: "POST",
      body: { sessionId },
    });
  },
  async getWhatsAppLabels(sessionId?: string) {
    const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return request<{ success: boolean; labels: Array<{ id: string; name: string; color: number; color_hex: string; deleted?: boolean }> }>({
      endpoint: `/api/whatsapp/labels${query}`,
      method: "GET",
    });
  },
  async createWhatsAppLabel(payload: { name: string; colorHex?: string; color?: number; sessionId?: string }) {
    return request<{
      success: boolean;
      label: { id: string; name: string; color: number; color_hex: string; deleted?: boolean };
      alreadyExists?: boolean;
    }>({
      endpoint: "/api/whatsapp/labels",
      method: "POST",
      body: payload,
    });
  },
  async updateWhatsAppLabel(id: string, payload: { name?: string; colorHex?: string; color?: number; sessionId?: string }) {
    return request<{
      success: boolean;
      label: { id: string; name: string; color: number; color_hex: string; deleted?: boolean };
    }>({
      endpoint: `/api/whatsapp/labels/${encodeURIComponent(id)}`,
      method: "PUT",
      body: payload,
    });
  },
  async deleteWhatsAppLabel(id: string, sessionId?: string) {
    const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return request<{
      success: boolean;
      deleted: boolean;
      labelId: string;
    }>({
      endpoint: `/api/whatsapp/labels/${encodeURIComponent(id)}${query}`,
      method: "DELETE",
    });
  },
  async syncWhatsAppLabels(sessionId?: string) {
    return request<{
      success: boolean;
      labels: Array<{ id: string; name: string; color: number; color_hex: string; deleted?: boolean }>;
      syncedCount: number;
    }>({
      endpoint: "/api/whatsapp/labels/sync",
      method: "POST",
      body: { sessionId },
    });
  },
  async autoTagConversation(conversationId: string | number) {
    return request<{
      success: boolean;
      tags: string[];
      whatsappLabels: string[];
      assigned: string[];
      conversation: any;
    }>({
      endpoint: `/api/conversations/${encodeURIComponent(String(conversationId))}/auto-tag`,
      method: "POST",
    });
  },
  async getCommerceCapabilities() {
    return request<{ success: boolean; data: any }>({
      endpoint: "/api/commerce/capabilities",
      method: "GET",
    });
  },
  async getCommerceOrders(params?: { conversationId?: string; phone?: string; status?: string }) {
    const searchParams = new URLSearchParams();
    if (params?.conversationId) searchParams.set("conversationId", params.conversationId);
    if (params?.phone) searchParams.set("phone", params.phone);
    if (params?.status) searchParams.set("status", params.status);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return request<{ success: boolean; orders: any[]; total: number }>({
      endpoint: `/api/commerce/orders${query}`,
      method: "GET",
    });
  },
  async getCommerceOrder(id: string) {
    return request<{ success: boolean; order: any }>({
      endpoint: `/api/commerce/orders/${id}`,
      method: "GET",
    });
  },
  async confirmCommerceOrder(id: string, notes?: string, sessionId?: string) {
    return request<{ success: boolean; order: any; message?: any }>({
      endpoint: `/api/commerce/orders/${id}/confirm`,
      method: "POST",
      body: { notes, sessionId },
    });
  },
  async rejectCommerceOrder(id: string, reason?: string, sessionId?: string) {
    return request<{ success: boolean; order: any; message?: any }>({
      endpoint: `/api/commerce/orders/${id}/reject`,
      method: "POST",
      body: { reason, sessionId },
    });
  },
  async createCommerceOrder(payload: {
    conversationId?: string;
    phone?: string;
    customerName?: string;
    items: Array<{
      productId?: string;
      id?: string;
      name?: string;
      title?: string;
      price: number;
      quantity: number;
      image?: string;
    }>;
    freight?: number;
    discount?: number;
    notes?: string;
    sessionId?: string;
  }) {
    return request<{ success: boolean; order?: any; whatsappResult?: any; error?: string }>({
      endpoint: "/api/commerce/orders/create",
      method: "POST",
      body: payload,
    });
  },
  async sendNativeCommerceProduct(payload: {
    phone?: string;
    remoteJid?: string;
    productId?: string;
    productIds?: string[];
    product?: any;
    caption?: string;
    conversationId?: string;
    sessionId?: string;
  }) {
    return request<{ success: boolean; whatsappMessageId?: string; product?: any; results?: any[] }>({
      endpoint: "/api/commerce/send-product",
      method: "POST",
      body: payload,
    });
  },
  async sendNativeCatalog(payload: {
    phone?: string;
    remoteJid?: string;
    conversationId?: string;
    sessionId?: string;
    caption?: string;
  }) {
    return request<{ success: boolean; whatsappMessageId?: string; error?: string }>({
      endpoint: "/api/commerce/send-catalog",
      method: "POST",
      body: payload,
    });
  },

  // ── WebBridge Commerce Companion ──────────────────────────────
  async getWebBridgeStatus(sessionId = "main") {
    return request<{
      success: boolean;
      sessionId: string;
      available: boolean;
      status: string;
      authenticated: boolean;
      phone: string | null;
      lastActive: number | null;
      pid: number | null;
      memoryMb: number;
      lastSyncAt: string | null;
      productCount: number;
      error?: string;
    }>({
      endpoint: `/api/webbridge/status?sessionId=${encodeURIComponent(sessionId)}`,
      method: "GET",
    });
  },
  async getWebBridgeQR(sessionId = "main") {
    return request<{
      success: boolean;
      sessionId: string;
      authenticated: boolean;
      status: string;
      qrImage: string | null;
      ref: string | null;
      error?: string;
    }>({
      endpoint: `/api/webbridge/qr?sessionId=${encodeURIComponent(sessionId)}`,
      method: "GET",
    });
  },
  async connectWebBridge(sessionId = "main") {
    return request<{ success: boolean; message: string; authenticated: boolean; status: string; error?: string }>({
      endpoint: "/api/webbridge/connect",
      method: "POST",
      body: { sessionId },
    });
  },
  async disconnectWebBridge(sessionId = "main") {
    return request<{ success: boolean; message: string; error?: string }>({
      endpoint: "/api/webbridge/disconnect",
      method: "POST",
      body: { sessionId },
    });
  },
  async syncWebBridgeCatalog(sessionId = "main") {
    return request<{
      success: boolean;
      extracted?: number;
      upserted?: number;
      total?: number;
      products?: any[];
      error?: string;
    }>({
      endpoint: "/api/webbridge/sync-catalog",
      method: "POST",
      body: { sessionId },
    });
  },
  async testWebBridgeConnection(sessionId = "main") {
    return request<{
      success: boolean;
      responseTimeMs: number;
      state: any;
      playwrightAvailable: boolean;
      chromiumPath: string;
      error?: string;
    }>({
      endpoint: "/api/webbridge/test-connection",
      method: "POST",
      body: { sessionId },
    });
  },
  async sendPuppetText(jid: string, text: string, sessionId = "main") {
    return request<{ success: boolean; method?: string; error?: string }>({
      endpoint: "/api/webbridge/puppet/send-text",
      method: "POST",
      body: { jid, text, sessionId },
    });
  },
  async sendPuppetProduct(jid: string, product: Record<string, any>, sessionId = "main") {
    return request<{ success: boolean; method?: string; error?: string }>({
      endpoint: "/api/webbridge/puppet/send-product",
      method: "POST",
      body: { jid, product, sessionId },
    });
  },
  async openPuppetChat(jid: string, sessionId = "main") {
    return request<{ success: boolean; method?: string; error?: string }>({
      endpoint: "/api/webbridge/puppet/open-chat",
      method: "POST",
      body: { jid, sessionId },
    });
  },

  // ── Commercial Quotes Engine ──────────────────────────────────
  async createQuote(payload: {
    clientPhone: string;
    clientName?: string;
    conversationId?: string;
    items: Array<{
      productId: string;
      code?: string;
      name: string;
      unitPrice: number;
      quantity: number;
      imageUrl?: string;
    }>;
    discountType?: "fixed" | "percent";
    discountValue?: number;
    shippingAmount?: number;
    notes?: string;
    validDays?: number;
  }) {
    return request<{ success: boolean; quote: any; error?: string }>({
      endpoint: "/api/quotes",
      method: "POST",
      body: payload,
    });
  },
  async listQuotes(params?: { clientPhone?: string; conversationId?: string; status?: string; limit?: number }) {
    const q = new URLSearchParams();
    if (params?.clientPhone) q.append("clientPhone", params.clientPhone);
    if (params?.conversationId) q.append("conversationId", params.conversationId);
    if (params?.status) q.append("status", params.status);
    if (params?.limit) q.append("limit", String(params.limit));
    return request<{ success: boolean; quotes: any[]; error?: string }>({
      endpoint: `/api/quotes?${q.toString()}`,
      method: "GET",
    });
  },
  async getQuote(id: string) {
    return request<{ success: boolean; quote: any; error?: string }>({
      endpoint: `/api/quotes/${id}`,
      method: "GET",
    });
  },
  async sendQuote(id: string, sessionId = "main") {
    return request<{ success: boolean; quote: any; whatsappMessageId?: string; error?: string }>({
      endpoint: `/api/quotes/${id}/send`,
      method: "POST",
      body: { sessionId },
    });
  },
  async acceptQuote(id: string) {
    return request<{ success: boolean; quote: any; order?: any; error?: string }>({
      endpoint: `/api/quotes/${id}/accept`,
      method: "POST",
    });
  },
  async rejectQuote(id: string, reason?: string) {
    return request<{ success: boolean; quote: any; error?: string }>({
      endpoint: `/api/quotes/${id}/reject`,
      method: "POST",
      body: { reason },
    });
  },

  // ── Universal Agent Factory & Product Brain ─────────────────────────────────
  async getAgentCapabilitiesMatrix() {
    return request<{ success: boolean; capabilities: any[] }>({
      endpoint: "/api/agent-factory/matrix",
      method: "GET",
    });
  },
  async getAgentFactoryTemplates() {
    return request<{ success: boolean; templates: any[] }>({
      endpoint: "/api/agent-factory/templates",
      method: "GET",
    });
  },
  async interpretAgentDescription(description: string) {
    return request<{ success: boolean; interpreted: any }>({
      endpoint: "/api/agent-factory/interpret",
      method: "POST",
      body: { description },
    });
  },
  async executeAgentTool(payload: any) {
    return request<{ success: boolean; result: any }>({
      endpoint: "/api/agent-factory/execute-tool",
      method: "POST",
      body: payload,
    });
  },
  async seedCertifiedDemoAgents() {
    return request<{ success: boolean; seededCount: number; agents: any[] }>({
      endpoint: "/api/agent-factory/seed-demo-agents",
      method: "POST",
    });
  },
  async searchCatalogSemantic(queryText: string, category?: string, limit = 10) {
    return request<{ success: boolean; products: any[]; detectedAttributes?: any }>({
      endpoint: "/api/products/semantic-search",
      method: "POST",
      body: { queryText, category, limit },
    });
  },
  async calculateNaturalQuote(naturalText: string, clientPhone?: string, clientName?: string) {
    return request<{ success: boolean; quote: any; resolvedItems: any[]; totalAmount: number; totalPixAmount: number; formattedMessage: string }>({
      endpoint: "/api/quotes/natural",
      method: "POST",
      body: { naturalText, clientPhone, clientName },
    });
  },
};

export async function requestApiEndpoint<T>(endpoint: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<T> {
  return request<T>({ endpoint, method: method as ProxyRequest["method"], body: body as Record<string, unknown> | undefined });
}
