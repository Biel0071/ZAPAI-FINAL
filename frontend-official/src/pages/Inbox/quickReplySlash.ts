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
    const cmd = `/${(shortcut || qr.text.split(" ").slice(0, 2).join("_"))
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "")}`;
    const fromWhatsapp = (qr as { source?: string }).source === "whatsapp";
    const source: "whatsapp" | "system" = fromWhatsapp ? "whatsapp" : "system";
    return { cmd, desc: `${fromWhatsapp ? "WhatsApp Web" : "Sistema"}: ${qr.category}`, text: qr.text, source, reply: qr };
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
