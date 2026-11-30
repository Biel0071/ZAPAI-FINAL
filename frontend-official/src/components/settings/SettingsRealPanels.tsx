import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCircle, Database, Globe, Link as LinkIcon, Lock, Plus, ShieldCheck, Trash, ArrowClockwise } from "@phosphor-icons/react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { requestApiEndpoint } from "@/core/services/apiService";
import { notify } from "@/core/services/notifyService";
import type { AdminAuthSession } from "@/core/lib/adminAuthSession";

const NOTIF_STORAGE_KEY = "zai_notification_prefs_v1";

interface NotificationPrefs {
  desktopAlerts: boolean;
  soundAlerts: boolean;
  hotLeadAlerts: boolean;
  disconnectAlerts: boolean;
  dailyDigest: boolean;
}

const DEFAULT_NOTIF_PREFS: NotificationPrefs = {
  desktopAlerts: true,
  soundAlerts: true,
  hotLeadAlerts: true,
  disconnectAlerts: true,
  dailyDigest: false,
};

const WEBHOOK_EVENTS = [
  "message_received",
  "message_sent",
  "contact_created",
  "flow_triggered",
  "campaign_sent",
] as const;

interface WebhookItem {
  id: string;
  url: string;
  events: string[];
  secret?: string;
  active?: boolean;
  updatedAt?: string;
}

interface SystemResourcesPayload {
  ok?: boolean;
  data?: {
    cpu?: { percent?: number; cores?: number };
    memory?: { usedPercent?: number; usedMb?: number; totalMb?: number };
    disk?: { usedPercent?: number; free?: number; total?: number };
    process?: { heapUsedMb?: number; rssMb?: number };
  };
}

interface HealthPayload {
  database?: { status?: string };
  system?: { socket?: string; activeConversations?: number; uptime?: number };
}

export function NotificationsSettingsPanel() {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => {
    try {
      const raw = window.localStorage.getItem(NOTIF_STORAGE_KEY);
      return raw ? { ...DEFAULT_NOTIF_PREFS, ...JSON.parse(raw) } : DEFAULT_NOTIF_PREFS;
    } catch {
      return DEFAULT_NOTIF_PREFS;
    }
  });
  const [permission, setPermission] = useState<string>(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported",
  );

  const updatePref = (key: keyof NotificationPrefs, value: boolean) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    try {
      window.localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore unavailable storage */
    }
    notify.success("Preferência de notificação atualizada.");
  };

  const requestDesktopPermission = async () => {
    if (typeof Notification === "undefined") {
      notify.error("Notificações do navegador não são suportadas neste dispositivo.");
      return;
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") {
      notify.success("Permissão de notificações do navegador concedida.");
    } else {
      notify.error("Permissão de notificações não concedida.");
    }
  };

  const items: Array<{ key: keyof NotificationPrefs; label: string; desc: string }> = [
    { key: "desktopAlerts", label: "Alertas na área de trabalho", desc: "Notifica novas mensagens prioritárias no navegador." },
    { key: "soundAlerts", label: "Alertas sonoros no Inbox", desc: "Toca aviso discreto ao receber leads aguardando resposta." },
    { key: "hotLeadAlerts", label: "Detecção de Lead Quente pela IA", desc: "Destaca conversas com intenção imediata de compra." },
    { key: "disconnectAlerts", label: "Monitoramento de conexão WhatsApp", desc: "Avisa imediatamente caso uma instância Baileys fique offline." },
    { key: "dailyDigest", label: "Resumo operacional diário", desc: "Consolida atendimentos, taxa de IA e fila pendente." },
  ];

  return (
    <Card className="glass-card" data-testid="settings-notifications-panel">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display flex items-center gap-2">
          <Bell className="h-5 w-5 text-primary" weight="duotone" />
          Notificações & Alertas Operacionais
        </CardTitle>
        <Badge variant="outline" className="text-[10px]">
          Navegador: {permission === "granted" ? "Autorizado" : permission === "denied" ? "Bloqueado" : "Padrão"}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2.5">
          {items.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/40 p-3">
              <div>
                <p className="text-xs font-bold text-foreground">{item.label}</p>
                <p className="text-[11px] text-muted-foreground">{item.desc}</p>
              </div>
              <Switch checked={prefs[item.key]} onCheckedChange={(val) => updatePref(item.key, val)} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/40">
          {permission !== "granted" && permission !== "unsupported" && (
            <Button size="sm" variant="outline" onClick={() => void requestDesktopPermission()}>
              Autorizar alertas no navegador
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => notify.success("Teste de notificação ZAI funcionando.")}>
            Testar alerta agora
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function SecuritySettingsPanel({
  username,
  roleLabel,
  session,
  onLogout,
}: {
  username: string | null;
  roleLabel: string;
  session: AdminAuthSession | null;
  onLogout: () => void;
}) {
  const expiresLabel = session?.expiresAt
    ? new Date(session.expiresAt).toLocaleString("pt-BR")
    : "Sessão ativa";
  const isHttps = typeof window !== "undefined" && window.location.protocol === "https:";

  return (
    <Card className="glass-card" data-testid="settings-security-panel">
      <CardHeader>
        <CardTitle className="font-display flex items-center gap-2">
          <Lock className="h-5 w-5 text-emerald-400" weight="duotone" />
          Segurança & Sessão Autenticada
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Conta Ativa</span>
            <p className="text-sm font-bold text-foreground">{username || "—"}</p>
            <p className="text-xs text-muted-foreground">{roleLabel}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Isolamento Multi-Tenant</span>
            <p className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4" /> Empresa: {session?.tenantId || session?.companyId || "default"}
            </p>
            <p className="text-xs text-muted-foreground">JWT HS256 com validação por empresa</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Expiração do Token</span>
            <p className="text-xs font-mono font-semibold text-foreground">{expiresLabel}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Transporte TLS</span>
            <p className="text-xs font-semibold text-foreground">{isHttps ? "HTTPS Criptografado ativo" : "Rede local / HTTP"}</p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border/40">
          <Button size="sm" variant="destructive" onClick={onLogout}>
            Encerrar sessão atual
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function WebhooksSettingsPanel() {
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>(["message_received"]);

  const loadWebhooks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await requestApiEndpoint<{ webhooks?: WebhookItem[] }>("/api/integrations/webhooks", "GET");
      setWebhooks(Array.isArray(res?.webhooks) ? res.webhooks : []);
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Erro ao carregar webhooks.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWebhooks();
  }, [loadWebhooks]);

  const handleCreate = async () => {
    if (!url.trim()) {
      notify.error("Informe a URL do webhook.");
      return;
    }
    setSaving(true);
    try {
      await requestApiEndpoint("/api/integrations/webhooks", "POST", {
        url: url.trim(),
        events: selectedEvents,
        secret: secret.trim(),
      });
      setUrl("");
      setSecret("");
      notify.success("Webhook registrado com sucesso.");
      await loadWebhooks();
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Falha ao salvar webhook.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await requestApiEndpoint(`/api/integrations/webhooks/${encodeURIComponent(id)}`, "DELETE");
      notify.success("Webhook removido.");
      await loadWebhooks();
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Falha ao remover webhook.");
    }
  };

  const toggleEvent = (evt: string) => {
    setSelectedEvents((prev) => (prev.includes(evt) ? prev.filter((item) => item !== evt) : [...prev, evt]));
  };

  return (
    <Card className="glass-card" data-testid="settings-webhooks-panel">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display flex items-center gap-2">
          <LinkIcon className="h-5 w-5 text-primary" weight="duotone" />
          Webhooks de Integração
        </CardTitle>
        <Button size="sm" variant="ghost" onClick={() => void loadWebhooks()} disabled={loading}>
          <ArrowClockwise className="h-4 w-4" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-xl border border-border/60 bg-background/40 p-3.5 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="webhook-url" className="text-xs">URL de destino (HTTPS)</Label>
              <Input id="webhook-url" placeholder="https://seu-sistema.com/webhook" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="webhook-secret" className="text-xs">Segredo HMAC (opcional)</Label>
              <Input id="webhook-secret" placeholder="whsec_..." value={secret} onChange={(e) => setSecret(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {WEBHOOK_EVENTS.map((evt) => {
              const active = selectedEvents.includes(evt);
              return (
                <button
                  key={evt}
                  type="button"
                  onClick={() => toggleEvent(evt)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono transition-colors ${
                    active ? "border-primary bg-primary/15 text-primary font-bold" : "border-border/60 bg-card/60 text-muted-foreground"
                  }`}
                >
                  {evt}
                </button>
              );
            })}
          </div>
          <Button size="sm" onClick={() => void handleCreate()} disabled={saving || !url.trim()} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            {saving ? "Salvando..." : "Adicionar Webhook"}
          </Button>
        </div>

        <div className="space-y-2">
          {loading ? (
            <p className="text-xs text-muted-foreground">Carregando webhooks cadastrados...</p>
          ) : webhooks.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhum webhook ativo configurado para esta empresa.</p>
          ) : (
            webhooks.map((hook) => (
              <div key={hook.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/50 p-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-mono font-bold text-foreground truncate">{hook.url}</p>
                  <div className="flex flex-wrap gap-1">
                    {(hook.events || []).map((evt) => (
                      <Badge key={evt} variant="secondary" className="text-[10px] font-mono">
                        {evt}
                      </Badge>
                    ))}
                  </div>
                </div>
                <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive shrink-0" onClick={() => void handleDelete(hook.id)} aria-label="Remover webhook">
                  <Trash className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function DataStorageSettingsPanel({ onNavigateTab }: { onNavigateTab: (tabId: string) => void }) {
  const [resources, setResources] = useState<SystemResourcesPayload["data"] | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [syncedConversations, setSyncedConversations] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  const loadDataStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [resPayload, healthPayload, metricsPayload] = await Promise.all([
        requestApiEndpoint<SystemResourcesPayload | SystemResourcesPayload["data"]>("/api/system/resources", "GET").catch(() => null),
        requestApiEndpoint<HealthPayload & { system?: { database?: { status?: string }; sessions?: { connected?: number }; metrics?: { activeConversations?: number } } }>("/api/health", "GET").catch(() => null),
        requestApiEndpoint<{ totalConversations?: number; openConversations?: number }>("/api/metrics", "GET").catch(() => null),
      ]);
      const normalizedResources =
        resPayload && typeof resPayload === "object" && "data" in resPayload && resPayload.data
          ? resPayload.data
          : (resPayload as SystemResourcesPayload["data"] | null);
      const normalizedHealth: HealthPayload | null =
        healthPayload && typeof healthPayload === "object"
          ? {
              database:
                healthPayload.database ||
                healthPayload.system?.database ||
                (healthPayload.system?.sessions ? { status: "online" } : undefined),
              system: healthPayload.system,
            }
          : null;
      const count =
        Number(metricsPayload?.totalConversations ?? metricsPayload?.openConversations ?? healthPayload?.system?.metrics?.activeConversations ?? healthPayload?.system?.activeConversations ?? 0) || 0;
      setSyncedConversations(count);
      setResources(normalizedResources || null);
      setHealth(normalizedHealth);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDataStatus();
  }, [loadDataStatus]);

  const diskTotalGb = resources?.disk?.total ? (resources.disk.total / 1024 / 1024 / 1024).toFixed(1) : "—";
  const diskFreeGb = resources?.disk?.free ? (resources.disk.free / 1024 / 1024 / 1024).toFixed(1) : "—";

  return (
    <Card className="glass-card" data-testid="settings-data-panel">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display flex items-center gap-2">
          <Database className="h-5 w-5 text-emerald-400" weight="duotone" />
          Banco de Dados & Infraestrutura
        </CardTitle>
        <Button size="sm" variant="ghost" onClick={() => void loadDataStatus()} disabled={loading}>
          <ArrowClockwise className="h-4 w-4" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">PostgreSQL</span>
            <p className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4" weight="fill" />
              {health?.database?.status === "online" ? "Online" : loading ? "Verificando..." : "Monitorado"}
            </p>
            <p className="text-[11px] text-muted-foreground">{syncedConversations.toLocaleString("pt-BR")} conversas sincronizadas</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Memória RAM / Node</span>
            <p className="text-sm font-bold text-foreground">
              {resources?.memory?.usedPercent ?? 0}% usado
            </p>
            <p className="text-[11px] text-muted-foreground">
              Heap {resources?.process?.heapUsedMb ?? 0} MB • RSS {resources?.process?.rssMb ?? 0} MB
            </p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Armazenamento (VPS)</span>
            <p className="text-sm font-bold text-foreground">
              {resources?.disk?.usedPercent ?? 0}% usado
            </p>
            <p className="text-[11px] text-muted-foreground">Livre: {diskFreeGb} GB / Total: {diskTotalGb} GB</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-2 border-t border-border/40">
          <Button size="sm" variant="outline" onClick={() => onNavigateTab("diagnostics")} className="gap-1.5">
            <Globe className="h-3.5 w-3.5" /> Abrir Diagnóstico Completo
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigateTab("logs")}>
            Consultar Logs do Sistema
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
