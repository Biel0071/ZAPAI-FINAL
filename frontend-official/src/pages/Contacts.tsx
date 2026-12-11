import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import ContactsView from "@/pages/lovable/pages/ContactsPageView";
import { createContactsLovableViewModel } from "@/core/adapters/lovable/contactsAdapter";
import { type ContactGridItem } from "@/components/contacts/ContactGrid";
import { type ContactSegment } from "@/components/contacts/ContactSidebar";
import { LeadDrawer } from "@/components/contacts/LeadDrawer";
import { apiService } from "@/core/services/apiService";
import { useAdminAuth } from "@/state/hooks/useAdminAuth";
import { useAppStore } from "@/state/stores/appStore";
import { useToast } from "@/state/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { X, ShieldCheck } from "@phosphor-icons/react";

type ContactRow = {
  id: string;
  name: string;
  phone: string;
  lastMessage: string;
  updatedAt: string;
  unread: number;
  isGroup: boolean;
  tags: string[];
  conversationId?: string;
  sessionId?: string;
  status?: string;
  temperature?: string;
  funnelStage?: string;
  avatarUrl?: string;
};

function normalizePhone(phone?: string): string {
  const normalized = String(phone ?? "").trim().toLowerCase();
  if (!normalized) return "";
  if (normalized.includes("@g.us")) return normalized;
  return normalized.replace(/\D/g, "");
}


function isGroupIdentifier(...values: Array<string | undefined>): boolean {
  return values.some((value) => String(value || "").trim().toLowerCase().endsWith("@g.us"));
}

function isHotTemperature(value?: string): boolean {
  return ["hot", "quente", "ready_to_buy"].includes(String(value ?? "").toLowerCase());
}

function isWarmTemperature(value?: string): boolean {
  return ["warm", "morno"].includes(String(value ?? "").toLowerCase());
}

function isColdTemperature(value?: string): boolean {
  const normalized = String(value ?? "").toLowerCase();
  return ["cold", "frio"].includes(normalized);
}

function isLeadContact(contact: ContactRow): boolean {
  const meaningfulStages = new Set(["interested", "price_sent", "negotiation", "ready_to_buy", "closed"]);
  const automaticTags = new Set([
    "information",
    "cold",
    "educate",
    "unknown",
    "new_lead",
  ]);
  const hasMeaningfulTag = contact.tags.some((tag) => !automaticTags.has(String(tag).trim().toLowerCase()));
  return isHotTemperature(contact.temperature)
    || isWarmTemperature(contact.temperature)
    || meaningfulStages.has(String(contact.funnelStage || "").toLowerCase())
    || hasMeaningfulTag;
}

function isAtivoStatus(value?: string): boolean {
  return ["open", "online", "active", "ativo", "typing"].includes(String(value ?? "").toLowerCase());
}

function isRecorrenteStatus(value?: string): boolean {
  return ["recorrente", "returning", "recurring"].includes(String(value ?? "").toLowerCase());
}

function isEmRiscoStatus(value?: string): boolean {
  return ["em_risco", "at_risk", "risk"].includes(String(value ?? "").toLowerCase());
}

function isBloqueadoStatus(value?: string): boolean {
  return ["blocked", "bloqueado", "archived"].includes(String(value ?? "").toLowerCase());
}


function matchesSegment(contact: ContactRow, segment: ContactSegment): boolean {
  switch (segment) {
    case "all":
      return true;
    case "individual":
      return !contact.isGroup;
    case "inbox":
      return Boolean(contact.conversationId);
    case "lead":
      return isLeadContact(contact);
    case "saved":
      return false;
    case "grupos":
      return contact.isGroup;
    case "archived":
      return String(contact.status ?? "").toLowerCase() === "archived";
    case "lead_quente":
      return isHotTemperature(contact.temperature);
    case "lead_morno":
      return isWarmTemperature(contact.temperature);
    case "lead_frio":
      return isColdTemperature(contact.temperature);
    case "ativo":
      return isAtivoStatus(contact.status);
    case "recorrente":
      return isRecorrenteStatus(contact.status);
    case "em_risco":
      return isEmRiscoStatus(contact.status);
    case "bloqueado":
      return isBloqueadoStatus(contact.status);
    default:
      return true;
  }
}

export default function Contacts() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [activeSegment, setActiveSegment] = useState<ContactSegment>("all");

  const sessions = useAppStore((state) => state.sessions);
  const activeSessionId = useAppStore((state) => state.activeSessionId);
  const { role: authRole } = useAdminAuth();
  const canManageConsent = authRole === "admin" || authRole === "master";

  const targetSessionId = activeSessionId && activeSessionId !== "all" ? String(activeSessionId).trim().toLowerCase() : "";

  const currentSession = useMemo(() => {
    if (!targetSessionId) return null;
    return (Array.isArray(sessions) ? sessions : []).find(
      (s) => s && (String(s.id).toLowerCase() === targetSessionId || String(s.sessionId).toLowerCase() === targetSessionId)
    );
  }, [sessions, targetSessionId]);

  const isSessionConnected = useMemo(() => {
    if (targetSessionId) {
      return Boolean(currentSession && (currentSession.connected || currentSession.status === "connected"));
    }
    return Array.isArray(sessions) && sessions.length > 0 && sessions.some(
      (s) => s && (s.connected || s.status === "connected")
    );
  }, [targetSessionId, currentSession, sessions]);

  const handleSegmentChange = useCallback((segment: ContactSegment) => {
    setActiveSegment(segment);
    setSearchQuery("");
    setTagFilter("");
  }, []);


  // Edit contact modal state
  const [editContact, setEditContact] = useState<ContactRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [consentSaving, setConsentSaving] = useState(false);
  const [consentStatus, setConsentStatus] = useState("unknown");
  const [consentEvidence, setConsentEvidence] = useState("");

  useEffect(() => {
    const phone = editContact?.phone;
    if (!phone) return;
    setConsentStatus("unknown");
    setConsentEvidence("");
    void apiService.getContactMessagingConsent(phone).then((payload: any) => {
      const data = payload?.data ?? payload;
      setConsentStatus(["opted_in", "opted_out"].includes(String(data?.status)) ? String(data.status) : "unknown");
    }).catch(() => setConsentStatus("unknown"));
  }, [editContact?.phone]);

  // New multi-select and view layout states
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"grid" | "list" | "kanban">("grid");

  useEffect(() => {
    setSelectedIds(new Set());
  }, [activeSegment, searchQuery, tagFilter]);

  const loadContacts = useCallback(async () => {
    try {
      setError(null);
      const contactsData = await apiService.getContacts(true);
      const rawList = Array.isArray(contactsData)
        ? contactsData
        : Array.isArray((contactsData as any)?.data)
          ? (contactsData as any).data
          : [];
      const normalizedContacts = rawList.map((contact: any) => ({
        id: String(contact.id || contact.phone || "").trim(),
        name: contact.name || contact.phone || "Contato",
        phone: contact.phone || "",
        lastMessage: contact.lastMessage || "",
        updatedAt: contact.updatedAt || contact.createdAt || "",
        unread: contact.unread ?? 0,
        isGroup: contact.isGroup === true || isGroupIdentifier(contact.remoteJid, contact.phone),
        tags: Array.isArray(contact.tags) ? contact.tags : [],
        conversationId: contact.conversationId || undefined,
        sessionId: contact.sessionId,
        status: contact.status,
        temperature: contact.lead_temperature,
        funnelStage: contact.funnel_stage,
        avatarUrl: contact.profilePicUrl || contact.avatarUrl || contact.profilePictureUrl || contact.profile_picture_url || contact.avatar,
      } satisfies ContactRow));

      const byPhone = new Map<string, ContactRow>();
      normalizedContacts.forEach((contact: ContactRow) => {
        const key = JSON.stringify([contact.sessionId || "", normalizePhone(contact.phone) || String(contact.id || "").trim()]);
        const existing = byPhone.get(key);
        if (!existing || new Date(contact.updatedAt).getTime() > new Date(existing.updatedAt).getTime()) {
          byPhone.set(key, contact);
        }
      });

      setContacts([...byPhone.values()].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
    } catch (err) {
      console.error("Erro ao carregar contatos:", err);
      setError("Não foi possível carregar os contatos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const sessionScopedContacts = useMemo(() => {
    if (!targetSessionId) {
      return contacts;
    }
    return contacts.filter((contact) => {
      const contactSession = String(contact.sessionId || "").trim().toLowerCase();
      return !contactSession || contactSession === targetSessionId;
    });
  }, [contacts, targetSessionId]);

  const filteredContacts = useMemo(() => {
    let result = sessionScopedContacts.filter((contact) => matchesSegment(contact, activeSegment));

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter((contact) => contact.name.toLowerCase().includes(query) || contact.phone.includes(query));
    }

    if (tagFilter.trim()) {
      const tagNeedle = tagFilter.toLowerCase();
      result = result.filter((contact) => contact.tags.some((tag) => tag.toLowerCase().includes(tagNeedle)));
    }

    return result;
  }, [activeSegment, sessionScopedContacts, searchQuery, tagFilter]);

  const contactCounts = useMemo<Record<string, number>>(
    () => ({
      all: sessionScopedContacts.length,
      individual: sessionScopedContacts.filter((contact) => !contact.isGroup).length,
      inbox: sessionScopedContacts.filter((contact) => Boolean(contact.conversationId)).length,
      lead: sessionScopedContacts.filter(isLeadContact).length,
      saved: 0,
      grupos: sessionScopedContacts.filter((contact) => contact.isGroup).length,
      archived: sessionScopedContacts.filter((contact) => String(contact.status ?? "").toLowerCase() === "archived").length,
      lead_quente: sessionScopedContacts.filter((contact) => isHotTemperature(contact.temperature)).length,
      lead_morno: sessionScopedContacts.filter((contact) => isWarmTemperature(contact.temperature)).length,
      lead_frio: sessionScopedContacts.filter((contact) => isColdTemperature(contact.temperature)).length,
      ativo: sessionScopedContacts.filter((contact) => isAtivoStatus(contact.status)).length,
      recorrente: sessionScopedContacts.filter((contact) => isRecorrenteStatus(contact.status)).length,
      em_risco: sessionScopedContacts.filter((contact) => isEmRiscoStatus(contact.status)).length,
      bloqueado: sessionScopedContacts.filter((contact) => isBloqueadoStatus(contact.status)).length,
    }),
    [sessionScopedContacts],
  );

  const gridContacts = useMemo<ContactGridItem[]>(
    () =>
      filteredContacts.map((contact) => ({
        id: contact.id,
        name: contact.name,
        phone: contact.phone,
        updatedAt: contact.updatedAt,
        isGroup: contact.isGroup,
        tags: contact.tags,
        temperature: contact.temperature,
        status: contact.status,
        conversationId: contact.conversationId,
      })),
    [filteredContacts],
  );

  const groupCount = useMemo(
    () => sessionScopedContacts.filter((contact) => contact.isGroup).length,
    [sessionScopedContacts],
  );
  const individualCount = useMemo(
    () => sessionScopedContacts.filter((contact) => !contact.isGroup).length,
    [sessionScopedContacts],
  );

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    const filteredIds = filteredContacts.map((c) => c.id);
    const allSelected = filteredIds.every((id) => selectedIds.has(id));
    if (allSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredIds.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  const handleBulkUpdate = async (action: {
    status?: string;
    temperature?: string;
    addTag?: string;
    removeTag?: string;
  }) => {
    if (selectedIds.size === 0) return;

    if (Object.keys(action).length === 0) {
      setSelectedIds(new Set());
      return;
    }

    setLoading(true);
    try {
      const promises = Array.from(selectedIds).map(async (id) => {
        const contact = contacts.find((c) => c.id === id);
        if (!contact?.conversationId) return;

        let newTags = [...contact.tags];
        if (action.addTag) {
          const trimmed = action.addTag.trim();
          if (trimmed && !newTags.includes(trimmed)) {
            newTags.push(trimmed);
          }
        }
        if (action.removeTag) {
          newTags = newTags.filter((t) => t !== action.removeTag);
        }

        const payload: Parameters<typeof apiService.patchConversation>[1] = {};
        if (action.status !== undefined) payload.status = action.status;
        if (action.temperature !== undefined) payload.lead_temperature = action.temperature;
        if (action.addTag || action.removeTag) payload.tags = newTags;

        await apiService.patchConversation(contact.conversationId, payload);
      });

      await Promise.all(promises);
      toast({ title: "Contatos atualizados com sucesso!" });
      setSelectedIds(new Set());
      await loadContacts();
    } catch (err) {
      console.error("Erro ao atualizar contatos em lote:", err);
      toast({ title: "Erro ao atualizar contatos em lote.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateContact = async (id: string, payload: { status?: string; lead_temperature?: string; tags?: string[]; funnel_stage?: string }) => {
    const contact = contacts.find((c) => c.id === id);
    if (!contact?.conversationId) {
      toast({ title: "Contato sem conversa vinculada.", variant: "destructive" });
      return;
    }
    const originalContacts = [...contacts];

    // Optimistic Update
    setContacts((prev) =>
      prev.map((c) => {
        if (c.id === id) {
          return {
            ...c,
            status: payload.status !== undefined ? payload.status : c.status,
            temperature: payload.lead_temperature !== undefined ? payload.lead_temperature : c.temperature,
            tags: payload.tags !== undefined ? payload.tags : c.tags,
            funnelStage: payload.funnel_stage !== undefined ? payload.funnel_stage : c.funnelStage,
          };
        }
        return c;
      })
    );

    try {
      await apiService.patchConversation(contact.conversationId, payload);
      toast({ title: "Contato atualizado." });
      await loadContacts();
    } catch (err) {
      console.error("Erro ao atualizar contato:", err);
      toast({ title: "Erro ao atualizar contato. Revertendo...", variant: "destructive" });
      setContacts(originalContacts);
    }
  };

  const handleDeleteContact = async (id: string) => {
    if (!window.confirm("Tem certeza de que deseja excluir este contato?")) return;
    try {
      await apiService.deleteContact(id);
      setContacts((prev) => prev.filter((c) => c.id !== id));
      toast({ title: "Contato excluído com sucesso." });
    } catch (err) {
      console.error("Erro ao excluir contato:", err);
      toast({ title: "Erro ao excluir contato.", variant: "destructive" });
    }
  };

  const goToChat = useCallback(
    (contact: ContactRow | ContactGridItem) => {
      const normalizedPhone = normalizePhone(contact.phone);
      const sessionId = "sessionId" in contact ? contact.sessionId : undefined;
      const convId = (contact as any).conversationId || contact.id;
      if (normalizedPhone) {
        const normalizedSessionId = String(sessionId ?? "default").trim() || "default";
        window.localStorage.setItem("zapai_inbox_last_chat_scope", `${normalizedSessionId}:${normalizedPhone}`);
        navigate(`/inbox?phone=${encodeURIComponent(normalizedPhone)}&chatId=${encodeURIComponent(normalizedPhone)}&conversationId=${encodeURIComponent(convId)}`);
      } else {
        navigate("/inbox");
      }
    },
    [navigate],
  );

  const contactsViewModel = createContactsLovableViewModel({
    activeSegment,
    filteredContacts: filteredContacts.map((contact) => ({
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      updatedAt: contact.updatedAt,
      isGroup: contact.isGroup,
      tags: contact.tags,
      temperature: contact.temperature,
      status: contact.status,
      unread: contact.unread,
      lastMessage: contact.lastMessage,
      conversationId: contact.conversationId,
      funnelStage: contact.funnelStage,
    })),
    totalContacts: !isSessionConnected ? 0 : sessionScopedContacts.length,
    groupCount,
    individualCount,
  });

  const openEditModal = (gridItem: ContactGridItem) => {
    const source = contacts.find((c) => c.id === gridItem.id);
    if (!source) return;
    setEditContact(source);
    setEditName(source.name);
    setEditTags([...source.tags]);
    const isLid = String(source.phone || "").includes("@lid") || /^\d{14,16}$/.test(String(source.phone || "").replace(/@.*$/, ""));
    setEditPhone(isLid ? "" : source.phone);
    setNewTag("");
  };

  const handleAddTag = () => {
    const trimmed = newTag.trim();
    if (!trimmed || editTags.includes(trimmed)) return;
    setEditTags((prev) => [...prev, trimmed]);
    setNewTag("");
  };

  const handleRemoveTag = (tag: string) => {
    setEditTags((prev) => prev.filter((t) => t !== tag));
  };

  const handleSaveEdit = async () => {
    if (!editContact?.conversationId) {
      toast({ title: "Contato sem conversa vinculada — não é possível editar.", variant: "destructive" });
      return;
    }
    setEditSaving(true);
    try {
      const payload: { name: string; tags: string[]; phone?: string } = { name: editName, tags: editTags };
      if (editPhone.trim()) {
        payload.phone = editPhone.trim();
      }
      await apiService.patchConversation(editContact.conversationId, payload);
      setContacts((prev) =>
        prev.map((c) => (c.id === editContact.id ? { ...c, name: editName, tags: editTags, phone: editPhone.trim() || c.phone } : c)),
      );
      toast({ title: "Contato atualizado com sucesso." });
      setEditContact(null);
    } catch {
      toast({ title: "Erro ao salvar contato.", variant: "destructive" });
    } finally {
      setEditSaving(false);
    }
  };

  const handleSaveConsent = async () => {
    if (!editContact?.phone || !canManageConsent || !["opted_in", "opted_out"].includes(consentStatus)) return;
    if (consentStatus === "opted_in" && consentEvidence.trim().length < 10) {
      toast({ title: "Informe a evidência da autorização (mínimo de 10 caracteres).", variant: "destructive" });
      return;
    }
    setConsentSaving(true);
    try {
      const result: any = await apiService.setContactMessagingConsent(editContact.phone, consentStatus as "opted_in" | "opted_out", consentEvidence.trim(), consentStatus === "opted_in");
      if (result?.ok === false) throw new Error(result?.error?.message || "Não foi possível registrar a autorização.");
      toast({ title: consentStatus === "opted_in" ? "Autorização para campanhas registrada." : "Contato removido das campanhas." });
      setConsentEvidence("");
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "Não foi possível registrar consentimento.", variant: "destructive" });
    } finally {
      setConsentSaving(false);
    }
  };

  // Selected Lead Drawer State
  const [selectedLead, setSelectedLead] = useState<ContactRow | null>(null);

  return (
    <div className="flex flex-col min-h-full">
      <Header 
        title="Leads CRM / Contatos" 
        subtitle={!isSessionConnected ? "Sessão desconectada" : `${filteredContacts.length} contatos sincronizados`} 
      />
      <ContactsView
        loading={loading}
        error={error}
        isSessionConnected={isSessionConnected}
        activeSessionName={currentSession?.name || targetSessionId || undefined}
        searchQuery={searchQuery}
        tagFilter={tagFilter}
        activeSegment={activeSegment}
        counts={contactCounts}
        viewModel={contactsViewModel}
        onSearchChange={setSearchQuery}
        onTagFilterChange={setTagFilter}
        onSegmentChange={handleSegmentChange}
        onRefresh={() => void loadContacts()}
        onGoToChat={(item) => {
          const source = filteredContacts.find((contact) => String(contact.id) === String(item.id));
          if (source) {
            setSelectedLead(source);
          } else {
            goToChat(item as any);
          }
        }}
        onEditContact={openEditModal}
        selectedIds={selectedIds}
        onToggleSelect={handleToggleSelect}
        onToggleSelectAll={handleToggleSelectAll}
        onBulkUpdate={handleBulkUpdate}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onUpdateContact={handleUpdateContact}
        onDeleteContact={handleDeleteContact}
      />

      {/* 360 Lead Drawer Panel */}
      <LeadDrawer
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
        onUpdateLead={(id, updates) => void handleUpdateContact(id, updates)}
      />

      {/* Edit Contact Dialog */}
      <Dialog open={editContact !== null} onOpenChange={(open) => { if (!open) setEditContact(null); }}>
        <DialogContent className="sm:max-w-md border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="font-display">Editar contato</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Nome</Label>
              <Input
                id="edit-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Nome do contato"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-phone">Telefone / WhatsApp</Label>
              <Input
                id="edit-phone"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="Ex: 11999998888 ou +55 11 99999-8888"
                className="rounded-xl"
              />
              {Boolean(editContact?.phone && (editContact.phone.includes("@lid") || editContact.phone.includes("@g.us") || editContact.phone.length >= 14)) && (
                <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-0.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span>ID interno protegido: <code className="bg-muted px-1.5 py-0.5 rounded text-[10px] font-mono">{editContact?.phone}</code></span>
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>Tags</Label>
              <div className="flex flex-wrap gap-2">
                {editTags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="gap-1 rounded-full">
                    {tag}
                    <button onClick={() => handleRemoveTag(tag)} className="ml-0.5 hover:text-destructive">
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Nova tag"
                  className="rounded-xl"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddTag(); } }}
                />
                <Button variant="outline" size="sm" className="rounded-xl" onClick={handleAddTag} disabled={!newTag.trim()}>Adicionar</Button>
              </div>
            </div>
            {canManageConsent ? (
              <section className="space-y-2 rounded-xl border border-border/70 p-3" aria-label="Consentimento para campanhas">
                <Label htmlFor="campaign-consent">Consentimento para campanhas</Label>
                <select id="campaign-consent" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={consentStatus} onChange={(event) => setConsentStatus(event.target.value)}>
                  <option value="unknown">Sem autorização registrada (bloqueado)</option>
                  <option value="opted_in">Autorizou receber campanhas</option>
                  <option value="opted_out">Não autoriza receber campanhas</option>
                </select>
                {consentStatus === "opted_in" ? <Input aria-label="Evidência da autorização" placeholder="Evidência da autorização (ex.: formulário/data)" value={consentEvidence} onChange={(event) => setConsentEvidence(event.target.value)} /> : null}
                <Button type="button" variant="outline" className="w-full" onClick={() => void handleSaveConsent()} disabled={consentSaving || consentStatus === "unknown"}>
                  {consentSaving ? "Salvando autorização..." : "Salvar consentimento"}
                </Button>
                <p className="text-xs text-muted-foreground">Novos contatos e contatos sem autorização explícita não recebem campanhas. Pedidos de “PARAR” são registrados automaticamente.</p>
              </section>
            ) : null}
            <Button className="w-full rounded-xl shadow-glow" onClick={() => void handleSaveEdit()} disabled={editSaving}>
              {editSaving ? "Salvando..." : "Salvar alterações"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
