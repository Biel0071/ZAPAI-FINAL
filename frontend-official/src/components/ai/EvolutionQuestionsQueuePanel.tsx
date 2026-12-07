import React, { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiService } from "@/core/services/apiService";
import { cn } from "@/core/lib/utils";
import { notify } from "@/core/services/notifyService";
import {
  BookOpen,
  CheckCircle2,
  Clock,
  HelpCircle,
  Phone,
  RefreshCw,
  Send,
  Sparkles,
  User,
  XCircle,
} from "lucide-react";

export type LearningTargetField = "faq" | "rules" | "products" | "memory";

export interface EvolutionLearningEvent {
  id: number;
  agent_key?: string;
  agentKey?: string;
  event_type?: string;
  eventType?: string;
  customer_question?: string;
  customerQuestion?: string;
  ai_response?: string | null;
  aiResponse?: string | null;
  contact_phone?: string | null;
  contactPhone?: string | null;
  contact_name?: string | null;
  contactName?: string | null;
  conversation_id?: string | null;
  conversationId?: string | null;
  status?: string;
  created_at?: string;
  createdAt?: string;
  target_field?: LearningTargetField;
}

export interface EvolutionQuestionsQueuePanelProps {
  agentKey?: string | null;
  agentName?: string | null;
  compact?: boolean;
  onPendingCountChange?: (count: number) => void;
  onEventResolved?: () => void;
  className?: string;
  refreshSignal?: number;
}

const TARGET_FIELD_OPTIONS: Array<{ value: LearningTargetField; label: string }> = [
  { value: "faq", label: "FAQ" },
  { value: "rules", label: "Regras" },
  { value: "products", label: "Produtos/Catálogo" },
  { value: "memory", label: "Memória" },
];

function formatEventDateTime(raw?: string): string {
  if (!raw) return "Hoje";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return "Hoje";
  try {
    return parsed.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return raw;
  }
}

export function EvolutionQuestionsQueuePanel({
  agentKey,
  agentName,
  compact = false,
  onPendingCountChange,
  onEventResolved,
  className,
  refreshSignal = 0,
}: EvolutionQuestionsQueuePanelProps) {
  const [events, setEvents] = useState<EvolutionLearningEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answersById, setAnswersById] = useState<Record<number, string>>({});
  const [targetFieldById, setTargetFieldById] = useState<Record<number, LearningTargetField>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const resolvedAgentKey = agentKey && agentKey.trim() ? agentKey.trim() : "all";

  const loadQueue = useCallback(async () => {
    if (typeof apiService.getAgentLearning !== "function") {
      setEvents([]);
      onPendingCountChange?.(0);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiService.getAgentLearning(resolvedAgentKey);
      const list = Array.isArray(res?.pending) ? (res.pending as EvolutionLearningEvent[]) : [];
      setEvents(list);
      onPendingCountChange?.(list.length);
    } catch (err: any) {
      setError(err?.message || "Não foi possível carregar a fila de dúvidas.");
      setEvents([]);
      onPendingCountChange?.(0);
    } finally {
      setIsLoading(false);
    }
  }, [resolvedAgentKey, onPendingCountChange]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, refreshSignal]);

  const handleTeach = async (event: EvolutionLearningEvent) => {
    const answer = (answersById[event.id] || "").trim();
    if (!answer) {
      notify.error("Digite a resposta correta da loja antes de ensinar o atendente.");
      return;
    }
    const targetField = targetFieldById[event.id] || event.target_field || "faq";
    setBusyId(event.id);
    try {
      if (typeof apiService.answerLearningEvent === "function") {
        const ansRes = await apiService.answerLearningEvent(event.id, answer);
        if (ansRes?.success === false) {
          throw new Error("Falha ao registrar a resposta.");
        }
      }
      if (typeof apiService.applyLearningAnswer === "function") {
        const applyRes = await apiService.applyLearningAnswer(event.id, answer, targetField);
        if (applyRes?.success === false) {
          throw new Error("Falha ao aplicar o conhecimento ao atendente.");
        }
      }
      setEvents((prev) => {
        const next = prev.filter((item) => item.id !== event.id);
        onPendingCountChange?.(next.length);
        return next;
      });
      setAnswersById((prev) => {
        const next = { ...prev };
        delete next[event.id];
        return next;
      });
      const fieldLabel = TARGET_FIELD_OPTIONS.find((opt) => opt.value === targetField)?.label || targetField.toUpperCase();
      notify.success(`Atendente ensinado! Conhecimento aplicado em ${fieldLabel}.`);
      onEventResolved?.();
    } catch (err: any) {
      notify.error(err?.message || "Não foi possível ensinar o atendente.");
    } finally {
      setBusyId(null);
    }
  };

  const handleIgnore = async (event: EvolutionLearningEvent) => {
    setBusyId(event.id);
    try {
      if (typeof apiService.ignoreLearningEvent === "function") {
        const res = await apiService.ignoreLearningEvent(event.id);
        if (res?.success === false) {
          throw new Error("Não foi possível ignorar a pergunta.");
        }
      }
      setEvents((prev) => {
        const next = prev.filter((item) => item.id !== event.id);
        onPendingCountChange?.(next.length);
        return next;
      });
      notify.info("Pergunta removida da fila de evolução.");
      onEventResolved?.();
    } catch (err: any) {
      notify.error(err?.message || "Falha ao ignorar dúvida.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      data-testid="evolution-questions-queue-panel"
      className={cn(
        "rounded-2xl border border-border/70 bg-card/70 backdrop-blur space-y-3",
        compact ? "p-3" : "p-4",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-8 w-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <HelpCircle className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs sm:text-sm font-bold text-foreground font-display truncate">
                Fila de Perguntas Sem Resposta
              </h3>
              <Badge
                variant="outline"
                className={cn(
                  "text-[10px] font-mono",
                  events.length > 0
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
                )}
              >
                {events.length} {events.length === 1 ? "pendente" : "pendentes"}
              </Badge>
              {agentName && (
                <Badge variant="outline" className="text-[10px] border-border/60 text-muted-foreground">
                  {agentName}
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              Responda dúvidas reais dos clientes para evoluir o conhecimento da IA imediatamente.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadQueue()}
          disabled={isLoading}
          className="h-8 text-xs rounded-xl gap-1.5 border-border/70 hover:border-emerald-500/40 cursor-pointer shrink-0"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", isLoading && "animate-spin")} />
          <span>Atualizar</span>
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <span>{error}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadQueue()}
            className="h-7 text-xs rounded-lg"
          >
            Tentar novamente
          </Button>
        </div>
      )}

      {!error && isLoading && events.length === 0 ? (
        <div className="space-y-2">
          {[1, 2].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-background/40 border border-border/50 animate-pulse" />
          ))}
        </div>
      ) : !error && events.length === 0 ? (
        <div className="rounded-xl border border-dashed border-emerald-500/30 bg-emerald-500/5 p-5 text-center space-y-1.5">
          <CheckCircle2 className="h-6 w-6 text-emerald-400 mx-auto" />
          <p className="text-xs font-medium text-foreground">
            Nenhuma dúvida pendente hoje — a IA está operando com o conhecimento atualizado.
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[460px] overflow-y-auto pr-0.5 scrollbar-zai">
          {events.map((ev) => {
            const customerName = ev.contact_name || ev.contactName || "Cliente";
            const customerPhone = ev.contact_phone || ev.contactPhone || "";
            const question = ev.customer_question || ev.customerQuestion || "(Pergunta não registrada)";
            const aiReply = ev.ai_response || ev.aiResponse || "";
            const createdLabel = formatEventDateTime(ev.created_at || ev.createdAt);
            const targetField = targetFieldById[ev.id] || ev.target_field || "faq";
            const answerValue = answersById[ev.id] || "";
            const isBusy = busyId === ev.id;
            const eventAgent = ev.agent_key || ev.agentKey;

            return (
              <div
                key={ev.id}
                data-learning-event-id={ev.id}
                className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-2.5 transition-colors hover:border-emerald-500/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                      <User className="h-3 w-3 text-emerald-400 shrink-0" />
                      <span className="truncate max-w-[160px]">{customerName}</span>
                    </span>
                    {customerPhone && (
                      <span className="inline-flex items-center gap-1 text-muted-foreground font-mono">
                        <Phone className="h-3 w-3 shrink-0" />
                        <span>{customerPhone}</span>
                      </span>
                    )}
                    {eventAgent && resolvedAgentKey === "all" && (
                      <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-emerald-500/30 text-emerald-300 bg-emerald-500/10">
                        {eventAgent}
                      </Badge>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground font-mono shrink-0">
                    <Clock className="h-3 w-3" />
                    <span>{createdLabel}</span>
                  </span>
                </div>

                <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-2.5 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">
                    Dúvida do cliente
                  </span>
                  <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap">{question}</p>
                </div>

                {aiReply && (
                  <div className="rounded-lg border border-border/50 bg-muted/20 p-2 space-y-0.5">
                    <span className="text-[10px] font-semibold text-muted-foreground block">
                      Resposta da IA no momento:
                    </span>
                    <p className="text-[11px] text-muted-foreground leading-relaxed whitespace-pre-wrap">{aiReply}</p>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor={`learning-field-${ev.id}`}
                      className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1"
                    >
                      <BookOpen className="h-3 w-3 text-emerald-400" />
                      <span>Salvar conhecimento em:</span>
                    </label>
                    <select
                      id={`learning-field-${ev.id}`}
                      aria-label={`Campo destino da dúvida ${ev.id}`}
                      value={targetField}
                      onChange={(e) =>
                        setTargetFieldById((prev) => ({
                          ...prev,
                          [ev.id]: e.target.value as LearningTargetField,
                        }))
                      }
                      disabled={isBusy}
                      className="h-7 rounded-lg border border-border/70 bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                    >
                      {TARGET_FIELD_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Textarea
                    aria-label={`Resposta para dúvida ${ev.id}`}
                    placeholder="Digite a resposta correta da loja para ensinar o atendente..."
                    value={answerValue}
                    onChange={(e) =>
                      setAnswersById((prev) => ({
                        ...prev,
                        [ev.id]: e.target.value,
                      }))
                    }
                    disabled={isBusy}
                    rows={compact ? 2 : 3}
                    className="text-xs rounded-xl bg-background/80 border-border/70 focus-visible:ring-emerald-500 resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleIgnore(ev)}
                      className="h-8 text-xs rounded-xl gap-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Ignorar</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBusy || !answerValue.trim()}
                      onClick={() => void handleTeach(ev)}
                      className="h-8 text-xs rounded-xl gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-xs cursor-pointer"
                    >
                      {isBusy ? (
                        <Sparkles className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>{isBusy ? "Ensinando..." : "Ensinar Atendente"}</span>
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default EvolutionQuestionsQueuePanel;
