/**
 * RuntimeProvider — Central WebSocket hydration layer.
 *
 * Architecture:
 * - ONE shared Socket.IO connection (managed by socketService.ts)
 * - ONE subscriber registered via connectInboxSocket()
 * - ALL session/QR/conversation events route through Zustand store
 * - Pages read from useAppStore() — no per-page polling or duplicate sockets
 *
 * Data flow:
 *   Backend WS event → socketService → RuntimeProvider subscriber → Zustand store → UI
 *
 * What this provider owns:
 * - WebSocket lifecycle (connect/disconnect/reconnect awareness)
 * - Initial API hydration (sessions, conversations, metrics)
 * - Re-hydration on reconnect
 * - Realtime subscriptions for WhatsApp sessions and QR codes
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { connectInboxSocket, forceReconnectInboxSocket } from "@/core/runtime/socket/socketManager";
import { apiService, type ChatMessage, type Conversation } from "@/core/services/apiService";
import { useAppStore, isPhoneMatch, normalizeMessageTimestamp } from "@/state/stores/appStore";
import { API_ORIGIN } from "@/core/lib/backendConfig";
import { normalizeSession, getSessionId } from "@/core/services/normalizeSession";
import {
  buildRuntimeCoherenceSnapshot,
  persistRuntimeCoherenceSnapshot,
} from "@/core/runtime/services/runtimeCoherenceService";
import { compareMessageTimes, parseChatsLoadedPayload, parseContactsLoadedPayload } from "@/core/runtime/utils/inboxNormalization";
import type { SessionItem } from "@/state/stores/appStore";

type RuntimeStatus = "online" | "reconnecting" | "offline";
const RUNTIME_DEBUG_LOGS = import.meta.env.DEV;

function runtimeInfo(...args: Parameters<typeof console.info>) {
  if (RUNTIME_DEBUG_LOGS) console.info(...args);
}

function runtimeWarn(...args: Parameters<typeof console.warn>) {
  if (RUNTIME_DEBUG_LOGS) console.warn(...args);
}

const RUNTIME_CONVERSATIONS_PAGE_SIZE = 40;

export function mergePageOneConversations(
  prev: Conversation[],
  incoming: Conversation[],
  targetSessionId?: string,
): Conversation[] {
  const normalizedTarget =
    targetSessionId && targetSessionId !== "all" ? String(targetSessionId).trim().toLowerCase() : "";
  const compatiblePrev = normalizedTarget
    ? prev.filter((c) => {
        const s = String(c.sessionId ?? (c as any).session_id ?? "main").trim().toLowerCase();
        return s === normalizedTarget;
      })
    : prev;
  if (compatiblePrev.length === 0) return incoming;
  const byId = new Map<string, Conversation>();
  for (const item of compatiblePrev) {
    byId.set(String(item.id), item);
  }
  for (const fresh of incoming) {
    const key = String(fresh.id);
    const existing = byId.get(key);
    byId.set(key, existing ? { ...existing, ...fresh } : fresh);
  }
  return Array.from(byId.values());
}

export async function refreshHistoryForActiveConversation(
  conversationId: string,
  dependencies: {
    fetchMessages: (id: string) => Promise<ChatMessage[]>;
    getState: () => {
      activeConversationId: string | null;
      conversations: Conversation[];
      messagesByConversationId: Record<string, ChatMessage[]>;
      setMessages: (id: string, messages: ChatMessage[]) => void;
    };
  },
): Promise<boolean> {
  const before = dependencies.getState().messagesByConversationId[conversationId] || [];
  const fetched = await dependencies.fetchMessages(conversationId);
  const current = dependencies.getState();
  if (String(current.activeConversationId ?? "") !== conversationId) return false;
  const resolvedId = current.conversations.find((conversation) => String(conversation.id) === conversationId)?.id ?? conversationId;
  const existing = current.messagesByConversationId[String(resolvedId)] || [];
  const beforeById = new Map(before.map((message) => [String(message.id), message]));
  const fetchedById = new Map(fetched.map((message) => [String(message.id), message]));
  const existingById = new Map(existing.map((message) => [String(message.id), message]));
  const merged = new Map<string, ChatMessage>();
  for (const id of new Set([...beforeById.keys(), ...fetchedById.keys(), ...existingById.keys()])) {
    const newest = existingById.get(id);
    const existedAtStart = beforeById.get(id);
    const currentChangedDuringFetch = newest && newest !== existedAtStart;
    const message = currentChangedDuringFetch ? newest : (fetchedById.get(id) || newest);
    if (message) merged.set(id, message);
  }
  current.setMessages(conversationId, [...merged.values()].sort(compareMessageTimes));
  return true;
}

type RuntimeContextValue = {
  status: RuntimeStatus;
  connectedSessions: number;
  hydrated: boolean;
  forceRefresh: () => Promise<void>;
  forceReconnect: () => void;
};

const RuntimeContext = createContext<RuntimeContextValue>({
  status: "offline",
  connectedSessions: 0,
  hydrated: false,
  forceRefresh: async () => {},
  forceReconnect: () => {},
});

function isConnectedSession(session: SessionItem): boolean {
  return session.status === "connected";
}

function getPreferredConversationSessionId(sessions: SessionItem[]): string | undefined {
  return sessions.find(isConnectedSession)?.id || sessions[0]?.id || undefined;
}

function normalizeRuntimeIdentityPart(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function isSessionMatch(convSessionId?: string, incomingSessionId?: string): boolean {
  if (!incomingSessionId) return true;
  const normalize = (s?: string) => {
    const val = String(s || "main").trim().toLowerCase();
    return val === "default" || val === "" ? "main" : val;
  };
  return normalize(convSessionId) === normalize(incomingSessionId);
}

function resolveConversationIdForRealtimeMessage(
  incoming: Partial<Omit<ChatMessage, "status">> & {
    contactId?: string;
    phone?: string;
    remoteJid?: string;
    sessionId?: string;
  },
  conversations: Conversation[],
): string | null {
  console.log(`[INBOX REALTIME] [REALTIME_MESSAGE] Resolving conversation for message: id=${incoming.id} phone=${incoming.phone} chatId=${incoming.chatId} conversationId=${incoming.conversationId} sessionId=${incoming.sessionId}`);

  // 0. Primary key match (database conversation UUID/ID takes absolute precedence)
  if (incoming.conversationId) {
    const pkMatch = conversations.find((c) => String(c.id) === String(incoming.conversationId));
    if (pkMatch) {
      console.log(`[INBOX REALTIME] [PK MATCH] Direct database ID match found: ${pkMatch.id}`);
      return pkMatch.id;
    }
  }

  const incomingId = incoming.conversationId || incoming.chatId;
  const incomingPhone = incoming.phone || incoming.chatId || incoming.remoteJid;

  // Check active conversation first to avoid mismatches
  const activeId = useAppStore.getState().activeConversationId;
  console.log(`[INBOX REALTIME] [ACTIVE_CONVERSATION] Current active conversation: ${activeId}`);
  if (activeId) {
    const activeConv = conversations.find((c) => String(c.id) === String(activeId));
    if (activeConv) {
      const isIdMatch = incomingId && (String(activeConv.id) === String(incomingId) || String(activeConv.chatId) === String(incomingId));
      const isPhoneMatched = incomingPhone && (isPhoneMatch(activeConv.phone, incomingPhone) || isPhoneMatch(activeConv.chatId, incomingPhone));
      const sessMatch = isSessionMatch(activeConv.sessionId, incoming.sessionId);

      if ((isIdMatch || isPhoneMatched) && sessMatch) {
        console.log(`[INBOX REALTIME] [SESSION MATCH] [CONVERSATION RESOLVED] Matched incoming message to active conversation: activeId=${activeId}`);
        return activeId;
      }
    }
  }

  // 1. Direct ID match
  if (incomingId) {
    const directMatch = conversations.find((c) =>
      (String(c.id) === String(incomingId) || String(c.chatId) === String(incomingId)) &&
      isSessionMatch(c.sessionId, incoming.sessionId)
    );
    if (directMatch) {
      console.log(`[INBOX REALTIME] [SESSION MATCH] [CONVERSATION RESOLVED] Direct match found: ${directMatch.id}`);
      return directMatch.id;
    }
  }

  // 2. Phone match
  if (incomingPhone) {
    const phoneMatch = conversations.find((c) =>
      (isPhoneMatch(c.phone, incomingPhone) || isPhoneMatch(c.chatId, incomingPhone)) &&
      isSessionMatch(c.sessionId, incoming.sessionId)
    );
    if (phoneMatch) {
      console.log(`[INBOX REALTIME] [SESSION MATCH] [CONVERSATION RESOLVED] Phone match found: ${phoneMatch.id}`);
      return phoneMatch.id;
    }
  }

  // 3. Contact ID match
  const incomingContactId = normalizeRuntimeIdentityPart(incoming.contactId);
  if (incomingContactId) {
    const contactMatch = conversations.find((c) =>
      normalizeRuntimeIdentityPart(c.contactId) === incomingContactId &&
      isSessionMatch(c.sessionId, incoming.sessionId)
    );
    if (contactMatch) {
      console.log(`[INBOX REALTIME] [SESSION MATCH] [CONVERSATION RESOLVED] Contact ID match found: ${contactMatch.id}`);
      return contactMatch.id;
    }
  }

  const fallback = incoming.conversationId || incoming.chatId || incoming.phone || incoming.remoteJid || null;
  console.log(`[INBOX REALTIME] [CONVERSATION RESOLVED] Match fallback: ${fallback}`);
  return fallback;
}

export function useRuntime() {
  return useContext(RuntimeContext);
}

export function RuntimeProvider({ children }: { children: ReactNode }) {
  // Resolve socket URL once
  const socketUrl = API_ORIGIN || (typeof window !== "undefined" ? window.location.origin : "");

  const [status, setStatus] = useState<RuntimeStatus>("offline");
  const [hydrated, setHydrated] = useState(false);
  const [initialHydrationComplete, setInitialHydrationComplete] = useState(false);

  // Refs for values used inside socket callbacks — prevents effect re-runs
  const disconnectedAtRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const sessionDataRefreshRef = useRef<{
    metricsSessionId: string | null;
    conversationsSessionId?: string;
    metricsOk: boolean;
    conversationsOk: boolean;
  } | null>(null);
  const statusRef = useRef<RuntimeStatus>("offline");
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryAttemptedRef = useRef(false);
  const typingTimersRef = useRef<Map<string, any>>(new Map());
  const aiProgressTimersRef = useRef<Map<string, number>>(new Map());
  const historyRefreshTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const conversationRefreshDebounceRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearTypingTimeout = useCallback((conversationId: string) => {
    const existingTimer = typingTimersRef.current.get(conversationId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      typingTimersRef.current.delete(conversationId);
    }
  }, []);

  const setTypingTimeout = useCallback((conversationId: string) => {
    clearTypingTimeout(conversationId);
    const timer = setTimeout(() => {
      useAppStore.getState().updateTypingStatus(conversationId, false);
      typingTimersRef.current.delete(conversationId);
    }, 10000); // 10s timeout
    typingTimersRef.current.set(conversationId, timer);
  }, [clearTypingTimeout]);

  // Keep refs in sync
  hydratedRef.current = hydrated;
  statusRef.current = status;

  const sessions = useAppStore((s) => s.sessions);
  const activeSessionId = useAppStore((state) => state.activeSessionId);

  const connectedSessions = Array.isArray(sessions)
    ? sessions.filter((s) => s && s.status === "connected").length
    : 0;

  // Full API refresh — called on mount and on reconnect
  const loadFromApi = useCallback(async (options?: { forceConversations?: boolean }) => {
    const t0 = performance.now();
    let metricsSessionId = useAppStore.getState().activeSessionId;
    let conversationsSessionId: string | undefined;
    runtimeInfo("[Runtime] hydration:start");

    // Render the application immediately. Inbox-level caches/skeletons provide
    // useful content while the network refresh continues progressively.
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      setHydrated(true);
    }

    try {
      if (!recoveryAttemptedRef.current) {
        recoveryAttemptedRef.current = true;
        void apiService.recoverSessions().catch((error) => {
          runtimeWarn("[Runtime] session:recover skipped", error instanceof Error ? error.message : error);
        });
      }

      const initialStore = useAppStore.getState();
      const knownSessions = Array.isArray(initialStore.sessions)
        ? initialStore.sessions.map(normalizeSession)
        : [];
      const activeSessionId = initialStore.activeSessionId;
      const conversationSessionId = getPreferredConversationSessionId(knownSessions) || activeSessionId || undefined;
      metricsSessionId = activeSessionId;
      conversationsSessionId = conversationSessionId;

      // These endpoints are independent. Running them together removes an
      // entire network round-trip from every initial load and reconnect.
      const [sessionsResult, conversationsResult, metricsResult] = await Promise.allSettled([
        apiService.listSessions(),
        apiService.getConversations(Boolean(options?.forceConversations), {
          limit: RUNTIME_CONVERSATIONS_PAGE_SIZE,
          sessionId: conversationSessionId,
        }),
        apiService.getMetrics(activeSessionId),
      ]);

      const normalizedSessions =
        sessionsResult.status === "fulfilled" && Array.isArray(sessionsResult.value)
          ? sessionsResult.value.map(normalizeSession)
          : [];

      runtimeInfo("[Runtime] hydration:raw", {
        sessions: sessionsResult.status === "fulfilled" ? sessionsResult.value : sessionsResult,
        conversations: conversationsResult.status === "fulfilled" ? `${Array.isArray(conversationsResult.value) ? conversationsResult.value.length : "NOT_ARRAY"} items` : conversationsResult,
        metrics: metricsResult.status === "fulfilled" ? metricsResult.value : metricsResult,
      });

      const store = useAppStore.getState();
      const sessionsOk = sessionsResult.status === "fulfilled" && Array.isArray(sessionsResult.value);
      const conversationsOk = conversationsResult.status === "fulfilled" && Array.isArray(conversationsResult.value);
      const metricsOk = metricsResult.status === "fulfilled" && Boolean(metricsResult.value);
      sessionDataRefreshRef.current = {
        metricsSessionId,
        conversationsSessionId,
        metricsOk,
        conversationsOk,
      };

      if (sessionsOk) {
        store.setSessions(normalizedSessions);
        for (const session of normalizedSessions) {
          if (session.status === "connected") store.clearLastQr(session.id);
        }
      }
      if (conversationsOk) {
        store.setConversations((prev) =>
          mergePageOneConversations(prev, conversationsResult.value, conversationSessionId),
        );
      }
      if (metricsOk) store.setMetrics(metricsResult.value);

      const apiHealthy = sessionsOk && conversationsOk && metricsOk;
      persistRuntimeCoherenceSnapshot(
        buildRuntimeCoherenceSnapshot({
          apiHealthy,
          mismatchReason: apiHealthy ? null : "Carregamento parcial do backend oficial detectado.",
          socketOrigin: socketUrl,
          websocketHealthy: statusRef.current === "online",
        }),
      );

      const elapsed = Math.round(performance.now() - t0);
      const sCount = sessionsOk ? normalizedSessions.length : 0;
      const cCount = conversationsOk ? conversationsResult.value.length : 0;
      runtimeInfo(`[Runtime] hydration:done sessions=${sCount} conversations=${cCount} elapsed=${elapsed}ms`);
    } catch (err) {
      runtimeWarn("[Runtime] hydration:error", err instanceof Error ? err.message : err);
      sessionDataRefreshRef.current = {
        metricsSessionId,
        conversationsSessionId,
        metricsOk: false,
        conversationsOk: false,
      };
      persistRuntimeCoherenceSnapshot(
        buildRuntimeCoherenceSnapshot({
          apiHealthy: false,
          mismatchReason: "Falha ao carregar dados do backend oficial.",
          socketOrigin: socketUrl,
          websocketHealthy: statusRef.current === "online",
        }),
      );
    } finally {
      hydratedRef.current = true;
      setHydrated(true);
      setInitialHydrationComplete(true);
    }
  }, []);

  const forceRefresh = useCallback(async () => {
    await loadFromApi({ forceConversations: true });
  }, [loadFromApi]);

  const forceReconnect = useCallback(() => {
    forceReconnectInboxSocket();
  }, []);

  // Debounced refresh for reconnect — avoid flooding API after brief disconnection
  const debouncedRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => void loadFromApi({ forceConversations: true }), 600);
  }, [loadFromApi]);

  // Debounced fetch for conversations when updates or missing conversations arrive
  const debouncedRefreshConversations = useCallback((sessionId?: string) => {
    const key = sessionId || "default";
    const existing = conversationRefreshDebounceRef.current.get(key);
    if (existing) clearTimeout(existing);
    conversationRefreshDebounceRef.current.set(
      key,
      setTimeout(() => {
        conversationRefreshDebounceRef.current.delete(key);
        void apiService
          .getConversations(true, { limit: RUNTIME_CONVERSATIONS_PAGE_SIZE, sessionId: sessionId || undefined })
          .then((rows) => {
            if (Array.isArray(rows) && rows.length > 0) {
              useAppStore.getState().setConversations((prev) =>
                mergePageOneConversations(prev, rows, sessionId),
              );
            }
          })
          .catch(() => {});
      }, 400)
    );
  }, []);

  // ─── Main effect: WebSocket subscription ─────────────────────
  useEffect(() => {
    if (!socketUrl) return;

    // Initial hydration
    void loadFromApi();

    const disconnect = connectInboxSocket({
      socketUrl,

      onSocketConnected: () => {
        runtimeInfo("[Runtime] socket:connected");
        setStatus("online");
        useAppStore.getState().updateRuntimeStatus("online");
        useAppStore.getState().updateWebsocketHealth("online");
        disconnectedAtRef.current = null;
        persistRuntimeCoherenceSnapshot(
          buildRuntimeCoherenceSnapshot({
            apiHealthy: true,
            mismatchReason: null,
            socketOrigin: socketUrl,
            websocketHealthy: true,
          }),
        );

        // Re-hydrate on reconnect (not on first connect — loadFromApi handles that)
        if (hydratedRef.current) {
          runtimeInfo("[Runtime] reconnect:rehydrating");
          debouncedRefresh();
        }
      },

      onSocketDisconnected: () => {
        const now = Date.now();
        if (!disconnectedAtRef.current) {
          disconnectedAtRef.current = now;
        }
        const elapsed = now - (disconnectedAtRef.current ?? now);
        const nextStatus = elapsed < 30_000 ? "reconnecting" : "offline";
        runtimeWarn(`[Runtime] socket:disconnected status=${nextStatus} elapsed=${elapsed}ms`);
        setStatus(nextStatus);
        useAppStore.getState().updateRuntimeStatus(nextStatus);
        useAppStore.getState().updateWebsocketHealth(
          nextStatus === "reconnecting" ? "reconnecting" : "offline"
        );

        persistRuntimeCoherenceSnapshot(
          buildRuntimeCoherenceSnapshot({
            apiHealthy: true,
            mismatchReason:
              nextStatus === "reconnecting"
                ? "Socket desconectado do runtime oficial; aguardando reconnect controlado."
                : "Socket offline em relação ao runtime oficial.",
            socketOrigin: socketUrl,
            websocketHealthy: false,
          }),
        );
      },

      // ─── Session events → Zustand store ──────────────────
      onQrGenerated: (payload) => {
        const sessionId = getSessionId(payload);
        const qr = payload?.qr ?? payload?.base64 ?? null;
        if (!sessionId || !qr) return;

        runtimeInfo(`[Runtime] qr:generated session=${sessionId}`);
        useAppStore.getState().setLastQr(sessionId, qr);
        useAppStore.getState().upsertSession(
          normalizeSession({ ...payload, id: sessionId, status: "qr" })
        );
      },

      onSessionConnected: (payload) => {
        const session = normalizeSession({ ...payload, status: "connected" });
        runtimeInfo(`[Runtime] session:connected id=${session.id} phone=${session.phone ?? "??"}`);
        const store = useAppStore.getState();
        store.upsertSession(session);
        store.clearLastQr(session.id);
        if (!store.activeSessionId) {
          store.setActiveSessionId(session.id);
        }
        window.dispatchEvent(new CustomEvent("whatsapp:session-connected", { detail: session }));
        void loadFromApi({ forceConversations: true });
      },

      onSessionDisconnected: (payload) => {
        const session = normalizeSession({ ...payload, status: "disconnected" });
        runtimeWarn(`[Runtime] session:disconnected id=${session.id}`);
        const store = useAppStore.getState();
        store.upsertSession(session);
        if (store.activeSessionId === session.id) {
          store.clearSessionData(session.id);
        }
        window.dispatchEvent(new CustomEvent("whatsapp:session-disconnected", { detail: session }));
      },

      onSessionStatus: (payload) => {
        const session = normalizeSession(payload);
        runtimeInfo(`[Runtime] session:status id=${session.id} status=${session.status}`);
        const store = useAppStore.getState();
        store.upsertSession(session);

        if (session.status === "connected") {
          store.clearLastQr(session.id);
          if (!store.activeSessionId) {
            store.setActiveSessionId(session.id);
          }
          window.dispatchEvent(new CustomEvent("whatsapp:session-connected", { detail: session }));
          void loadFromApi({ forceConversations: true });
        } else if (session.status === "disconnected") {
          if (store.activeSessionId === session.id) {
            store.clearSessionData(session.id);
          }
          window.dispatchEvent(new CustomEvent("whatsapp:session-disconnected", { detail: session }));
        }
      },

      onSessionDeleted: (payload) => {
        const sessionId = getSessionId(payload);
        if (!sessionId) return;
        runtimeWarn(`[Runtime] session:deleted id=${sessionId}`);
        const store = useAppStore.getState();
        store.removeSession(sessionId);
        if (store.activeSessionId === sessionId) {
          store.clearSessionData(sessionId);
          const remainingSessions = store.sessions.filter((s) => s.id !== sessionId);
          const nextSession = remainingSessions.find((s) => s.status === "connected") || remainingSessions[0];
          store.setActiveSessionId(nextSession ? nextSession.id : null);
        }
      },

      // ─── Conversation events → Zustand store ────────────
      onConversationUpdated: (incoming) => {
        if (!incoming?.id) {
          const sessionId = (incoming as any)?.sessionId;
          debouncedRefreshConversations(sessionId);
          return;
        }
        useAppStore.getState().upsertConversation(incoming);
      },

      onHistoryImported: ({ conversationIds }) => {
        window.dispatchEvent(new CustomEvent("whatsapp:history-imported", { detail: { conversationIds } }));
        const store = useAppStore.getState();
        const activeId = String(store.activeConversationId ?? "");
        if (!activeId || !conversationIds.some((id) => String(id) === activeId)) return;

        const existingTimer = historyRefreshTimersRef.current.get(activeId);
        if (existingTimer) clearTimeout(existingTimer);
        historyRefreshTimersRef.current.set(activeId, setTimeout(() => {
          historyRefreshTimersRef.current.delete(activeId);
          void refreshHistoryForActiveConversation(activeId, {
            fetchMessages: (id) => apiService.getMessages(id, { limit: 100 }),
            getState: () => useAppStore.getState(),
          }).catch(() => {});
        }, 250));
      },

      onChatsLoaded: (payload) => {
        const loadedChats = parseChatsLoadedPayload(payload);
        if (loadedChats.length > 0) {
          const store = useAppStore.getState();
          loadedChats.forEach((chat) => store.upsertConversation(chat));
        } else if ((payload as any)?.sessionId) {
          const payloadSessionId = (payload as any).sessionId;
          void apiService.getConversations(true, { limit: RUNTIME_CONVERSATIONS_PAGE_SIZE, sessionId: payloadSessionId })
            .then((rows) => {
              if (Array.isArray(rows) && rows.length > 0) {
                useAppStore.getState().setConversations((prev) =>
                  mergePageOneConversations(prev, rows, payloadSessionId),
                );
              }
            })
            .catch(() => {});
        }
      },

      onConversationSnapshot: (payload) => {
        const activeConversationId = useAppStore.getState().activeConversationId;
        if (!activeConversationId) return;

        const rawMessages = Array.isArray(payload)
          ? payload
          : payload && typeof payload === "object" && Array.isArray((payload as any).messages)
            ? (payload as any).messages
            : Array.isArray((payload as any).data)
              ? (payload as any).data
              : [];
        if (!rawMessages.length) return;

        const parsedMessages = rawMessages.map((item: any, index: number) => {
          const mediaUrl = item.mediaUrl || item.media_url || item.fileUrl || item.file_url || item.url;
          const mediaType = item.mediaType || item.type;
          return {
            id: String(item.id || `snapshot-${activeConversationId}-${index}`),
            conversationId: String(item.conversationId || item.chatId || activeConversationId),
            content: String(item.content || item.text || item.body || ""),
            fromMe: Boolean(item.fromMe || item.sent || false),
            createdAt: String(item.createdAt || item.created_at || item.timestamp || new Date().toISOString()),
            timestamp: String(item.timestamp || ""),
            status: item.status || "sent",
            isAI: Boolean(item.isAI || false),
            mediaType: mediaType,
            mediaUrl: mediaUrl,
            caption: item.caption,
          } as ChatMessage;
        }).filter((m: any) => m.conversationId === activeConversationId);

        if (parsedMessages.length) {
          const sampleMedia = parsedMessages.find((message) => message.mediaType && message.mediaType !== "text");
        runtimeInfo("[Runtime] conversation_snapshot", {
            conversationId: activeConversationId,
            count: parsedMessages.length,
            sampleMedia: sampleMedia
              ? {
                  id: sampleMedia.id,
                  mediaType: sampleMedia.mediaType,
                  mediaUrl: sampleMedia.mediaUrl ?? null,
                  content: sampleMedia.content ?? null,
                  caption: sampleMedia.caption ?? null,
                }
              : null,
          });
          useAppStore.getState().setMessages(activeConversationId, parsedMessages);
        }
      },

      onContactsLoaded: (payload) => {
        const contacts = parseContactsLoadedPayload(payload);
        if (!contacts.length) return;
        const store = useAppStore.getState();
        store.setConversations((prev) =>
          prev.map((c) => {
            const match = contacts.find((contact) => contact.phone === c.phone);
            if (match) {
              return { ...c, contactName: match.name };
            }
            return c;
          })
        );
      },

      onAiResponse: (incoming) => {
        if (!incoming?.id) return;
        const store = useAppStore.getState();
        console.log(`[INBOX REALTIME] [REALTIME_MESSAGE] AI Response event received: id=${incoming.id}`);
        let conversationId = resolveConversationIdForRealtimeMessage(incoming, store.conversations);
        if (!conversationId) {
          conversationId = incoming.conversationId || incoming.chatId || incoming.remoteJid || incoming.phone || null;
        }
        if (!conversationId) return;

        // Clear typing and AI progress immediately when the generated message arrives.
        store.updateTypingStatus(conversationId, false);
        store.clearAIResponseProgress(conversationId);
        const progressTimer = aiProgressTimersRef.current.get(conversationId);
        if (progressTimer) window.clearTimeout(progressTimer);
        aiProgressTimersRef.current.delete(conversationId);
        clearTypingTimeout(conversationId);

        console.log(`[INBOX REALTIME] [STORE_TARGET] Setting store target for AI Response: conversationId=${conversationId}`);
        const currentConv = store.conversations.find((c) => String(c.id) === String(conversationId));
        if (!currentConv) {
          debouncedRefreshConversations(incoming.sessionId);
        }
        const normalizedTimestamp = normalizeMessageTimestamp(incoming.timestamp || incoming.createdAt);
        const message = {
          ...incoming,
          conversationId,
          chatId: incoming.chatId || currentConv?.chatId || currentConv?.phone,
          createdAt: normalizedTimestamp,
          timestamp: normalizedTimestamp,
        } as ChatMessage;
        runtimeInfo(`[Runtime] ai_response id=${incoming.id} conversation=${conversationId}`);
        store.addMessage(conversationId, message);

        store.updateConversationRealtime({
          id: conversationId,
          lastMessage: incoming.content || "",
          lastMessageAt: normalizedTimestamp,
          updatedAt: normalizedTimestamp,
          phone: incoming.phone || incoming.remoteJid || currentConv?.phone,
          chatId: incoming.chatId || incoming.remoteJid || currentConv?.chatId || currentConv?.phone,
          contactId: incoming.contactId || currentConv?.contactId,
          sessionId: incoming.sessionId || currentConv?.sessionId,
        });
      },

      onAiProgress: (payload) => {
        const store = useAppStore.getState();
        const conversationId = resolveConversationIdForRealtimeMessage(payload, store.conversations) || payload.conversationId;
        if (!conversationId) return;

        store.updateAIResponseProgress(conversationId, { ...payload, conversationId });
        const existingTimer = aiProgressTimersRef.current.get(conversationId);
        if (existingTimer) window.clearTimeout(existingTimer);

        if (["completed", "cancelled", "disabled", "failed", "no_agent"].includes(payload.status)) {
          const timer = window.setTimeout(() => {
            useAppStore.getState().clearAIResponseProgress(conversationId);
            aiProgressTimersRef.current.delete(conversationId);
          }, payload.status === "completed" ? 800 : 6500);
          aiProgressTimersRef.current.set(conversationId, timer);
        }
      },

      onChatArchived: ({ chatId, conversationId }) => {
        const resolvedId = chatId || conversationId;
        if (!resolvedId) return;
        useAppStore.getState().updateConversationRealtime({
          id: resolvedId,
          status: "archived" as any,
        });
      },

      onChatUnarchived: ({ chatId, conversationId }) => {
        const resolvedId = chatId || conversationId;
        if (!resolvedId) return;
        useAppStore.getState().updateConversationRealtime({
          id: resolvedId,
          status: "open" as any,
        });
      },

      onChatPinned: ({ chatId, conversationId, is_pinned }) => {
        const resolvedId = chatId || conversationId;
        if (!resolvedId) return;
        useAppStore.getState().updateConversationRealtime({
          id: resolvedId,
          is_pinned: is_pinned !== false,
          pinned: is_pinned !== false,
        } as any);
      },

      onChatUnpinned: ({ chatId, conversationId }) => {
        const resolvedId = chatId || conversationId;
        if (!resolvedId) return;
        useAppStore.getState().updateConversationRealtime({
          id: resolvedId,
          is_pinned: false,
          pinned: false,
        } as any);
      },

      onChatTagUpdated: ({ chatId, conversationId, tag, action }) => {
        const resolvedId = chatId || conversationId;
        if (!resolvedId || !tag) return;
        const store = useAppStore.getState();
        const conv = store.conversations.find((c) => String(c.id) === String(resolvedId));
        if (!conv) return;
        const currentTags = conv.tags || [];
        const nextTags = action === "remove"
          ? currentTags.filter((t) => t !== tag)
          : Array.from(new Set([...currentTags, tag]));
        store.updateConversationRealtime({
          id: resolvedId,
          tags: nextTags,
        });
      },

      // ─── Message events → Zustand store ─────────────────
      onNewMessage: (incoming) => {
        if (!incoming?.id) return;
        const store = useAppStore.getState();
        console.log(`[INBOX REALTIME] [REALTIME_MESSAGE] New message event received: id=${incoming.id}`);
        let conversationId = resolveConversationIdForRealtimeMessage(incoming, store.conversations);
        if (!conversationId) {
          conversationId = incoming.conversationId || incoming.chatId || incoming.remoteJid || incoming.phone || null;
        }
        if (!conversationId) return;

        // Clear typing status immediately for UUID, phone and chatId
        store.updateTypingStatus(conversationId, false);
        clearTypingTimeout(conversationId);

        if (incoming.chatId) {
          store.updateTypingStatus(incoming.chatId, false);
          clearTypingTimeout(incoming.chatId);
          const cleanChatId = incoming.chatId.replace(/@s\.whatsapp\.net$/i, "");
          store.updateTypingStatus(cleanChatId, false);
          clearTypingTimeout(cleanChatId);
        }
        if (incoming.phone) {
          store.updateTypingStatus(incoming.phone, false);
          clearTypingTimeout(incoming.phone);
          const cleanPhone = incoming.phone.replace(/\D/g, "");
          store.updateTypingStatus(cleanPhone, false);
          clearTypingTimeout(cleanPhone);
        }

        console.log(`[INBOX REALTIME] [STORE_TARGET] Setting store target for New message: conversationId=${conversationId}`);
        const currentConv = store.conversations.find((c) => String(c.id) === String(conversationId));
        if (!currentConv) {
          debouncedRefreshConversations(incoming.sessionId);
        }
        const normalizedTimestamp = normalizeMessageTimestamp(incoming.timestamp || incoming.createdAt);
        const message = {
          ...incoming,
          conversationId,
          chatId: incoming.chatId || currentConv?.chatId || currentConv?.phone,
          createdAt: normalizedTimestamp,
          timestamp: normalizedTimestamp,
        } as ChatMessage;

        runtimeInfo("[Runtime] new_message", {
          id: incoming.id,
          conversationId,
          status: incoming.status ?? null,
          fromMe: incoming.fromMe ?? null,
          mediaType: incoming.mediaType ?? incoming.messageType ?? null,
          mediaUrl: (incoming as ChatMessage & { fileUrl?: string; file_url?: string }).mediaUrl ?? (incoming as ChatMessage & { fileUrl?: string; file_url?: string }).url ?? (incoming as ChatMessage & { fileUrl?: string; file_url?: string }).fileUrl ?? (incoming as ChatMessage & { fileUrl?: string; file_url?: string }).file_url ?? null,
          content: incoming.content ?? null,
          caption: incoming.caption ?? null,
        });
        store.addMessage(conversationId, message);

        const afterAddConv = useAppStore
          .getState()
          .conversations.find((c) => String(c.id) === String(conversationId)) ?? currentConv;
        const isActive = store.activeConversationId === conversationId;

        store.updateConversationRealtime({
          id: conversationId,
          lastMessage: incoming.content || "",
          lastMessageAt: normalizedTimestamp,
          updatedAt: normalizedTimestamp,
          unread: isActive ? 0 : (afterAddConv ? (afterAddConv.unread ?? 0) : (incoming.fromMe ? 0 : 1)),
          phone: incoming.phone || incoming.remoteJid || afterAddConv?.phone,
          chatId: incoming.chatId || incoming.remoteJid || afterAddConv?.chatId || afterAddConv?.phone,
          contactId: incoming.contactId || afterAddConv?.contactId,
          sessionId: incoming.sessionId || afterAddConv?.sessionId,
        });
      },

      onMessageStatus: (payload) => {
        const { messageId, status } = payload;
        let conversationId = payload.conversationId;
        if (!messageId) return;

        // If conversationId is not provided, or looks like a phone number/JID, let's find the conversation UUID in the store
        if (!conversationId || conversationId.includes("@") || /^\+?\d+$/.test(conversationId)) {
          const target = conversationId || payload.chatId || payload.phone || "";
          const cleanTarget = target.replace(/@s\.whatsapp\.net$/i, "").replace(/\D/g, "");

          const state = useAppStore.getState();
          // Try to find by chatId or phone
          const found = state.conversations.find(
            (c) =>
              (c.chatId && c.chatId.replace(/@s\.whatsapp\.net$/i, "") === cleanTarget) ||
              (c.phone && c.phone.replace(/\D/g, "") === cleanTarget) ||
              String(c.id) === String(target)
          );
          if (found) {
            conversationId = found.id;
          } else {
            // Fallback: search messagesByConversationId for this messageId to see which conversation it belongs to
            const entries = Object.entries(state.messagesByConversationId);
            const foundEntry = entries.find(([_, messages]) => messages.some((m) => String(m.id) === String(messageId)));
            if (foundEntry) {
              conversationId = foundEntry[0];
            } else {
              // If still not found, check if target was passed, otherwise skip
              conversationId = target;
            }
          }
        }

        if (!conversationId) return;

        // Clear typing status immediately upon message status change
        const store = useAppStore.getState();
        store.updateTypingStatus(conversationId, false);
        clearTypingTimeout(conversationId);

        if (payload.chatId) {
          store.updateTypingStatus(payload.chatId, false);
          clearTypingTimeout(payload.chatId);
        }
        if (payload.phone) {
          store.updateTypingStatus(payload.phone, false);
          clearTypingTimeout(payload.phone);
        }

        runtimeInfo("[Runtime] message_status", {
          messageId,
          status,
          resolvedConversationId: conversationId,
        });
        store.updateMessageStatus(conversationId, messageId, status as ChatMessage["status"]);
      },

      onMessageDeleted: (payload) => {
        const { messageId, conversationId } = payload;
        if (!messageId || !conversationId) return;
        runtimeWarn(`[Runtime] message_deleted id=${messageId}`);
        useAppStore.getState().deleteMessage(conversationId, messageId);
      },

      onTypingStatus: (payload) => {
        const { conversationId, phone, isTyping } = payload;
        if (!conversationId) return;

        const store = useAppStore.getState();
        const resolvedId = resolveConversationIdForRealtimeMessage(
          { conversationId, phone, remoteJid: conversationId },
          store.conversations
        ) || conversationId;

        // Update for both resolved UUID and raw ID (for safety/backward compatibility)
        store.updateTypingStatus(resolvedId, isTyping);
        if (resolvedId !== conversationId) {
          store.updateTypingStatus(conversationId, isTyping);
        }

        if (isTyping) {
          setTypingTimeout(resolvedId);
          if (resolvedId !== conversationId) {
            setTypingTimeout(conversationId);
          }
        } else {
          clearTypingTimeout(resolvedId);
          if (resolvedId !== conversationId) {
            clearTypingTimeout(conversationId);
          }
        }
      },
      onMetricsUpdated: (metrics) => {
        if (!metrics) return;
        runtimeInfo("[Runtime] metrics_updated", metrics);
        useAppStore.getState().setMetrics(metrics);
      },
    });

    return () => {
      disconnect();
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      typingTimersRef.current.forEach((timer) => clearTimeout(timer));
      typingTimersRef.current.clear();
      aiProgressTimersRef.current.forEach((timer) => clearTimeout(timer));
      aiProgressTimersRef.current.clear();
      historyRefreshTimersRef.current.forEach((timer) => clearTimeout(timer));
      historyRefreshTimersRef.current.clear();
      conversationRefreshDebounceRef.current.forEach((timer) => clearTimeout(timer));
      conversationRefreshDebounceRef.current.clear();
    };
  }, [socketUrl, loadFromApi, debouncedRefresh, debouncedRefreshConversations]);

  // ─── Re-hydrate on tab focus ─────────────────────────────────
  // When the user switches back to this tab after being away,
  // re-fetch sessions & conversations to stay current.
  useEffect(() => {
    let lastVisibleAt = Date.now();

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const elapsed = Date.now() - lastVisibleAt;
      lastVisibleAt = Date.now();

      // Only re-hydrate if tab was hidden for > 30 seconds
      if (elapsed > 30_000 && hydratedRef.current) {
        runtimeInfo(`[Runtime] tab:focused elapsed=${elapsed}ms rehydrating`);
        void loadFromApi({ forceConversations: true });
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [loadFromApi]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const contextValue = useMemo(() => ({
    status,
    connectedSessions,
    hydrated,
    forceRefresh,
    forceReconnect,
  }), [status, connectedSessions, hydrated, forceRefresh, forceReconnect]);

  useEffect(() => {
    if (!hydrated || !initialHydrationComplete) return;
    const targetSession = activeSessionId && activeSessionId !== "all" ? activeSessionId : undefined;
    const lastFetch = sessionDataRefreshRef.current;
    if (
      lastFetch?.metricsSessionId === activeSessionId &&
      lastFetch.conversationsSessionId === targetSession &&
      lastFetch.metricsOk &&
      lastFetch.conversationsOk
    ) return;

    const fetchSessionData = async () => {
      try {
        const [metrics, conversations] = await Promise.all([
          apiService.getMetrics(activeSessionId),
          apiService.getConversations(true, { limit: RUNTIME_CONVERSATIONS_PAGE_SIZE, sessionId: targetSession }),
        ]);
        const metricsOk = Boolean(metrics);
        const conversationsOk = Array.isArray(conversations);
        useAppStore.getState().setMetrics(metrics);
        if (conversationsOk) {
          useAppStore.getState().setConversations((prev) =>
            mergePageOneConversations(prev, conversations, targetSession),
          );
        }
        sessionDataRefreshRef.current = {
          metricsSessionId: activeSessionId,
          conversationsSessionId: targetSession,
          metricsOk,
          conversationsOk,
        };
      } catch (err) {
        console.error("[Runtime] Failed to fetch session data for:", activeSessionId, err);
        sessionDataRefreshRef.current = {
          metricsSessionId: activeSessionId,
          conversationsSessionId: targetSession,
          metricsOk: false,
          conversationsOk: false,
        };
      }
    };
    fetchSessionData();
  }, [activeSessionId, hydrated, initialHydrationComplete]);

  if (!mounted) {
    return null;
  }

  return (
    <RuntimeContext.Provider value={contextValue}>
      {hydrated ? (
        children
      ) : (
        <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#0C0F14] text-white">
          <div className="flex flex-col items-center gap-4">
            <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#25D366]/10 shadow-[0_0_20px_rgba(37,211,102,0.15)]">
              <span className="relative flex h-3.5 w-3.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#25D366] opacity-75"></span>
                <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-[#25D366]"></span>
              </span>
            </div>
            <div className="flex flex-col items-center gap-1 text-center">
              <h2 className="font-display text-sm font-bold tracking-wider text-[#94a3b8] uppercase">ZAI CRM</h2>
              <p className="text-xs text-[#94a3b8]/60">Inicializando runtime do sistema…</p>
            </div>
          </div>
        </div>
      )}
    </RuntimeContext.Provider>
  );
}
