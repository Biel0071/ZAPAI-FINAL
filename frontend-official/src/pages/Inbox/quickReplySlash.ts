import type { QuickReplyItem } from "./types";

export type QuickReplySourceFilter = "all" | "whatsapp" | "system";

export interface SlashOption {
  cmd: string;
  desc: string;
  text: string;
  source: "whatsapp" | "system";
  reply: QuickReplyItem;
}

/** Replies with several steps / media must run through the flow executor (banner + pause), never be pasted as text. */
export function needsFlowPreview(item: Pick<QuickReplyItem, "isFlow" | "steps" | "items">): boolean {
  if (item.isFlow) return true;
  if ((item.steps?.length ?? 0) > 1) return true;
  return Boolean(item.items?.some((entry) => entry.type !== "text") || (item.items?.length ?? 0) > 1);
}

export function looksLikeRawJson(value?: string | null): boolean {
  const trimmed = String(value ?? "").trim();
  return (trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"));
}

function extractReadableTextFromJson(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.steps)
        ? parsed.steps
        : Array.isArray(parsed?.items)
          ? parsed.items
          : null;
    if (list) {
      const textItem = list.find((entry: any) => entry && entry.type === "text" && typeof (entry.value ?? entry.text) === "string" && (entry.value ?? entry.text).trim());
      if (textItem) return String(textItem.value ?? textItem.text).trim();
      const captionedItem = list.find((entry: any) => entry && typeof entry.caption === "string" && entry.caption.trim());
      if (captionedItem) return String(captionedItem.caption).trim();
      return list.length > 0 ? `Fluxo sequencial (${list.length} ${list.length === 1 ? "etapa" : "etapas"})` : null;
    }
    if (parsed && typeof parsed === "object") {
      const candidate = parsed.text ?? parsed.content ?? parsed.message ?? parsed.value ?? parsed.caption;
      if (typeof candidate === "string" && candidate.trim() && !looksLikeRawJson(candidate)) {
        return candidate.trim();
      }
      return "Fluxo sequencial";
    }
  } catch {
    return null;
  }
  return null;
}

export function cleanQuickReplyPreviewText(
  item: Pick<QuickReplyItem, "title" | "text" | "isFlow" | "steps" | "items">,
): string {
  const entries = (item.steps?.length ? item.steps : item.items) ?? [];
  const textEntry = entries.find(
    (entry) => entry.type === "text" && typeof entry.value === "string" && entry.value.trim() && !looksLikeRawJson(entry.value),
  );
  if (textEntry) return textEntry.value.trim();

  const rawText = String(item.text ?? "").trim();
  if (rawText && !looksLikeRawJson(rawText)) {
    return rawText;
  }
  if (rawText && looksLikeRawJson(rawText)) {
    const extracted = extractReadableTextFromJson(rawText);
    if (extracted) return extracted;
  }

  if (entries.length > 0) {
    const captionEntry = entries.find((entry) => typeof entry.caption === "string" && entry.caption.trim());
    if (captionEntry?.caption) return captionEntry.caption.trim();
    return `Fluxo sequencial (${entries.length} ${entries.length === 1 ? "etapa" : "etapas"})`;
  }

  if (item.title?.trim() && !looksLikeRawJson(item.title)) {
    return item.title.trim();
  }
  return "Resposta rápida";
}

/** Options for the "/" menu. Only real quick replies are listed (no hardcoded commands). */
export function buildSlashOptions(
  quickReplies: QuickReplyItem[],
  messageInput: string,
  sourceFilter: QuickReplySourceFilter = "all",
): SlashOption[] {
  if (!messageInput.startsWith("/")) return [];
  const needle = messageInput.slice(1).trim().toLowerCase();
  const commandWord = needle.split(/\s+/)[0] || "";
  const scopedReplies = sourceFilter === "all"
    ? quickReplies
    : quickReplies.filter((qr) => (qr.source === "whatsapp" ? "whatsapp" : "system") === sourceFilter);
  const options = scopedReplies.map((qr) => {
    const shortcut = (qr as { shortcut?: string }).shortcut;
    const safeTitle = qr.title && !looksLikeRawJson(qr.title) ? qr.title : "";
    const rawCmdSeed = looksLikeRawJson(qr.text) ? (safeTitle || "atalho") : (qr.text || safeTitle || "atalho");
    const cmd = `/${(shortcut || rawCmdSeed.split(" ").slice(0, 2).join("_"))
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "")}`;
    const fromWhatsapp = (qr as { source?: string }).source === "whatsapp";
    const source: "whatsapp" | "system" = fromWhatsapp ? "whatsapp" : "system";
    const hasJsonEntry = Boolean(qr.items?.some((entry) => looksLikeRawJson(entry.value)));
    const cleanText = needsFlowPreview(qr) || looksLikeRawJson(qr.text) || !qr.text?.trim() || hasJsonEntry
      ? cleanQuickReplyPreviewText(qr)
      : qr.text;
    return { cmd, desc: `${fromWhatsapp ? "WhatsApp" : "ZAI"}: ${qr.category}`, text: cleanText, source, reply: qr };
  });
  if (!needle) return options;
  return options.filter(
    (item) =>
      item.cmd.includes(needle) ||
      item.cmd.replace("/", "").startsWith(commandWord) ||
      item.text.toLowerCase().includes(needle) ||
      item.desc.toLowerCase().includes(needle),
  );
}
