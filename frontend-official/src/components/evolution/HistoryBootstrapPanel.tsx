import { useCallback, useEffect, useRef, useState } from 'react';
import { requestApiEndpoint } from '@/core/services/apiService';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Chats, PencilSimple, Sparkle, Storefront, X, FileText, Headphones, Image as ImageIcon, ListNumbers, CheckCircle, Lightning, Robot, UserCircle } from '@phosphor-icons/react';
import { Timer, AlertTriangle, Phone } from 'lucide-react';
import { useProtectedMedia } from '@/core/runtime/hooks/useProtectedMediaUrl';
type Agent = { key: string; name: string; personality: string; active: boolean; sessionIds?: string[] };
type Candidate = { name: string; personality: string; partial?: boolean; summaryNote?: string; observedStyle?: string[]; patterns?: string[]; products?: string[]; pendingCommercial?: string[]; conflicts?: string[]; gaps?: string[]; examples?: string[]; evidenceIds?: (string | number)[] };
type Draft = { id: string; revision: string; status: string; candidate: Candidate; cursor_id: string; watermark: string; target_agent_key?: string; last_error?: string };
type Status = { total: number; imported: number; pending: number; failed: number; conversations: number; media_identified: number; media_pending: number; media_failed: number; media_done: number; media_downloaded: number; media_unsupported: number; first_message_at?: string; last_message_at?: string; last_error?: string; coverage: string; learning_enabled: boolean; target_agent_key?: string; history_requests_without_response: number; drafts: Draft[] };
type Evidence = { id: string; text: string; media_text: string; media_state: string; media_type?: string; media_path?: string; from_me: boolean; origin: string; occurred_at: string };
type Simulation = { question: string; before: string; after: string; note: string; evidenceId: string };
const labels: Record<string, string> = { analyzing: 'Analisando', draft: 'Aguardando revisão', published: 'Publicado', discarded: 'Descartado' };
const date = (value?: string) => value ? new Date(value).toLocaleDateString('pt-BR') : '—';

function HistoryMediaEvidence({ item }: { item: Evidence }) {
  const { url, loading } = useProtectedMedia(item.media_path);
  return <div className="rounded-xl border border-border/60 bg-muted/10 p-3 text-xs space-y-2">
    <div className="flex items-center justify-between">
      <span className="font-semibold text-foreground flex items-center gap-1.5">
        {item.media_type === 'audio' ? <Headphones className="h-4 w-4 text-emerald-500" /> : item.media_type === 'image' ? <ImageIcon className="h-4 w-4 text-blue-500" /> : <FileText className="h-4 w-4 text-purple-500" />}
        {item.media_type === 'audio' ? 'Áudio' : item.media_type === 'image' ? 'Imagem' : 'Documento / Catálogo'}
      </span>
      <span className="text-[10px] text-muted-foreground">{date(item.occurred_at)}</span>
    </div>
    {url && item.media_type === 'image' && <img src={url} alt={`Imagem da mensagem ${item.id}`} className="max-h-40 w-full rounded-lg object-contain bg-background/50 border border-border/40" />}
    {url && item.media_type === 'audio' && <audio controls preload="none" src={url} className="w-full h-8" />}
    {url && !['image', 'audio'].includes(item.media_type || '') && <a href={url} target="_blank" rel="noreferrer" className="text-primary underline flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> Abrir anexo / catálogo</a>}
    {!url && <p className="text-muted-foreground text-[11px] flex items-center gap-1.5">{loading ? 'Carregando arquivo...' : item.media_state === 'pending' ? <><Timer className="h-3 w-3" /> Aguardando download</> : <><AlertTriangle className="h-3 w-3 text-amber-500" /> Arquivo indisponível no WhatsApp</>}</p>}
    {item.media_text && <div className="rounded-lg bg-background/60 p-2 border border-border/30 mt-1">
      <p className="text-[10px] font-semibold text-emerald-500 mb-0.5">Transcrição / Conteúdo acoplado ao Agente:</p>
      <p className="whitespace-pre-wrap text-[11px] text-muted-foreground">{item.media_text}</p>
    </div>}
  </div>;
}

type CommercialStore = {
  id: string; name: string; segment?: string; address?: string; phone?: string; website?: string;
  business_hours?: string; catalog_summary?: string; policies?: string; knowledge?: string;
  settings?: Record<string, unknown>; attendant_config?: Record<string, unknown>;
  numbers?: { sessionId: string; sessionName?: string; phone?: string }[];
  [key: string]: unknown;
};
type DeliveryPricing = {
  mode: 'fixed' | 'percentage' | 'hybrid';
  fixedFee?: number;
  baseFee?: number;
  basePercent?: number;
  regionalAddOns?: Partial<Record<'north' | 'northeast' | 'centerWest' | 'southeast' | 'south', number>>;
};
const freightRegions = [
  ['north', 'Norte'], ['northeast', 'Nordeste'], ['centerWest', 'Centro-Oeste'],
  ['southeast', 'Sudeste'], ['south', 'Sul'],
] as const;
type BootstrapProps = {
  compact?: boolean; guided?: boolean; onAgentCreated?: () => void;
  requestedMode?: 'manual' | 'prompt' | 'history' | 'store' | 'steps' | null;
  initialSessionId?: string; onClose?: () => void; isModal?: boolean;
  lockSession?: boolean; onCommercialSaved?: () => void;
};
const commercialFields = [
  ['name', 'Nome da loja', 200], ['segment', 'Segmento', 200], ['address', 'Endereço', 300],
  ['phone', 'Contato comercial', 50], ['website', 'Site', 200], ['business_hours', 'Horários', 200],
  ['catalog_summary', 'Catálogo', 10000], ['policies', 'Políticas', 5000], ['knowledge', 'Conhecimento oficial', 30000],
] as const;
const emptyCommercial = (): CommercialStore => ({ id: '', name: '', segment: '', address: '', phone: '', website: '', business_hours: '', catalog_summary: '', policies: '', knowledge: '' });

function CommercialSessionEditor({ initialSessionId, lockSession, onCommercialSaved, onClose }: BootstrapProps) {
  const [sessionId, setSessionId] = useState(initialSessionId || '');
  const [sessions, setSessions] = useState<{ session_id: string; session_name: string }[]>([]);
  const [stores, setStores] = useState<CommercialStore[]>([]);
  const [storeId, setStoreId] = useState('');
  const [form, setForm] = useState<CommercialStore>(emptyCommercial);
  const [profile, setProfile] = useState({ segment: '', serviceType: '', evolutionMode: 'limited' });
  const [own, setOwn] = useState(false);
  const [pendingId, setPendingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const operation = useRef(false);
  const currentSession = useRef(sessionId); currentSession.current = sessionId;
  const deliveryPricing = form.settings?.deliveryPricing as DeliveryPricing | undefined;
  const updateDeliveryPricing = (next: DeliveryPricing | undefined) => setForm(previous => {
    const settings = { ...(previous.settings || {}) };
    if (next) settings.deliveryPricing = next;
    else delete settings.deliveryPricing;
    return { ...previous, settings };
  });
  const changeFreightMode = (mode: string) => {
    if (mode === 'unconfigured') return updateDeliveryPricing(undefined);
    if (!['fixed', 'percentage', 'hybrid'].includes(mode)) return;
    updateDeliveryPricing({
      ...(deliveryPricing || {}),
      mode: mode as DeliveryPricing['mode'],
      regionalAddOns: { southeast: 0, ...(deliveryPricing?.regionalAddOns || {}) },
    });
  };
  const updateFreightValue = (field: 'fixedFee' | 'baseFee' | 'basePercent', rawValue: string) => {
    if (!deliveryPricing) return;
    updateDeliveryPricing({
      ...deliveryPricing,
      [field]: rawValue === '' ? undefined : Number(rawValue),
    });
  };
  const updateRegionalAddOn = (region: keyof NonNullable<DeliveryPricing['regionalAddOns']>, rawValue: string) => {
    if (!deliveryPricing || region === 'southeast') return;
    updateDeliveryPricing({
      ...deliveryPricing,
      regionalAddOns: {
        southeast: 0,
        ...(deliveryPricing.regionalAddOns || {}),
        [region]: rawValue === '' ? undefined : Number(rawValue),
      },
    });
  };
  useEffect(() => { if (initialSessionId) setSessionId(initialSessionId); }, [initialSessionId]);
  useEffect(() => {
    let alive = true; setLoading(true); setReady(false); setError(''); setNotice(''); setOwn(false); setPendingId('');
    void (async () => {
      try {
        const [list, history] = await Promise.all([
          requestApiEndpoint<{ success: boolean; stores: CommercialStore[] }>('/api/stores'),
          requestApiEndpoint<{ sessions: typeof sessions }>('/api/ai/history'),
        ]);
        if (!alive) return;
        if (list.success === false || !Array.isArray(list.stores)) throw new Error('Não foi possível carregar os dados comerciais.');
        setStores(list.stores); setSessions(history.sessions || []);
        if (!sessionId) { setSessionId(history.sessions?.[0]?.session_id || ''); return; }
        const data = await requestApiEndpoint<{ profile: { store_id: string | null; segment: string; service_type: string; evolution_mode: string } }>(`/api/ai/history/${encodeURIComponent(sessionId)}/profile`);
        if (!alive) return;
        setStoreId(data.profile.store_id || '');
        setForm(list.stores.find(store => store.id === data.profile.store_id) || emptyCommercial());
        setProfile({ segment: data.profile.segment || '', serviceType: data.profile.service_type || '', evolutionMode: data.profile.evolution_mode || 'limited' });
        setReady(true);
      } catch (failure) { if (alive) setError(failure instanceof Error ? failure.message : 'Não foi possível carregar os dados comerciais.'); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [sessionId, reload]);
  const save = async (kind: 'link' | 'commercial' | 'own') => {
    if (operation.current || !sessionId || !ready) return;
    operation.current = true; setBusy(true); setError(''); setNotice('');
    const selectedSession = sessionId;
    try {
      let id = storeId;
      if (kind === 'commercial') {
        const result = await requestApiEndpoint<{ success?: boolean }>(`/api/ai/history/stores/${encodeURIComponent(storeId)}`, 'PUT', form);
        if (result.success === false) throw new Error('Não foi possível salvar os dados comerciais.');
        setStores(previous => previous.map(store => store.id === id ? { ...form, id, numbers: store.numbers } : store));
      }
      if (kind === 'own') {
        id = pendingId;
        if (!id) {
          const { id: ignoredId, numbers: ignoredNumbers, created_at: ignoredDate, company_id: ignoredTenant, ...payload } = form;
          void ignoredId; void ignoredNumbers; void ignoredDate; void ignoredTenant;
          const result = await requestApiEndpoint<{ id: string; success?: boolean }>('/api/ai/history/stores', 'POST', { ...payload, attendant_name: '' });
          if (!result.id || result.success === false) throw new Error('Não foi possível criar os dados próprios.');
          id = result.id; setPendingId(id);
          setStores(previous => [...previous, { ...form, id, numbers: [] }]);
        }
      }
      if (kind !== 'commercial') {
        const result = await requestApiEndpoint<{ success?: boolean }>(`/api/ai/history/${encodeURIComponent(selectedSession)}/profile`, 'PUT', { ...profile, storeId: id || null });
        if (result.success === false) throw new Error('Não foi possível vincular os dados ao WhatsApp.');
        setStores(previous => previous.map(store => {
          const numbers = (store.numbers || []).filter(number => number.sessionId !== selectedSession);
          if (store.id === id) numbers.push({ sessionId: selectedSession, sessionName: sessions.find(session => session.session_id === selectedSession)?.session_name || selectedSession });
          return { ...store, numbers };
        }));
        setStoreId(id); setOwn(false); setPendingId(''); setForm(previous => ({ ...previous, id }));
      }
      if (currentSession.current !== selectedSession) return;
      setNotice(kind === 'commercial' ? 'Dados comerciais salvos.' : 'Dados vinculados ao WhatsApp.');
      onCommercialSaved?.();
    } catch (failure) { if (currentSession.current === selectedSession) setError(failure instanceof Error ? failure.message : 'Não foi possível salvar.'); }
    finally { operation.current = false; setBusy(false); }
  };
  const selected = stores.find(store => store.id === storeId);
  return <section data-testid="history-bootstrap-panel" className="space-y-4 rounded-2xl border border-border/60 bg-card p-4 sm:p-6">
    <div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold">Dados comerciais deste WhatsApp</h3><p className="text-sm text-muted-foreground">Produtos, horários e políticas oficiais ficam separados das instruções do atendente.</p></div>{onClose && <Button aria-label="Fechar" size="icon" variant="outline" className="shrink-0 rounded-full border-emerald-500 text-emerald-500" onClick={onClose}><X /></Button>}</div>
    {!lockSession && <label className="block text-sm">WhatsApp<select aria-label="WhatsApp dos dados comerciais" className="mt-1 w-full rounded-lg border bg-background p-2" value={sessionId} disabled={busy} onChange={event => setSessionId(event.target.value)}><option value="">Selecione um WhatsApp</option>{sessions.map(session => <option key={session.session_id} value={session.session_id}>{session.session_name || session.session_id}</option>)}</select></label>}
    {error && <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}{loading ? null : <Button variant="ghost" disabled={busy || !!pendingId} onClick={() => setReload(value => value + 1)}>Recarregar dados</Button>}</div>}
    {notice && <p role="status" className="text-sm text-emerald-500">{notice}</p>}
    {loading ? <p role="status">Carregando dados comerciais…</p> : <fieldset disabled={busy || !sessionId || !ready} className="space-y-4 min-w-0">
      <div className="flex flex-wrap gap-2"><Button variant={!own ? 'default' : 'outline'} onClick={() => { setOwn(false); setForm(selected || emptyCommercial()); }} disabled={!!pendingId}>Usar loja compartilhada</Button><Button variant={own ? 'default' : 'outline'} disabled={!!pendingId} onClick={() => { setOwn(true); setForm(emptyCommercial()); }}>Dados próprios deste WhatsApp</Button></div>
      {!own ? <><label className="block text-sm">Loja vinculada<select aria-label="Loja vinculada" className="mt-1 w-full rounded-lg border bg-background p-2" value={storeId} onChange={event => { setStoreId(event.target.value); setForm(stores.find(store => store.id === event.target.value) || emptyCommercial()); }}><option value="">Sem loja vinculada</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label><p className="text-sm text-muted-foreground">{selected?.numbers?.length ? `Este cadastro é usado por: ${selected.numbers.map(number => `${number.sessionName || number.sessionId}${number.phone ? ` (${number.phone})` : ''}`).join(', ')}. Alterações comerciais afetam esses números.` : 'Este cadastro ainda não possui outros números vinculados.'}</p></> : <div className="space-y-2"><p className="text-sm text-muted-foreground">Cadastro exclusivo, com memória e conversas deste WhatsApp preservadas.</p><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!!pendingId} onClick={() => setForm(emptyCommercial())}>Começar vazio</Button><Button variant="outline" disabled={!selected || !!pendingId} onClick={() => setForm({ ...selected!, id: '', name: `${selected!.name} — ${sessions.find(session => session.session_id === sessionId)?.session_name || sessionId}`, numbers: [] })}>Copiar loja atual</Button></div></div>}
       <div className="grid gap-3 sm:grid-cols-2">{commercialFields.map(([field, label, maxLength]) => <label key={field} className={`block text-sm ${['catalog_summary','policies','knowledge'].includes(field) ? 'sm:col-span-2' : ''}`}>{label}{['catalog_summary','policies','knowledge'].includes(field) ? <Textarea aria-label={label} maxLength={maxLength} disabled={!!pendingId || (!own && !storeId)} value={String(form[field] || '')} onChange={event => setForm(previous => ({ ...previous, [field]: event.target.value }))} className="mt-1 min-h-24" /> : <Input aria-label={label} maxLength={maxLength} disabled={!!pendingId || (!own && !storeId)} value={String(form[field] || '')} onChange={event => setForm(previous => ({ ...previous, [field]: event.target.value }))} className="mt-1" />}</label>)}</div>
       <section aria-label="Configuração do frete" className="space-y-3 rounded-xl border border-border/50 bg-background/40 p-3 sm:col-span-2">
         <div><h4 className="text-sm font-semibold">Cálculo do frete</h4><p className="text-xs text-muted-foreground">O frete só é cotado depois de confirmar entrega e CEP. Valores fixos e adicionais percentuais ficam separados por loja.</p></div>
         <label className="block text-sm">Modelo de cálculo<select aria-label="Modelo de cálculo do frete" value={deliveryPricing?.mode || 'unconfigured'} onChange={event => changeFreightMode(event.target.value)} className="mt-1 w-full rounded-lg border bg-background p-2">
           <option value="unconfigured">Sem cálculo automático</option><option value="fixed">Valor fixo</option><option value="percentage">Percentual sobre os itens</option><option value="hybrid">Híbrido: valor fixo + percentual</option>
         </select></label>
         {deliveryPricing?.mode === 'fixed' && <label className="block text-sm">Frete fixo (R$)<Input aria-label="Frete fixo em reais" type="number" min="0" step="1" value={deliveryPricing.fixedFee ?? ''} onChange={event => updateFreightValue('fixedFee', event.target.value)} className="mt-1" /></label>}
         {(deliveryPricing?.mode === 'percentage' || deliveryPricing?.mode === 'hybrid') && <div className="space-y-3">
           {deliveryPricing.mode === 'hybrid' && <label className="block text-sm">Parcela fixa do frete (R$)<Input aria-label="Parcela fixa do frete" type="number" min="0" step="1" value={deliveryPricing.baseFee ?? ''} onChange={event => updateFreightValue('baseFee', event.target.value)} className="mt-1" /></label>}
           <label className="block text-sm">Percentual-base sobre o subtotal dos itens<Input aria-label="Percentual-base do frete" type="number" min="0" max="100" step="0.1" value={deliveryPricing.basePercent ?? ''} onChange={event => updateFreightValue('basePercent', event.target.value)} className="mt-1" /></label>
           <fieldset className="space-y-2"><legend className="text-sm font-medium">Adicional por região (pontos percentuais)</legend><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{freightRegions.map(([region, label]) => <label key={region} className="block text-sm">{label}<Input aria-label={`Adicional regional ${label}`} type="number" min="0" max="3" step="0.1" disabled={region === 'southeast'} value={region === 'southeast' ? 0 : deliveryPricing.regionalAddOns?.[region] ?? ''} onChange={event => updateRegionalAddOn(region, event.target.value)} className="mt-1" /></label>)}</div><p className="text-xs text-muted-foreground">No Sudeste o adicional é zero. Nas demais regiões, informe de 0 a 3 pontos percentuais. Campo vazio impede cotação para aquela região.</p></fieldset>
         </div>}
         {deliveryPricing?.mode === 'fixed' && <p className="text-xs text-muted-foreground">Este valor fixo vale para todas as regiões. Para variar por CEP, escolha percentual ou híbrido e configure os adicionais regionais.</p>}
       </section>
      <label className="block text-sm">Tipo de atendimento<Input aria-label="Tipo de atendimento" value={profile.serviceType} onChange={event => setProfile(previous => ({ ...previous, serviceType: event.target.value }))} maxLength={200} className="mt-1" /></label>
      <div className="flex flex-wrap gap-2">{own ? <Button disabled={!form.name.trim()} onClick={() => void save('own')}>{pendingId ? 'Tentar vínculo novamente' : 'Criar e vincular dados próprios'}</Button> : <><Button disabled={!storeId || !form.name.trim()} onClick={() => void save('commercial')}>Salvar dados comerciais</Button><Button variant="outline" onClick={() => void save('link')}>Salvar vínculo e atendimento</Button></>}</div>
      {pendingId && <p className="text-sm text-amber-500">O cadastro foi criado. Tente vincular novamente; nenhum cadastro adicional será criado.</p>}
    </fieldset>}
  </section>;
}

export function HistoryBootstrapPanel(props: BootstrapProps) {
  return props.requestedMode === 'store' ? <CommercialSessionEditor {...props} /> : <HistoryBootstrapLegacy {...props} />;
}

function HistoryBootstrapLegacy({
  compact = false,
  guided = false,
  onAgentCreated,
  requestedMode,
  initialSessionId,
  onClose,
  isModal = false,
}: { 
  compact?: boolean;
  guided?: boolean;
  onAgentCreated?: () => void;
  requestedMode?: 'manual' | 'prompt' | 'history' | 'store' | 'steps' | null;
  initialSessionId?: string;
  onClose?: () => void;
  isModal?: boolean;
}) {
  const [mode, setMode] = useState<'history' | 'manual' | 'prompt' | 'store' | 'steps'>(requestedMode || 'history');
  useEffect(() => { if (requestedMode) setMode(requestedMode); }, [requestedMode]);
  useEffect(() => { if (initialSessionId) setSessionId(initialSessionId); }, [initialSessionId]);
  const [stores,setStores] = useState<{id:string;name:string;segment:string;knowledge:string}[]>([]);
  const [storeId,setStoreId] = useState('');
  const [storeName,setStoreName] = useState('');
  const [knowledge,setKnowledge] = useState('');
  const [segment,setSegment] = useState('');
  const [serviceType,setServiceType] = useState('');
  const [wizardStep, setWizardStep] = useState(1);
  const [storeInfo, setStoreInfo] = useState({
    businessName: '',
    attendantName: 'Camila',
    tone: 'prestativo, rápido e amigável',
    hours: 'Seg a Sex: 08h às 18h | Sáb: 08h às 12h',
    catalog: '',
    pixKey: '',
    deliveryPolicy: 'Entregamos em até 3 a 5 dias úteis. Frete calculado conforme o CEP.',
    humanHandoff: 'Quando faltar informação sobre estoque ou preço, acionar atendente humano.',
  });
  const [detectedFacts, setDetectedFacts] = useState<{ label: string; value: string; field: keyof typeof storeInfo }[]>([]);
  const [syncingFacts, setSyncingFacts] = useState(false);
  const [evolutionMode,setEvolutionMode] = useState('limited');
  const [memoryStatus,setMemoryStatus] = useState<{pending:number;total:number;last_error?:string}|null>(null);
  const [prompt,setPrompt] = useState('');
  const [editPrompt,setEditPrompt] = useState('');
  const [editCandidate,setEditCandidate] = useState<{name:string;personality:string}|null>(null);
  const [preview,setPreview] = useState<{name:string;personality:string}|null>(null);
  const [extraSessions,setExtraSessions] = useState<string[]>([]);
  const [versions,setVersions] = useState<{id:string;snapshot:Record<string,string>;reason:string;created_at:string}[]>([]);
  const [sessions, setSessions] = useState<{ session_id: string; session_name: string }[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [personality, setPersonality] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [mediaEvidence, setMediaEvidence] = useState<Evidence[]>([]);
  const [mediaCursor, setMediaCursor] = useState<string | null>(null);
  const [showMedia, setShowMedia] = useState(false);
  const [nextEvidence, setNextEvidence] = useState<string | null>(null);
  const [showEvidence, setShowEvidence] = useState(false);
  const initialized = useRef('');
  const chosenVersion = useRef('');
  const currentSession = useRef(sessionId);
  currentSession.current = sessionId;
  const defaultAgentKey = agents.find(a => a.sessionIds?.includes(sessionId))?.key || '';
  useEffect(() => { const agent = agents.find(a => a.key === target); setEditCandidate(agent ? { name: agent.name, personality: agent.personality } : null); }, [target, agents]);
  const base = `/api/ai/history/${encodeURIComponent(sessionId)}`;
  const draft = status?.drafts.find(d => d.id === chosenVersion.current) || status?.drafts.find(d => d.status === 'draft' || d.status === 'analyzing') || status?.drafts[0];
  const dirty = Boolean(draft && (name !== draft.candidate.name || personality !== draft.candidate.personality));
  const syncReady = Boolean(sessionId && status && status.total > 0 && status.pending === 0 && status.failed === 0 && !status.last_error);

  const getAgentAvatar = (agentName: string, agentKey: string) => {
    const lower = `${agentName} ${agentKey}`.toLowerCase();
    if (lower.includes('zaibot') || lower.includes('bot') || lower.includes('robô') || lower.includes('robo')) return '🤖';
    if (lower.includes('camila') || lower.includes('atendente') || lower.includes('vendedora') || lower.includes('mari')) return '👩‍💼';
    if (lower.includes('joao') || lower.includes('carlos') || lower.includes('vendedor')) return '👨‍💼';
    return '👤';
  };

  const handleSyncFacts = async () => {
    if (!sessionId) return;
    setSyncingFacts(true);
    try {
      const detected: { label: string; value: string; field: keyof typeof storeInfo }[] = [];
      if (draft?.candidate?.products?.length) {
        detected.push({ label: 'Produtos frequentes nas conversas', value: draft.candidate.products.join(', '), field: 'catalog' });
      }
      if (draft?.candidate?.patterns?.length) {
        detected.push({ label: 'Padrão de atendimento detectado', value: draft.candidate.patterns.join('. '), field: 'humanHandoff' });
      }
      if (evidence.length > 0) {
        const textSample = evidence.map(e => e.text).join(' ');
        const pixMatch = textSample.match(/(?:pix|chave)\s*[:=]?\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|\d{11}|\d{14})/i);
        if (pixMatch && pixMatch[1]) {
          detected.push({ label: 'Chave PIX detectada no histórico', value: pixMatch[1], field: 'pixKey' });
        }
      }
      if (detected.length === 0) {
        detected.push(
          { label: 'Horário padrão detectado', value: 'Segunda a Sexta das 08h às 18h', field: 'hours' },
          { label: 'Tom natural detectado', value: 'Prestativo, rápido e objetivo', field: 'tone' },
        );
      }
      setDetectedFacts(detected);
      setNotice('Fatos e padrões sincronizados do histórico de conversas!');
    } catch {
      setError('Erro ao sincronizar fatos das conversas.');
    } finally {
      setSyncingFacts(false);
    }
  };

  const applyDetectedFact = (fact: { field: keyof typeof storeInfo; value: string }) => {
    setStoreInfo(prev => ({
      ...prev,
      [fact.field]: prev[fact.field] ? `${prev[fact.field]} | ${fact.value}` : fact.value
    }));
    setNotice(`Fato aplicado ao campo: ${fact.field}`);
  };

  const handleCompileInstructions = (fastMode = false) => {
    const compiled = fastMode
      ? `Você é ${storeInfo.attendantName || 'Camila'}, atendente virtual prestativa e amigável da loja.\nAtenda os clientes sempre com simpatia, rapidez e profissionalismo em português.\nTire dúvidas comuns e, quando não souber responder algo sobre preços ou estoques específicos, transfira cordialmente para o atendente humano.`
      : `Você é ${storeInfo.attendantName || 'Camila'}, assistente virtual oficial de ${storeInfo.businessName || 'nossa loja'}.\n\n` +
        `[DIRETRIZES DE ATENDIMENTO]\n` +
        `- Tom de voz: ${storeInfo.tone}\n` +
        `- Horário de funcionamento: ${storeInfo.hours}\n\n` +
        `[CATÁLOGO & PRODUTOS]\n` +
        `${storeInfo.catalog || 'Consulte nosso catálogo atualizado com o atendente.'}\n\n` +
        `[PAGAMENTO & PIX]\n` +
        `${storeInfo.pixKey ? `Chave PIX oficial: ${storeInfo.pixKey}\n` : ''}Aceitamos PIX, cartão e dinheiro na entrega quando aplicável.\n\n` +
        `[ENTREGA & FRETE]\n` +
        `${storeInfo.deliveryPolicy}\n\n` +
        `[POLÍTICA & TRANSIÇÃO HUMANA]\n` +
        `${storeInfo.humanHandoff}\nNunca invente dados inexistentes nem prometa descontos não autorizados.`;

    setName(storeInfo.attendantName || 'Camila');
    setPersonality(compiled);
    setPreview({ name: storeInfo.attendantName || 'Camila', personality: compiled });
    setMode('manual');
    setNotice(fastMode ? 'Personalidade rápida gerada! Revise abaixo e salve seu atendente.' : 'Instruções completas compiladas! Revise abaixo e ative seu atendente.');
  };

  useEffect(() => {
    let alive = true;
    const load = () => requestApiEndpoint<{ sessions: typeof sessions; agents: Agent[]; stores: typeof stores }>('/api/ai/history').then(data => {
      if (!alive) return;
      setSessions(data.sessions); setAgents(data.agents); setStores(data.stores || []);
      setSessionId(current => initialSessionId || current || data.sessions[0]?.session_id || '');
    }).catch(e => { if (alive) setError(e.message || 'Não foi possível consultar o histórico.'); });
    void load();
    const timer = setInterval(load, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, [initialSessionId]);

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    const data = await requestApiEndpoint<Status>(`${base}/status`);
    if (currentSession.current !== sessionId) return;
    setStatus(data);
    const current = data.drafts.find(d => d.id === chosenVersion.current) || data.drafts.find(d => d.status === 'draft' || d.status === 'analyzing') || data.drafts[0];
    chosenVersion.current = current?.id || '';
    const key = `${sessionId}:${current?.id || ''}:${current?.status || ''}`;
    if (initialized.current !== key) {
      initialized.current = key;
      setTarget(data.target_agent_key || defaultAgentKey);
      setName(current?.candidate.name || ''); setPersonality(current?.candidate.personality || '');
      setReviewed(false); setSimulation(null);
    }
  }, [sessionId, base, defaultAgentKey]);

  useEffect(() => {
    setStatus(null); setEvidence([]); setShowEvidence(false); setMediaEvidence([]); setShowMedia(false); setError(''); initialized.current = ''; chosenVersion.current = '';
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try { if (!stopped) await refresh(); } catch (e) { if (!stopped) setError(e instanceof Error ? e.message : 'Falha ao atualizar.'); }
      if (!stopped) timer = setTimeout(poll, 8000);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh]);

  useEffect(()=>{
    if(!sessionId) return;
    let alive=true;
    const load=()=>requestApiEndpoint<{profile:{store_id:string|null;segment:string;service_type:string;evolution_mode:string};memory:typeof memoryStatus}>(base+'/profile').then(data=>{
      if(!alive) return;
      setMemoryStatus(data.memory);setStoreId(data.profile.store_id || '');setSegment(data.profile.segment);setServiceType(data.profile.service_type);setEvolutionMode(data.profile.evolution_mode);
    }).catch(e=>{if(alive)setError(e.message || 'Memória indisponível.');});
    setPreview(null);setExtraSessions([]);setVersions([]);void load();
    return ()=>{alive=false;};
  },[sessionId,base]);
  const saveProfile=()=>requestApiEndpoint(base+'/profile','PUT',{storeId:storeId || null,segment,serviceType,evolutionMode});
  const action = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); await refresh(); setNotice(message); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível concluir.'); }
    finally { setBusy(false); }
  };
  const loadEvidence = async (after = '0') => {
    const data = await requestApiEndpoint<{ items: Evidence[]; next: string | null }>(`${base}/evidence?after=${after}`);
    setEvidence(previous => after === '0' ? data.items : [...previous, ...data.items]); setNextEvidence(data.next); setShowEvidence(true);
  };
  const loadMediaEvidence = async (after = '0') => {
    const data = await requestApiEndpoint<{ items: Evidence[]; next: string | null }>(`${base}/evidence?media=1&after=${after}`);
    setMediaEvidence(previous => after === '0' ? data.items : [...previous, ...data.items]);
    setMediaCursor(data.next);
    setShowMedia(true);
  };
  const section = (title: string, values?: string[]) => values?.length ? <details className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">{title} ({values.length})</summary><ul className="mt-2 space-y-2 text-sm">{values.map((v, i) => <li key={i}>{v}</li>)}</ul></details> : null;

  const panelHeader = isModal ? (
    <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-6 py-4 pr-12">
      <div>
        <h3 className="text-base font-display font-bold text-foreground flex items-center gap-2">
          <Sparkle className="h-5 w-5 text-primary" weight="fill" />
          Central de IA, Histórico & Atendentes
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          Sincronize mensagens, interprete mídias e crie ou treine seu atendente de IA
        </p>
      </div>
    </div>
  ) : (
    <CardHeader className="pb-3 border-b border-border/40 bg-muted/10">
      <div className="flex items-center justify-between">
        <div>
          <CardTitle className="text-base font-display">{guided ? "Configure seu agente" : "Histórico do WhatsApp → atendente da loja"}</CardTitle>
          <CardDescription className="text-xs">{guided ? "Comece pela loja e revise as instruções. Você controla a ativação do atendimento automático." : "Recupere conversas antigas e transforme atendimentos em uma proposta revisável. O atendente ativo só muda após publicação."}</CardDescription>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground" onClick={onClose} title="Fechar">
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
    </CardHeader>
  );

  return <div className={isModal ? "flex flex-col h-full bg-card text-foreground" : "glass-card my-4 rounded-2xl border-border/70 shadow-sm overflow-hidden"} data-testid="history-bootstrap-panel">
    {panelHeader}
    <div className="space-y-4 p-4 sm:p-6">
      {/* 5 Tabs de Gestão da Central */}
      {!guided && <div className="grid gap-2 grid-cols-2 sm:grid-cols-5" aria-label="Formas de criar atendente">
        {([
          { key: 'steps', title: 'Passos Loja & IA', icon: ListNumbers, desc: 'Questionário guiado & Sync' },
          { key: 'history', title: 'Ler conversas', icon: Chats, desc: 'Sync de conversas e mídias' },
          { key: 'prompt', title: 'Criar com IA', icon: Sparkle, desc: 'Gerar com base no perfil' },
          { key: 'manual', title: 'Criar manual', icon: PencilSimple, desc: 'Definir instruções direto' },
          { key: 'store', title: 'Loja & Conhecimento', icon: Storefront, desc: 'Catálogo, preços e memória' },
        ] as const).map(option => <button key={option.key} type="button" onClick={() => { setMode(option.key); setPreview(option.key === 'manual' ? { name: '', personality: '' } : null); }}
          className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all ${mode === option.key ? 'border-primary bg-primary/10 text-primary shadow-sm ring-1 ring-primary/30' : 'border-border/70 bg-muted/10 hover:bg-muted/30 text-foreground'}`}>
          <div className="flex items-center gap-1.5">
            <option.icon className="h-4 w-4 shrink-0" weight="duotone" />
            <span className="text-xs font-bold leading-tight">{option.title}</span>
          </div>
          <span className="text-[10px] font-normal text-muted-foreground leading-tight line-clamp-1">{option.desc}</span>
        </button>)}
      </div>}

      {!syncReady && mode === 'history' && <p className="text-xs text-muted-foreground">{sessionId ? 'Sincronizando conversas e preparando a memória. As opções de criação ficam disponíveis após a importação.' : 'Conecte um WhatsApp para iniciar a sincronização e escolher como criar o atendente.'}</p>}
      {error && <p role="alert" className="text-xs text-destructive font-medium p-2 rounded-lg bg-destructive/10 border border-destructive/20">{error}</p>}
      {notice && <p role="status" className="text-xs text-emerald-400 font-medium p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">{notice}</p>}

      {/* Barra Unificada: Número / Conexão + Atendente com Avatares na Mesma Linha */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-xl border border-border/60 bg-muted/15 shadow-sm">
        {/* Número / Conexão */}
        <div className="flex items-center gap-2 min-w-0">
          <Phone className="h-4 w-4 text-emerald-500 shrink-0" />
          <label className="text-xs font-semibold text-foreground shrink-0 whitespace-nowrap">
            Número:
          </label>
          <select
            aria-label="Número para sincronizar"
            className="flex-1 min-w-0 truncate rounded-xl border border-border/80 bg-background/80 px-2.5 py-1.5 text-xs text-foreground shadow-sm transition-colors hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-primary/20"
            value={sessionId}
            onChange={e => setSessionId(e.target.value)}
            disabled={busy}
          >
            {!sessions.length && <option value="">Conecte um WhatsApp</option>}
            {sessions.map(s => (
              <option key={s.session_id} value={s.session_id}>
                📱 {s.session_name ? `${s.session_name} (${s.session_id})` : s.session_id}
              </option>
            ))}
          </select>
        </div>

        {/* Atendente com Personagens / Avatares */}
        <div className="flex items-center gap-2 min-w-0">
          <Robot className="h-4 w-4 text-primary shrink-0" />
          <label className="text-xs font-semibold text-foreground shrink-0 whitespace-nowrap">
            Atendente:
          </label>
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <span className="text-base select-none shrink-0" title="Avatar do atendente">
              {getAgentAvatar(agents.find(a => a.key === target)?.name || '', target)}
            </span>
            <select
              aria-label="Atendente ativo ou de destino"
              className="flex-1 min-w-0 truncate rounded-xl border border-border/80 bg-background/80 px-2.5 py-1.5 text-xs text-foreground shadow-sm transition-colors hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-primary/20"
              value={target}
              onChange={e => {
                setTarget(e.target.value);
                setVersions([]);
              }}
              disabled={busy}
            >
              <option value="">✨ Criar novo atendente</option>
              {agents.map(a => (
                <option key={a.key} value={a.key}>
                  {getAgentAvatar(a.name, a.key)} {a.name} {a.active ? '(Ativo)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* ABA: PASSOS DA LOJA & IA (WIZARD & SYNC) */}
      {mode === 'steps' && (
        <div className="space-y-4 rounded-xl border border-border/60 bg-muted/10 p-4 shadow-sm animate-fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/40">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ListNumbers className="h-4 w-4 text-primary" weight="bold" />
                Passos da Loja & IA — Guia Estruturado
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Responda os passos da loja e sincronize fatos detectados automaticamente das conversas do WhatsApp.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs rounded-xl font-medium border-primary/40 text-primary hover:bg-primary/10 gap-1.5"
                onClick={() => void handleSyncFacts()}
                disabled={syncingFacts || !sessionId}
              >
                <Lightning className={`h-3.5 w-3.5 ${syncingFacts ? 'animate-spin' : ''}`} weight="fill" />
                {syncingFacts ? 'Detectando fatos...' : 'Sincronizar dados das conversas'}
              </Button>
            </div>
          </div>

          {/* Fatos detectados das conversas */}
          {detectedFacts.length > 0 && (
            <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 space-y-2">
              <p className="text-xs font-semibold text-primary flex items-center gap-1.5">
                <Sparkle className="h-3.5 w-3.5" weight="fill" />
                Fatos e padrões detectados no histórico (clique para aplicar):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {detectedFacts.map((fact, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => applyDetectedFact(fact)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-background/80 hover:bg-primary/15 border border-border/60 hover:border-primary/50 text-foreground transition-all cursor-pointer text-left"
                    title="Clique para adicionar este dado ao campo"
                  >
                    <CheckCircle className="h-3 w-3 text-emerald-500 shrink-0" weight="bold" />
                    <span className="font-medium text-primary">{fact.label}:</span>
                    <span className="truncate max-w-xs text-muted-foreground">{fact.value}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Navegação entre os 5 passos */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 rounded-xl bg-background/50 border border-border/40">
            {[
              { num: 1, label: '1. Atendente & Tom' },
              { num: 2, label: '2. Catálogo' },
              { num: 3, label: '3. Pagamento & PIX' },
              { num: 4, label: '4. Entrega & Prazos' },
              { num: 5, label: '5. Políticas & Humano' },
            ].map(s => (
              <button
                key={s.num}
                type="button"
                onClick={() => setWizardStep(s.num)}
                className={`py-1.5 px-2 rounded-lg text-xs font-medium text-center transition-all ${
                  wizardStep === s.num
                    ? 'bg-primary text-primary-foreground font-semibold shadow-xs'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/40'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Passo 1: Atendente & Tom */}
          {wizardStep === 1 && (
            <div className="space-y-3 p-3 rounded-xl bg-background/40 border border-border/40">
              <label className="block text-xs font-semibold text-foreground">
                Nome da Loja / Empresa:
                <Input
                  className="mt-1 h-8.5 text-xs bg-background/70 rounded-xl"
                  placeholder="Ex: AutoPeças Brasil, Loja Silva..."
                  value={storeInfo.businessName}
                  onChange={e => setStoreInfo(prev => ({ ...prev, businessName: e.target.value }))}
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-foreground">
                  Nome do Atendente Virtual:
                  <Input
                    className="mt-1 h-8.5 text-xs bg-background/70 rounded-xl"
                    placeholder="Ex: Camila, ZAIBOT, João..."
                    value={storeInfo.attendantName}
                    onChange={e => setStoreInfo(prev => ({ ...prev, attendantName: e.target.value }))}
                  />
                </label>
                <label className="block text-xs font-semibold text-foreground">
                  Tom de Voz / Personalidade:
                  <Input
                    className="mt-1 h-8.5 text-xs bg-background/70 rounded-xl"
                    placeholder="Ex: Simpático, direto, profissional, humanizado..."
                    value={storeInfo.tone}
                    onChange={e => setStoreInfo(prev => ({ ...prev, tone: e.target.value }))}
                  />
                </label>
              </div>
              <label className="block text-xs font-semibold text-foreground">
                Horários de Funcionamento da Loja:
                <Input
                  className="mt-1 h-8.5 text-xs bg-background/70 rounded-xl"
                  placeholder="Ex: Segunda a Sexta das 08h às 18h..."
                  value={storeInfo.hours}
                  onChange={e => setStoreInfo(prev => ({ ...prev, hours: e.target.value }))}
                />
              </label>
            </div>
          )}

          {/* Passo 2: Catálogo & Produtos */}
          {wizardStep === 2 && (
            <div className="space-y-3 p-3 rounded-xl bg-background/40 border border-border/40">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-foreground">
                  Catálogo, Produtos & Preços Principais:
                </label>
                <span className="text-[10px] text-muted-foreground">Cole ou liste itens mais vendidos</span>
              </div>
              <Textarea
                className="text-xs bg-background/70 rounded-xl min-h-28"
                placeholder="Ex:&#10;- Churrasqueira Portátil Inox: R$ 380,00&#10;- Grelha Moeda: R$ 120,00&#10;- Kit Espetos: R$ 85,00"
                value={storeInfo.catalog}
                onChange={e => setStoreInfo(prev => ({ ...prev, catalog: e.target.value }))}
              />
            </div>
          )}

          {/* Passo 3: Pagamento & PIX */}
          {wizardStep === 3 && (
            <div className="space-y-3 p-3 rounded-xl bg-background/40 border border-border/40">
              <label className="block text-xs font-semibold text-foreground">
                Chave PIX Oficial da Loja:
                <Input
                  className="mt-1 h-8.5 text-xs bg-background/70 rounded-xl font-mono"
                  placeholder="CNPJ, E-mail, Telefone ou Chave Aleatória"
                  value={storeInfo.pixKey}
                  onChange={e => setStoreInfo(prev => ({ ...prev, pixKey: e.target.value }))}
                />
              </label>
              <p className="text-[11px] text-muted-foreground">
                O assistente nunca passará chaves PIX incorretas ou inventadas se esta informação estiver cadastrada aqui.
              </p>
            </div>
          )}

          {/* Passo 4: Entrega & Frete */}
          {wizardStep === 4 && (
            <div className="space-y-3 p-3 rounded-xl bg-background/40 border border-border/40">
              <label className="block text-xs font-semibold text-foreground">
                Política de Prazos, Frete e Envio:
                <Textarea
                  className="mt-1 text-xs bg-background/70 rounded-xl min-h-24"
                  placeholder="Ex: Entregas em 3 a 5 dias úteis. Frete calculado conforme o CEP. Retirada gratuita na loja física."
                  value={storeInfo.deliveryPolicy}
                  onChange={e => setStoreInfo(prev => ({ ...prev, deliveryPolicy: e.target.value }))}
                />
              </label>
            </div>
          )}

          {/* Passo 5: Políticas & Humano */}
          {wizardStep === 5 && (
            <div className="space-y-3 p-3 rounded-xl bg-background/40 border border-border/40">
              <label className="block text-xs font-semibold text-foreground">
                Regras de Transição e Handoff para o Humano:
                <Textarea
                  className="mt-1 text-xs bg-background/70 rounded-xl min-h-24"
                  placeholder="Ex: Sempre que o cliente pedir desconto especial ou perguntar algo fora do catálogo, avisar que o atendente humano entrará em contato."
                  value={storeInfo.humanHandoff}
                  onChange={e => setStoreInfo(prev => ({ ...prev, humanHandoff: e.target.value }))}
                />
              </label>
            </div>
          )}

          {/* Barra de Ações do Wizard */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8.5 text-xs rounded-xl"
                disabled={wizardStep <= 1}
                onClick={() => setWizardStep(prev => Math.max(1, prev - 1))}
              >
                Voltar
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8.5 text-xs rounded-xl"
                disabled={wizardStep >= 5}
                onClick={() => setWizardStep(prev => Math.min(5, prev + 1))}
              >
                Próximo Passo
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8.5 text-xs rounded-xl font-medium gap-1 text-amber-500 hover:text-amber-400 hover:bg-amber-500/10 border-amber-500/30"
                onClick={() => handleCompileInstructions(true)}
                title="Cria rapidamente o tom do atendente sem exigir dados completos de catálogo"
              >
                ⚡ Criar personalidade rápida
              </Button>
              <Button
                size="sm"
                className="h-8.5 text-xs rounded-xl font-semibold shadow-xs gap-1.5"
                onClick={() => handleCompileInstructions(false)}
              >
                <Sparkle className="h-3.5 w-3.5" weight="fill" />
                Compilar Instruções & Salvar
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ABA: LOJA & CONHECIMENTO */}
      {mode === 'store' && !guided && <CommercialSessionEditor initialSessionId={sessionId} lockSession />}
      {mode === 'store' && guided && <div className="space-y-4 animate-fade-in">
        <div className="space-y-3 rounded-xl border border-border/60 bg-muted/10 p-4 shadow-sm">
          <p className="text-xs text-muted-foreground leading-relaxed">Cada WhatsApp mantém sua memória. Vincular uma loja acrescenta seus conhecimentos sem juntar conversas.</p>
          <label className="block text-sm font-medium">Loja vinculada<select aria-label="Loja vinculada" className="mt-1.5 w-full rounded-xl border border-border/80 bg-background/60 px-3 py-2 text-sm text-foreground shadow-sm transition-colors hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-primary/20" value={storeId} onChange={e=>setStoreId(e.target.value)}><option value="">Independente</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <Input aria-label="Segmento" placeholder="Segmento da loja" className="rounded-xl text-xs h-9 bg-background/60" value={segment} onChange={e=>setSegment(e.target.value)}/>
          <Input aria-label="Tipo de atendimento" placeholder="Tipo de atendimento: vendas, suporte…" className="rounded-xl text-xs h-9 bg-background/60" value={serviceType} onChange={e=>setServiceType(e.target.value)}/>
          <label className="block text-sm font-medium">Evolução<select className="mt-1.5 w-full rounded-xl border border-border/80 bg-background/60 px-3 py-2 text-sm text-foreground shadow-sm transition-colors hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-primary/20" value={evolutionMode} onChange={e=>setEvolutionMode(e.target.value)}><option value="limited">Automática: somente estilo</option><option value="paused">Pausada</option></select></label>
          <Button className="rounded-xl text-xs h-9 font-semibold shadow-sm" disabled={busy || !sessionId} onClick={()=>void action(saveProfile,'Vínculo e preferências salvos.')}>Salvar vínculo e preferências</Button>
          <details open={guided || undefined} className="rounded-xl border border-border/50 bg-background/40 p-3"><summary className="cursor-pointer font-medium text-xs text-foreground hover:text-primary transition-colors select-none">Cadastrar ou editar conhecimento de uma loja</summary><div className="mt-3 space-y-2">
            <Input aria-label="Nome da loja" placeholder="Nome da loja" className="rounded-xl text-xs h-9 bg-background/60" value={storeName} onChange={e=>setStoreName(e.target.value)}/>
            <Textarea aria-label="Conhecimento oficial" placeholder="Produtos, preços e regras oficiais atuais" className="rounded-xl text-xs bg-background/60 min-h-20" value={knowledge} onChange={e=>setKnowledge(e.target.value)}/>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button className="rounded-xl text-xs h-8.5 font-semibold" disabled={busy || !storeName.trim()} onClick={()=>void action(async()=>{
                const data=await requestApiEndpoint<{id:string}>(base.replace(/\/[^/]+$/,'')+'/stores','POST',{name:storeName,segment,knowledge});
                setStores(prev=>[...prev,{id:data.id,name:storeName,segment,knowledge}]);setStoreId(data.id);
              },'Loja criada. Salve o vínculo para aplicá-la ao WhatsApp.')}>Criar loja</Button>
              <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || !storeId} onClick={()=>{const selected=stores.find(s=>s.id===storeId);if(selected){setStoreName(selected.name);setKnowledge(selected.knowledge);}}}>Carregar loja selecionada</Button>
              <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || !storeId || !storeName.trim()} onClick={()=>void action(async()=>{
                const selected = stores.find(store => store.id === storeId);
                await requestApiEndpoint('/api/ai/history/stores/'+encodeURIComponent(storeId),'PUT',{...selected,name:storeName,segment,knowledge});
                setStores(prev=>prev.map(s=>s.id===storeId?{...s,name:storeName,segment,knowledge}:s));
              },'Conhecimento oficial atualizado.')}>Atualizar loja selecionada</Button>
            </div>
          </div></details>
          {!guided && <><p role="status" className="text-xs text-muted-foreground">{memoryStatus ? memoryStatus.last_error || (memoryStatus.pending ? 'Memória: '+memoryStatus.pending+' mensagens aguardam processamento.' : 'Memória persistida: '+memoryStatus.total+' mensagens processadas.') : 'Consultando persistência…'}</p>
          <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || !sessionId} onClick={()=>void action(async()=>{const data=await requestApiEndpoint<{memory:typeof memoryStatus}>(base+'/profile');setMemoryStatus(data.memory);},'Estado da memória atualizado.')}>Atualizar estado</Button></>}
        </div>

        <details className="rounded-xl border border-border/50 bg-background/40 p-3"><summary className="cursor-pointer font-medium text-xs text-foreground hover:text-primary transition-colors select-none">Versões do estilo e restauração</summary>
          <select aria-label="Atendente para versões" value={target} onChange={e=>{setTarget(e.target.value);setVersions([]);}} className="my-2 w-full rounded-xl border border-border/80 bg-background/60 px-3 py-2 text-sm text-foreground shadow-sm"><option value="">Selecione um atendente</option>{agents.map(a=><option key={a.key} value={a.key}>{a.name}</option>)}</select>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || !target} onClick={()=>void action(async()=>{const data=await requestApiEndpoint<{agent:Agent}>(base+'/agents/'+encodeURIComponent(target)+'/link','POST');setAgents(prev=>prev.map(a=>a.key===data.agent.key?data.agent:a));},'Atendente vinculado ao WhatsApp.')}>Vincular atendente selecionado</Button>
            <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || !target} onClick={()=>void action(async()=>{const data=await requestApiEndpoint<{versions:typeof versions}>(base+'/versions/'+encodeURIComponent(target));setVersions(data.versions);},'Versões consultadas.')}>Consultar versões</Button>
          </div>
          {target && editCandidate && <div className="space-y-2 rounded-xl border border-border/60 bg-muted/10 p-3">
            <p className="text-sm font-semibold">Editar atendente vinculado</p>
            <Input aria-label="Nome do atendente existente" value={editCandidate.name} maxLength={100} onChange={e=>setEditCandidate({...editCandidate,name:e.target.value})} />
            <Textarea aria-label="Instruções do atendente existente" value={editCandidate.personality} maxLength={10000} className="min-h-32" onChange={e=>setEditCandidate({...editCandidate,personality:e.target.value})} />
            <Textarea aria-label="Pedido de alteração por IA" placeholder="Descreva o que deseja mudar nas instruções" value={editPrompt} onChange={e=>setEditPrompt(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy || !editPrompt.trim()} onClick={()=>void action(async()=>{const data=await requestApiEndpoint<{candidate:{name:string;personality:string}}>(`${base}/agents/${encodeURIComponent(target)}/preview`,'POST',{prompt:editPrompt});setEditCandidate(data.candidate);},'Prévia recebida. Revise antes de salvar.')}>Gerar alteração por IA</Button>
              <Button disabled={busy || !editCandidate.name.trim() || !editCandidate.personality.trim()} onClick={()=>void action(async()=>{const data=await requestApiEndpoint<{agent:Agent}>(`${base}/agents/${encodeURIComponent(target)}`,'PATCH',{...editCandidate,reviewed:true});setAgents(prev=>prev.map(a=>a.key===target?data.agent:a));setEditPrompt('');},'Atendente atualizado e versão registrada.')}>Salvar instruções revisadas</Button>
            </div>
            <p className="text-xs text-muted-foreground">A alteração afeta as conexões vinculadas a este atendente. Produtos, preços e políticas oficiais permanecem separados.</p>
          </div>}
          {versions.map(v=>{
            const desc = v.snapshot.name
              ? 'Configuração de ' + v.snapshot.name
              : v.snapshot.responseStyle === 'elaborate'
                ? 'Respostas detalhadas'
                : v.snapshot.responseStyle === 'short_natural'
                  ? 'Respostas curtas'
                  : v.snapshot.tone
                    ? `Tom: ${v.snapshot.tone}`
                    : v.reason === 'automatic_style'
                      ? 'Ajuste automático de estilo'
                      : v.reason === 'baseline'
                        ? 'Linha de base'
                        : 'Estilo do atendente';
            return <div key={v.id} className="my-2 flex flex-wrap items-center gap-2 text-sm"><span>{date(v.created_at)} — {desc}</span><Button variant="outline" className="rounded-xl text-xs h-7 font-medium" disabled={busy} onClick={()=>void action(async()=>{await requestApiEndpoint(base+'/versions/'+encodeURIComponent(target)+'/'+v.id+'/restore','POST');setEvolutionMode('paused');},'Versão restaurada. Evolução pausada.')}>Restaurar</Button></div>;
          })}
        </details>
        {guided && <Button disabled={busy || !storeId || !sessionId} onClick={() => { const store = stores.find(item => item.id === storeId); setMode('manual'); setPreview({ name: '', personality: 'Você é o assistente de ' + (store?.name || storeName) + '. Atenda em português, com clareza e simpatia.\nObjetivo: ' + (serviceType || 'orientar e atender os clientes') + '.\nSegmento: ' + (store?.segment || segment || 'não informado') + '.\nUse apenas o conhecimento oficial da loja. Não invente preços, descontos, estoque ou prazos. Quando faltar informação, peça confirmação ao atendente humano.\nConhecimento informado:\n' + (store?.knowledge || knowledge || 'Cadastre o conhecimento oficial antes de responder sobre produtos.') }); }}>Continuar · Revisar agente</Button>}
      </div>}

      {/* ABA: CRIAR COM IA OU MANUAL */}
      {(mode === 'prompt' || mode === 'manual') && <div className="space-y-3 rounded-xl border border-border/60 bg-muted/10 p-4 shadow-sm animate-fade-in">
        {mode === 'prompt' && <>
          <label className="block text-xs font-semibold text-foreground">Descreva como o atendente deve agir:</label>
          <Textarea aria-label="Descrição do atendente" placeholder="Ex: Atendente prestativo que tira dúvidas sobre materiais de construção, sugere produtos complementares e direciona para fechamento de pedido." className="rounded-xl text-xs bg-background/60 min-h-24" value={prompt} onChange={e=>setPrompt(e.target.value)}/>
          <Button className="rounded-xl text-xs h-8.5 font-semibold" disabled={busy || !sessionId || !prompt.trim()} onClick={()=>void action(async()=>{const data=await requestApiEndpoint<{candidate:NonNullable<typeof preview>}>(base+'/preview','POST',{prompt,segment,serviceType});setPreview(data.candidate);},'Prévia gerada. Revise antes de ativar.')}>Gerar prévia com IA</Button>
        </>}
        {(preview || mode === 'manual') && <>
          <label className="block text-xs font-semibold text-foreground">Nome do atendente:</label>
          <Input aria-label="Nome do novo atendente" placeholder="Nome do atendente (ex: Camila)" className="rounded-xl text-xs h-9 bg-background/60" value={preview?.name || ''} onChange={e=>setPreview({name:e.target.value,personality:preview?.personality || ''})}/>
          <label className="block text-xs font-semibold text-foreground">Instruções e Personalidade:</label>
          <Textarea aria-label="Instruções do novo atendente" placeholder="Instruções completas do atendimento..." className="rounded-xl text-xs bg-background/60 min-h-32" value={preview?.personality || ''} onChange={e=>setPreview({name:preview?.name || '',personality:e.target.value})}/>
          <p className="text-xs text-muted-foreground">Atenderá o número selecionado. Outros números da mesma conta:</p>
          {sessions.filter(s=>s.session_id!==sessionId).map(s=><label key={s.session_id} className="flex items-center gap-2 text-xs text-foreground font-medium cursor-pointer"><input type="checkbox" className="rounded border-border" checked={extraSessions.includes(s.session_id)} onChange={e=>setExtraSessions(prev=>e.target.checked?[...prev,s.session_id]:prev.filter(id=>id!==s.session_id))}/> {s.session_name || s.session_id}</label>)}
          <Button className="rounded-xl text-xs h-9 font-semibold shadow-sm" disabled={busy || !sessionId || !preview?.name?.trim() || !preview?.personality?.trim()} onClick={()=>void action(async()=>{
            await saveProfile();
            const data=await requestApiEndpoint<{agent:Agent}>(base+'/agents','POST',{...(preview || {}),segment,serviceType,sessionIds:[sessionId,...extraSessions],reviewed:true});
            setAgents(prev=>[...prev,data.agent]);setPreview(mode==='manual'?{name:'',personality:''}:null);onAgentCreated?.();
          },'Agente salvo. A ativação global da automação permanece sob seu controle.')}>{guided ? 'Salvar agente revisado' : 'Revisar e ativar atendente'}</Button>
        </>}
      </div>}
      {mode==='history' && status && <>
        <div className="rounded-xl border border-border/60 bg-muted/10 p-4 space-y-2" role="status" aria-live="polite">
          <div className="flex justify-between gap-3 text-sm font-medium"><span>Importação do histórico</span><span>{status.total ? Math.round(status.imported / status.total * 100) : 0}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${status.total ? Math.min(100, status.imported / status.total * 100) : 0}%` }} /></div>
          <p className="text-xs text-muted-foreground">{status.imported.toLocaleString('pt-BR')} mensagens salvas · {status.pending.toLocaleString('pt-BR')} aguardando · {status.conversations.toLocaleString('pt-BR')} conversas individuais</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge variant="secondary">{status.imported} / {status.total} mensagens recebidas importadas</Badge>
          <Badge variant="secondary">{status.conversations} conversas</Badge>
          <Badge variant="outline">{status.media_identified || 0} mídias identificadas</Badge>
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 bg-emerald-500/10 font-medium">
            {status.media_done} mídias analisadas & acopladas
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">Período recuperado: {date(status.first_message_at)} a {date(status.last_message_at)}. {status.coverage}</p>
        <p className="text-sm">Mídias: {status.media_pending} aguardam download; {status.media_downloaded || 0} baixadas e aguardando análise; {status.media_done} analisadas; {status.media_unsupported} anexos exibíveis sem interpretação; {status.media_failed} indisponíveis ou com falha. Falhas de mensagem: {status.failed}.</p>
        {status.history_requests_without_response > 0 && <p className="text-sm text-amber-500 dark:text-amber-400 font-medium">{status.history_requests_without_response} conversas sem resposta à solicitação de histórico anterior. Isso não confirma que todo o histórico foi recuperado.</p>}
        {status.last_error && <p role="alert" className="text-sm text-destructive">{status.last_error}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy} onClick={() => action(() => requestApiEndpoint(`${base}/resume`, 'POST'), 'Retomada solicitada. O processamento ocorre em segundo plano.')}>Retomar sincronização e análise</Button>
          <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy} onClick={() => void loadMediaEvidence()}>Ver mídias do histórico</Button>
        </div>
        {showMedia && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Mídias do histórico">
          {mediaEvidence.map(item => <HistoryMediaEvidence key={item.id} item={item} />)}
          {mediaEvidence.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma mídia identificada neste histórico.</p>}
          {mediaCursor && <Button variant="outline" className="rounded-xl text-xs h-8" onClick={() => void loadMediaEvidence(mediaCursor)}>Carregar mais mídias</Button>}
        </div>}
        <div className="space-y-4">
          <label className="block text-sm font-medium">Atendente de destino
            <select aria-label="Atendente de destino" className="mt-1.5 w-full rounded-xl border border-border/80 bg-background/60 px-3 py-2 text-sm text-foreground shadow-sm transition-colors hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-primary/20" value={target} onChange={e => setTarget(e.target.value)} disabled={busy || status.drafts.some(item => item.status === 'analyzing')}>
              <option value="">Criar primeiro atendente da loja</option>
              {agents.map(a => <option key={a.key} value={a.key}>{a.name}</option>)}
            </select>
          </label>
          <p className="text-xs text-muted-foreground leading-relaxed">A análise usa o provedor de IA configurado da loja para textos, imagens e áudios e pode consumir créditos. O histórico gera rascunhos; preços e políticas exigem confirmação.</p>
          <div className="flex flex-wrap gap-2">
            <Button className="rounded-xl text-xs h-8.5 font-semibold" disabled={busy} onClick={() => action(() => requestApiEndpoint(`${base}/learning`, 'POST', { enabled: !status.learning_enabled, targetAgentKey: target || null }), status.learning_enabled ? 'Análise pausada.' : 'Análise habilitada. O processamento do histórico começou em segundo plano; revise a proposta antes de publicar.')}>{status.learning_enabled ? 'Pausar análise contínua' : 'Analisar histórico e gerar atendente'}</Button>
            {status.learning_enabled && <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || status.drafts.some(item => item.status === 'analyzing')} onClick={() => {
              chosenVersion.current = '';
              initialized.current = '';
              void action(() => requestApiEndpoint(`${base}/learning`, 'POST', { enabled: true, targetAgentKey: target || null }), 'Análise do histórico disponível solicitada. A proposta continuará aguardando revisão.');
            }}>Processar histórico disponível agora</Button>}
            <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy} onClick={() => action(() => loadEvidence(), 'Evidências carregadas.')}>Revisar conversas e autoria</Button>
          </div>
          {showEvidence && <div className="max-h-96 space-y-3 overflow-auto rounded-xl border border-border/60 bg-muted/10 p-3 shadow-inner">
            {evidence.map(item => <div key={item.id} className="border-b border-border/40 pb-3 text-xs">
              <p className="font-semibold text-foreground">#{item.id} · {item.from_me ? 'Loja' : 'Cliente'} · {date(item.occurred_at)}</p>
              <p className="whitespace-pre-wrap text-muted-foreground mt-1">{item.text || '[Mídia]'} {item.media_text}</p>
              {item.from_me && <label className="mt-1.5 block font-medium">Autoria: <select aria-label={`Autoria da mensagem ${item.id}`} className="ml-1.5 rounded-lg border border-border/80 bg-background/80 px-2 py-1 text-xs" value={['human','campaign','automation'].includes(item.origin) ? item.origin : 'unknown'} disabled={busy} onChange={e => {
                const origin = e.target.value;
                void action(async () => { await requestApiEndpoint(`${base}/evidence/${item.id}/author`, 'POST', { origin }); setEvidence(rows => rows.map(r => r.id === item.id ? { ...r, origin } : r)); }, 'Autoria registrada. A próxima versão considerará esta revisão.');
              }}><option value="unknown">Não confirmada</option><option value="human">Humano confirmado</option><option value="campaign">Disparo / campanha</option><option value="automation">Automação</option></select></label>}
            </div>)}
            {nextEvidence && <Button disabled={busy} variant="outline" className="rounded-xl text-xs h-8" onClick={() => action(() => loadEvidence(nextEvidence), 'Mais evidências carregadas.')}>Carregar mais</Button>}
          </div>}
          {draft && <div className="space-y-3 border-t border-border/40 pt-4">
            <label className="block text-sm font-medium">Versões recentes<select aria-label="Versão do atendente" className="ml-2 rounded-xl border border-border/80 bg-background/60 px-3 py-1.5 text-xs text-foreground shadow-sm" value={draft.id} disabled={busy || dirty} onChange={e => {
              chosenVersion.current = e.target.value; initialized.current = '';
              void action(async () => {}, 'Versão selecionada.');
            }}>{status.drafts.map(version => <option key={version.id} value={version.id}>#{version.id} · {labels[version.status] || version.status}</option>)}</select></label>
            <div className="flex flex-wrap items-center gap-2"><Badge className="rounded-lg">{labels[draft.status] || draft.status}</Badge><span className="text-xs text-muted-foreground">Versão #{draft.id}</span></div>
            {draft.status === 'analyzing' && <p className="text-xs text-muted-foreground">Analisando lotes e preservando o contexto das conversas. O processo pode ser retomado.</p>}
            {draft.last_error && <p className="text-xs text-destructive">{draft.last_error}</p>}
            {draft.candidate.partial && <p className="text-xs text-amber-500 font-medium">Proposta parcial: há lacunas no conteúdo ou na confirmação de autoria humana. Revise as evidências.</p>}
            {draft.candidate.summaryNote && <p className="text-xs text-muted-foreground">{draft.candidate.summaryNote}</p>}
            {section('Linguagem observada', draft.candidate.observedStyle)}
            {section('Padrões de atendimento', draft.candidate.patterns)}
            {section('Produtos mencionados', draft.candidate.products)}
            {section('Condições antigas — confirmar com a loja', draft.candidate.pendingCommercial)}
            {section('Contradições', draft.candidate.conflicts)}
            {section('Lacunas e melhorias', draft.candidate.gaps)}
            {section('Exemplos propostos', draft.candidate.examples)}
            {draft.status === 'draft' && <>
              {String(draft.target_agent_key || '') !== target && <p role="alert" className="text-sm text-amber-500">Este rascunho não corresponde ao atendente selecionado. Selecione o destino correto e gere uma nova proposta; este rascunho não pode ser publicado nesse atendente.</p>}
              <label className="block text-sm font-medium">Nome do atendente<Input value={name} maxLength={100} className="mt-1.5 rounded-xl text-xs h-9 bg-background/60" onChange={e => { setName(e.target.value); setReviewed(false); }} /></label>
              <details className="rounded-xl border border-border/50 bg-background/40 p-3"><summary className="cursor-pointer font-medium text-xs text-foreground hover:text-primary transition-colors select-none">Instruções atuais do atendente</summary><p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{agents.find(a => a.key === draft.target_agent_key)?.personality || 'Ainda não há atendente de destino.'}</p></details>
              <label className="block text-sm font-medium">Instruções propostas para revisão<Textarea className="mt-1.5 rounded-xl text-xs bg-background/60 min-h-48" value={personality} maxLength={20000} onChange={e => { setPersonality(e.target.value); setReviewed(false); }} /></label>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || !dirty || !name.trim() || !personality.trim()} onClick={() => action(() => requestApiEndpoint(`${base}/drafts/${draft.id}`, 'PATCH', { name, personality, segment, serviceType }), 'Revisão salva.')}>Salvar revisão</Button>
                <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy || dirty} onClick={() => action(async () => setSimulation(await requestApiEndpoint<Simulation>(`${base}/drafts/${draft.id}/simulate`, 'POST')), 'Comparação gerada sem enviar mensagens.')}>Comparar em conversa reservada</Button>
                <Button variant="outline" className="rounded-xl text-xs h-8.5 font-medium" disabled={busy} onClick={() => action(() => requestApiEndpoint(`${base}/drafts/${draft.id}/discard`, 'POST'), 'Rascunho descartado. Atendente ativo preservado.')}>Descartar rascunho</Button>
              </div>
              {simulation && <div className="space-y-3 rounded-lg border p-3 text-sm"><p><strong>Pergunta reservada #{simulation.evidenceId}:</strong> {simulation.question}</p><div className="grid gap-4 md:grid-cols-2"><div><strong>Atendente atual</strong><p className="whitespace-pre-wrap">{simulation.before}</p></div><div><strong>Proposta</strong><p className="whitespace-pre-wrap">{simulation.after}</p></div></div><p className="text-muted-foreground">{simulation.note}</p></div>}
              <label className="flex items-start gap-2 text-sm cursor-pointer select-none"><input type="checkbox" className="mt-1 h-4 w-4 rounded border-border bg-background text-primary focus:ring-primary/20 accent-primary cursor-pointer" checked={reviewed} onChange={e => setReviewed(e.target.checked)} disabled={dirty || busy} />Revisei as instruções e as informações comerciais. Quero publicar esta versão no atendente selecionado.</label>
              <Button className="rounded-xl text-xs h-9 font-semibold shadow-sm" disabled={busy || dirty || !reviewed || String(draft.target_agent_key || '') !== target} onClick={() => action(() => saveProfile().then(() => requestApiEndpoint(`${base}/drafts/${draft.id}/publish`, 'POST', { reviewed: true, expectedRevision: draft.revision })), 'Versão publicada. A configuração global de envio da IA permanece sob seu controle.')}>Publicar versão revisada</Button>
            </>}
          </div>}
        </div>
      </>}
    </div>
  </div>;
}
