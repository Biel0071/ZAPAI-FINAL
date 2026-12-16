import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/core/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import {
  MapPin,
  Export,
  ArrowClockwise,
  ShieldCheck,
  WarningCircle,
  Clock,
  Brain,
  Cpu,
  Plugs,
  Shield,
  Database,
  MagnifyingGlass,
  User,
  Chat,
  X,
  CaretRight,
  ChartBar,
  PaperPlaneTilt,
  CheckCircle,
  CalendarBlank,
} from "@phosphor-icons/react";
import { MapContainer, Marker, Popup, TileLayer, CircleMarker, Polygon, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  PieChart,
  Pie,
  Cell,
  LabelList,
} from "recharts";
import {
  DDD_METADATA,
  isLeadClosed,
  isLeadInDecision,
  normalizePhoneDdd,
  type DashboardLovableViewModel,
  type DashboardMapScope,
  type DashboardMapRow,
  type LeadPin,
} from "@/core/adapters/lovable/dashboardAdapter";
import {
  BRAZIL_REGION_POLYGONS,
  BRAZIL_STATE_TO_REGION,
  getRegionColor,
} from "@/core/data/brazilRegionsGeo";
import type { AnalyticsLovableViewModel } from "@/core/adapters/lovable/analyticsAdapter";
import AnalyticsView from "@/pages/lovable/pages/AnalyticsPageView";

const BASE_CENTER: [number, number] = [-14.2, -51.9];
const LeafletMapContainer = MapContainer as any;
const LeafletTileLayer = TileLayer as any;
const LeafletCircleMarker = CircleMarker as any;
const LeafletPolygon = Polygon as any;
const LeafletMarker = Marker as any;

function markerIcon() {
  return L.divIcon({
    className: "vivid-neon-marker",
    html: `
      <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;width:100%;height:100%;border-radius:9999px;background:#06b6d4;opacity:0.6;animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></span>
        <span style="position:absolute;width:140%;height:140%;border-radius:9999px;border:1.5px solid #06b6d4;opacity:0.4;animation:ping 3s cubic-bezier(0,0,0.2,1) infinite;"></span>
        <div style="position:relative;width:12px;height:12px;border-radius:9999px;background:#06b6d4;box-shadow:0 0 12px #06b6d4, 0 0 24px #06b6d4;border:2px solid #ffffff;"></div>
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function leadMarkerIcon(funnelStage: string, isSelected = false) {
  const isClosed = funnelStage === "closed";
  const isNegotiation = funnelStage === "negotiation" || funnelStage === "hot";
  const color = isSelected ? "#10b981" : isClosed ? "#00ff88" : isNegotiation ? "#f59e0b" : "#06b6d4";
  const glow = isSelected ? "rgba(16, 185, 129, 1)" : isClosed ? "rgba(0, 255, 136, 0.95)" : isNegotiation ? "rgba(245, 158, 11, 0.95)" : "rgba(6, 182, 212, 0.95)";
  const size = isSelected ? 36 : 28;
  const half = isSelected ? 18 : 14;
  const innerSize = isSelected ? 20 : 16;
  const zIndex = isSelected ? 9999 : 100;
  return L.divIcon({
    className: isSelected ? "vivid-lead-marker vivid-lead-marker-selected" : "vivid-lead-marker",
    html: `
      <div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:${zIndex};">
        <span style="position:absolute;width:${isSelected ? '180%' : '150%'};height:${isSelected ? '180%' : '150%'};border-radius:9999px;border:${isSelected ? '2px' : '1.5px'} solid ${color};opacity:${isSelected ? '0.85' : '0.5'};animation:ping ${isSelected ? '1.5s' : '3s'} cubic-bezier(0,0,0.2,1) infinite;"></span>
        <span style="position:absolute;width:100%;height:100%;border-radius:9999px;background:${color};opacity:${isSelected ? '0.75' : '0.5'};animation:ping 1.8s cubic-bezier(0,0,0.2,1) infinite;"></span>
        <div style="position:relative;width:${innerSize}px;height:${innerSize}px;border-radius:9999px;background:${color};box-shadow:0 0 12px ${color}, 0 0 24px ${color}, 0 0 40px ${glow};border:2px solid #ffffff;display:flex;align-items:center;justify-content:center;">
          <div style="width:${isSelected ? '7px' : '5px'};height:${isSelected ? '7px' : '5px'};border-radius:9999px;background:#ffffff;box-shadow:0 0 6px #ffffff;"></div>
        </div>
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [half, half],
  });
}

function toneClasses(tone: "online" | "offline" | "warning" | "syncing") {
  if (tone === "online") return "border-success/20 bg-success/10 text-success";
  if (tone === "warning") return "border-warning/20 bg-warning/10 text-warning";
  if (tone === "syncing") return "border-info/20 bg-info/10 text-info";
  return "border-border/70 bg-background/60 text-muted-foreground";
}

function healthTone(status: "healthy" | "reconnecting" | "attention") {
  if (status === "healthy") return "Saudável";
  if (status === "reconnecting") return "Reconectando";
  return "Atenção";
}

function healthClass(status: "healthy" | "reconnecting" | "attention") {
  return status === "healthy" ? "bg-success/15 text-success" : "bg-warning/15 text-warning";
}

function formatTokensCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "8px",
};

// React Leaflet view changer helper com transição suave flyTo
function ChangeView({ center, zoom }: { center: [number, number]; zoom: number }) {
  const map = useMap();
  const lat = center[0];
  const lng = center[1];
  useEffect(() => {
    if (typeof (map as any)?.invalidateSize === "function") {
      (map as any).invalidateSize({ animate: false });
    }
    map.flyTo([lat, lng], zoom, { animate: true, duration: 1.0 });
  }, [lat, lng, zoom, map]);
  return null;
}

function MapZoomTracker({ onZoomChange }: { onZoomChange: (zoom: number) => void }) {
  useMapEvents({
    zoomend: (evt) => {
      onZoomChange(evt.target.getZoom());
    },
  });
  return null;
}

function regionPillIcon(label: string, count: number, color = "#10b981", isSelected = false) {
  return L.divIcon({
    className: "zai-region-pill",
    html: `<div style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:9999px;background:${isSelected ? color : "rgba(15,23,42,0.92)"};border:1.5px solid ${color};color:${isSelected ? "#090d16" : "#f8fafc"};font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,0.55);cursor:pointer;">
      <span style="width:6px;height:6px;border-radius:9999px;background:${isSelected ? "#090d16" : color};"></span>
      <span>${label}</span>
      <span style="color:${isSelected ? "#090d16" : color};">${count}</span>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [38, 12],
  });
}

function stateBadgeIcon(stateCode: string, count: number, color: string) {
  return L.divIcon({
    className: "zai-state-badge",
    html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:9999px;background:rgba(15,23,42,0.88);border:1px solid ${color};color:#f8fafc;font-size:9px;font-weight:700;white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,0.45);">
      <span>${stateCode}</span>
      <span style="color:${color};">${count}</span>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [22, 10],
  });
}

function precisionPointColor(precision?: string, activeRegionColor?: string | null): string {
  const p = String(precision || "ddd").toLowerCase();
  if (activeRegionColor) {
    if (p === "gps" || p === "street") return "#22c55e";
    if (p === "cep" || p === "neighborhood") return "#facc15";
    if (p === "city" || p === "ip") return "#f97316";
    return activeRegionColor;
  }
  if (p === "gps" || p === "street") return "#10b981";
  if (p === "cep" || p === "neighborhood") return "#06b6d4";
  if (p === "city" || p === "ip") return "#f59e0b";
  return "#38bdf8";
}

// Mantém o Leaflet sincronizado ao alternar abas ou redimensionar desktop/mobile
function MapResizeController({ activeTab }: { activeTab: string }) {
  const map = useMap();

  useEffect(() => {
    const syncSize = () => {
      if (typeof (map as any)?.invalidateSize === "function") {
        (map as any).invalidateSize({ animate: false });
      }
    };

    syncSize();
    const rafId = typeof requestAnimationFrame === "function" ? requestAnimationFrame(syncSize) : 0;
    const timerId = window.setTimeout(syncSize, 220);

    let observer: ResizeObserver | null = null;
    const container = typeof (map as any)?.getContainer === "function" ? (map as any).getContainer() : null;
    if (container && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => syncSize());
      observer.observe(container);
    }
    window.addEventListener("resize", syncSize);

    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      observer?.disconnect();
      window.removeEventListener("resize", syncSize);
    };
  }, [map, activeTab]);

  return null;
}

const getPhoneDdd = (phone: string) => normalizePhoneDdd(phone) || "";

type DashboardDateRange = "today" | "yesterday" | "7days" | "15days" | "30days" | "90days" | "week" | "month" | "year" | "hour" | "custom" | "all";

export interface DashboardViewProps {
  viewModel: DashboardLovableViewModel;
  analyticsViewModel: AnalyticsLovableViewModel;
  activeTab: DashboardLovableViewModel["tabs"][number]["id"];
  activeMapScope: DashboardMapScope;
  mapRows: DashboardMapRow[];
  onTabChange: (tabId: DashboardLovableViewModel["tabs"][number]["id"]) => void;
  onMapScopeChange: (scope: DashboardMapScope) => void;
  onResetMap: () => void;
  onExportMap: () => void;
  onRecalculateGeo?: () => void;
  recalculatingGeo?: boolean;
  dateRange: string;
  onDateRangeChange: (range: any) => void;
  customStart: string;
  customEnd: string;
  timeStart: string;
  timeEnd: string;
  onCustomStartChange: (value: string) => void;
  onCustomEndChange: (value: string) => void;
  onTimeStartChange: (value: string) => void;
  onTimeEndChange: (value: string) => void;
  aiStatus?: any;
  aiMetrics?: any;
  isSessionConnected?: boolean;
  activeSessionName?: string;
}

function formatPrecisionBadge(precision?: string): { label: string; className: string } {
  const key = String(precision || "ddd").toLowerCase();
  if (key === "gps") {
    return { label: "GPS / Maps", className: "border-emerald-500/50 bg-emerald-500/15 text-emerald-400" };
  }
  if (key === "street") {
    return { label: "Rua / Endereço", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" };
  }
  if (key === "cep" || key === "neighborhood") {
    return { label: key === "cep" ? "CEP" : "Bairro", className: "border-cyan-500/40 bg-cyan-500/10 text-cyan-400" };
  }
  if (key === "city" || key === "ip") {
    return { label: key === "ip" ? "IP" : "Cidade", className: "border-amber-500/40 bg-amber-500/10 text-amber-400" };
  }
  return { label: "DDD", className: "border-border/60 bg-background/40 text-muted-foreground" };
}

function matchesPrecisionFilter(precision: string | undefined, filter: "all" | "exact" | "city" | "ddd"): boolean {
  if (filter === "all") return true;
  const p = String(precision || "ddd").toLowerCase();
  if (filter === "exact") return p === "gps" || p === "street" || p === "cep" || p === "neighborhood";
  if (filter === "city") return p === "city" || p === "ip";
  return p === "ddd";
}

export function DashboardView({
  viewModel,
  analyticsViewModel,
  activeTab,
  activeMapScope,
  mapRows,
  onTabChange,
  onMapScopeChange,
  onResetMap,
  onExportMap,
  onRecalculateGeo,
  recalculatingGeo = false,
  dateRange,
  onDateRangeChange,
  customStart,
  customEnd,
  timeStart,
  timeEnd,
  onCustomStartChange,
  onCustomEndChange,
  onTimeStartChange,
  onTimeEndChange,
  aiStatus,
  aiMetrics,
  isSessionConnected = true,
  activeSessionName,
}: DashboardViewProps) {
  const navigate = useNavigate();
  const hasMappedRows = isSessionConnected && (mapRows.length > 0 || viewModel.map.leadPins.length > 0);
  const runtimeToneValue = viewModel.overviewCards?.[1]?.tone ?? "offline";
  const operationStatus: "healthy" | "reconnecting" | "attention" =
    isSessionConnected && runtimeToneValue === "online"
      ? "healthy"
      : runtimeToneValue === "warning"
        ? "reconnecting"
        : "attention";
  const topRegions = viewModel.map.regionRows.slice(0, 3);

  const safeAnalyticsViewModel = useMemo(() => {
    if (!isSessionConnected) {
      return {
        kpis: [
          { label: "Mensagens no período", value: "0", tone: "default" as const, hint: "Total enviadas + recebidas" },
          { label: "Fila Ativa", value: "0", tone: "default" as const, hint: "Conversas aguardando atendimento" },
          { label: "Participação da IA", value: "0%", tone: "default" as const, hint: "Mensagens automáticas processadas" },
          { label: "Conversas no período", value: "0", tone: "default" as const, hint: "Contatos cadastrados no CRM" },
        ],
        chartData: [],
        tempDistribution: [],
        totalLeadsLabel: "0",
      };
    }
    if (analyticsViewModel && Array.isArray(analyticsViewModel.kpis) && analyticsViewModel.kpis.length > 0) {
      return analyticsViewModel;
    }
    return {
      kpis: [
        { label: "Mensagens no período", value: "0", tone: "primary" as const, hint: "Total enviadas + recebidas" },
        { label: "Fila Ativa", value: "0", tone: "warning" as const, hint: "Conversas aguardando atendimento" },
        { label: "Participação da IA", value: "0%", tone: "success" as const, hint: "Mensagens automáticas processadas" },
        { label: "Conversas no período", value: "0", tone: "info" as const, hint: "Contatos cadastrados no CRM" },
      ],
      chartData: [],
      tempDistribution: [],
      totalLeadsLabel: "0",
    };
  }, [analyticsViewModel, isSessionConnected]);

  // Leads and geography filter state for Hub 2
  const [selectedLead, setSelectedLead] = useState<LeadPin | null>(null);
  const [mapCenter, setMapCenter] = useState<[number, number]>(BASE_CENTER);
  const [mapZoom, setMapZoom] = useState<number>(4);
  const [liveZoom, setLiveZoom] = useState<number>(4);
  const [visibleLeadsCount, setVisibleLeadsCount] = useState<number>(100);
  const [leadSearchQuery, setLeadSearchQuery] = useState("");
  const [rightPanelTab, setRightPanelTab] = useState<"geography" | "leads">("geography");
  const [selectedPrecisionFilter, setSelectedPrecisionFilter] = useState<"all" | "exact" | "city" | "ddd">("all");
  const [selectedGeoFilter, setSelectedGeoFilter] = useState<{
    type: "region" | "state" | "city" | "ddd" | null;
    value: string | null;
  }>({ type: null, value: null });

  // Filtering lead pins (exact coordinates) based on search, precision and geo filters
  const filteredLeadPins = useMemo(() => {
    return viewModel.map.leadPins.filter((pin) => {
      if (!matchesPrecisionFilter(pin.precision, selectedPrecisionFilter)) return false;
      const query = leadSearchQuery.toLowerCase().trim();
      if (query) {
        const matchName = pin.name.toLowerCase().includes(query);
        const matchPhone = pin.phone.includes(query);
        const matchAddress = pin.address.toLowerCase().includes(query);
        if (!matchName && !matchPhone && !matchAddress) return false;
      }
      const ddd = pin.ddd || getPhoneDdd(pin.phone);
      const meta = ddd ? DDD_METADATA[ddd] : undefined;
      const region = pin.region || meta?.region;
      const stateCode = pin.stateCode || meta?.stateCode;
      if (selectedGeoFilter.type === "region") {
        return region === selectedGeoFilter.value;
      }
      if (selectedGeoFilter.type === "state") {
        return stateCode === selectedGeoFilter.value;
      }
      if (selectedGeoFilter.type === "city") {
        const pinCityLabel = pin.city && stateCode ? `${pin.city} - ${stateCode}` : pin.city || "";
        return pinCityLabel === selectedGeoFilter.value || pin.city === selectedGeoFilter.value;
      }
      if (selectedGeoFilter.type === "ddd") {
        return ddd === selectedGeoFilter.value;
      }
      return true;
    });
  }, [viewModel.map.leadPins, leadSearchQuery, selectedGeoFilter, selectedPrecisionFilter]);

  // Mapped conversations formatted for geographical intelligence (coords + valid DDDs, never Null Island [0,0])
  const allLeadsInPeriod = useMemo(() => {
    const mapped: Array<{
      id: string;
      pinId: string;
      name: string;
      phone: string;
      address: string;
      ddd: string;
      state: string;
      stateName: string;
      region: string;
      city?: string;
      cep?: string;
      precision?: string;
      funnelStage: string;
      lat: number;
      lng: number;
      hasExactCoords: boolean;
    }> = [];
    const seenIds = new Set<string>();

    if (Array.isArray(viewModel.map.mappedLeads)) {
      for (const lead of viewModel.map.mappedLeads) {
        const convId = String(lead.id);
        seenIds.add(convId);
        const rawMappedPhone = lead.mapped_phone && !String(lead.mapped_phone).toLowerCase().includes("@lid")
          ? lead.mapped_phone
          : "";
        const displayPhone = rawMappedPhone || lead.phone || "";
        const ddd = lead.ddd || getPhoneDdd(displayPhone);
        const meta = ddd ? DDD_METADATA[ddd] : null;
        mapped.push({
          id: convId,
          pinId: `lead-pin-${convId}`,
          name: lead.name || displayPhone || "Lead",
          phone: displayPhone,
          address: lead.address || (meta ? `${meta.stateName} (DDD ${ddd})` : "Brasil"),
          ddd: ddd || "—",
          state: lead.stateCode || meta?.stateCode || "—",
          stateName: lead.stateName || meta?.stateName || "Brasil",
          region: lead.region || meta?.region || "—",
          city: (lead as any).city || undefined,
          cep: (lead as any).cep || undefined,
          precision: (lead as any).precision || undefined,
          funnelStage: lead.funnel_stage || "new_lead",
          lat: Number(lead.lat ?? meta?.lat ?? 0),
          lng: Number(lead.lng ?? meta?.lng ?? 0),
          hasExactCoords: Boolean(lead.hasExactCoords),
        });
      }

      for (const pin of viewModel.map.leadPins || []) {
        const convId = pin.conversationId ? String(pin.conversationId) : pin.id.replace("lead-pin-", "");
        if (seenIds.has(convId)) continue;
        seenIds.add(convId);
        const ddd = pin.ddd || getPhoneDdd(pin.phone || "");
        const meta = ddd ? DDD_METADATA[ddd] : null;
        mapped.push({
          id: convId,
          pinId: pin.id,
          name: pin.name,
          phone: pin.phone,
          address: pin.address,
          ddd: ddd || "—",
          state: pin.stateCode || meta?.stateCode || "—",
          stateName: pin.stateName || meta?.stateName || "Brasil",
          region: pin.region || meta?.region || "—",
          city: pin.city,
          cep: pin.cep,
          precision: pin.precision,
          funnelStage: pin.funnelStage,
          lat: pin.lat,
          lng: pin.lng,
          hasExactCoords: pin.hasExactCoords ?? false,
        });
      }

      return mapped;
    }

    for (const pin of viewModel.map.leadPins || []) {
      const convId = pin.conversationId ? String(pin.conversationId) : pin.id.replace("lead-pin-", "");
      seenIds.add(convId);
      const ddd = pin.ddd || getPhoneDdd(pin.phone || "");
      const meta = ddd ? DDD_METADATA[ddd] : null;
      mapped.push({
        id: convId,
        pinId: pin.id,
        name: pin.name,
        phone: pin.phone,
        address: pin.address,
        ddd: ddd || "—",
        state: pin.stateCode || meta?.stateCode || "—",
        stateName: pin.stateName || meta?.stateName || "Brasil",
        region: pin.region || meta?.region || "—",
        city: pin.city,
        cep: pin.cep,
        precision: pin.precision,
        funnelStage: pin.funnelStage,
        lat: pin.lat,
        lng: pin.lng,
        hasExactCoords: pin.hasExactCoords ?? false,
      });
    }

    for (const c of viewModel.conversations || []) {
      const convId = String(c.id);
      if (seenIds.has(convId)) continue;
      const rawPhone = c.phone || "";
      const mappedPhone = (c as any).mapped_phone || (c as any).mappedPhone || "";
      const effectivePhone = getPhoneDdd(rawPhone) ? rawPhone : (mappedPhone || rawPhone);
      const ddd = getPhoneDdd(effectivePhone);
      const meta = ddd ? DDD_METADATA[ddd] : null;
      let lat = 0;
      let lng = 0;
      let hasCoords = false;
      if (c.notes && c.notes.includes("Coordenadas:")) {
        try {
          const match = c.notes.match(/Coordenadas:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i);
          if (match) {
            lat = parseFloat(match[1]);
            lng = parseFloat(match[2]);
            hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
          }
        } catch {
          // ignore
        }
      }
      if (!hasCoords && !meta) continue;
      seenIds.add(convId);
      mapped.push({
        id: convId,
        pinId: `lead-pin-${c.id}`,
        name: c.contactName || effectivePhone || "Lead",
        phone: effectivePhone,
        address: c.notes?.match(/Endereço de Entrega:\s*(.+)/i)?.[1]?.trim() || (meta ? `${meta.stateName} (DDD ${ddd})` : "Brasil"),
        ddd: ddd || "—",
        state: meta?.stateCode || "—",
        stateName: meta?.stateName || "Brasil",
        region: meta?.region || "—",
        funnelStage: c.funnel_stage || "new_lead",
        lat: hasCoords ? lat : (meta?.lat ?? 0),
        lng: hasCoords ? lng : (meta?.lng ?? 0),
        hasExactCoords: hasCoords,
      });
    }

    return mapped;
  }, [viewModel.map.mappedLeads, viewModel.map.leadPins, viewModel.conversations]);

  const filteredRegionalLeads = useMemo(() => {
    return allLeadsInPeriod.filter((lead) => {
      if (!matchesPrecisionFilter(lead.precision, selectedPrecisionFilter)) return false;
      const query = leadSearchQuery.toLowerCase().trim();
      if (query) {
        const matchName = lead.name.toLowerCase().includes(query);
        const matchPhone = lead.phone.includes(query);
        const matchState = lead.state.toLowerCase().includes(query) || lead.stateName.toLowerCase().includes(query);
        const matchCity = (lead.city || "").toLowerCase().includes(query) || (lead.cep || "").includes(query);
        if (!matchName && !matchPhone && !matchState && !matchCity) return false;
      }
      if (selectedGeoFilter.type === "region") {
        return lead.region === selectedGeoFilter.value;
      }
      if (selectedGeoFilter.type === "state") {
        return lead.state === selectedGeoFilter.value;
      }
      if (selectedGeoFilter.type === "city") {
        const leadCityLabel = lead.city && lead.state && lead.state !== "—" ? `${lead.city} - ${lead.state}` : lead.city || "";
        return leadCityLabel === selectedGeoFilter.value || lead.city === selectedGeoFilter.value;
      }
      if (selectedGeoFilter.type === "ddd") {
        return lead.ddd === selectedGeoFilter.value;
      }
      return true;
    });
  }, [allLeadsInPeriod, leadSearchQuery, selectedGeoFilter, selectedPrecisionFilter]);

  // Click handler to focus, fly-to and highlight a lead on the Leaflet map from the lateral list or map pin
  const handleLeadSelect = (lead: {
    id?: string | number;
    pinId?: string;
    name: string;
    phone: string;
    address?: string;
    lat?: number;
    lng?: number;
    funnelStage: string;
    ddd?: string;
    state?: string;
    stateName?: string;
    region?: string;
    hasExactCoords?: boolean;
    precision?: string;
  }) => {
    if (lead.lat && lead.lng) {
      setMapCenter([lead.lat, lead.lng]);
      setMapZoom(lead.precision === "gps" || lead.precision === "street" ? 14 : 11);
    }
    const pinEquivalent: LeadPin = {
      id: lead.pinId || (String(lead.id || "").startsWith("lead-pin-") ? String(lead.id) : `lead-pin-${lead.id || lead.phone}`),
      name: lead.name,
      phone: lead.phone,
      address: lead.address || `${lead.stateName || lead.state || "Brasil"} (DDD ${lead.ddd || ""})`,
      lat: lead.lat ?? 0,
      lng: lead.lng ?? 0,
      funnelStage: lead.funnelStage || "new_lead",
      ddd: lead.ddd,
      stateCode: lead.state,
      stateName: lead.stateName,
      region: lead.region,
      hasExactCoords: lead.hasExactCoords,
      precision: lead.precision,
    };
    setSelectedLead(pinEquivalent);
  };

  // Click handler for geography list items
  const handleGeoRowClick = (row: DashboardMapRow) => {
    if (activeMapScope === "regions") {
      setSelectedGeoFilter({ type: "region", value: row.label });
      setRightPanelTab("leads");
      setVisibleLeadsCount(100);
      if (row.lat && row.lng) {
        setMapCenter([row.lat, row.lng]);
        setMapZoom(6);
        setLiveZoom(6);
      }
    } else if (activeMapScope === "states") {
      const stateCode = row.id.replace("state-", "");
      setSelectedGeoFilter({ type: "state", value: stateCode });
      setRightPanelTab("leads");
      if (row.lat && row.lng) {
        setMapCenter([row.lat, row.lng]);
        setMapZoom(6);
      }
    } else if (activeMapScope === "cities") {
      setSelectedGeoFilter({ type: "city", value: row.label });
      setRightPanelTab("leads");
      if (row.lat && row.lng) {
        setMapCenter([row.lat, row.lng]);
        setMapZoom(10);
      }
    } else if (activeMapScope === "ddds") {
      const dddCode = row.label.replace("DDD ", "");
      setSelectedGeoFilter({ type: "ddd", value: dddCode });
      setRightPanelTab("leads");
      if (row.lat && row.lng) {
        setMapCenter([row.lat, row.lng]);
        setMapZoom(8);
      }
    }
  };

  const handleConversasStateRowClick = (row: DashboardMapRow) => {
    const stateCode = row.id.replace("state-", "");
    setSelectedGeoFilter({ type: "state", value: stateCode });
    setRightPanelTab("leads");
    if (row.lat && row.lng) {
      setMapCenter([row.lat, row.lng]);
      setMapZoom(6);
    }
    onTabChange("map" as any);
  };

  // Reset geographical and search filters
  const handleResetFilters = () => {
    setSelectedGeoFilter({ type: null, value: null });
    setSelectedPrecisionFilter("all");
    setLeadSearchQuery("");
    setSelectedLead(null);
    setVisibleLeadsCount(100);
    setMapCenter(BASE_CENTER);
    setMapZoom(4);
    setLiveZoom(4);
    onResetMap();
  };

  const handleCenterBrazil = () => {
    setMapCenter(BASE_CENTER);
    setMapZoom(4);
    setLiveZoom(4);
  };

  const [selectedHourBlock, setSelectedHourBlock] = useState<{ block: string; volume: number; responseTime: string } | null>(null);
  const tokenData = useMemo(() => [{
    name: "Período",
    prompt: Number(aiMetrics?.promptTokensToday) || 0,
    completion: Number(aiMetrics?.completionTokensToday) || 0,
  }], [aiMetrics]);

  // Model distribution data
  const aiModelDistribution = useMemo(() => {
    if (!aiStatus || (!aiStatus.model && !aiStatus.provider && !aiStatus.enabled)) {
      return [{ name: "Nenhum ativo", value: 100, color: "#94a3b8" }];
    }
    const rawProvider = String(aiStatus.provider || 'openai').toLowerCase();
    const isGemini = rawProvider === 'gemini' || rawProvider === 'google';
    const isClaude = rawProvider === 'claude' || rawProvider === 'anthropic';

    const providerLabel = isGemini ? "Google" : isClaude ? "Anthropic" : "OpenAI";
    const model = aiStatus.model || (isGemini ? "Gemini 1.5 Pro" : isClaude ? "Claude 3.5 Sonnet" : "gpt-4o-mini");
    const agentLabel = aiStatus.agentName ? `${aiStatus.agentName} • ` : "";
    const name = `${agentLabel}${model} (${providerLabel})`;
    const color = isGemini ? "#38bdf8" : isClaude ? "#f97316" : "#10b981";

    return [{ name, value: 100, color }];
  }, [aiStatus]);

  const activeModelName = useMemo(() => {
    const hasActiveAIInConversations = (viewModel.conversations || []).some(
      (c: any) => c.aiEnabled || c.ai_enabled || c.agent_name || c.assignedAgentName
    );
    if (aiStatus && (aiStatus.enabled === false || aiStatus.active === false) && !hasActiveAIInConversations) {
      return "Nenhum ativo";
    }
    const agentName = aiStatus?.agentName || (hasActiveAIInConversations ? "Camila" : "");
    const agentPrefix = agentName ? `${agentName} • ` : "";
    if (aiStatus?.model) return `${agentPrefix}${aiStatus.model}`;
    if (aiStatus?.provider) {
      const model = aiStatus.provider === 'openai' ? 'gpt-4o-mini' : aiStatus.provider;
      return `${agentPrefix}${model}`;
    }
    if (hasActiveAIInConversations) {
      return `${agentPrefix}gpt-4o-mini`;
    }
    if (aiStatus?.enabled) return `${agentPrefix || 'Camila • '}Ativa`;
    return "Nenhum ativo";
  }, [aiStatus, viewModel.conversations]);

  const rawTokensToday = useMemo(() => {
    const rawTokens = aiMetrics?.tokensToday ?? (
      (Number(aiMetrics?.promptTokensToday) || 0) + (Number(aiMetrics?.completionTokensToday) || 0)
    );
    if (rawTokens && rawTokens > 0) return Number(rawTokens) || 0;
    if (viewModel.rawMetrics?.tokensToday !== undefined && viewModel.rawMetrics?.tokensToday !== null) {
      return Number(viewModel.rawMetrics.tokensToday) || 0;
    }
    return 0;
  }, [aiMetrics, viewModel.rawMetrics]);

  const tokensPeriodFormatted = useMemo(
    () => formatTokensCompact(rawTokensToday),
    [rawTokensToday],
  );

  const tokensSubtitle = useMemo(() => {
    const cumulative = Number(aiMetrics?.tokens30d || aiMetrics?.tokensTotal || 0);
    if (rawTokensToday === 0 && cumulative > 0) {
      return `acumulado: ${formatTokensCompact(cumulative)}`;
    }
    return "consumo em tempo real";
  }, [aiMetrics, rawTokensToday]);

  const memoryFactsCount = useMemo(() => {
    const raw = aiMetrics?.memoryFacts ?? aiMetrics?.aiMemories ?? viewModel.rawMetrics?.aiMemories ?? 0;
    return Number(raw) || 0;
  }, [aiMetrics, viewModel.rawMetrics]);

  const participationLabel = safeAnalyticsViewModel.kpis[2]?.value ?? '—';

  const totalConversationsCount = viewModel.commercialMetrics?.conversationsCount || 0;
  const closedCount = viewModel.commercialMetrics?.closedLeadsCount || 0;
  const hotCount = viewModel.commercialMetrics?.hotLeadsCount || 0;

  // Taxa de Conversão real: fechamentos sobre o total de conversas da base no período
  const conversionRateDisplay = totalConversationsCount > 0
    ? `${((closedCount / totalConversationsCount) * 100).toFixed(1).replace(/\.0$/, "")}%`
    : "—";

  const closingLeads = useMemo(() => {
    if (Array.isArray(viewModel.commercialMetrics?.topDeals)) {
      return viewModel.commercialMetrics.topDeals.slice(0, 10).map((deal) => ({
        id: String(deal.id),
        contactName: deal.name || deal.phone,
        phone: deal.phone || "",
        funnel_stage: deal.funnel_stage,
        lead_temperature: deal.lead_temperature,
        status: deal.status,
      })) as any[];
    }
    return (viewModel.conversations || [])
      .filter((c) => isLeadClosed(c) || isLeadInDecision(c))
      .sort((a, b) => (isLeadClosed(a) ? -1 : 1))
      .slice(0, 10);
  }, [viewModel.commercialMetrics?.topDeals, viewModel.conversations]);

  return (
    <div className="space-y-6">
      {/* Top Filter Bar & Tabs */}
      <div className="flex flex-col gap-4 border-b border-border/30 pb-4 xl:flex-row xl:items-center xl:justify-between">
        <Tabs value={activeTab} onValueChange={(value) => onTabChange(value as any)} className="w-full xl:w-auto">
          <TabsList className="flex w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-xl border border-border/70 bg-card/70 p-1 scrollbar-none xl:w-auto">
            {viewModel.tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} className="shrink-0 whitespace-nowrap px-3 py-1.5 text-xs font-semibold">
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {/* Date Filter selector (Compact SaaS toolbar) */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Core Periods */}
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card/60 p-1">
            {[
              { id: "today", label: "Hoje" },
              { id: "7days", label: "7D" },
              { id: "30days", label: "30D" },
              { id: "all", label: "Geral" },
            ].map((range) => (
              <button
                key={range.id}
                type="button"
                onClick={() => onDateRangeChange(range.id as any)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  dateRange === range.id
                    ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {range.label}
              </button>
            ))}

            {/* Extended Periods Selector */}
            <select
              aria-label="Mais períodos de análise"
              value={["yesterday", "15days", "90days", "week", "month", "year"].includes(dateRange) ? dateRange : "more"}
              onChange={(e) => {
                if (e.target.value !== "more") {
                  onDateRangeChange(e.target.value as any);
                }
              }}
              className={`h-6 rounded-lg border-none bg-transparent px-2 text-xs font-medium transition-colors outline-none cursor-pointer ${
                ["yesterday", "15days", "90days", "week", "month", "year"].includes(dateRange)
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <option value="more" disabled className="bg-popover text-foreground">Outros...</option>
              <option value="yesterday" className="bg-popover text-foreground">Ontem</option>
              <option value="15days" className="bg-popover text-foreground">15D</option>
              <option value="90days" className="bg-popover text-foreground">90D</option>
              <option value="week" className="bg-popover text-foreground">Semana</option>
              <option value="month" className="bg-popover text-foreground">Mês</option>
              <option value="year" className="bg-popover text-foreground">Ano</option>
            </select>
          </div>

          {/* Personalizado (hora/datas + janela horária) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onDateRangeChange((dateRange === "custom" ? "today" : "custom") as any)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                dateRange === "custom" || dateRange === "hour"
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-card/60 text-muted-foreground hover:text-foreground hover:bg-card/80"
              }`}
            >
              <CalendarBlank className="h-3.5 w-3.5" weight={dateRange === "custom" ? "fill" : "regular"} />
              Personalizado
            </button>

            {dateRange === "custom" && (
              <div className="flex items-center gap-1 rounded-xl border border-border bg-card/60 p-1 shadow-sm">
                <input 
                  aria-label="Data inicial" 
                  type="date" 
                  value={customStart} 
                  onChange={(event) => onCustomStartChange(event.target.value)} 
                  className="h-7 w-28 rounded-lg border-none bg-transparent px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-muted/50 focus:bg-muted" 
                />
                <span className="text-xs font-medium text-muted-foreground/70 px-1">até</span>
                <input 
                  aria-label="Data final" 
                  type="date" 
                  value={customEnd} 
                  onChange={(event) => onCustomEndChange(event.target.value)} 
                  className="h-7 w-28 rounded-lg border-none bg-transparent px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-muted/50 focus:bg-muted" 
                />
              </div>
            )}

            {/* Janela de horário */}
            {(dateRange === "custom" || timeStart || timeEnd) && (
              <div className="flex items-center gap-1.5 rounded-xl border border-border bg-card/60 p-1 shadow-sm text-xs text-muted-foreground">
                <div className="flex items-center justify-center pl-2 pr-1">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground/70" weight="duotone" />
                </div>
                <input 
                  aria-label="Hora inicial" 
                  type="time" 
                  value={timeStart} 
                  onChange={(event) => onTimeStartChange(event.target.value)} 
                  className="h-7 w-20 rounded-lg border-none bg-transparent px-2 outline-none text-center transition-colors hover:bg-muted/50 focus:bg-muted" 
                />
                <span className="font-medium text-muted-foreground/70">até</span>
                <input 
                  aria-label="Hora final" 
                  type="time" 
                  value={timeEnd} 
                  onChange={(event) => onTimeEndChange(event.target.value)} 
                  className="h-7 w-20 rounded-lg border-none bg-transparent px-2 outline-none text-center transition-colors hover:bg-muted/50 focus:bg-muted" 
                />
              </div>
            )}
          </div>

          <div className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${healthClass(operationStatus)}`}>
            <ShieldCheck className="h-4 w-4" weight="duotone" />
            Operação: {healthTone(operationStatus)}
          </div>
        </div>
      </div>

      {/* WhatsApp Offline Warning Banner */}
      {!isSessionConnected && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in-0 duration-300">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-amber-500/20 p-2.5 shrink-0 text-amber-400">
              <WarningCircle className="h-6 w-6" weight="fill" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <span>Sessão WhatsApp Desconectada</span>
                <Badge variant="outline" className="border-amber-500/40 text-amber-400 bg-amber-500/10 text-[10px]">
                  Sem dados ativos
                </Badge>
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl leading-relaxed">
                {activeSessionName ? `A sessão "${activeSessionName}" está desconectada.` : "A conexão selecionada está offline."}{" "}
                Nenhuma conversa ou métrica é exibida para garantir o isolamento estrito por número e prevenir vazamento de dados entre sessões.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <Button
              size="sm"
              onClick={() => navigate("/connections")}
              className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold gap-1.5 shadow-sm"
            >
              <span>Conectar WhatsApp</span>
            </Button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* HUB 1: HUB ZAI & PERFORMANCE COMERCIAL                                   */}
      {/* Unifica Hub ZAI + Performance IA + Comercial em 1 único centro executivo */}
      {/* ========================================================================= */}
      {(activeTab === "overview" || activeTab === "ai" || activeTab === "commercial" || activeTab === "operations" || activeTab === "schedule") && (
        <div className="space-y-3.5 animate-in fade-in-0 duration-300">
          {/* Top Executive KPI Row (6 Cards - Compact Single Screen Fit) */}
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            <Card
              className="glass-card metric-card rounded-xl border-border/70 hover:border-primary/50 transition-all duration-200 cursor-pointer hover-lift select-none"
              onClick={() => navigate('/inbox')}
            >
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Fila de Atendimento</p>
                  <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-black">{safeAnalyticsViewModel.kpis[1]?.value || "0"}</h3>
                <span className="text-[10px] text-primary font-semibold flex items-center gap-0.5 truncate">
                  Ativos no Inbox
                </span>
              </CardContent>
            </Card>

            <Card
              className="glass-card metric-card rounded-xl border-border/70 hover:border-primary/50 transition-all duration-200 cursor-pointer hover-lift select-none"
              onClick={() => navigate('/contacts')}
            >
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Conversas no Período</p>
                  <span className="h-2 w-2 rounded-full bg-primary" />
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-black">{safeAnalyticsViewModel.kpis[3]?.value || "0"}</h3>
                <span className="text-[10px] text-primary font-semibold flex items-center gap-0.5 truncate">
                  {safeAnalyticsViewModel.baseTotalLabel
                    ? `Base CRM: ${safeAnalyticsViewModel.baseTotalLabel} contatos`
                    : "No período selecionado"}
                </span>
              </CardContent>
            </Card>

            <Card
              className="glass-card metric-card rounded-xl border-border/70 hover:border-emerald-500/50 transition-all duration-200 cursor-pointer hover-lift select-none"
              onClick={() => navigate('/inbox')}
            >
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Taxa de Conversão</p>
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-black text-emerald-400">
                  {conversionRateDisplay}
                </h3>
                <span className="text-[10px] text-emerald-400 font-semibold truncate block">
                  {closedCount > 0 ? `${closedCount} de ${totalConversationsCount} leads` : "Fechamento de vendas"}
                </span>
              </CardContent>
            </Card>

            <Card
              className="glass-card metric-card rounded-xl border-border/70 hover:border-amber-500/50 transition-all duration-200 cursor-pointer hover-lift select-none"
              onClick={() => navigate('/inbox')}
            >
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Leads em Decisão</p>
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-black text-amber-400">
                  {hotCount}
                </h3>
                <span className="text-[10px] text-amber-400/90 font-medium truncate block">
                  {hotCount > 0 ? `${hotCount} em negociação` : "Negociação & proposta"}
                </span>
              </CardContent>
            </Card>

            <Card
              className="glass-card metric-card rounded-xl border-border/70 hover:border-emerald-500/50 transition-all duration-200 cursor-pointer hover-lift select-none"
              onClick={() => navigate('/ai')}
            >
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Automação IA</p>
                  <span className="h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-black">{safeAnalyticsViewModel.kpis[2]?.value || "—"}</h3>
                <span className="text-[10px] text-success font-semibold flex items-center gap-0.5 truncate">
                  Participação nas mensagens
                </span>
              </CardContent>
            </Card>

            <Card
              className="glass-card metric-card rounded-xl border-border/70 hover:border-primary/50 transition-all duration-200 cursor-pointer hover-lift select-none"
              onClick={() => navigate('/settings?tab=diagnostics')}
            >
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Infra & WebSocket</p>
                  <Badge variant="secondary" className={`rounded-full border px-1.5 py-0 text-[8px] font-bold uppercase tracking-wider ${toneClasses(viewModel.overviewCards?.[1]?.tone ?? "offline")}`}>
                    {viewModel.overviewCards?.[1]?.badgeLabel ?? "OFFLINE"}
                  </Badge>
                </div>
                <h3 className="font-display text-lg sm:text-xl font-black truncate">{viewModel.overviewCards?.[1]?.value ?? "Offline"}</h3>
                <span className="text-[10px] text-muted-foreground truncate block">
                  {viewModel.overviewCards?.[2]?.value ?? "0"} canais conectados
                </span>
              </CardContent>
            </Card>
          </div>

          {/* MAIN EXECUTIVE DASHBOARD GRID: 12 Columns, Harmonious Single-Screen Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
            {/* Left Column (7 cols): Activity Flow + Volumetry + Closing Esteira */}
            <div className="lg:col-span-7 flex flex-col gap-3.5">
              {/* Row 1: Activity Flow & Volumetry Charts Side-by-Side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Activity Flow */}
                <Card className="glass-card rounded-2xl border-border/70 hover-lift h-[245px] sm:h-[255px] flex flex-col">
                  <CardHeader className="py-2 px-3 border-b border-border/40 shrink-0">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-widest flex items-center gap-1.5 text-muted-foreground">
                      <Clock weight="bold" className="h-3.5 w-3.5 text-primary" /> Fluxo de Atividade Comercial
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex-1 p-2 min-h-0">
                    {safeAnalyticsViewModel.chartData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={safeAnalyticsViewModel.chartData}>
                          <defs>
                            <linearGradient id="colorMsgs" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                              <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                          <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={9} axisLine={false} tickLine={false} />
                          <YAxis stroke="hsl(var(--muted-foreground))" fontSize={9} axisLine={false} tickLine={false} />
                          <RechartsTooltip contentStyle={tooltipStyle} itemStyle={{ fontSize: "11px" }} />
                          <Area type="monotone" dataKey="msgs" name="Atendimentos" stroke="hsl(var(--primary))" fillOpacity={1} fill="url(#colorMsgs)" strokeWidth={2} />
                          <Area type="monotone" dataKey="ai" name="Respostas IA" stroke="#0ea5e9" fill="transparent" strokeWidth={2} strokeDasharray="4 4" />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center text-center p-3">
                        <Clock className="h-6 w-6 text-muted-foreground/40 mb-1" weight="duotone" />
                        <p className="text-xs font-semibold text-foreground">Sem atividade no período</p>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Volumetry By Hour */}
                <Card className="glass-card rounded-2xl border-border/70 hover-lift h-[245px] sm:h-[255px] flex flex-col">
                  <CardHeader className="py-2 px-3 border-b border-border/40 shrink-0 flex flex-row items-center justify-between">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-widest flex items-center gap-1.5 text-muted-foreground">
                      <ChartBar className="h-3.5 w-3.5 text-primary" /> Volumetria por Bloco de Horários
                    </CardTitle>
                    {selectedHourBlock && (
                      <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-primary/40 text-primary">
                        {selectedHourBlock.block}: {selectedHourBlock.volume} leads
                      </Badge>
                    )}
                  </CardHeader>
                  <CardContent className="flex-1 p-2 min-h-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={viewModel.commercialMetrics?.hourlyData || []}
                        margin={{ top: 12, right: 8, left: -16, bottom: 0 }}
                        onClick={(data) => {
                          if (data && data.activePayload && data.activePayload[0]) {
                            setSelectedHourBlock(data.activePayload[0].payload);
                          }
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis
                          dataKey="block"
                          interval={0}
                          tickFormatter={(value: string) => String(value || "").replace(/\s*\(.*/, "")}
                          stroke="hsl(var(--muted-foreground))"
                          fontSize={9}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={9} axisLine={false} tickLine={false} />
                        <RechartsTooltip cursor={{ fill: "hsl(var(--muted)/0.25)" }} contentStyle={tooltipStyle} />
                        <Bar
                          dataKey="volume"
                          name="Contatos"
                          fill="#10b981"
                          radius={[4, 4, 0, 0]}
                        >
                          <LabelList dataKey="volume" position="top" fill="hsl(var(--foreground))" fontSize={10} fontWeight="bold" />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>

              {/* Row 2: Esteira Comercial (Fechamentos & Negociações) */}
              <Card className="glass-card rounded-2xl border-border/70 hover-lift flex flex-col h-[255px] sm:h-[265px] overflow-hidden">
                <CardHeader className="py-2.5 px-3.5 border-b border-border/50 shrink-0 flex flex-row items-center justify-between">
                  <CardTitle className="text-[11px] font-bold uppercase tracking-widest flex items-center gap-2 text-muted-foreground">
                    <CheckCircle weight="bold" className="h-3.5 w-3.5 text-success" /> Esteira Comercial (Fechamentos & Negociações)
                  </CardTitle>
                  <span className="text-[10px] text-muted-foreground font-semibold">{closingLeads.length} leads qualificados</span>
                </CardHeader>
                <CardContent className="p-0 overflow-y-auto flex-1 scrollbar-thin">
                  {closingLeads.length === 0 ? (
                    <div className="flex flex-col items-center justify-center p-6 text-center">
                      <CheckCircle className="h-6 w-6 text-muted-foreground/40 mb-1" weight="duotone" />
                      <p className="text-xs text-muted-foreground">Nenhum lead em fase final de funil no período selecionado.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-border/20">
                      {closingLeads.map((lead) => (
                        <div key={`closing-${lead.id}`} className="px-3.5 py-2 flex items-center justify-between hover:bg-card/50 transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center text-primary text-[10px] font-bold shrink-0">
                              {(lead.contactName || lead.phone || "L").slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground truncate">{lead.contactName || lead.phone}</p>
                              <p className="text-[9px] text-muted-foreground font-mono truncate">{lead.phone}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Badge variant="outline" className={`text-[8px] rounded-full px-1.5 py-0 capitalize ${(isLeadClosed(lead) || ["closed", "won"].includes(String(lead.status || "").toLowerCase())) ? 'bg-success/10 text-success border-success/20' : 'bg-warning/10 text-warning border-warning/20'}`}>
                              {(isLeadClosed(lead) || ["closed", "won"].includes(String(lead.status || "").toLowerCase())) ? 'Fechado' : 'Negociação'}
                            </Badge>
                            <Button size="sm" variant="secondary" className="h-6 text-[9px] px-2 rounded-md" onClick={() => navigate(`/inbox?chatId=${lead.phone}`)}>
                              Abrir
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Right Column (5 cols): Temperature Donut + Real AI Usage */}
            <div className="lg:col-span-5 flex flex-col gap-3.5">
              {/* Temperature Donut — Horizontal Executive Split (Zero Clipping) */}
              <Card className="glass-card rounded-2xl border-border/70 hover-lift h-[245px] sm:h-[255px] flex flex-col">
                {(() => {
                  const total = (safeAnalyticsViewModel.tempDistribution as any[]).reduce(
                    (acc: number, cur: any) => acc + (cur.value || 0),
                    0
                  );
                  const hotVal = safeAnalyticsViewModel.tempDistribution[0]?.value || 0;
                  const warmVal = safeAnalyticsViewModel.tempDistribution[1]?.value || 0;
                  const coldVal = safeAnalyticsViewModel.tempDistribution[2]?.value || 0;
                  const hotPct = total > 0 ? Math.round((hotVal / total) * 100) : 0;
                  const warmPct = total > 0 ? Math.round((warmVal / total) * 100) : 0;
                  const coldPct = total > 0 ? Math.round((coldVal / total) * 100) : 0;
                  const totalLabel =
                    total > 0
                      ? String(total)
                      : safeAnalyticsViewModel.totalLeadsLabel && safeAnalyticsViewModel.totalLeadsLabel !== "0"
                        ? safeAnalyticsViewModel.totalLeadsLabel
                        : "0";
                  const pieData =
                    total > 0
                      ? safeAnalyticsViewModel.tempDistribution
                      : [{ name: "Sem dados", value: 1, color: "rgba(148, 163, 184, 0.2)" }];
                  const tiers = [
                    {
                      label: "Quente",
                      hint: "Decisão / Compra",
                      val: hotVal,
                      pct: hotPct,
                      color: "#f43f5e",
                      gradient: "from-rose-500 to-red-600",
                      textClass: "text-rose-400",
                      bgClass: "bg-rose-500/10 border-rose-500/30",
                      segment: "lead_quente",
                    },
                    {
                      label: "Morno",
                      hint: "Engajados / Cotação",
                      val: warmVal,
                      pct: warmPct,
                      color: "#f59e0b",
                      gradient: "from-amber-400 to-orange-500",
                      textClass: "text-amber-400",
                      bgClass: "bg-amber-500/10 border-amber-500/30",
                      segment: "lead_morno",
                    },
                    {
                      label: "Frio",
                      hint: "Reativar / Base Antiga",
                      val: coldVal,
                      pct: coldPct,
                      color: "#0284c7",
                      gradient: "from-sky-400 to-blue-600",
                      textClass: "text-sky-400",
                      bgClass: "bg-sky-500/10 border-sky-500/30",
                      segment: "lead_frio",
                    },
                  ];

                  return (
                    <>
                      <CardHeader className="py-2.5 px-3.5 border-b border-border/40 shrink-0 flex flex-row items-center justify-between">
                        <CardTitle className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                          <ChartBar weight="bold" className="h-3.5 w-3.5 text-primary" /> Temperatura da Base de Leads
                        </CardTitle>
                        <span className="text-[10px] font-mono text-muted-foreground bg-secondary/50 px-2 py-0.5 rounded-md border border-border/50">
                          {totalLabel} leads na base
                        </span>
                      </CardHeader>
                      <CardContent className="flex-1 flex items-center gap-4 px-4 py-2.5 min-h-0">
                        {/* Unclipped Square Donut Stage */}
                        <div className="w-[116px] h-[116px] shrink-0 relative flex items-center justify-center">
                          <ResponsiveContainer width={116} height={116}>
                            <PieChart margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
                              <Pie
                                data={pieData}
                                cx="50%"
                                cy="50%"
                                innerRadius={33}
                                outerRadius={47}
                                cornerRadius={4}
                                paddingAngle={total > 0 ? 3 : 0}
                                dataKey="value"
                                stroke="none"
                              >
                                {pieData.map((entry: any, index: number) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                              {total > 0 && <RechartsTooltip />}
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-xl font-extrabold font-display leading-none text-foreground">
                              {totalLabel}
                            </span>
                            <span className="text-[8px] text-muted-foreground uppercase font-bold tracking-wider mt-0.5">
                              Leads Base
                            </span>
                          </div>
                        </div>

                        {/* Thermal Distribution Progress Rows */}
                        <div className="flex-1 min-w-0 flex flex-col justify-center gap-2">
                          {tiers.map((tier) => (
                            <div
                              key={tier.label}
                              className="group/tier space-y-1 cursor-pointer rounded-lg p-1 -mx-1 hover:bg-secondary/40 transition-colors"
                              onClick={() => navigate(`/contacts?segment=${tier.segment}`)}
                              title={`Filtrar leads ${tier.label.toLowerCase()} no CRM`}
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] leading-none">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    className="h-2 w-2 rounded-full shrink-0 group-hover/tier:scale-125 transition-transform"
                                    style={{ backgroundColor: tier.color, boxShadow: `0 0 8px ${tier.color}80` }}
                                  />
                                  <span className={cn("font-bold", tier.textClass)}>{tier.label}</span>
                                  <span className="text-[9px] text-muted-foreground hidden sm:inline truncate">
                                    • {tier.hint}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 font-mono">
                                  <span className="text-[10px] font-bold text-muted-foreground px-1.5 py-0.2 rounded bg-secondary/80 border border-border/40">
                                    {tier.val} leads
                                  </span>
                                  <span className="text-[11px] font-bold text-foreground">
                                    {tier.pct}%
                                  </span>
                                </div>
                              </div>
                              <div className="h-2 w-full rounded-full bg-secondary/80 overflow-hidden border border-border/30">
                                <div
                                  className={cn("h-full rounded-full transition-all duration-500 bg-gradient-to-r", tier.gradient)}
                                  style={{
                                    width: `${total > 0 ? Math.max(tier.pct, tier.val > 0 ? 6 : 0) : 0}%`,
                                    boxShadow: tier.val > 0 ? `0 0 10px ${tier.color}80` : "none",
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </>
                  );
                })()}
              </Card>

              {/* Real AI Usage */}
              <Card className="glass-card rounded-2xl border-border/70 hover-lift h-[255px] sm:h-[265px] flex flex-col justify-between">
                <CardHeader className="py-2.5 px-3.5 border-b border-border/40 shrink-0 flex flex-row items-center justify-between">
                  <CardTitle className="text-[11px] font-bold uppercase tracking-widest flex items-center gap-1.5 text-muted-foreground">
                    <Brain weight="bold" className="h-3.5 w-3.5 text-primary" /> Uso Real da IA
                  </CardTitle>
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-emerald-500/30 text-emerald-400 bg-emerald-500/10 font-mono">
                    {activeModelName}
                  </Badge>
                </CardHeader>
                <CardContent className="p-3.5 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-secondary/40 border border-border/40 flex flex-col justify-between">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Tokens Hoje</p>
                      <p className="text-xl sm:text-2xl font-black font-display text-foreground mt-0.5">{tokensPeriodFormatted}</p>
                      <p className="text-[9px] text-muted-foreground truncate">{tokensSubtitle}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-secondary/40 border border-border/40 flex flex-col justify-between">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Memória Operacional</p>
                      <p className="text-sm sm:text-base font-bold font-display text-emerald-400 mt-0.5">{memoryFactsCount.toLocaleString('pt-BR')} fatos gravados</p>
                      <p className="text-[9px] text-muted-foreground truncate">memória de longo prazo</p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[10px] font-bold text-muted-foreground">
                      <span>Automação IA</span>
                      <span className="text-foreground font-mono">{participationLabel}</span>
                    </div>
                    <div className="h-2 rounded-full bg-secondary/80 border border-border/30 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, Math.max(0, parseInt(participationLabel, 10) || 0))}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/30">
                    <span className="text-[10px] text-muted-foreground truncate">Expediente comercial integrado</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => navigate("/ai?tab=flows")}
                      className="h-6 text-[10px] px-2 text-primary hover:text-primary hover:bg-primary/10 gap-1 rounded-md"
                    >
                      <Clock className="h-3 w-3" />
                      Horários
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* HUB 2: MAPA & INTELIGÊNCIA DE CONVERSAS                                  */}
      {/* Unifica o Mapa Interativo + Análise Geográfica de Conversas em 1 Hub     */}
      {/* ========================================================================= */}
      {(activeTab === "map" || activeTab === "conversations") && (
        <div className="space-y-3.5 animate-in fade-in-0 duration-300">
          {/* Top Geo Summary Row (4 Uncapped KPIs - Regions interactive directly on map) */}
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5 sm:grid-cols-4">
            <Card className="glass-card metric-card rounded-xl border-border/70 hover-lift">
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Total Mapeado</p>
                <h3 className="font-display text-xl sm:text-2xl font-black text-foreground">{viewModel.map.summaryCards[0]?.value ?? "0"}</h3>
                <span className="text-[10px] text-primary font-semibold">GPS, Rua, CEP, Cidade e DDD</span>
              </CardContent>
            </Card>

            <Card className="glass-card metric-card rounded-xl border-border/70 hover-lift">
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Leads Totais</p>
                <h3 className="font-display text-xl sm:text-2xl font-black text-cyan-400">
                  {viewModel.map.totalBaseLeads?.toLocaleString("pt-BR") ?? viewModel.map.summaryCards[3]?.value ?? "0"}
                </h3>
                <span className="text-[10px] text-cyan-400/80 font-semibold">Base completa sem limite</span>
              </CardContent>
            </Card>

            <Card className="glass-card metric-card rounded-xl border-border/70 hover-lift">
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Estados Ativos</p>
                <h3 className="font-display text-xl sm:text-2xl font-black text-emerald-400">{viewModel.map.summaryCards[1]?.value ?? "0"}</h3>
                <span className="text-[10px] text-emerald-400/80 font-semibold">Estados com interações</span>
              </CardContent>
            </Card>

            <Card className="glass-card metric-card rounded-xl border-border/70 hover-lift">
              <CardContent className="space-y-0.5 p-2.5 sm:p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">DDDs Identificados</p>
                <h3 className="font-display text-xl sm:text-2xl font-black text-blue-400">{viewModel.map.summaryCards[2]?.value ?? "0"}</h3>
                <span className="text-[10px] text-muted-foreground">Códigos de área ativos</span>
              </CardContent>
            </Card>
          </div>

          {/* Main Interactive Map & Lateral Intelligence Panel (Responsive Desktop & Mobile) */}
          <div
            data-testid="dashboard-map-grid"
            className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.7fr)_390px] xl:items-stretch xl:h-[clamp(540px,calc(100vh-235px),680px)]"
          >
            {/* Map Column */}
            <Card className="glass-card overflow-hidden rounded-2xl border-border/70 bg-card/85 flex flex-col xl:h-full xl:min-h-0">
              <CardHeader className="flex flex-col gap-2 border-b border-border/70 lg:flex-row lg:items-center lg:justify-between py-2.5 px-3.5 shrink-0">
                <div className="min-w-0">
                  <CardTitle className="font-display flex items-center gap-1.5 text-sm sm:text-base font-bold">
                    <MapPin className="h-4 w-4 text-primary shrink-0" weight="duotone" />
                    <span className="truncate">{viewModel.map.title}</span>
                  </CardTitle>
                  <p className="text-[11px] text-muted-foreground">{viewModel.map.description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onRecalculateGeo && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={recalculatingGeo}
                      className="rounded-lg h-7 text-xs px-2.5 whitespace-nowrap border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
                      onClick={onRecalculateGeo}
                    >
                      <ArrowClockwise className={`h-3 w-3 ${recalculatingGeo ? "animate-spin" : ""}`} />
                      {recalculatingGeo ? "Recalculando..." : "Recalcular Mapa"}
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className="rounded-lg h-7 text-xs px-2.5 whitespace-nowrap" onClick={handleResetFilters}>
                    <ArrowClockwise className="h-3 w-3" />
                    Resetar Filtros
                  </Button>
                  <Button variant="outline" size="sm" className="rounded-lg h-7 text-xs px-2.5 whitespace-nowrap" onClick={handleCenterBrazil}>
                    <MapPin className="h-3 w-3" />
                    Centralizar Brasil
                  </Button>
                  <Button variant="outline" size="sm" className="rounded-lg h-7 text-xs px-2.5 whitespace-nowrap" onClick={onExportMap}>
                    <Export className="h-3 w-3" />
                    CSV
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0 relative flex-1 min-h-[340px] sm:min-h-[420px] lg:min-h-[460px] xl:min-h-0">
                <div data-testid="dashboard-map-viewport" className="absolute inset-0 h-full w-full isolate z-0">
                  <LeafletMapContainer
                    center={mapCenter}
                    zoom={mapZoom}
                    minZoom={3}
                    preferCanvas={true}
                    attributionControl={false}
                    className="h-full w-full bg-background"
                    worldCopyJump
                  >
                    <LeafletTileLayer
                      url="https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}"
                      className="google-map-tiles"
                    />
                    <ChangeView center={mapCenter} zoom={mapZoom} />
                    <MapZoomTracker onZoomChange={setLiveZoom} />
                    <MapResizeController activeTab={activeTab} />

                    {(() => {
                      const activeRegionName =
                        selectedGeoFilter.type === "region"
                          ? selectedGeoFilter.value
                          : selectedGeoFilter.type === "state" && selectedGeoFilter.value
                          ? BRAZIL_STATE_TO_REGION[selectedGeoFilter.value] || null
                          : null;
                      const regionPolygon = activeRegionName ? BRAZIL_REGION_POLYGONS[activeRegionName] : null;
                      const activeRegionColor = activeRegionName ? getRegionColor(activeRegionName) : null;

                      return (
                        <>
                          {hasMappedRows && regionPolygon && activeRegionColor && (
                            <LeafletPolygon
                              key={`region-cutout-${activeRegionName}`}
                              positions={regionPolygon}
                              pathOptions={{
                                color: activeRegionColor,
                                fillColor: activeRegionColor,
                                fillOpacity: 0.2,
                                weight: 2.5,
                              }}
                            />
                          )}

                          {hasMappedRows && liveZoom <= 5 && !selectedGeoFilter.value && viewModel.map.regionRows.map((reg) => {
                            if (!reg.lat || !reg.lng) return null;
                            const regColor = getRegionColor(reg.label);
                            return (
                              <LeafletMarker
                                key={`region-pill-${reg.id}`}
                                position={[reg.lat, reg.lng]}
                                icon={regionPillIcon(reg.label, reg.count, regColor, false)}
                                zIndexOffset={400}
                                eventHandlers={{
                                  click: () => {
                                    setSelectedGeoFilter({ type: "region", value: reg.label });
                                    setMapCenter([reg.lat, reg.lng]);
                                    setMapZoom(6);
                                    setLiveZoom(6);
                                    setVisibleLeadsCount(100);
                                  },
                                }}
                              />
                            );
                          })}

                          {hasMappedRows && activeRegionName && liveZoom >= 5 && viewModel.map.stateRows
                            .filter((st) => {
                              const code = st.id.replace("state-", "");
                              return BRAZIL_STATE_TO_REGION[code] === activeRegionName && st.lat && st.lng;
                            })
                            .map((st) => {
                              const code = st.id.replace("state-", "");
                              const stColor = getRegionColor(activeRegionName);
                              return (
                                <LeafletMarker
                                  key={`state-badge-${st.id}`}
                                  position={[st.lat, st.lng]}
                                  icon={stateBadgeIcon(code, st.count, stColor)}
                                  zIndexOffset={450}
                                  eventHandlers={{
                                    click: () => {
                                      setSelectedGeoFilter({ type: "state", value: code });
                                      setMapCenter([st.lat!, st.lng!]);
                                      setMapZoom(7);
                                      setLiveZoom(7);
                                      setVisibleLeadsCount(100);
                                    },
                                  }}
                                />
                              );
                            })}

                          {hasMappedRows && filteredLeadPins.map((pin) => {
                            const isSelected = selectedLead?.id === pin.id || (selectedLead?.phone && selectedLead.phone === pin.phone);
                            const pointColor = precisionPointColor(pin.precision, activeRegionColor);
                            const isHighPrecision = pin.precision === "gps" || pin.precision === "street" || pin.precision === "cep";
                            const baseRadius = liveZoom <= 5 ? (isHighPrecision ? 4.5 : 3.2) : liveZoom <= 8 ? (isHighPrecision ? 6.5 : 4.8) : (isHighPrecision ? 8 : 6);
                            return (
                              <LeafletCircleMarker
                                key={pin.id}
                                center={[pin.lat, pin.lng]}
                                radius={isSelected ? baseRadius + 2.5 : baseRadius}
                                pathOptions={{
                                  color: isSelected ? "#ffffff" : activeRegionColor || pointColor,
                                  fillColor: pointColor,
                                  fillOpacity: isSelected ? 0.95 : liveZoom <= 5 ? 0.72 : 0.9,
                                  weight: isSelected ? 2 : 1.2,
                                }}
                                eventHandlers={{
                                  click: () => {
                                    handleLeadSelect(pin);
                                  },
                                }}
                              >
                                <Popup>
                                  <div className="space-y-1 p-1 text-xs">
                                    <p className="font-bold">{pin.name}</p>
                                    <p className="text-[10px] text-muted-foreground">{pin.phone}</p>
                                    <p className="text-[10px] truncate max-w-[170px]">{pin.address}</p>
                                    <div className="flex flex-wrap items-center gap-1 mt-1">
                                      <span className="inline-block text-[8px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-primary/15 text-primary">
                                        {pin.funnelStage}
                                      </span>
                                      <span className={`inline-block text-[8px] uppercase tracking-wide px-1.5 py-0.5 rounded border ${formatPrecisionBadge(pin.precision).className}`}>
                                        {formatPrecisionBadge(pin.precision).label}
                                      </span>
                                    </div>
                                  </div>
                                </Popup>
                              </LeafletCircleMarker>
                            );
                          })}
                        </>
                      );
                    })()}

                    {hasMappedRows && selectedLead && Number.isFinite(selectedLead.lat) && Number.isFinite(selectedLead.lng) && (selectedLead.lat !== 0 || selectedLead.lng !== 0) && (
                      <LeafletMarker
                        key={`selected-${selectedLead.id}`}
                        position={[selectedLead.lat, selectedLead.lng]}
                        icon={leadMarkerIcon(selectedLead.funnelStage, true)}
                        zIndexOffset={1000}
                      />
                    )}
                  </LeafletMapContainer>

                  {!hasMappedRows && (
                    <div className="pointer-events-none absolute inset-0 z-[900] flex items-center justify-center p-4">
                      <div className="pointer-events-auto max-w-md rounded-2xl border border-border/70 bg-card/90 px-5 py-4 text-center shadow-xl backdrop-blur-md">
                        <WarningCircle className="mx-auto mb-2 h-7 w-7 text-amber-400" weight="duotone" />
                        <p className="text-sm font-bold text-foreground">{viewModel.map.emptyTitle}</p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{viewModel.map.emptyDescription}</p>
                        {dateRange !== "all" && (
                          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                            {dateRange !== "30days" && (
                              <Button size="sm" variant="outline" className="h-7 rounded-lg text-xs" onClick={() => onDateRangeChange("30days" as any)}>
                                Ver últimos 30 dias
                              </Button>
                            )}
                            <Button size="sm" className="h-7 rounded-lg text-xs" onClick={() => onDateRangeChange("all" as any)}>
                              Ver período Geral
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Interactive Lead Detail Drawer (Overlay inside the map container) */}
                  {hasMappedRows && selectedLead && (
                    <div className="absolute bottom-3 left-3 right-3 z-[1000] max-h-[220px] overflow-y-auto md:max-h-none rounded-2xl border border-emerald-500/40 bg-card/95 p-3.5 shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom duration-300 md:left-3 md:right-auto md:w-[340px]">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_#00ff88]"></span>
                          <p className="font-display font-bold text-foreground text-sm">{selectedLead.name}</p>
                        </div>
                        <button onClick={() => setSelectedLead(null)} className="text-muted-foreground hover:text-foreground">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="text-[10px] text-muted-foreground font-mono">{selectedLead.phone}</p>

                      <div className="mt-2.5 space-y-1.5 text-xs">
                        <div className="rounded-xl bg-background/55 border border-border/40 p-2">
                          <span className="font-bold text-muted-foreground uppercase text-[9px] block tracking-wide">Endereço:</span>
                          <span className="text-foreground mt-0.5 block">{selectedLead.address}</span>
                        </div>
                        <div className="rounded-xl bg-background/55 border border-border/40 p-2 space-y-0.5">
                          <span className="font-bold text-muted-foreground uppercase text-[9px] block tracking-wide">Origem Geográfica:</span>
                          <div className="text-foreground/90 italic flex gap-1.5 items-start">
                            <MapPin className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" weight="duotone" />
                            <span className="text-[10px] leading-relaxed">
                              {selectedLead.address}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 pt-2.5 border-t border-border/20">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[9px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-primary/10 text-primary capitalize">
                            Funil: {selectedLead.funnelStage}
                          </span>
                          <span className={`text-[9px] uppercase font-bold tracking-wider px-2 py-0.5 rounded border ${formatPrecisionBadge(selectedLead.precision).className}`}>
                            {formatPrecisionBadge(selectedLead.precision).label}
                          </span>
                        </div>
                        <Button
                          size="sm"
                          className="gap-1.5 rounded-xl text-xs h-7 px-3 bg-emerald-600 hover:bg-emerald-500 text-white"
                          onClick={() => navigate(`/inbox?chatId=${selectedLead.phone}`)}
                        >
                          <Chat className="h-3.5 w-3.5" />
                          Ver no Inbox
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Sidebar Column (Leads list or geography lists) */}
            <div className="space-y-2.5 flex flex-col xl:h-full xl:min-h-0">
              {/* Tab Selector inside Sidebar */}
              {/* Unified Single-Line Panel Switch + Precision Filter */}
              <Card className="glass-card rounded-xl border-border/70 hover-lift p-1 shrink-0">
                <div className="flex items-center justify-between gap-1 rounded-lg bg-background/40 p-0.5">
                  <div className="grid grid-cols-2 gap-1 flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => setRightPanelTab("geography")}
                      className={`rounded-md py-1.5 px-2 text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 whitespace-nowrap truncate ${
                        rightPanelTab === "geography"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span>Geografia ({mapRows.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightPanelTab("leads")}
                      className={`rounded-md py-1.5 px-2 text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 whitespace-nowrap truncate ${
                        rightPanelTab === "leads"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <User className="h-3.5 w-3.5 shrink-0" />
                      <span>Leads ({filteredRegionalLeads.length})</span>
                    </button>
                  </div>
                  <select
                    data-testid="map-precision-filters"
                    aria-label="Filtrar precisão no mapa"
                    value={selectedPrecisionFilter}
                    onChange={(e) => {
                      setSelectedPrecisionFilter(e.target.value as "all" | "exact" | "city" | "ddd");
                      setVisibleLeadsCount(100);
                    }}
                    className="h-7 shrink-0 rounded-md border border-border/60 bg-card px-2 text-[11px] font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500/50 cursor-pointer"
                  >
                    <option value="all">Todos</option>
                    <option value="exact">GPS / End.</option>
                    <option value="city">Cidade</option>
                    <option value="ddd">DDD</option>
                  </select>
                </div>
              </Card>

              {/* Active Geo Filter Warning */}
              {selectedGeoFilter.value && (
                <div className="bg-primary/10 border border-primary/20 rounded-xl px-3 py-1.5 flex items-center justify-between text-xs text-foreground shrink-0">
                  <span className="font-medium flex items-center gap-1.5">
                    <CheckCircle className="h-3.5 w-3.5 text-primary" weight="fill" />
                    Filtrado por: <strong className="text-primary">{selectedGeoFilter.value}</strong>
                  </span>
                  <button
                    onClick={() => {
                      setSelectedGeoFilter({ type: null, value: null });
                      setMapCenter(BASE_CENTER);
                      setMapZoom(4);
                      setLiveZoom(4);
                    }}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Geography & Rankings Panel */}
              {rightPanelTab === "geography" && (
                <div className="space-y-2 flex-1 flex flex-col min-h-0">
                  <Card className="glass-card rounded-xl border-border/70 hover-lift p-1 shrink-0">
                    <div className="grid grid-cols-4 gap-1 rounded-lg bg-background/40 p-0.5">
                      {viewModel.map.scopes.map((scope) => (
                        <button
                          key={scope.id}
                          type="button"
                          onClick={() => onMapScopeChange(scope.id)}
                          className={`rounded-md py-1 px-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                            activeMapScope === scope.id
                              ? "bg-card text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {scope.label}
                        </button>
                      ))}
                    </div>
                  </Card>

                  <Card className="glass-card rounded-2xl border-border/70 hover-lift flex-1 overflow-y-auto max-h-[360px] min-h-[220px] xl:max-h-none xl:min-h-0 scrollbar-thin">
                    <CardContent className="space-y-1.5 p-2.5">
                      {mapRows.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-6 text-center">Sem dados para o escopo atual.</p>
                      ) : (
                        mapRows.map((row) => (
                          <button
                            key={row.id}
                            type="button"
                            onClick={() => handleGeoRowClick(row)}
                            className="w-full rounded-xl border border-border/70 bg-background/20 px-3 py-2 text-left transition-colors hover:bg-card/75"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div>
                                <p className="font-bold text-foreground">{row.label}</p>
                                <p className="text-[10px] text-muted-foreground">{row.meta}</p>
                              </div>
                              <div className="text-right">
                                <p className="font-semibold text-foreground">{row.count} {row.count === 1 ? "lead" : "leads"}</p>
                                <p className="text-[10px] text-muted-foreground">{row.share}%</p>
                              </div>
                            </div>
                            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted/60">
                              <div className="h-full rounded-full bg-emerald-400 shadow-[0_0_8px_#00ff88]" style={{ width: `${Math.max(row.share, 4)}%` }} />
                            </div>
                          </button>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* Regional Leads Panel */}
              {rightPanelTab === "leads" && (
                <Card className="glass-card rounded-2xl border-border/70 hover-lift flex-1 flex flex-col overflow-hidden max-h-[380px] min-h-[240px] xl:max-h-none xl:min-h-0">
                  <div className="p-2.5 border-b border-border/50 shrink-0">
                    <div className="relative">
                      <Input
                        value={leadSearchQuery}
                        onChange={(e) => setLeadSearchQuery(e.target.value)}
                        placeholder="Buscar leads por nome ou telefone..."
                        className="rounded-lg h-8 text-xs pl-8 pr-3 bg-background/50"
                      />
                      <MagnifyingGlass className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                  </div>
                  <div className="p-2.5 space-y-1.5 overflow-y-auto flex-1 scrollbar-thin">
                    {filteredRegionalLeads.length === 0 ? (
                      <p className="text-center text-xs text-muted-foreground py-8">Nenhum lead encontrado.</p>
                    ) : (
                      <>
                        {filteredRegionalLeads.slice(0, visibleLeadsCount).map((lead) => {
                          const isSelected = selectedLead?.id === lead.pinId ||
                            selectedLead?.id === `lead-pin-${lead.id}` ||
                            (selectedLead?.phone && selectedLead.phone === lead.phone);
                          return (
                            <div
                              key={`lead-row-${lead.id}`}
                              onClick={() => handleLeadSelect(lead)}
                              className={`w-full rounded-xl border p-2.5 transition-all flex items-start gap-2 cursor-pointer select-none group ${
                                isSelected
                                  ? "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.25)]"
                                  : "border-border/60 bg-background/20 hover:bg-card/75 hover:border-emerald-500/50"
                              }`}
                            >
                              <div className={`h-7 w-7 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 transition-colors ${
                                isSelected ? "bg-emerald-500 text-white shadow-[0_0_8px_#10b981]" : "bg-primary/10 text-primary group-hover:bg-primary/20"
                              }`}>
                                {lead.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1">
                                  <h4 className={`font-bold text-xs truncate transition-colors ${isSelected ? "text-emerald-400 font-black" : "text-foreground"}`}>
                                    {lead.name}
                                  </h4>
                                  <div className="flex items-center gap-1">
                                    <span
                                      title="Focar e ver no mapa"
                                      className="h-5 px-1.5 rounded-md text-[9px] font-medium flex items-center gap-0.5 text-emerald-400 bg-emerald-500/10 group-hover:bg-emerald-500/20 transition-colors"
                                    >
                                      <MapPin className="h-2.5 w-2.5" />
                                      Ver no Mapa
                                    </span>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-5 text-[9px] px-1.5 rounded-md text-primary hover:text-primary hover:bg-primary/10"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        navigate(`/inbox?chatId=${lead.phone}`);
                                      }}
                                    >
                                      Inbox
                                    </Button>
                                  </div>
                                </div>
                                <p className="text-[9px] text-muted-foreground font-mono">{lead.phone}</p>
                                <div className="flex items-center justify-between gap-1 mt-1 pt-1 border-t border-border/10">
                                  <span className="text-[8px] font-bold uppercase tracking-wider text-muted-foreground">
                                    Funil: {lead.funnelStage}
                                  </span>
                                  <Badge variant="outline" className={`text-[8px] rounded-full px-1.5 py-0 capitalize ${
                                    isSelected ? "border-emerald-500/50 text-emerald-400 font-semibold" : ""
                                  }`}>
                                    {lead.city ? `${lead.city} • ${lead.state}` : `${lead.state} • DDD ${lead.ddd}`}
                                    {lead.cep ? ` • ${lead.cep}` : ""}
                                  </Badge>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {filteredRegionalLeads.length > visibleLeadsCount && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-full h-8 text-xs font-semibold rounded-xl border-border/70"
                            onClick={() => setVisibleLeadsCount((prev) => prev + 100)}
                          >
                            Carregar mais (+{Math.min(100, filteredRegionalLeads.length - visibleLeadsCount)} de {filteredRegionalLeads.length - visibleLeadsCount} restantes)
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ANALYTICS AVANÇADO UNIFICADO TAB */}
      {(["analytics", "reports"] as const).includes(activeTab as any) && (
        <div className="space-y-6 animate-in fade-in-0 duration-300">
          <AnalyticsView loading={false} viewModel={safeAnalyticsViewModel} />
        </div>
      )}
    </div>
  );
}
