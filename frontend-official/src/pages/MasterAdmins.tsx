import { useEffect, useState, type FormEvent } from "react";
import { Header } from "@/components/layout/Header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createMasterManagedUser, issueUserInvite, loadAdminAIUsage, loadMasterAdmins, saveAIModelPricing, type AdminAIUsageRow, type MasterAdminRow } from "@/core/services/adminMasterService";

function fallback(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "—" : String(value);
}

export default function MasterAdmins() {
  const [rows, setRows] = useState<MasterAdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<AdminAIUsageRow[]>([]);
  const [notice, setNotice] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [userForm, setUserForm] = useState({ username: "", email: "", password: "", tenantId: "", role: "user", permissions: { restricted: true, ai: false, campaigns: false, inbox: false, contacts: false, memory: false, reports: false } });
  const [priceForm, setPriceForm] = useState({ provider: "", model: "", inputUsdPerMillion: "", outputUsdPerMillion: "" });

  useEffect(() => {
    let mounted = true;

    const run = async () => {
      try {
        const next = await loadMasterAdmins();
        if (!mounted) return;
        setRows(Array.isArray(next) ? next : []);
        setError(null);
      } catch {
        if (!mounted) return;
        setRows([]);
        setError("Não foi possível carregar os usuários administrativos agora.");
      } finally {
        if (mounted) setLoading(false);
      }
      try {
        const usageRows = await loadAdminAIUsage(30);
        if (mounted) setUsage(usageRows);
      } catch {
        if (mounted) setUsage([]);
      }
    };

    void run();
    return () => {
      mounted = false;
    };
  }, []);

  const handleCreateUser = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const result = await createMasterManagedUser(userForm);
      if ((result as any)?.ok === false) throw new Error((result as any)?.error?.message || "Não foi possível criar o usuário.");
      setUserForm({ username: "", email: "", password: "", tenantId: "", role: "user", permissions: { restricted: true, ai: false, campaigns: false, inbox: false, contacts: false, memory: false, reports: false } });
      setError(null);
      setNotice("Usuário criado. Gere um convite para ativar ou definir a senha.");
      setRows(await loadMasterAdmins());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível criar o usuário.");
    } finally { setBusy(false); }
  };

  const handleInvite = async (userId: string) => {
    setBusy(true);
    setNotice("");
    setInviteToken("");
    try {
      const result = await issueUserInvite(userId) as any;
      if (result?.ok === false || !result?.data?.token) throw new Error(result?.error?.message || "Não foi possível gerar o convite.");
      setInviteToken(result.data.token);
      setError(null);
      setNotice(`Convite de uso único válido até ${new Date(result.data.expiresAt).toLocaleString()}. Copie-o agora; ele não será exibido novamente.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar o convite.");
    } finally { setBusy(false); }
  };

  const handleSavePricing = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const result = await saveAIModelPricing({
        provider: priceForm.provider,
        model: priceForm.model,
        inputUsdPerMillion: Number(priceForm.inputUsdPerMillion),
        outputUsdPerMillion: Number(priceForm.outputUsdPerMillion),
      }) as any;
      if (result?.ok === false) throw new Error(result?.error?.message || "Preço não foi salvo.");
      setError(null);
      setNotice("Preço do modelo atualizado; novos relatórios passam a calcular custos para esse modelo.");
      setUsage(await loadAdminAIUsage(30));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar o preço.");
    } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <Header title="Admins" subtitle="Acessos administrativos do SaaS" runtimeState="running" />
      <div className="page-container section-stack">
        <Card className="glass-card">
          <CardHeader><CardTitle className="font-display">Admins</CardTitle></CardHeader>
          <CardContent className="space-y-5 px-4 pb-4">
            {error ? <p className="px-4 pb-3 text-sm text-destructive">{error}</p> : null}
            <form onSubmit={handleCreateUser} className="grid gap-2 rounded-lg border border-border/60 p-3 sm:grid-cols-2 lg:grid-cols-6" aria-label="Criar usuário">
              <Input aria-label="Nome de usuário" placeholder="Usuário" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} required />
              <Input aria-label="E-mail" placeholder="E-mail" type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} />
              <Input aria-label="Senha temporária" placeholder="Senha temporária (12+ caracteres)" type="password" minLength={12} value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} required />
              <Input aria-label="Empresa" placeholder="ID da empresa" value={userForm.tenantId} onChange={(e) => setUserForm({ ...userForm, tenantId: e.target.value })} required />
              <select aria-label="Perfil do usuário" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>
                <option value="user">Usuário</option><option value="operator">Operador</option><option value="admin">Administrador da empresa</option>
              </select>
              <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-xs sm:col-span-2 lg:col-span-5">
                <legend className="mb-1 text-muted-foreground">Módulos permitidos para este usuário</legend>
                {[["ai", "Atendentes IA"], ["campaigns", "Campanhas"], ["inbox", "Inbox"], ["contacts", "Contatos"], ["memory", "Memória"], ["reports", "Relatórios"]].map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={Boolean(userForm.permissions[key as keyof typeof userForm.permissions])} onChange={(event) => setUserForm({ ...userForm, permissions: { ...userForm.permissions, [key]: event.target.checked } })} />
                    {label}
                  </label>
                ))}
              </fieldset>
              <Button type="submit" disabled={busy}>Criar usuário</Button>
            </form>
            {notice ? <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-300">{notice}{inviteToken ? <div className="mt-2 flex flex-wrap gap-2"><code className="break-all rounded bg-background p-2 text-xs">{`${window.location.origin}/login?invite=${encodeURIComponent(inviteToken)}`}</code><Button type="button" size="sm" variant="outline" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/login?invite=${encodeURIComponent(inviteToken)}`)}>Copiar link de ativação</Button></div> : null}</div> : null}
            <Table>
              <TableHeader><TableRow><TableHead>Nome</TableHead><TableHead>Empresa</TableHead><TableHead>Email</TableHead><TableHead>Perfil</TableHead><TableHead>Status</TableHead><TableHead>Último acesso</TableHead><TableHead>Acesso</TableHead></TableRow></TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 5 }).map((_, index) => (
                    <TableRow key={`admin-skeleton-${index}`}>
                      <TableCell colSpan={7}><Skeleton className="h-8 w-full" /></TableCell>
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Sem usuários disponíveis.</TableCell></TableRow>
                ) : (
                  rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{row.name}</TableCell>
                      <TableCell>{row.tenantId}</TableCell>
                      <TableCell>{fallback(row.email)}</TableCell>
                      <TableCell>{fallback(row.role)}</TableCell>
                      <TableCell>{fallback(row.status)}</TableCell>
                      <TableCell>{fallback(row.lastAccess)}</TableCell>
                      <TableCell><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void handleInvite(row.id)}>Gerar convite</Button></TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="glass-card">
          <CardHeader><CardTitle className="font-display">Uso e custo de IA</CardTitle><CardDescription>Últimos 30 dias, agrupados por empresa, usuário, modelo, função e algoritmo. Custos só aparecem para modelos com preço cadastrado.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSavePricing} className="grid gap-2 rounded-lg border border-border/60 p-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Cadastrar preço de modelo">
              <Input aria-label="Provedor" placeholder="Provedor" value={priceForm.provider} onChange={(e) => setPriceForm({ ...priceForm, provider: e.target.value })} required />
              <Input aria-label="Modelo" placeholder="Modelo" value={priceForm.model} onChange={(e) => setPriceForm({ ...priceForm, model: e.target.value })} required />
              <Input aria-label="Preço de entrada" placeholder="Entrada USD / 1M tokens" type="number" min="0" step="0.000001" value={priceForm.inputUsdPerMillion} onChange={(e) => setPriceForm({ ...priceForm, inputUsdPerMillion: e.target.value })} required />
              <Input aria-label="Preço de saída" placeholder="Saída USD / 1M tokens" type="number" min="0" step="0.000001" value={priceForm.outputUsdPerMillion} onChange={(e) => setPriceForm({ ...priceForm, outputUsdPerMillion: e.target.value })} required />
              <Button type="submit" disabled={busy}>Salvar preço</Button>
            </form>
            <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead>Empresa</TableHead><TableHead>Usuário</TableHead><TableHead>Modelo</TableHead><TableHead>Função / Algoritmo</TableHead><TableHead>Tokens</TableHead><TableHead>Chamadas</TableHead><TableHead>Custo USD</TableHead></TableRow></TableHeader>
              <TableBody>{usage.length ? usage.map((row, index) => <TableRow key={`${row.tenantId}-${row.userId}-${row.model}-${row.functionName}-${index}`}>
                <TableCell>{row.tenantId}</TableCell><TableCell>{row.userId}</TableCell><TableCell>{row.provider} / {row.model}</TableCell><TableCell>{row.functionName} / {row.algorithmName || "—"}</TableCell><TableCell>{Number(row.totalTokens || 0).toLocaleString()}</TableCell><TableCell>{row.requestCount}</TableCell><TableCell>{row.costUsd == null ? "Preço não cadastrado" : `$${Number(row.costUsd).toFixed(6)}`}</TableCell>
              </TableRow>) : <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Sem uso registrado no período.</TableCell></TableRow>}</TableBody>
            </Table></div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
