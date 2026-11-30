import { create } from "zustand";
import type { Conversation, MetricsSummary, ChatMessage } from "@/core/services/apiService";
import { compareMessageTimes } from "@/core/runtime/utils/inboxNormalization";

function isSessionItemValid(item: any): boolean {
  return item && typeof item === "object" && typeof item.id === "string";
}

function isConversationValid(item: any): boolean {
  return item && typeof item === "object" && typeof item.id === "string";
}

function isMessageValid(item: any): boolean {
  return item && typeof item === "object" && typeof item.id === "string";
}

const MESSAGE_STATUS_RANK: Record<string, number> = {
  pending: 0,
  retry: 0,
  sending: 0,
  sent: 1,
  server_ack: 2,
  delivered: 3,
  device_ack: 3,
  read: 4,
  played: 5,
};

function mergeMessageStatus(
  current: ChatMessage["status"],
  incoming: ChatMessage["status"],
): ChatMessage["status"] {
  if (!incoming || current === incoming) return current ?? incoming;
  const isIncomingError = incoming === "failed" || incoming === "error" || incoming === "blocked";
  const isCurrentError = current === "failed" || current === "error" || current === "blocked";
  if (isIncomingError) return current === "read" || current === "played" ? current : "failed";
  if (isCurrentError) return incoming;

  const currentRank = MESSAGE_STATUS_RANK[String(current ?? "").toLowerCase()] ?? -1;
  const incomingRank = MESSAGE_STATUS_RANK[String(incoming).toLowerCase()] ?? -1;
  return incomingRank >= currentRank ? incoming : current;
}

function normalizeIdentityPart(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeConversationAddress(value: unknown): string {
  const raw = normalizeIdentityPart(value);
  if (!raw) return "";
  if (raw.includes("@g.us")) return raw;
  if (raw.includes("@s.whatsapp.net") || raw.includes("@c.us") || raw.includes("@lid")) {
    return raw.replace(/@(s\.whatsapp\.net|c\.us|lid)$/i, "").replace(/\D/g, "");
  }
  if (!/^[+\d\s().-]+$/.test(raw)) return "";
  return raw.replace(/\D/g, "");
}

export function isPhoneMatch(p1?: string | null, p2?: string | null): boolean {
  if (!p1 || !p2) return false;
  const raw1 = normalizeIdentityPart(p1);
  const raw2 = normalizeIdentityPart(p2);
  const isGroup1 = raw1.includes("@g.us");
  const isGroup2 = raw2.includes("@g.us");
  if (isGroup1 || isGroup2) return isGroup1 && isGroup2 && raw1 === raw2;

  const clean1 = normalizeConversationAddress(raw1);
  const clean2 = normalizeConversationAddress(raw2);
  if (!clean1 || !clean2) return false;
  if (clean1 === clean2) return true;
  
  const s1 = clean1.startsWith("55") && clean1.length > 10 ? clean1.slice(2) : clean1;
  const s2 = clean2.startsWith("55") && clean2.length > 10 ? clean2.slice(2) : clean2;
  if (s1 === s2) return true;
  
  if (s1.length >= 8 && s2.length >= 8) {
    return s1.slice(-8) === s2.slice(-8);
  }
  return false;
}

function getConversationIdentityScope(conversation: Partial<Conversation> & { remoteJid?: unknown; jid?: unknown; conversationId?: unknown }): string {
  const session = normalizeIdentityPart(conversation.sessionId) || "main";
  const address =
    normalizeConversationAddress(conversation.phone) ||
    normalizeConversationAddress(conversation.chatId) ||
    normalizeConversationAddress(conversation.remoteJid) ||
    normalizeConversationAddress(conversation.jid) ||
    normalizeConversationAddress(conversation.conversationId) ||
    normalizeConversationAddress(conversation.id);
  return address ? `${session}:${address}` : "";
}

function shouldMergeConversations(existing: Conversation, candidate: Partial<Conversation> & { id: string }): boolean {
  const existingScope = getConversationIdentityScope(existing);
  const candidateScope = getConversationIdentityScope(candidate);
  if (existingScope && candidateScope && existingScope === candidateScope) return true;

  const existingSession = normalizeIdentityPart(existing.sessionId) || "main";
  const candidateSession = normalizeIdentityPart(candidate.sessionId) || "main";
  if (existingSession !== candidateSession) return false;

  if (candidate.phone && (isPhoneMatch(existing.phone, candidate.phone) || isPhoneMatch(existing.chatId, candidate.phone))) return true;
  if (candidate.chatId && (isPhoneMatch(existing.phone, candidate.chatId) || isPhoneMatch(existing.chatId, candidate.chatId))) return true;

  const existingContactId = normalizeIdentityPart(existing.contactId);
  const candidateContactId = normalizeIdentityPart(candidate.contactId);
  return Boolean(candidateContactId && existingContactId === candidateContactId);
}

function getTime(value?: string | null): number {
  const parsed = new Date(value ?? "").getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeMessageTimestamp(value?: string | number | null): string {
  if (typeof value === "number" || (typeof value === "string" && /^\d{10,13}$/.test(value))) {
    const numericValue = Number(value);
    const milliseconds = Math.abs(numericValue) < 100_000_000_000 ? numericValue * 1000 : numericValue;
    const parsed = new Date(milliseconds);
    if (Number.isFinite(parsed.getTime())) return parsed.toISOString();
  }

  return typeof value === "string" && value ? value : new Date().toISOString();
}

function mergeConversationRecord(existing: Conversation, incoming: Partial<Conversation> | Conversation): Conversation {
  const incomingTime = getTime(incoming.lastMessageAt || incoming.updatedAt);
  const existingTime = getTime(existing.lastMessageAt || existing.updatedAt);
  const incomingIsNewer = !existingTime || !incomingTime || incomingTime >= existingTime;

  const resolvedLastMessage =
    incomingIsNewer && incoming.lastMessage !== undefined
      ? incoming.lastMessage
      : existing.lastMessage ?? incoming.lastMessage;

  const resolvedLastMessageAt =
    incomingIsNewer && incoming.lastMessageAt !== undefined
      ? incoming.lastMessageAt
      : existing.lastMessageAt ?? incoming.lastMessageAt;

  const resolvedLastMessageType =
    incomingIsNewer && incoming.lastMessageType !== undefined
      ? incoming.lastMessageType
      : existing.lastMessageType ?? incoming.lastMessageType;

  const resolvedUpdatedAt =
    incomingIsNewer && incoming.updatedAt !== undefined
      ? incoming.updatedAt
      : existing.updatedAt || incoming.updatedAt;

  return {
    ...existing,
    ...incoming,
    id: existing.id,
    phone: incoming.phone || existing.phone,
    chatId: incoming.chatId || existing.chatId,
    contactId: incoming.contactId || existing.contactId,
    sessionId: incoming.sessionId || existing.sessionId,
    contactName: incoming.contactName || existing.contactName,
    lastMessage: resolvedLastMessage || existing.lastMessage || "",
    lastMessageAt: resolvedLastMessageAt || existing.lastMessageAt || null,
    lastMessageType: resolvedLastMessageType || existing.lastMessageType || "text",
    updatedAt: resolvedUpdatedAt || existing.updatedAt,
    unread: typeof incoming.unread === "number" ? incoming.unread : Math.max(existing.unread ?? 0, (incoming as Conversation).unread ?? 0),
    tags: incoming.tags?.length ? incoming.tags : (existing.tags ?? []),
    aiEnabled: incoming.aiEnabled !== undefined ? incoming.aiEnabled : existing.aiEnabled,
    ai_reactivate_at: incoming.ai_reactivate_at !== undefined ? incoming.ai_reactivate_at : existing.ai_reactivate_at,
  };
}

function mergeMessageLists(base: ChatMessage[] = [], incoming: ChatMessage[] = [], conversationId: string): ChatMessage[] {
  const merged = [...base];
  for (const message of incoming) {
    if (!isMessageValid(message)) continue;

    const isDuplicate = merged.some((existing) => {
      if (existing.id === message.id) return true;
      if (existing.whatsappMessageId && message.whatsappMessageId && existing.whatsappMessageId === message.whatsappMessageId) return true;
      
      const existingIsTemp = String(existing.id).startsWith("temp-") || String(existing.id).startsWith("rt-");
      const messageIsTemp = String(message.id).startsWith("temp-") || String(message.id).startsWith("rt-");
      // Distinct confirmed database IDs are legitimate distinct messages (Scenario E)
      if (!existingIsTemp && !messageIsTemp && existing.id && message.id && String(existing.id) !== String(message.id)) {
        return false;
      }
      // Distinct WhatsApp IDs are legitimate distinct messages
      if (existing.whatsappMessageId && message.whatsappMessageId && existing.whatsappMessageId !== message.whatsappMessageId) {
        return false;
      }

      // Heuristic deduplication for outgoing messages duplicated by Baileys sync race-conditions (only when unconfirmed/temp)
      if (
        (existingIsTemp || messageIsTemp || !existing.id || !message.id) &&
        existing.fromMe === true &&
        message.fromMe === true &&
        existing.content === message.content &&
        existing.status !== "failed" &&
        message.status !== "failed"
      ) {
        const timeDiff = Math.abs(getTime(existing.createdAt) - getTime(message.createdAt));
        if (timeDiff < 5000) return true; // Deduplicate identical outgoing messages within 5 seconds
      }

      return false;
    });

    if (!isDuplicate) {
      merged.push({ ...message, conversationId });
    }
  }
  merged.sort(compareMessageTimes);
  return merged;
}

function dedupeConversationState(
  conversations: Conversation[],
  messagesByConversationId: Record<string, ChatMessage[]>,
): {
  conversations: Conversation[];
  messagesByConversationId: Record<string, ChatMessage[]>;
  aliasToCanonical: Record<string, string>;
} {
  const nextConversations: Conversation[] = [];
  const aliasToCanonical: Record<string, string> = {};
  let nextMessages = { ...messagesByConversationId };

  // Session-scoped lookup maps for O(1) canonical matching across thousands of contacts
  const idMap = new Map<string, number>();
  const scopeMap = new Map<string, number>();
  const phoneMap = new Map<string, number>();
  const contactMap = new Map<string, number>();

  function registerIndexes(conv: Conversation, index: number) {
    const session = normalizeIdentityPart(conv.sessionId) || "main";
    if (conv.id) idMap.set(`${session}:${conv.id}`, index);

    const scope = getConversationIdentityScope(conv);
    if (scope) scopeMap.set(scope, index);

    const phones = [conv.phone, conv.chatId].filter(Boolean) as string[];
    for (const p of phones) {
      const clean = p.replace(/\D/g, "");
      if (clean) {
        phoneMap.set(`${session}:${clean}`, index);
        if (clean.startsWith("55") && clean.length > 10) {
          phoneMap.set(`${session}:${clean.slice(2)}`, index);
        }
        if (clean.length >= 8) {
          phoneMap.set(`${session}:last8:${clean.slice(-8)}`, index);
        }
      }
    }

    const contactId = normalizeIdentityPart(conv.contactId);
    if (contactId) {
      contactMap.set(`${session}:${contactId}`, index);
    }
  }

  function findCanonicalIndex(conv: Conversation): number {
    const session = normalizeIdentityPart(conv.sessionId) || "main";

    // 1. Direct ID match within session
    if (conv.id) {
      const idx = idMap.get(`${session}:${conv.id}`);
      if (idx !== undefined) return idx;
    }

    // 2. Exact scope match (already prefixed with session)
    const scope = getConversationIdentityScope(conv);
    if (scope) {
      const idx = scopeMap.get(scope);
      if (idx !== undefined) return idx;
    }

    // 3. Phone / chatId matches within session
    const phones = [conv.phone, conv.chatId].filter(Boolean) as string[];
    for (const p of phones) {
      const clean = p.replace(/\D/g, "");
      if (clean) {
        const idxExact = phoneMap.get(`${session}:${clean}`);
        if (idxExact !== undefined) return idxExact;

        if (clean.startsWith("55") && clean.length > 10) {
          const idxNo55 = phoneMap.get(`${session}:${clean.slice(2)}`);
          if (idxNo55 !== undefined) return idxNo55;
        }

        if (clean.length >= 8) {
          const idxLast8 = phoneMap.get(`${session}:last8:${clean.slice(-8)}`);
          if (idxLast8 !== undefined) return idxLast8;
        }
      }
    }

    // 4. ContactId match within session
    const contactId = normalizeIdentityPart(conv.contactId);
    if (contactId) {
      const idxContact = contactMap.get(`${session}:${contactId}`);
      if (idxContact !== undefined) return idxContact;
    }

    return -1;
  }

  for (const conversation of conversations) {
    const existingIndex = findCanonicalIndex(conversation);
    if (existingIndex === -1) {
      const newIdx = nextConversations.length;
      nextConversations.push(conversation);
      aliasToCanonical[conversation.id] = conversation.id;
      registerIndexes(conversation, newIdx);
      continue;
    }

    const canonical = nextConversations[existingIndex];
    nextConversations[existingIndex] = mergeConversationRecord(canonical, conversation);
    aliasToCanonical[conversation.id] = canonical.id;
    aliasToCanonical[canonical.id] = canonical.id;
    registerIndexes(conversation, existingIndex);

    if (conversation.id !== canonical.id && nextMessages[conversation.id]) {
      nextMessages[canonical.id] = mergeMessageLists(nextMessages[canonical.id], nextMessages[conversation.id], canonical.id);
      delete nextMessages[conversation.id];
    }
  }

  nextMessages = migrateTemporaryMessageKeys(nextConversations, nextMessages);
  return { conversations: nextConversations, messagesByConversationId: nextMessages, aliasToCanonical };
}

function updateConversationInList(
  conversations: Conversation[],
  convIdx: number,
  updatedConv: Conversation,
  moveToTop: boolean,
): Conversation[] {
  if (convIdx < 0 || convIdx >= conversations.length) return conversations;
  if (!moveToTop || convIdx === 0) {
    const copy = conversations.slice();
    copy[convIdx] = updatedConv;
    return copy;
  }
  return [
    updatedConv,
    ...conversations.slice(0, convIdx),
    ...conversations.slice(convIdx + 1),
  ];
}

function findConversationIndex(
  conversations: Conversation[],
  candidate: Partial<Conversation> & { id: string },
): number {
  const byId = conversations.findIndex((conversation) => conversation.id === candidate.id);
  if (byId >= 0) return byId;

  const candidateSession = normalizeIdentityPart(candidate.sessionId) || "main";

  return conversations.findIndex((conversation) => {
    const conversationSession = normalizeIdentityPart(conversation.sessionId) || "main";
    if (conversationSession !== candidateSession) return false;

    return shouldMergeConversations(conversation, candidate);

  });
}

export function resolveStoreConversationId(conversations: Conversation[], targetId: string | number): string {
  if (!targetId) return String(targetId);

  const targetStr = String(targetId);
  const found = conversations.find(
    (c) =>
      String(c.id) === targetStr ||
      String(c.chatId) === targetStr ||
      isPhoneMatch(c.phone, targetStr) ||
      isPhoneMatch(c.chatId, targetStr)
  );

  return found ? String(found.id) : targetStr;
}

export function isSameOrDuplicateMessage(a: ChatMessage, b: ChatMessage): boolean {
  if (!a || !b) return false;

  // 1. Exact ID match
  if (String(a.id) === String(b.id)) return true;

  // 2. Temp ID replacement match
  const aIsTemp = String(a.id).startsWith("temp-");
  const bIsTemp = String(b.id).startsWith("temp-");
  const timeA = new Date(a.createdAt).getTime();
  const timeB = new Date(b.createdAt).getTime();
  const timeDiff = Math.abs(timeA - timeB);

  if ((aIsTemp || bIsTemp) && Boolean(a.fromMe) === Boolean(b.fromMe)) {
    const contentA = (a.content || "").trim();
    const contentB = (b.content || "").trim();
    if (contentA && contentA === contentB && (Number.isNaN(timeDiff) || timeDiff < 60000)) {
      return true;
    }
  }

  // 3. Different whatsappMessageId = definitely distinct messages
  if (a.whatsappMessageId && b.whatsappMessageId && a.whatsappMessageId !== b.whatsappMessageId) {
    return false;
  }

  // 4. Both have confirmed, distinct IDs = definitely distinct messages (Scenario E)
  if (!aIsTemp && !bIsTemp && a.id && b.id && String(a.id) !== String(b.id)) {
    return false;
  }

  // 5. Content + Direction + Time match (Deduplicate WebSocket vs HTTP only when at least one is unconfirmed or temporary)
  const contentA = (a.content || "").trim();
  const contentB = (b.content || "").trim();
  if (
    (aIsTemp || bIsTemp || !a.id || !b.id) &&
    contentA &&
    contentA === contentB &&
    Boolean(a.fromMe) === Boolean(b.fromMe) &&
    (a.mediaType ?? "text") === (b.mediaType ?? "text") &&
    !Number.isNaN(timeDiff) &&
    timeDiff < 5000
  ) {
    return true;
  }

  return false;
}

function migrateTemporaryMessageKeys(
  conversations: Conversation[],
  messagesByConversationId: Record<string, ChatMessage[]>
): Record<string, ChatMessage[]> {
  const nextMessages = { ...messagesByConversationId };
  let changed = false;

  for (const [key, messages] of Object.entries(nextMessages)) {
    if (!messages || messages.length === 0) continue;
    
    // If key is a JID or looks like a phone number (i.e. contains @ or is just digits)
    if (key.includes("@") || /^\d+$/.test(key.replace(/\D/g, ""))) {
      const resolvedId = resolveStoreConversationId(conversations, key);
      if (resolvedId !== key) {
        console.log(`[INBOX REALTIME] Migrating messages from temp key "${key}" to resolved conversation ID "${resolvedId}"`);
        const existingMessages = nextMessages[resolvedId] ?? [];
        const combined = [...existingMessages];
        
        for (const msg of messages) {
          if (!combined.some((m) => m.id === msg.id)) {
            combined.push({ ...msg, conversationId: resolvedId });
          }
        }
        combined.sort(compareMessageTimes);
        
        nextMessages[resolvedId] = combined;
        delete nextMessages[key];
        changed = true;
      }
    }
  }

  return changed ? nextMessages : messagesByConversationId;
}

export type RuntimeStatus =
  | "offline"
  | "connecting"
  | "online"
  | "reconnecting"
  | "degraded";

export type SessionStatus =
  | "connected"
  | "connecting"
  | "disconnected"
  | "qr"
  | "error"
  | "unknown";

export type AIResponseProgress = {
  companyId?: string;
  conversationId: string;
  phone?: string | null;
  sessionId?: string | null;
  agentName?: string | null;
  status: "analyzing" | "generating" | "queued" | "waiting" | "typing" | "sending" | "completed" | "cancelled" | "disabled" | "failed" | "no_agent";
  stage?: string;
  message?: string;
  startedAt: string;
  estimatedMs?: number;
  estimatedCompletionAt?: string | null;
  updatedAt?: string;
};

export type SessionItem = {
  isBanned?: boolean;
  id: string;
  sessionId?: string;
  connected?: boolean;
  name: string;
  phone?: string | null;
  profilePicture?: string | null;
  pushName?: string | null;
  status: SessionStatus;
  updatedAt?: string | null;
  raw?: any;
};

type AppState = {
  conversations: Conversation[];
  metrics: MetricsSummary | null;
  sessions: SessionItem[];
  lastQr: Record<string, string | null>;
  lastSyncAt: number | null;

  runtimeStatus: RuntimeStatus;
  websocketHealth: "online" | "offline" | "reconnecting";
  apiHealth: "ONLINE" | "RECONNECTING" | "OFFLINE";
  apiLatency: number | null;
  activeConversationId: string | null;
  isMobileChatOpen: boolean;
  messagesByConversationId: Record<string, ChatMessage[]>;
  unreadCounters: Record<string, number>;
  reconnectState: { attempts: number; lastAttemptAt: number | null };
  typingUsers: Record<string, boolean | "composing" | "recording">;
  aiProgressByConversationId: Record<string, AIResponseProgress>;
  activeSessionId: string | null;
  isNewChatDialogOpen: boolean;

  setConversations: (listOrUpdater: Conversation[] | ((prev: Conversation[]) => Conversation[])) => void;
  upsertConversation: (conv: Conversation) => void;
  upsertConversations: (conversations: Conversation[]) => void;
  setMetrics: (metrics: MetricsSummary | null) => void;

  setSessions: (sessionsOrUpdater: SessionItem[] | ((prev: SessionItem[]) => SessionItem[])) => void;
  upsertSession: (session: SessionItem) => void;
  removeSession: (sessionId: string) => void;

  setLastQr: (sessionId: string, qr: string | null) => void;
  clearLastQr: (sessionId: string) => void;
  clearAllQrs: () => void;
  reset: () => void;

  updateRuntimeStatus: (status: RuntimeStatus) => void;
  updateWebsocketHealth: (health: "online" | "offline" | "reconnecting") => void;
  updateApiHealth: (health: "ONLINE" | "RECONNECTING" | "OFFLINE", latency?: number | null) => void;
  setActiveConversationId: (id: string | null) => void;
  setIsMobileChatOpen: (isOpen: boolean) => void;
  setActiveSessionId: (id: string | null) => void;
  clearSessionData: (sessionId?: string | null) => void;
  setIsNewChatDialogOpen: (open: boolean) => void;
  setMessages: (conversationId: string, messages: ChatMessage[]) => void;
  addMessage: (conversationId: string, message: ChatMessage) => void;
  updateMessageStatus: (conversationId: string, messageId: string, status: ChatMessage["status"]) => void;
  updateMessageMetadata: (conversationId: string | undefined, messageId: string, patch: Partial<ChatMessage>) => void;
  deleteMessage: (conversationId: string, messageId: string) => void;
  updateConversationRealtime: (conv: Partial<Conversation> & { id: string }) => void;
  updateReconnectState: (updater: (prev: AppState["reconnectState"]) => AppState["reconnectState"]) => void;
  updateTypingStatus: (conversationId: string, isTyping: boolean | "composing" | "recording") => void;
  updateAIResponseProgress: (conversationId: string, progress: AIResponseProgress) => void;
  clearAIResponseProgress: (conversationId: string) => void;
};

export const useAppStore = create<AppState>((set) => ({
  conversations: [],
  metrics: null,
  sessions: [],
  lastQr: {},
  lastSyncAt: null,

  runtimeStatus: "offline",
  websocketHealth: "offline",
  apiHealth: "ONLINE",
  apiLatency: null,
  activeConversationId: null,
  isMobileChatOpen: false,
  messagesByConversationId: {},
  unreadCounters: {},
  reconnectState: { attempts: 0, lastAttemptAt: null },
  typingUsers: {},
  aiProgressByConversationId: {},
  activeSessionId: (() => {
    try {
      return localStorage.getItem("zapai_inbox_active_session") || null;
    } catch {
      return null;
    }
  })(),
  isNewChatDialogOpen: false,

  setActiveSessionId: (id) =>
    set((state) => {
      try {
        if (id) {
          localStorage.setItem("zapai_inbox_active_session", id);
        } else {
          localStorage.removeItem("zapai_inbox_active_session");
        }
      } catch {
        // ignore
      }
      if (state.activeSessionId !== id) {
        return {
          activeSessionId: id,
          activeConversationId: null,
          conversations: [],
          messagesByConversationId: {},
          typingUsers: {},
          aiProgressByConversationId: {},
        };
      }
      return { activeSessionId: id };
    }),

  clearSessionData: (sessionId) =>
    set((state) => {
      if (!sessionId || state.activeSessionId === sessionId) {
        return {
          activeConversationId: null,
          conversations: [],
          messagesByConversationId: {},
          typingUsers: {},
          aiProgressByConversationId: {},
        };
      }
      return {};
    }),

  setIsNewChatDialogOpen: (open) => set({ isNewChatDialogOpen: open }),

  setConversations: (listOrUpdater) =>
    set((state) => {
      const resolved =
        typeof listOrUpdater === "function"
          ? listOrUpdater(state.conversations)
          : listOrUpdater;
      if (!Array.isArray(resolved)) {
        console.warn("[Zustand Store] Invalid conversations payload (not an array):", resolved);
        return {};
      }
      const valid = resolved.filter(isConversationValid).map((c) => ({
        ...c,
        assignedAgentName: c.assignedAgentName ?? c.agent_name ?? c.assigned_to ?? null,
        agent_name: c.agent_name ?? c.assignedAgentName ?? c.assigned_to ?? null,
      }));
      const deduped = dedupeConversationState(valid, state.messagesByConversationId);
      return { 
        conversations: deduped.conversations, 
        messagesByConversationId: deduped.messagesByConversationId,
        activeConversationId: state.activeConversationId ? deduped.aliasToCanonical[state.activeConversationId] ?? state.activeConversationId : null,
        lastSyncAt: Date.now() 
      };
    }),

  upsertConversation: (conv) =>
    set((state) => {
      if (!isConversationValid(conv)) {
        console.warn("[Zustand Store] Invalid conversation ignored in upsertConversation:", conv);
        return {};
      }
      const mappedConv = {
        ...conv,
        assignedAgentName: conv.assignedAgentName ?? conv.agent_name ?? conv.assigned_to ?? null,
        agent_name: conv.agent_name ?? conv.assignedAgentName ?? conv.assigned_to ?? null,
      };
      const idx = findConversationIndex(state.conversations, mappedConv);
      let next: Conversation[];
      if (idx === -1) {
        const defaultConv: Conversation = {
          id: mappedConv.id,
          chatId: mappedConv.chatId || mappedConv.id,
          contactName: mappedConv.contactName || mappedConv.name || mappedConv.phone || "Contato",
          phone: mappedConv.phone || "",
          unread: mappedConv.unread ?? 0,
          updatedAt: mappedConv.updatedAt || new Date().toISOString(),
          status: mappedConv.status || "offline",
          lastMessage: mappedConv.lastMessage || "",
          sessionId: mappedConv.sessionId || "main",
          tags: mappedConv.tags || [],
        };
        const newConv = { ...defaultConv, ...mappedConv } as Conversation;
        next = [newConv, ...state.conversations];
      } else {
        const existing = state.conversations[idx];
        const updated = mergeConversationRecord(existing, mappedConv);
        next = state.conversations.slice();
        next[idx] = updated;
      }
      return { 
        conversations: next,
      };
    }),

  upsertConversations: (incoming) =>
    set((state) => {
      if (!Array.isArray(incoming) || incoming.length === 0) return {};
      const next = state.conversations.slice();
      const idMap = new Map<string, number>();
      for (let i = 0; i < next.length; i++) {
        const conv = next[i];
        const session = normalizeIdentityPart(conv.sessionId) || "main";
        idMap.set(`${session}:${conv.id}`, i);
        if (conv.chatId) idMap.set(`${session}:${conv.chatId}`, i);
        if (conv.phone) idMap.set(`${session}:${conv.phone.replace(/\D/g, "")}`, i);
      }

      let hasChanges = false;
      for (const raw of incoming) {
        if (!isConversationValid(raw)) continue;
        const conv = {
          ...raw,
          assignedAgentName: raw.assignedAgentName ?? raw.agent_name ?? raw.assigned_to ?? null,
          agent_name: raw.agent_name ?? raw.assignedAgentName ?? raw.assigned_to ?? null,
        };
        const session = normalizeIdentityPart(conv.sessionId) || "main";
        const cleanPhone = conv.phone ? conv.phone.replace(/\D/g, "") : "";
        const existingIdx =
          idMap.get(`${session}:${conv.id}`) ??
          (conv.chatId ? idMap.get(`${session}:${conv.chatId}`) : undefined) ??
          (cleanPhone ? idMap.get(`${session}:${cleanPhone}`) : undefined);

        if (existingIdx !== undefined) {
          next[existingIdx] = mergeConversationRecord(next[existingIdx], conv);
          hasChanges = true;
        } else {
          next.unshift(conv);
          idMap.set(`${session}:${conv.id}`, 0);
          hasChanges = true;
        }
      }

      if (!hasChanges) return {};
      return { conversations: next };
    }),

  setMetrics: (metrics) =>
    set(() => {
      if (metrics !== null && (typeof metrics !== "object" || Array.isArray(metrics))) {
        console.warn("[Zustand Store] Invalid metrics payload (not an object/null):", metrics);
        return {};
      }
      return { metrics, lastSyncAt: Date.now() };
    }),

  setSessions: (sessionsOrUpdater) =>
    set((state) => {
      const resolved =
        typeof sessionsOrUpdater === "function"
          ? sessionsOrUpdater(state.sessions)
          : sessionsOrUpdater;
      if (!Array.isArray(resolved)) {
        console.warn("[Zustand Store] Invalid sessions payload (not an array):", resolved);
        return {};
      }
      const valid = resolved.filter(isSessionItemValid);
      return { sessions: valid, lastSyncAt: Date.now() };
    }),

  upsertSession: (session) =>
    set((state) => {
      if (!isSessionItemValid(session)) {
        console.warn("[Zustand Store] Invalid session item ignored in upsertSession:", session);
        return {};
      }
      const index = state.sessions.findIndex((s) => s.id === session.id);
      if (index === -1) {
        return { sessions: [session, ...state.sessions], lastSyncAt: Date.now() };
      }

      const next = [...state.sessions];
      next[index] = { ...next[index], ...session };
      return { sessions: next, lastSyncAt: Date.now() };
    }),

  removeSession: (sessionId) =>
    set((state) => ({
      sessions: state.sessions.filter((s) => s.id !== sessionId),
      lastQr: Object.fromEntries(
        Object.entries(state.lastQr).filter(([key]) => key !== sessionId)
      ),
      lastSyncAt: Date.now(),
    })),

  setLastQr: (sessionId, qr) =>
    set((state) => ({
      lastQr: { ...state.lastQr, [sessionId]: qr },
    })),

  clearLastQr: (sessionId) =>
    set((state) => {
      const next = { ...state.lastQr };
      delete next[sessionId];
      return { lastQr: next };
    }),

  clearAllQrs: () => set(() => ({ lastQr: {} })),

  reset: () =>
    set({
      conversations: [],
      metrics: null,
      sessions: [],
      lastQr: {},
      lastSyncAt: null,
      runtimeStatus: "offline",
      websocketHealth: "offline",
      activeConversationId: null,
      isMobileChatOpen: false,
      messagesByConversationId: {},
      unreadCounters: {},
      reconnectState: { attempts: 0, lastAttemptAt: null },
      typingUsers: {},
      aiProgressByConversationId: {},
    }),

  updateRuntimeStatus: (runtimeStatus) => set({ runtimeStatus }),

  updateWebsocketHealth: (websocketHealth) => set({ websocketHealth }),

  updateApiHealth: (apiHealth, apiLatency = null) => set({ apiHealth, apiLatency }),

  setActiveConversationId: (activeConversationId) => set({ activeConversationId }),

  setIsMobileChatOpen: (isMobileChatOpen) => set({ isMobileChatOpen }),

  setMessages: (conversationId, messages) =>
    set((state) => {
      if (!Array.isArray(messages)) {
        console.warn(`[Zustand Store] Invalid messages payload for ${conversationId} ignored (not an array):`, messages);
        return {};
      }
      const resolvedId = resolveStoreConversationId(state.conversations, conversationId);
      const valid = messages.filter(isMessageValid).map((message) => ({ ...message, conversationId: resolvedId }));

      const deduped: ChatMessage[] = [];
      for (const msg of valid) {
        const existingIdx = deduped.findIndex((m) => isSameOrDuplicateMessage(m, msg));
        if (existingIdx === -1) {
          deduped.push(msg);
        } else {
          // Keep the message with more accurate / real ID
          if (String(deduped[existingIdx].id).startsWith("temp-") && !String(msg.id).startsWith("temp-")) {
            deduped[existingIdx] = msg;
          }
        }
      }

      deduped.sort(compareMessageTimes);

      return {
        messagesByConversationId: {
          ...state.messagesByConversationId,
          [resolvedId]: deduped,
        },
      };
    }),

  addMessage: (conversationId, incomingMessage) =>
    set((state) => {
      const messageTime = normalizeMessageTimestamp(incomingMessage.createdAt || incomingMessage.timestamp);
      const message: ChatMessage = { ...incomingMessage, createdAt: messageTime, timestamp: messageTime };
      if (!isMessageValid(message)) {
        console.warn(`[Zustand Store] Invalid message ignored in addMessage for ${conversationId}:`, message);
        return {};
      }
      const resolvedId = resolveStoreConversationId(state.conversations, conversationId);
      const current = state.messagesByConversationId[resolvedId] ?? [];
      
      const existingIdx = current.findIndex((m) => isSameOrDuplicateMessage(m, message));
      if (existingIdx !== -1) {
        const existing = current[existingIdx];
        const isExistingTemp = String(existing.id).startsWith("temp-") || String(existing.id).startsWith("rt-");
        const isIncomingReal = !String(message.id).startsWith("temp-");

        const next = current.slice();
        if (isExistingTemp || isIncomingReal) {
          next[existingIdx] = {
            ...existing,
            ...message,
            id: isIncomingReal ? message.id : existing.id,
            conversationId: resolvedId,
            status: mergeMessageStatus(existing.status, message.status),
          };
        } else {
          next[existingIdx] = {
            ...existing,
            status: mergeMessageStatus(existing.status, message.status),
          };
        }
        const convIdx = state.conversations.findIndex(
          (c) => String(c.id) === String(resolvedId) || String(c.chatId) === String(resolvedId) || isPhoneMatch(c.phone, resolvedId)
        );
        let nextConversations = state.conversations;
        if (convIdx !== -1) {
          const existingConv = state.conversations[convIdx];
          const existingConvTime = getTime(existingConv.lastMessageAt || existingConv.updatedAt);
          const isNewerMessage = !existingConvTime || getTime(messageTime) >= existingConvTime;
          const updatedConv: Conversation = {
            ...existingConv,
            lastMessage: isNewerMessage
              ? (message.content || (message.mediaType ? `[${message.mediaType}]` : existingConv.lastMessage))
              : existingConv.lastMessage,
            lastMessageType: isNewerMessage
              ? ((message.mediaType as any) || existingConv.lastMessageType || "text")
              : (existingConv.lastMessageType || "text"),
            lastMessageAt: isNewerMessage ? messageTime : (existingConv.lastMessageAt || existingConv.updatedAt),
            updatedAt: isNewerMessage ? messageTime : existingConv.updatedAt,
            unread: state.activeConversationId === existingConv.id ? 0 : existingConv.unread,
          };
          nextConversations = updateConversationInList(
            state.conversations,
            convIdx,
            updatedConv,
            isNewerMessage,
          );
        }

        return {
          conversations: nextConversations,
          messagesByConversationId: {
            ...state.messagesByConversationId,
            [resolvedId]: next,
          },
        };
      }

      const next = current.slice();

      if (message.fromMe && !message.id.startsWith("temp-")) {
        const tempIdx = next.findIndex((m) => m.id.startsWith("temp-") && (m.content || "").trim() === (message.content || "").trim());
        if (tempIdx !== -1) {
          next[tempIdx] = { ...message, conversationId: resolvedId };
          const convIdx = state.conversations.findIndex(
            (c) => String(c.id) === String(resolvedId) || String(c.chatId) === String(resolvedId) || isPhoneMatch(c.phone, resolvedId)
          );
          let nextConversations = state.conversations;
          if (convIdx !== -1) {
            const existingConv = state.conversations[convIdx];
            const existingConvTime = getTime(existingConv.lastMessageAt || existingConv.updatedAt);
            const isNewerMessage = !existingConvTime || getTime(messageTime) >= existingConvTime;
            const updatedConv: Conversation = {
              ...existingConv,
              lastMessage: isNewerMessage ? (message.content || existingConv.lastMessage) : existingConv.lastMessage,
              lastMessageType: isNewerMessage
                ? ((message.mediaType as any) || existingConv.lastMessageType || "text")
                : (existingConv.lastMessageType || "text"),
              lastMessageAt: isNewerMessage ? messageTime : (existingConv.lastMessageAt || existingConv.updatedAt),
              updatedAt: isNewerMessage ? messageTime : existingConv.updatedAt,
            };
            nextConversations = updateConversationInList(
              state.conversations,
              convIdx,
              updatedConv,
              isNewerMessage,
            );
          }

          return {
            conversations: nextConversations,
            messagesByConversationId: {
              ...state.messagesByConversationId,
              [resolvedId]: next,
            },
          };
        }
      }

      next.push({ ...message, conversationId: resolvedId });
      next.sort(compareMessageTimes);

      const convIdx = state.conversations.findIndex(
        (c) => String(c.id) === String(resolvedId) || String(c.chatId) === String(resolvedId) || isPhoneMatch(c.phone, resolvedId)
      );
      let nextConversations = state.conversations;
      if (convIdx !== -1) {
        const existingConv = state.conversations[convIdx];
        const existingConvTime = getTime(existingConv.lastMessageAt || existingConv.updatedAt);
        const isNewerMessage = !existingConvTime || getTime(messageTime) >= existingConvTime;
        const updatedConv: Conversation = {
          ...existingConv,
          lastMessage: isNewerMessage
            ? (message.content || (message.mediaType ? `[${message.mediaType}]` : existingConv.lastMessage))
            : existingConv.lastMessage,
          lastMessageType: isNewerMessage
            ? ((message.mediaType as any) || existingConv.lastMessageType || "text")
            : (existingConv.lastMessageType || "text"),
          lastMessageAt: isNewerMessage ? messageTime : (existingConv.lastMessageAt || existingConv.updatedAt),
          updatedAt: isNewerMessage ? messageTime : existingConv.updatedAt,
          unread: (!message.fromMe && state.activeConversationId !== existingConv.id) ? (existingConv.unread ?? 0) + 1 : existingConv.unread,
        };
        nextConversations = updateConversationInList(
          state.conversations,
          convIdx,
          updatedConv,
          isNewerMessage,
        );
      }

      return {
        conversations: nextConversations,
        messagesByConversationId: {
          ...state.messagesByConversationId,
          [resolvedId]: next,
        },
      };
    }),

  updateMessageStatus: (conversationId, messageId, status) =>
    set((state) => {
      const resolvedId = resolveStoreConversationId(state.conversations, conversationId);
      let targetId = resolvedId;
      let current = state.messagesByConversationId[resolvedId] ?? [];
      if (!current.some((m) => String(m.id) === String(messageId))) {
        for (const [convId, msgs] of Object.entries(state.messagesByConversationId)) {
          if (msgs.some((m) => String(m.id) === String(messageId))) {
            targetId = convId;
            current = msgs;
            break;
          }
        }
      }
      const updated = current.map((m) =>
        String(m.id) === String(messageId) ? { ...m, status: mergeMessageStatus(m.status, status) } : m
      );
      const nextConversations = state.conversations.map((c) => {
        if (String(c.id) === String(targetId)) {
          const lastMsg = updated[updated.length - 1];
          if (lastMsg && String(lastMsg.id) === String(messageId)) {
            return { ...c, lastMessageStatus: mergeMessageStatus(c.lastMessageStatus as any, status) as any };
          }
        }
        return c;
      });
      return {
        conversations: nextConversations,
        messagesByConversationId: {
          ...state.messagesByConversationId,
          [targetId]: updated,
        },
      };
    }),

  deleteMessage: (conversationId, messageId) =>
    set((state) => {
      const resolvedId = resolveStoreConversationId(state.conversations, conversationId);
      const current = state.messagesByConversationId[resolvedId] ?? [];
      const filtered = current.filter((m) => m.id !== messageId);
      return {
        messagesByConversationId: {
          ...state.messagesByConversationId,
          [resolvedId]: filtered,
        },
      };
    }),

  updateMessageMetadata: (conversationId, messageId, patch) =>
    set((state) => {
      const targetKey = conversationId ? resolveStoreConversationId(state.conversations, conversationId) : "";
      let resolvedKey = targetKey;
      let current = resolvedKey ? (state.messagesByConversationId[resolvedKey] ?? []) : [];
      if (!current.some((m) => String(m.id) === String(messageId))) {
        for (const [convId, msgs] of Object.entries(state.messagesByConversationId)) {
          if (msgs.some((m) => String(m.id) === String(messageId))) {
            resolvedKey = convId;
            current = msgs;
            break;
          }
        }
      }
      if (!resolvedKey || current.length === 0) return {};
      const updated = current.map((m) =>
        String(m.id) === String(messageId)
          ? {
              ...m,
              ...patch,
              analysis_json: patch.analysis_json
                ? { ...(m.analysis_json || {}), ...patch.analysis_json }
                : m.analysis_json,
            }
          : m
      );
      return {
        messagesByConversationId: {
          ...state.messagesByConversationId,
          [resolvedKey]: updated,
        },
      };
    }),

  updateConversationRealtime: (conv) =>
    set((state) => {
      if (!conv || typeof conv !== "object" || typeof conv.id !== "string") {
        console.warn("[Zustand Store] Invalid conversation ignored in updateConversationRealtime:", conv);
        return {};
      }
      const resolvedId = resolveStoreConversationId(state.conversations, conv.id);
      const mappedConv = {
        ...conv,
        id: resolvedId,
        assignedAgentName: conv.assignedAgentName ?? conv.agent_name ?? conv.assigned_to ?? undefined,
        agent_name: conv.agent_name ?? conv.assignedAgentName ?? conv.assigned_to ?? undefined,
      };
      if (mappedConv.assignedAgentName === undefined) delete mappedConv.assignedAgentName;
      if (mappedConv.agent_name === undefined) delete mappedConv.agent_name;

      const idx = findConversationIndex(state.conversations, mappedConv);
      let next;
      if (idx === -1) {
        // Se a conversa não existir na lista, adicionamos como nova (cast parcial para Conversation)
        if (!isConversationValid(mappedConv)) {
          console.warn("[Zustand Store] Invalid conversation shape in updateConversationRealtime add ignored:", mappedConv);
          return {};
        }
        const defaultConv: Conversation = {
          id: mappedConv.id,
          chatId: mappedConv.chatId || mappedConv.id,
          contactName: mappedConv.contactName || mappedConv.name || mappedConv.phone || "Contato",
          phone: mappedConv.phone || "",
          unread: mappedConv.unread ?? 0,
          lastMessageAt: mappedConv.lastMessageAt || mappedConv.updatedAt || new Date().toISOString(),
          updatedAt: mappedConv.updatedAt || new Date().toISOString(),
          status: mappedConv.status || "offline",
          lastMessage: mappedConv.lastMessage || "",
          sessionId: mappedConv.sessionId || "main",
          tags: mappedConv.tags || [],
        };
        const newConv = { ...defaultConv, ...mappedConv } as Conversation;
        next = [newConv, ...state.conversations];
      } else {
        const existing = state.conversations[idx];
        const updated = mergeConversationRecord(existing, mappedConv as Conversation);
        const existingTime = getTime(existing.lastMessageAt || existing.updatedAt);
        const updatedTime = getTime(updated.lastMessageAt || updated.updatedAt);
        const isNewer = updatedTime > existingTime;
        next = updateConversationInList(state.conversations, idx, updated, isNewer);
      }
      return { 
        conversations: next,
      };
    }),

  updateReconnectState: (updater) =>
    set((state) => ({
      reconnectState: updater(state.reconnectState),
    })),

  updateTypingStatus: (conversationId, isTyping) =>
    set((state) => ({
      typingUsers: {
        ...state.typingUsers,
        [conversationId]: isTyping,
      },
    })),

  updateAIResponseProgress: (conversationId, progress) =>
    set((state) => {
      const resolvedId = resolveStoreConversationId(state.conversations, conversationId);
      return {
        aiProgressByConversationId: {
          ...state.aiProgressByConversationId,
          [resolvedId]: { ...progress, conversationId: resolvedId },
        },
      };
    }),

  clearAIResponseProgress: (conversationId) =>
    set((state) => {
      const resolvedId = resolveStoreConversationId(state.conversations, conversationId);
      const next = { ...state.aiProgressByConversationId };
      delete next[resolvedId];
      return { aiProgressByConversationId: next };
    }),
}));

if (typeof window !== "undefined") {
  (window as any).useAppStore = useAppStore;
  (window as any).__ZAPAI_APP_STORE__ = useAppStore;
}
