import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  UserPlus,
  Briefcase,
  Smile,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  ShoppingBag,
  Headphones,
  DollarSign,
  HeartHandshake,
  Calendar,
  Layers,
  MessageSquare,
  Globe,
  Smartphone,
  Shield,
  BookOpen,
  FileText,
  HelpCircle,
  Tag,
  Check,
  Store,
  Sliders,
} from "lucide-react";
import { useToast } from "@/state/hooks/use-toast";
import { useAppStore } from "@/state/stores/appStore";
import { apiService } from "@/core/services/apiService";
import { cn } from "@/core/lib/utils";

export interface NewAgentWizardModalProps {
  open?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  onCreated?: (agent: any) => void;
  onSuccess?: () => void;
  defaultRole?: string;
}

const ROLES = [
  { id: "Vendas", label: "Vendas & Orçamentos", icon: ShoppingBag, desc: "Apresenta produtos, negocia e fecha orçamentos" },
  { id: "Suporte", label: "Suporte Técnico", icon: Headphones, desc: "Resolve problemas e orienta dúvidas técnicas" },
  { id: "Pós-venda", label: "Pós-venda & Satisfação", icon: HeartHandshake, desc: "Acompanha entrega, satisfação e recompra" },
  { id: "Financeiro", label: "Cobrança & Financeiro", icon: DollarSign, desc: "Boletos, 2ª via, cobrança e pagamentos" },
  { id: "Recepção", label: "Recepção & Triagem", icon: Calendar, desc: "Triagem de clientes, horário e direcionamento" },
  { id: "Outro", label: "Especialista Geral", icon: Layers, desc: "Função personalizada para sua loja" },
];

const PERSONALITIES = [
  {
    id: "comercial",
    label: "COMERCIAL",
    subtitle: "Proativo, persuasivo e focado em vendas",
    desc: "Identifica oportunidades, valoriza produtos e conduz com energia ao fechamento.",
    badge: "Alta Conversão",
    traits: { empathy: 85, proactivity: 95, formality: 60, objectivity: 85 },
  },
  {
    id: "consultivo",
    label: "CONSULTIVO",
    subtitle: "Faz perguntas e entende a necessidade antes de responder",
    desc: "Escuta atenta, diagnóstico do cenário e recomendação da melhor alternativa.",
    badge: "Especialista",
    traits: { empathy: 90, proactivity: 85, formality: 70, objectivity: 80 },
  },
  {
    id: "amigavel",
    label: "AMIGÁVEL",
    subtitle: "Atencioso, próximo e simpático",
    desc: "Tom acolhedor e próximo, estabelece empatia imediata com o cliente.",
    badge: "Acolhimento",
    traits: { empathy: 95, proactivity: 75, formality: 40, objectivity: 70 },
  },
  {
    id: "tecnico",
    label: "TÉCNICO",
    subtitle: "Preciso, detalhista e objetivo",
    desc: "Respostas exatas, baseadas em especificações técnicas, sem enrolação.",
    badge: "Exatidão",
    traits: { empathy: 65, proactivity: 70, formality: 75, objectivity: 95 },
  },
  {
    id: "profissional",
    label: "PROFISSIONAL",
    subtitle: "Objetivo, educado e corporativo",
    desc: "Comunicação formal, clara e segura, ideal para relações B2B e institucionais.",
    badge: "Corporativo",
    traits: { empathy: 75, proactivity: 80, formality: 90, objectivity: 90 },
  },
];

export function NewAgentWizardModal({
  open,
  isOpen,
  onOpenChange,
  onClose,
  onCreated,
  onSuccess,
  defaultRole,
}: NewAgentWizardModalProps) {
  const visible = open !== undefined ? open : (isOpen !== undefined ? isOpen : false);
  const handleClose = () => {
    if (onOpenChange) onOpenChange(false);
    if (onClose) onClose();
  };

  const { toast } = useToast();
  const [step, setStep] = useState<number>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Available data from backend
  const [stores, setStores] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [promptTemplates, setPromptTemplates] = useState<any[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");

  // Wizard state
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [useStoreProfile, setUseStoreProfile] = useState<boolean>(true);

  // Agent Identity
  const [name, setName] = useState("");
  const [role, setRole] = useState(defaultRole || "Vendas");
  const [personality, setPersonality] = useState("comercial");
  const [gender, setGender] = useState<"female" | "male">("female");
  const [outfit, setOutfit] = useState<string>("business");
  const [hasHeadset, setHasHeadset] = useState(true);

  // Universal Agent Factory states
  const [promptToAgentText, setPromptToAgentText] = useState("");
  const [isInterpreting, setIsInterpreting] = useState(false);
  const [enabledCapabilities, setEnabledCapabilities] = useState<string[]>([
    "product_brain", "quote_engine", "sales_engine", "crm_engine", "memory_fabric", "workflow_engine"
  ]);
  const [factoryTemplates, setFactoryTemplates] = useState<any[]>([]);
  const [capabilitiesMatrix, setCapabilitiesMatrix] = useState<any[]>([]);

  // Load stores & connections
  useEffect(() => {
    if (visible) {
      setStep(1);
      if (defaultRole) setRole(defaultRole);
      setName(defaultRole === "Suporte" ? "Rafael" : defaultRole === "Pós-venda" ? "Mariana" : "Camila");

      // Fetch stores and sessions
      apiService.getStores().then((res) => {
        const list = Array.isArray(res.stores) ? res.stores : [];
        setStores(list);
        setSelectedStoreId(list[0]?.id || "");
      }).catch(() => {
        setStores([]);
        setSelectedStoreId("");
        toast({ title: "Não foi possível carregar as lojas", variant: "destructive" });
      });

      apiService.getConnections().then((res) => {
        const list = Array.isArray(res) ? res : [];
        setSessions(list);
        if (list.length > 0) {
          setSelectedSessionId(list[0].sessionId || list[0].id);
        }
      }).catch(() => {
        setSessions([]);
        setSelectedSessionId("");
        toast({ title: "Não foi possível carregar os WhatsApps", variant: "destructive" });
      });

      apiService.getPromptTemplates().then((res) => {
        setPromptTemplates(Array.isArray(res) ? res : Array.isArray((res as any)?.data) ? (res as any).data : []);
      }).catch(() => setPromptTemplates([]));

      apiService.getAgentCapabilitiesMatrix?.()?.then?.((res: any) => {
        if (res?.success && Array.isArray(res.capabilities)) setCapabilitiesMatrix(res.capabilities);
      })?.catch?.(() => {});

      apiService.getAgentFactoryTemplates?.()?.then?.((res: any) => {
        if (res?.success && Array.isArray(res.templates)) setFactoryTemplates(res.templates);
      })?.catch?.(() => {});
    }
  }, [visible, defaultRole]);

  const selectedStore = stores.find((s) => s.id === selectedStoreId) || null;
  const selectedSession = sessions.find((s) => (s.sessionId || s.id) === selectedSessionId) || null;
  const selectedTemplate = promptTemplates.find((template) => template.id === selectedTemplateId) || null;

  const handleInterpretPrompt = async () => {
    if (!promptToAgentText.trim()) {
      toast({ title: "Digite uma descrição para o atendente", variant: "destructive" });
      return;
    }
    setIsInterpreting(true);
    try {
      const res = await apiService.interpretAgentDescription(promptToAgentText.trim());
      if (res.success && res.interpreted) {
        const d = res.interpreted;
        if (d.name) setName(d.name);
        if (d.role) setRole(d.role);
        if (d.gender) setGender(d.gender);
        if (Array.isArray(d.capabilities)) setEnabledCapabilities(d.capabilities);
        toast({
          title: "Configuração gerada pela IA!",
          description: `Definido: ${d.name} (${d.role}) com ${d.capabilities.length} capacidades ativas.`,
        });
      }
    } catch (err: any) {
      toast({ title: "Erro ao interpretar com IA", description: err?.message, variant: "destructive" });
    } finally {
      setIsInterpreting(false);
    }
  };

  const handleApplyFactoryTemplate = (tpl: any) => {
    setName(tpl.name.split(" (")[1]?.replace(")", "") || tpl.name);
    setRole(tpl.segment);
    if (tpl.gender) setGender(tpl.gender);
    if (Array.isArray(tpl.enabledCapabilities)) setEnabledCapabilities(tpl.enabledCapabilities);
    toast({ title: `Modelo '${tpl.name}' aplicado!`, description: `${tpl.enabledCapabilities.length} capacidades ativadas.` });
  };

  const toggleCapability = (capId: string) => {
    setEnabledCapabilities((prev) =>
      prev.includes(capId) ? prev.filter((c) => c !== capId) : [...prev, capId]
    );
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    if (!name.trim()) {
      toast({ title: "Informe o nome do atendente", variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    const agentKey = name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");

    const newAgentPayload = {
      key: agentKey || `attendant-${Date.now()}`,
      name: name.trim(),
      role: role,
      storeId: selectedStore?.id || null,
      inheritStoreProfile: useStoreProfile,
      sessionIds: selectedSession ? [selectedSession.sessionId || selectedSession.id] : [],
      active: Boolean(selectedSession),
      status: selectedSession ? "active" : "paused",
      personalityType: personality,
      capabilities: enabledCapabilities,
      tone: personality === "tecnico" ? "objective" : personality === "amigavel" ? "warm" : "commercial",
      personality: selectedTemplate
        ? `${String(selectedTemplate.prompt_text || "")
            .replace(/{{\s*agent\.name\s*}}/g, name.trim())
            .replace(/{{\s*agent\.role\s*}}/g, role)
            .replace(/{{\s*store\.name\s*}}/g, selectedStore?.name || "sua loja")
            .replace(/{{\s*store\.verifiedFacts\s*}}/g, "consulte somente os fatos confirmados no perfil da loja")
            .replace(/{{\s*contact\.(?:name|phone)\s*}}/g, "dados do contato disponíveis na conversa")}
\n\nTom de atendimento: ${personality}. Seja prestativo e acolhedor. Não invente fatos comerciais.`
        : `Você é ${name.trim()}, atendente digital oficial da loja ${selectedStore?.name || "ZAI"}. Especialidade: ${role}. Atue com tom ${personality}, prestativo e acolhedor, tirando dúvidas com precisão comercial.`,
      promptTemplate: selectedTemplate ? { id: selectedTemplate.id, versionId: selectedTemplate.version_id, version: selectedTemplate.version } : null,
      avatar: gender === "female" ? "/assets/evolution/camila_avatar.png" : "/assets/evolution/joao_avatar.png",
      avatarConfig: {
        agentId: agentKey || `attendant-${Date.now()}`,
        name: name.trim(),
        role: role,
        gender: gender,
        body: gender,
        base: gender,
        hair: gender === "female" ? "hair_01" : "hair_05",
        face: gender === "female" ? "face_01" : "face_02",
        hairColor: gender === "female" ? "auburn" : "black",
        outfit: "outfit_01",
        clothing: "outfit_01",
        catalogSpriteId: gender === "female" ? "sprite_r2_c1" : "sprite_r1_c1",
        accessories: {
          headset: hasHeadset ? "headset_zai_green" : "none",
          badge: "badge_zai_lanyard",
          glasses: "none",
          watch: "none",
        },
        badge: true,
        headset: hasHeadset ? "headset_zai_green" : "none",
        glasses: "none",
        workObject: "none",
        style: gender === "female" ? "style_vendas" : "style_corporativo",
      },
      character: {
        gender,
        outfit,
        clothingColor: "#10b981",
        hairColor: gender === "female" ? "#3d2314" : "#1a1a1a",
        skinTone: "#fcd3b0",
        accessories: hasHeadset ? ["headset", "badge"] : ["badge"],
        theme: "emerald",
      },
      appearance: {
        avatar: gender === "female" ? "/assets/avatar_factory/catalog/sprite_r2_c1_clean.png" : "/assets/avatar_factory/catalog/sprite_r1_c1_clean.png",
        character: gender === "female" ? "female_attendant" : "male_attendant",
        outfit,
        accessories: hasHeadset ? ["headset", "badge"] : ["badge"],
        environment: "office_sales",
        animation: "idle_friendly",
        theme: "emerald",
      },
    };

    try {
      const res = await apiService.createAIAgent(newAgentPayload);
      if (res.success === false) throw new Error("Não foi possível criar o atendente.");

      // Vincular à conexão se selecionada
      let assignmentError = "";
      if (selectedSession) {
        const sessId = selectedSession.sessionId || selectedSession.id;
        try {
          const assignment = await apiService.assignAttendantToConnection(sessId, res.agent?.key || newAgentPayload.key);
          if (assignment.success === false) throw new Error("Não foi possível vincular o WhatsApp.");
        } catch (error) {
          assignmentError = error instanceof Error ? error.message : "Não foi possível vincular o WhatsApp.";
        }
      }

      if (assignmentError) {
        toast({ title: "Atendente criado; vínculo pendente", description: assignmentError, variant: "destructive" });
      } else toast({
        title: "Atendente criado com sucesso!",
        description: selectedSession ? `${name} foi vinculado(a) ao WhatsApp ${selectedSession.sessionName || selectedSession.name || selectedSession.sessionId}.` : `${name} está pausado(a). Vincule um WhatsApp antes de ativar o atendimento.`,
      });

      if (onCreated) onCreated(res.agent || newAgentPayload);
      if (onSuccess) onSuccess();
      handleClose();
    } catch (err: any) {
      toast({
        title: "Erro ao criar atendente",
        description: err?.message || "Não foi possível criar o atendente.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={visible} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto border-border/80 bg-card/95 backdrop-blur-xl">
        <DialogHeader className="pb-3 border-b border-border/40">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <DialogTitle className="font-display text-lg flex items-center gap-2">
                <Store className="h-5 w-5 text-emerald-400" />
                <span>Criação de Atendente Digital por Loja</span>
              </DialogTitle>
              <DialogDescription className="text-xs">
                Passo {step} de 5: {
                  step === 1 ? "Escolher a Loja" :
                  step === 2 ? "Escolher o Número WhatsApp" :
                  step === 3 ? "Herança do Padrão da Loja" :
                  step === 4 ? "Especialidade & Personalidade" : "Avatar & Ativação"
                }
              </DialogDescription>
            </div>
            <Badge variant="outline" className="border-emerald-500/30 text-emerald-400 bg-emerald-500/10 text-xs">
              1 Número = 1 Atendente
            </Badge>
          </div>
        </DialogHeader>

        {/* ================= STEP 1: ESCOLHER LOJA ================= */}
        {step === 1 && (
          <div className="space-y-4 py-3">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-foreground">A qual loja este atendente pertencerá?</h4>
              <p className="text-xs text-muted-foreground">
                O atendente herdará o catálogo de produtos, horário de funcionamento e políticas de frete desta loja.
              </p>
            </div>

            {stores.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-border/70 text-center space-y-2">
                <p className="text-xs text-muted-foreground">Nenhuma loja cadastrada. Usaremos a Loja Principal Padrão.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-60 overflow-y-auto">
                {stores.map((st) => {
                  const isSelected = selectedStoreId === st.id;
                  return (
                    <div
                      key={st.id}
                      onClick={() => setSelectedStoreId(st.id)}
                      className={cn(
                        "p-3.5 rounded-xl border text-left cursor-pointer transition-all space-y-1.5 select-none",
                        isSelected
                          ? "bg-card border-emerald-500/60 shadow-sm ring-1 ring-emerald-500/30"
                          : "bg-background/40 border-border/60 hover:bg-card/80"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-foreground truncate">{st.name}</p>
                        {isSelected && <Check className="h-4 w-4 text-emerald-400" />}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">{st.segment || "Varejo"}</p>
                      <p className="text-[10px] text-emerald-400 font-mono truncate">{st.phone || "Telefone não informado"}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= STEP 2: ESCOLHER NÚMERO WHATSAPP ================= */}
        {step === 2 && (
          <div className="space-y-4 py-3">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-foreground">Qual número de WhatsApp este atendente irá operar?</h4>
              <p className="text-xs text-muted-foreground">
                Regra Canônica: 1 Número WhatsApp = 1 Atendente Principal. O atendente responderá exclusivamente através desta conexão.
              </p>
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto">
              <div
                onClick={() => setSelectedSessionId("")}
                className={cn(
                  "p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between",
                  selectedSessionId === ""
                    ? "bg-card border-emerald-500/60 ring-1 ring-emerald-500/30"
                    : "bg-background/40 border-border/60 hover:bg-card"
                )}
              >
                <div>
                  <p className="text-xs font-semibold text-foreground">Criar sem vincular agora (Configuração prévia)</p>
                  <p className="text-[11px] text-muted-foreground">Você poderá vincular a qualquer conexão na tela de Conexões depois.</p>
                </div>
                {selectedSessionId === "" && <Check className="h-4 w-4 text-emerald-400" />}
              </div>

              {sessions.map((sess) => {
                const id = sess.sessionId || sess.id;
                const isSelected = selectedSessionId === id;
                return (
                  <div
                    key={id}
                    onClick={() => setSelectedSessionId(id)}
                    className={cn(
                      "p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between",
                      isSelected
                        ? "bg-card border-emerald-500/60 ring-1 ring-emerald-500/30"
                        : "bg-background/40 border-border/60 hover:bg-card"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-8 w-8 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-400 shrink-0">
                        <Smartphone className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{sess.sessionName || sess.name || id}</p>
                        <p className="text-[11px] text-muted-foreground font-mono">{sess.phone || id}</p>
                      </div>
                    </div>
                    {isSelected && <Check className="h-4 w-4 text-emerald-400" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= STEP 3: USAR PADRÃO DA LOJA? ================= */}
        {step === 3 && (
          <div className="space-y-4 py-3">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-foreground">Herança do Padrão da Loja (STORE_PROFILE)</h4>
              <p className="text-xs text-muted-foreground">
                Deseja que este atendente herde automaticamente as regras, fretes, garantias e catálogo de <strong>{selectedStore?.name || "sua loja"}</strong>?
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div
                onClick={() => setUseStoreProfile(true)}
                className={cn(
                  "p-4 rounded-xl border cursor-pointer transition-all space-y-2 select-none",
                  useStoreProfile
                    ? "bg-card border-emerald-500/60 shadow-sm ring-1 ring-emerald-500/30"
                    : "bg-background/40 border-border/60 hover:bg-card"
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-400 uppercase tracking-wide">SIM — Usar Padrão da Loja (Recomendado)</span>
                  {useStoreProfile && <Check className="h-4 w-4 text-emerald-400" />}
                </div>
                <p className="text-xs text-foreground/90 leading-relaxed">
                  O atendente herda automaticamente todos os produtos, preços, fretes e horários. Você só precisa definir o tom e o avatar.
                </p>
                <div className="text-[10px] text-muted-foreground pt-1 border-t border-border/40 space-y-0.5">
                  <p>• Fretes e pagamentos sempre atualizados</p>
                  <p>• Sem risco de inventar regras comerciais</p>
                </div>
              </div>

              <div
                onClick={() => setUseStoreProfile(false)}
                className={cn(
                  "p-4 rounded-xl border cursor-pointer transition-all space-y-2 select-none",
                  !useStoreProfile
                    ? "bg-card border-emerald-500/60 shadow-sm ring-1 ring-emerald-500/30"
                    : "bg-background/40 border-border/60 hover:bg-card"
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground uppercase tracking-wide">NÃO — Customizar do Zero</span>
                  {!useStoreProfile && <Check className="h-4 w-4 text-emerald-400" />}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  O atendente terá regras e instruções completamente manuais e isoladas da loja.
                </p>
                <div className="text-[10px] text-muted-foreground pt-1 border-t border-border/40 space-y-0.5">
                  <p>• Requer configuração individual de catálogo</p>
                  <p>• Recomendado para atendentes de projetos específicos</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= STEP 4: ESPECIALIDADE & PERSONALIDADE ================= */}
        {step === 4 && (
          <div className="space-y-4 py-2">
            {/* Universal Agent Factory: Prompt-to-Agent AI Box */}
            <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  Gerador Universal com IA (Prompt-to-Agent)
                </span>
                <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-300">
                  Universal Factory
                </Badge>
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Ex: Quero um atendente para esquadrias que entenda medidas, passe orçamentos e agende visita técnica..."
                  value={promptToAgentText}
                  onChange={(e) => setPromptToAgentText(e.target.value)}
                  className="rounded-xl text-xs bg-background/80"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleInterpretPrompt();
                    }
                  }}
                />
                <Button
                  size="sm"
                  onClick={handleInterpretPrompt}
                  disabled={isInterpreting}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs px-3 rounded-xl shrink-0"
                >
                  {isInterpreting ? "Interpretando..." : "Gerar com IA"}
                </Button>
              </div>

              {/* Template Presets */}
              {factoryTemplates.length > 0 && (
                <div className="space-y-1 pt-1">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">Modelos Prontos por Segmento:</span>
                  <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                    {factoryTemplates.slice(0, 8).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyFactoryTemplate(tpl)}
                        className="text-[10px] px-2 py-0.5 rounded-lg border border-border/60 bg-card/60 hover:border-emerald-500/40 hover:text-emerald-400 transition-colors"
                      >
                        {tpl.name.split(" (")[0]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Nome do Atendente *</label>
                <Input
                  placeholder="Ex: Camila, Rafael, Mariana..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-xl text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Especialidade / Função</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full h-9 rounded-xl border border-input bg-background px-3 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
                >
                  {ROLES.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Capability Matrix Selection */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  Capacidades & Ferramentas do Agente ({enabledCapabilities.length} ativas)
                </label>
                <span className="text-[10px] text-muted-foreground">Clique para ativar/desativar</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-36 overflow-y-auto p-1.5 border rounded-xl bg-background/40">
                {[
                  { id: "product_brain", label: "Product Brain (Catálogo)", icon: ShoppingBag },
                  { id: "quote_engine", label: "Orçamentista Inteligente", icon: DollarSign },
                  { id: "sales_engine", label: "Venda Consultiva (SPIN)", icon: HeartHandshake },
                  { id: "scheduling_engine", label: "Agendamento & Visitas", icon: Calendar },
                  { id: "recruitment_engine", label: "Recrutamento & RH", icon: Briefcase },
                  { id: "crm_engine", label: "CRM & Funil de Leads", icon: Tag },
                  { id: "support_engine", label: "SAC & Helpdesk N1", icon: Headphones },
                  { id: "knowledge_engine", label: "Base RAG & Manuais", icon: BookOpen },
                  { id: "document_engine", label: "OCR & Documentos", icon: FileText },
                  { id: "memory_fabric", label: "Memória de 5 Camadas", icon: Layers },
                  { id: "learning_engine", label: "Evolução Contínua", icon: Sparkles },
                  { id: "workflow_engine", label: "Workflow de Estados", icon: Sliders },
                ].map((cap) => {
                  const isActive = enabledCapabilities.includes(cap.id);
                  const Icon = cap.icon;
                  return (
                    <div
                      key={cap.id}
                      onClick={() => toggleCapability(cap.id)}
                      className={cn(
                        "flex items-center gap-1.5 p-1.5 rounded-lg border text-left cursor-pointer transition-all select-none text-[11px]",
                        isActive
                          ? "bg-emerald-950/40 border-emerald-500/50 text-emerald-300 font-medium"
                          : "bg-background/20 border-border/40 text-muted-foreground hover:bg-card"
                      )}
                    >
                      <Icon className={cn("h-3.5 w-3.5 shrink-0", isActive ? "text-emerald-400" : "text-muted-foreground")} />
                      <span className="truncate">{cap.label}</span>
                      {isActive && <Check className="h-3 w-3 ml-auto text-emerald-400 shrink-0" />}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground">Estilo de Atendimento & Personalidade</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-52 overflow-y-auto">
                {PERSONALITIES.map((p) => {
                  const isSelected = personality === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setPersonality(p.id)}
                      className={cn(
                        "p-2.5 rounded-xl border text-left cursor-pointer transition-all select-none space-y-1",
                        isSelected
                          ? "bg-card border-emerald-500/60 shadow-sm ring-1 ring-emerald-500/30"
                          : "bg-background/40 border-border/60 hover:bg-card"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-foreground">{p.label}</span>
                        <Badge variant="outline" className="text-[9px] px-1 py-0 border-emerald-500/30 text-emerald-400">
                          {p.badge}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-tight">{p.subtitle}</p>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="agent-prompt-template" className="text-xs font-semibold text-foreground">Modelo de prompt publicado (opcional)</label>
              <select
                id="agent-prompt-template"
                value={selectedTemplateId}
                onChange={(event) => setSelectedTemplateId(event.target.value)}
                className="w-full h-9 rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
              >
                <option value="">Usar instrução padrão</option>
                {promptTemplates.filter((template) => template.status === "published").map((template) => (
                  <option key={`${template.id}:${template.version_id}`} value={template.id}>
                    {template.title} · {template.niche} · v{template.version}
                  </option>
                ))}
              </select>
              {selectedTemplate && <p className="text-[11px] text-muted-foreground">Versão publicada será copiada para este atendente; alterações futuras no modelo não mudarão esta configuração.</p>}
            </div>
          </div>
        )}

        {/* ================= STEP 5: AVATAR & ATIVAÇÃO ================= */}
        {step === 5 && (
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-foreground">Avatar & Visual no Workspace 2.5D</h4>
              <p className="text-xs text-muted-foreground">
                Escolha a apresentação visual do atendente no cenário digital e nos cartões de atendimento.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div
                onClick={() => setGender("female")}
                className={cn(
                  "p-3.5 rounded-xl border cursor-pointer transition-all flex items-center gap-3 select-none",
                  gender === "female"
                    ? "bg-card border-emerald-500/60 ring-1 ring-emerald-500/30 shadow-sm"
                    : "bg-background/40 border-border/60 hover:bg-card"
                )}
              >
                <img
                  src="/assets/avatar_factory/catalog/sprite_r2_c1_clean.png"
                  alt="Feminino"
                  className="h-12 w-12 rounded-xl object-contain border border-emerald-500/30 bg-background/80"
                />
                <div>
                  <p className="text-xs font-bold text-foreground">Atendente Feminina</p>
                  <p className="text-[11px] text-muted-foreground">Modelo Camila (2.5D Chibi)</p>
                </div>
              </div>

              <div
                onClick={() => setGender("male")}
                className={cn(
                  "p-3.5 rounded-xl border cursor-pointer transition-all flex items-center gap-3 select-none",
                  gender === "male"
                    ? "bg-card border-emerald-500/60 ring-1 ring-emerald-500/30 shadow-sm"
                    : "bg-background/40 border-border/60 hover:bg-card"
                )}
              >
                <img
                  src="/assets/avatar_factory/catalog/sprite_r1_c1_clean.png"
                  alt="Masculino"
                  className="h-12 w-12 rounded-xl object-contain border border-emerald-500/30 bg-background/80"
                />
                <div>
                  <p className="text-xs font-bold text-foreground">Atendente Masculino</p>
                  <p className="text-[11px] text-muted-foreground">Modelo Rafael (2.5D Chibi)</p>
                </div>
              </div>
            </div>

            {/* Summary card */}
            <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-xs space-y-1.5">
              <p className="font-semibold text-emerald-400">Resumo da Configuração:</p>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
                <p>• Nome: <strong className="text-foreground">{name || "Atendente"}</strong></p>
                <p>• Loja: <strong className="text-foreground">{selectedStore?.name || "Padrão"}</strong></p>
                <p>• Especialidade: <strong className="text-foreground">{role}</strong></p>
                <p>• Número: <strong className="text-foreground">{selectedSession?.sessionName || "Em espera"}</strong></p>
                <p>• Padrão da Loja: <strong className="text-foreground">{useStoreProfile ? "Ativo" : "Manual"}</strong></p>
                <p>• Estilo: <strong className="text-foreground">{personality}</strong></p>
              </div>
            </div>
          </div>
        )}

        {/* Footer Navigation */}
        <div className="flex items-center justify-between pt-3 border-t border-border/40">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (step === 1) handleClose();
              else setStep((s) => s - 1);
            }}
            className="rounded-xl text-xs gap-1 border-border/60"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>{step === 1 ? "Cancelar" : "Voltar"}</span>
          </Button>

          {step < 5 ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setStep((s) => s + 1)}
              className="rounded-xl text-xs gap-1 bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <span>Avançar</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={isSubmitting || !name.trim()}
              onClick={handleSubmit}
              className="rounded-xl text-xs gap-1 bg-emerald-600 hover:bg-emerald-500 text-white shadow-glow"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{isSubmitting ? "Criando..." : "Ativar Atendente"}</span>
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
