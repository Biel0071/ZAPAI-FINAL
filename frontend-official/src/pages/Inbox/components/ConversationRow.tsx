import { useState, useEffect, useMemo, memo } from "react";
import type { RowComponentProps } from "react-window";
import {
  Star,
  PushPin,
  Paperclip,
  Robot,
  User,
  CaretDown,
  Trash,
  Plus,
  CaretRight,
  CaretLeft,
  ImageSquare,
  VideoCamera,
  Microphone,
  Sparkle,
  WarningCircle,
  BellSimpleSlash,
  Check,
  Checks,
  Clock,
} from "@phosphor-icons/react";
import { getMessageStatusMeta } from "../utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  WhatsAppDropdownMenuContent,
  WhatsAppContextMenuContent,
} from "./WhatsAppConversationMenu";
import { cn } from "@/core/lib/utils";
import type { Conversation } from "@/core/services/apiService";
import type { ConversationControl } from "../types";
import { useAiCountdown } from "@/state/hooks/useAiCountdown";
import {
  getInitials,
  formatTime,
  formatConversationTimestamp,
  inferConversationMessageType,
  normalizeId,
  getTagColor,
  formatPhoneNumber,
  classifyConversationFunnel,
} from "../utils";
import { useResolvedAvatar } from "@/hooks/useResolvedAvatar";
import { TagIconBadge } from "@/components/inbox/TagIconBadge";
import { StackedTagsBadge } from "@/components/inbox/StackedTagsBadge";
import { WhatsappLabelBadges } from "@/components/inbox/WhatsappLabelBadges";
import { getTagEmoji, cleanTagName } from "@/core/utils/tagEmojis";

export interface ConversationRowData {
  conversations: Conversation[];
  conversationControls: Record<string, ConversationControl>;
  globalAiEnabled: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  leadByConversationId: Record<string, any>;
  typingByConversationId?: Record<string, boolean | "composing" | "recording">;
  draftsByConversationId?: Record<string, { draft: string; timestamp: number }>;
  pinnedChatIds: string[];
  onTogglePin: (id: string) => void;
  archivedChatIds: string[];
  onToggleArchive: (id: string) => void;
  mutedChatIds?: string[];
  onToggleMute?: (id: string) => void;
  onToggleUnread?: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onSetConversationAiEnabled: (id: string, enabled: boolean) => void;
  isMultiSelectMode: boolean;
  selectedChatIds: string[];
  onToggleSelect: (id: string) => void;
  onUpdateTags: (id: string, tags: string[]) => void;
}

const BUSINESS_TAG_OPTIONS = ["Novo Lead", "Cliente", "Orçamento", "Venda", "Suporte", "VIP", "Urgente"] as const;

export type ConversationRowProps = Partial<RowComponentProps<ConversationRowData>> & {
  index: number;
  style: React.CSSProperties;
  data?: ConversationRowData | any;
  isScrolling?: boolean;
};

export const ConversationRow = memo(function ConversationRow(props: ConversationRowProps) {
  const { index, style } = props;
  const data: ConversationRowData = ((props as any).data || props) as ConversationRowData;
  const {
    conversations = [],
    conversationControls = {},
    globalAiEnabled = true,
    selectedId = null,
    onSelect = () => {},
    typingByConversationId,
    draftsByConversationId,
    pinnedChatIds = [],
    onTogglePin = () => {},
    archivedChatIds = [],
    onToggleArchive = () => {},
    mutedChatIds = [],
    onToggleMute = () => {},
    onToggleUnread = () => {},
    onDeleteConversation = () => {},
    onSetConversationAiEnabled = () => {},
    isMultiSelectMode = false,
    selectedChatIds = [],
    onToggleSelect = () => {},
    onUpdateTags = () => {},
  } = data;

  const conversation = conversations[index];
  if (!conversation) return null;

  const isPinned = pinnedChatIds.includes(conversation.id);
  const isArchived = archivedChatIds.includes(conversation.id) || String(conversation.status).toLowerCase() === 'archived';
  const isMuted = (mutedChatIds || []).includes(conversation.id);

  const { avatar: resolvedAvatar } = useResolvedAvatar(conversation.id, conversation.avatar);

  const cleanDisplayName = useMemo(() => {
    const rawName = (conversation.contactName || "").trim();
    const rawPhone = (conversation.phone || "").trim();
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
    if (name.includes("@s.whatsapp.net")) {
      name = name.replace(/@s\.whatsapp\.net.*/, "").trim();
    }
    // Remove lead-status emoji noise like 🔴 or ⭕ if present in the contact name
    name = name.replace(/[\u{1F534}\u{2B55}\u{26D4}\u{274C}]/gu, "").trim();
    const digitsOnly = name.replace(/\D/g, "");
    if (digitsOnly.length >= 10 && (digitsOnly === name || name.startsWith("+") || name.startsWith("55"))) {
      return formatPhoneNumber(name);
    }
    if (!name && rawPhone) {
      return formatPhoneNumber(rawPhone);
    }
    return name || "Contato";
  }, [conversation.contactName, conversation.phone]);

  const [tagVersion, setTagVersion] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setTagVersion((v) => v + 1);
    if (typeof window !== "undefined") {
      window.addEventListener("zapflow:tag-icons-updated", handleUpdate);
      return () => window.removeEventListener("zapflow:tag-icons-updated", handleUpdate);
    }
  }, []);

  const tagEmojis = useMemo(() => {
    if (!conversation.tags || !Array.isArray(conversation.tags) || conversation.tags.length === 0) {
      return [];
    }
    const results: { tag: string; emoji: string; name: string }[] = [];
    for (const t of conversation.tags) {
      const emoji = getTagEmoji(t);
      if (emoji) {
        results.push({
          tag: t,
          emoji,
          name: cleanTagName(t) || t,
        });
      }
    }
    return results;
  }, [conversation.tags, tagVersion]);
  
  const getTypingState = () => {
    if (!typingByConversationId) return null;
    const byId = typingByConversationId[conversation.id];
    if (byId !== undefined) return byId;

    if (conversation.chatId) {
      const byChatId = typingByConversationId[conversation.chatId];
      if (byChatId !== undefined) return byChatId;
      
      const cleanChatId = conversation.chatId.replace(/@s\.whatsapp\.net$/i, "");
      const byCleanChatId = typingByConversationId[cleanChatId];
      if (byCleanChatId !== undefined) return byCleanChatId;
    }

    if (conversation.phone) {
      const byPhone = typingByConversationId[conversation.phone];
      if (byPhone !== undefined) return byPhone;
      
      const cleanPhone = conversation.phone.replace(/\D/g, "");
      const byCleanPhone = typingByConversationId[cleanPhone];
      if (byCleanPhone !== undefined) return byCleanPhone;
    }

    return conversation.status === "typing" ? "composing" : null;
  };
  
  const typingState = getTypingState();
  const isTyping = typingState === "composing" || typingState === "recording" || typingState === true;
  const isOnline = Boolean(
    isTyping ||
    conversation.status === "online" ||
    (conversation.status as string) === "available" ||
    (conversation as any).presence === "online" ||
    (conversation as any).presence === "available" ||
    (conversation as any).isOnline === true
  );
  const draftPreview = draftsByConversationId?.[conversation.id]?.draft?.trim() || "";
  const isSelected = selectedChatIds.includes(conversation.id);
  const { timeLeft, isWaiting: isAiCountdownActive } = useAiCountdown(conversation.ai_reactivate_at);
  const conversationAiAllowed = conversationControls[conversation.id]?.aiEnabled ?? conversation.aiEnabled ?? true;
  const aiEnabled = globalAiEnabled && conversationAiAllowed;
  const aiWaiting = !globalAiEnabled && conversationAiAllowed;
  const hasAttachment = Boolean(conversation.lastMessageType && conversation.lastMessageType !== "text");
  const wasAnsweredByAi = Boolean(conversation.isAI);
  const humanActive = Boolean(conversation.humanActive || conversation.controlMode === "human_active");
  const aiTooltip = !globalAiEnabled 
    ? "IA pausada globalmente" 
    : isAiCountdownActive 
      ? `IA inativa (retorna em ${timeLeft})` 
      : conversationAiAllowed 
        ? "Desativar IA" 
        : "Ativar IA";

  const leadStatus = useMemo(() => {
    return classifyConversationFunnel(conversation, {
      globalAiEnabled,
      conversationControls,
    });
  }, [
    conversation,
    globalAiEnabled,
    conversationControls,
  ]);

  const handleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("[data-radix-menu-content]") || (e.target as HTMLElement).closest("[data-dropdown-trigger]")) {
      return;
    }
    if (isMultiSelectMode) {
      onToggleSelect(conversation.id);
    } else {
      onSelect(conversation.id);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    if (isMultiSelectMode) {
      onToggleSelect(conversation.id);
    } else {
      onSelect(conversation.id);
    }
  };

  const isUnread = (conversation.unread ?? 0) > 0;

  const leadBackgroundClass = useMemo(() => {
    // Alerta máximo: Intervenção urgente sempre em destaque
    if (leadStatus.state === "intervencao") {
      return "border-2 border-red-500/80 bg-red-500/[0.14] shadow-[0_0_16px_rgba(239,68,68,0.35),inset_0_0_14px_rgba(239,68,68,0.12)]";
    }

    // Se NÃO LIDA: destaque visual para diferenciar imediatamente
    if (isUnread) {
      return "border border-emerald-500/70 bg-emerald-500/[0.08] shadow-[inset_0_0_12px_rgba(16,185,129,0.06)] hover:bg-emerald-500/[0.13]";
    }

    // Se JÁ LIDA: fundo 100% neutro mantendo status de funil intacto (permite diferenciar por cor quem já foi lido)
    return "border border-border/40 bg-card/60 hover:bg-accent/40 shadow-xs";
  }, [leadStatus.state, isUnread]);

  return (
    <div style={style} className="px-1 py-0.5">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            role="button"
        data-conversation-id={conversation.id}
        tabIndex={0}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        className={cn(
          "inbox-message w-full text-left rounded-lg flex items-center gap-3 px-3 py-2 group/row transition-all duration-200",
          "h-full min-h-0",
          leadBackgroundClass,
          aiEnabled && !aiWaiting && "border-l-2 border-l-emerald-500/80",
          !isMultiSelectMode && normalizeId(selectedId) === normalizeId(conversation.id) && "inbox-message-active ring-1 ring-primary/40"
        )}
      >
        {isMultiSelectMode && (
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelect(conversation.id)}
            className="shrink-0 border-muted-foreground/60 data-[state=checked]:bg-primary data-[state=checked]:border-primary"
            onClick={(e) => e.stopPropagation()}
          />
        )}

        <div className="relative shrink-0 flex items-center">
          <Avatar className="h-12 w-12 border border-border/40 shrink-0">
            {resolvedAvatar ? (
              <AvatarImage
                src={resolvedAvatar}
                alt={cleanDisplayName}
                loading="lazy"
                className="object-cover"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : null}
            <AvatarFallback className="bg-primary/10 font-bold text-xs text-primary">
              {getInitials(cleanDisplayName)}
            </AvatarFallback>
          </Avatar>

          {/* Indicador Visual: Verde para Online, Vermelho para Offline, ou Alerta Especial */}
          <div className="absolute -bottom-0.5 -right-0.5 z-10 flex items-center justify-center pointer-events-none">
            {leadStatus.state === "intervencao" ? (
              <span className="relative flex h-3.5 w-3.5" title={leadStatus.tooltip}>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-90" />
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-red-600 border-2 border-background shadow-[0_0_12px_rgba(239,68,68,1)] ring-2 ring-red-400/80 animate-pulse" />
              </span>
            ) : (leadStatus.ping || leadStatus.state === "finalizado") ? (
              <span className="relative flex h-3.5 w-3.5" title={leadStatus.tooltip}>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-80" />
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-blue-600 border-2 border-background shadow-[0_0_10px_rgba(37,99,235,0.9)]" />
              </span>
            ) : isOnline ? (
              <span className="relative flex h-3 w-3" title="Contato online no momento">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500 border-2 border-background shadow-[0_0_8px_rgba(16,185,129,0.9)]" />
              </span>
            ) : null}
          </div>
        </div>

        <div className="min-w-0 flex-1 flex flex-col justify-between h-full py-0.5">
          <div className="flex items-center justify-between gap-1.5">
            <h4 className="text-xs md:text-sm font-semibold text-foreground/95 leading-none flex items-center gap-1.5 min-w-0 flex-1">
              <span className="truncate min-w-0">{cleanDisplayName}</span>
              {/* Presence dot: green if online/typing, NO red dot when offline */}
              {isOnline && (
                <span
                  className="inline-flex h-2 w-2 rounded-full shrink-0 bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)] animate-pulse"
                  title="Contato online"
                  aria-label="Online"
                />
              )}
              {leadStatus.state === "intervencao" && (
                <span className="sr-only" title={leadStatus.tooltip}>INTERVENÇÃO</span>
              )}
              {leadStatus.state === "finalizado" && (
                <span className="sr-only" title={leadStatus.tooltip}>AGUARDA PIX AGUARDANDO PAGAMENTO</span>
              )}
              <WhatsappLabelBadges labels={conversation.whatsappLabels} maxVisible={2} className="ml-1.5 shrink min-w-0" />
              {(() => {
                const wLabelsLower = new Set((conversation.whatsappLabels || []).map((l: string) => l.toLowerCase()));
                const cleanUserTags = (conversation.tags || []).filter((t: string) => {
                  const lower = t.toLowerCase();
                  if (wLabelsLower.has(lower)) return false;
                  if (["handover_human", "out_of_context", "cold", "warm", "price_request", "price_sent", "send_price"].includes(lower)) return false;
                  return true;
                });
                if (cleanUserTags.length === 0) return null;
                return (
                  <div
                    className="inline-flex items-center shrink-0 ml-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <StackedTagsBadge
                      tags={cleanUserTags}
                      maxVisible={2}
                      size="xs"
                      interactive={true}
                      side="right"
                      align="start"
                      onAddTag={(tag) => {
                        const currentTags = conversation.tags ?? [];
                        if (!currentTags.includes(tag)) {
                          onUpdateTags(conversation.id, [...currentTags, tag]);
                        }
                      }}
                      onRemoveTag={(tag) => {
                        const currentTags = conversation.tags ?? [];
                        onUpdateTags(conversation.id, currentTags.filter((t) => t !== tag));
                      }}
                    />
                  </div>
                );
              })()}
            </h4>
            <div className="flex items-center gap-1.5 shrink-0 ml-1">
              {isPinned && (
                <PushPin weight="fill" className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              )}
              {isMuted && (
                <span title="Silenciado">
                  <BellSimpleSlash className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
                </span>
              )}
              <span className="text-[10px] text-muted-foreground/70 font-medium tabular-nums">
                {formatConversationTimestamp((conversation as any).lastMessageAt || (conversation as any).lastInteractionAt || (conversation as any).timestamp || conversation.updatedAt)}
              </span>
            </div>
          </div>

          {isTyping ? (
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-xs text-emerald-400 font-semibold leading-normal animate-pulse">
                {typingState === "recording" ? "gravando áudio..." : "digitando..."}
              </span>
              {(conversation.unread ?? 0) > 0 && (
                <span className="h-5 min-w-[20px] rounded-full px-1.5 py-0.5 flex items-center justify-center text-[10px] font-bold text-white bg-emerald-500 shrink-0">
                  {conversation.unread}
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1.5">
              <p className="flex items-center gap-1 truncate text-xs text-muted-foreground/80 leading-normal min-w-0 flex-1">
                {inferConversationMessageType(conversation) === "image" && <ImageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />}
                {inferConversationMessageType(conversation) === "video" && <VideoCamera className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />}
                {inferConversationMessageType(conversation) === "audio" && <Microphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />}
                {inferConversationMessageType(conversation) === "file" && <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground/60" />}
                {draftPreview ? (
                  <span className="truncate min-w-0">
                    <span className="font-semibold text-primary">Rascunho:</span> {draftPreview}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 truncate min-w-0">
                    {conversation.lastMessageFromMe && (
                      <span className="inline-flex items-center shrink-0">
                        {(() => {
                          const meta = getMessageStatusMeta(conversation.lastMessageStatus);
                          if (meta.icon === "clock") return <Clock className="h-3 w-3 text-muted-foreground/60 animate-pulse" />;
                          if (meta.icon === "failed") return <Check className="h-3 w-3 text-red-500 font-bold" weight="bold" />;
                          if (meta.icon === "read") return <Checks className="h-3 w-3 text-emerald-500 font-bold" weight="bold" />;
                          if (meta.icon === "delivered") return <Checks className="h-3 w-3 text-muted-foreground/70" />;
                          return <Check className="h-3 w-3 text-muted-foreground/70" />;
                        })()}
                      </span>
                    )}
                    <span className="truncate">{conversation.lastMessage || "Sem mensagens"}</span>
                  </span>
                )}
              </p>
              <div className="flex items-center gap-1 shrink-0 pr-0.5">
                <span className="flex items-center gap-0.5 text-muted-foreground/70">
                  <TooltipProvider delayDuration={120}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          data-testid="inbox-ai-status-pill"
                          className={cn(
                            "inline-flex h-5 items-center gap-1 rounded-full border px-1.5 text-[9.5px] font-bold tracking-tight transition-all duration-200 hover:scale-105 whitespace-nowrap",
                            aiWaiting
                              ? "border-amber-500/45 bg-amber-500/15 text-amber-400"
                              : aiEnabled
                              ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.2)]"
                              : "border-rose-500/35 bg-rose-500/10 text-rose-400",
                          )}
                          aria-label={aiTooltip}
                          onClick={(event) => {
                            event.stopPropagation();
                            onSetConversationAiEnabled(conversation.id, !conversationAiAllowed);
                          }}
                        >
                          {aiEnabled && !aiWaiting && (
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                          )}
                          <Robot className="h-3 w-3 shrink-0" weight={aiEnabled ? "fill" : "regular"} aria-hidden />
                          <span>{aiWaiting ? "IA" : aiEnabled ? "IA ON" : "OFF"}</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>{aiTooltip}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  {isAiCountdownActive && timeLeft && (
                    <span className="text-[10px] font-medium text-amber-500 bg-amber-500/10 px-1 rounded truncate max-w-[60px]" title={`Retorna em ${timeLeft}`}>
                      {timeLeft}
                    </span>
                  )}
                  {hasAttachment && <Paperclip className="h-3 w-3" aria-label="Possui anexos" />}
                  {wasAnsweredByAi && <Robot className="h-3 w-3 text-sky-400" aria-label="Respondido pela IA" />}
                  {humanActive && <User className="h-3 w-3 text-amber-400" aria-label="Atendimento humano" />}
                </span>
                {(conversation.unread ?? 0) > 0 && (
                  <span className="h-5 min-w-[20px] rounded-full px-1.5 py-0.5 flex items-center justify-center text-[10px] font-bold text-white bg-emerald-500 shrink-0">
                    {conversation.unread}
                  </span>
                )}

                {!isMultiSelectMode && (
                  <div className="opacity-100 sm:opacity-0 sm:group-hover/row:opacity-100 focus-within:opacity-100 data-[state=open]:opacity-100 transition-opacity duration-150 flex items-center" data-dropdown-trigger>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="h-6 w-6 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-[#202c33] dark:hover:bg-white/10 transition-colors"
                          onClick={(e) => e.stopPropagation()}
                          aria-label="Mais opções da conversa"
                        >
                          <CaretDown className="h-4 w-4" weight="bold" />
                        </button>
                      </DropdownMenuTrigger>
                      <WhatsAppDropdownMenuContent
                        conversation={conversation}
                        isPinned={isPinned}
                        isArchived={isArchived}
                        isMuted={isMuted}
                        aiEnabled={aiEnabled}
                        conversationAiAllowed={conversationAiAllowed}
                        onTogglePin={onTogglePin}
                        onToggleArchive={onToggleArchive}
                        onToggleMute={onToggleMute}
                        onToggleUnread={onToggleUnread}
                        onSetConversationAiEnabled={onSetConversationAiEnabled}
                        onUpdateTags={onUpdateTags}
                        onDeleteConversation={onDeleteConversation}
                      />
                    </DropdownMenu>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </ContextMenuTrigger>
    <WhatsAppContextMenuContent
      conversation={conversation}
      isPinned={isPinned}
      isArchived={isArchived}
      isMuted={isMuted}
      aiEnabled={aiEnabled}
      conversationAiAllowed={conversationAiAllowed}
      onTogglePin={onTogglePin}
      onToggleArchive={onToggleArchive}
      onToggleMute={onToggleMute}
      onToggleUnread={onToggleUnread}
      onSetConversationAiEnabled={onSetConversationAiEnabled}
      onUpdateTags={onUpdateTags}
      onDeleteConversation={onDeleteConversation}
    />
  </ContextMenu>
</div>
  );
});
