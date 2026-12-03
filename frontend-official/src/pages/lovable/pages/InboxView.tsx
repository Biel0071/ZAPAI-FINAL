import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { cn } from "@/core/lib/utils";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";

export interface InboxViewProps {
  leftPanel: ReactNode;
  centerPanel: ReactNode;
  rightPanel: ReactNode;
  tabletLeadSheet?: ReactNode;
  previewDialog?: ReactNode;
  isMobile?: boolean;
  mobileScreen?: "conversations" | "chat";
  leftPanelCollapsed?: boolean;
  onLeftPanelCollapsedChange?: (collapsed: boolean) => void;
  rightPanelCollapsed?: boolean;
  onRightPanelCollapsedChange?: (collapsed: boolean) => void;
}

export function InboxView({
  leftPanel,
  centerPanel,
  rightPanel,
  tabletLeadSheet,
  previewDialog,
  isMobile = false,
  mobileScreen = "conversations",
  leftPanelCollapsed = false,
  onLeftPanelCollapsedChange,
  rightPanelCollapsed = false,
  onRightPanelCollapsedChange,
}: InboxViewProps) {
  const layoutRef = useRef<HTMLDivElement>(null);
  const contextPanelRef = useRef<ImperativePanelHandle>(null);
  const conversationsPanelRef = useRef<ImperativePanelHandle>(null);
  const [railSize, setRailSize] = useState(5);
  const [contextMinSize, setContextMinSize] = useState(25);
  const hasRightPanel = Boolean(rightPanel);
  const contextDefaultSize = Math.max(28, contextMinSize);

  useEffect(() => {
    const syncLeft = () => {
      const panel = conversationsPanelRef.current;
      if (!panel) return false;
      try {
        if (leftPanelCollapsed) {
          if (!panel.isCollapsed()) panel.collapse();
        } else if (panel.isCollapsed()) {
          panel.expand();
        }
        return true;
      } catch {
        return false;
      }
    };
    if (syncLeft()) return;
    const rafId = window.requestAnimationFrame(() => { syncLeft(); });
    return () => window.cancelAnimationFrame(rafId);
  }, [leftPanelCollapsed, railSize, isMobile]);

  useEffect(() => {
    const container = layoutRef.current;
    if (!container || isMobile) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect?.width && entry.contentRect.width > 0) {
        const nextRail = Math.round(Math.min(14, Math.max(5, (56 / entry.contentRect.width) * 100)));
        const nextContext = Math.round(Math.min(35, Math.max(22, (260 / entry.contentRect.width) * 100)));
        setRailSize((prev) => (prev !== nextRail ? nextRail : prev));
        setContextMinSize((prev) => (prev !== nextContext ? nextContext : prev));
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [isMobile, hasRightPanel]);

  useEffect(() => {
    const syncRight = () => {
      const panel = contextPanelRef.current;
      if (!panel) return false;
      try {
        if (rightPanelCollapsed) {
          if (!panel.isCollapsed()) panel.collapse();
        } else {
          if (panel.isCollapsed()) {
            panel.expand(contextDefaultSize);
          } else if (typeof panel.getSize === "function" && panel.getSize() < contextMinSize) {
            panel.resize(contextDefaultSize);
          }
        }
        return true;
      } catch {
        return false;
      }
    };
    if (syncRight()) return;
    const rafId = window.requestAnimationFrame(() => { syncRight(); });
    return () => window.cancelAnimationFrame(rafId);
  }, [rightPanelCollapsed, railSize, contextMinSize, contextDefaultSize, isMobile, hasRightPanel]);

  if (isMobile) {
    return (
      <>
        <div 
          className={cn(
            "w-full flex overflow-hidden border-t border-border/60 bg-card/30",
            mobileScreen === "chat" ? "h-[100dvh] border-t-0" : "flex-1 min-h-0"
          )}
        >
          <div 
            className={cn(
              "flex flex-col h-full overflow-hidden w-full",
              mobileScreen !== "conversations" && "hidden"
            )}
          >
            {leftPanel}
          </div>
          <div 
            className={cn(
              "flex-grow min-w-0 flex flex-col h-full overflow-hidden relative w-full",
              mobileScreen !== "chat" && "hidden"
            )}
          >
            {centerPanel}
          </div>
        </div>
        {tabletLeadSheet}
        {previewDialog}
      </>
    );
  }

  return (
    <>
      <div ref={layoutRef} className="w-full flex-1 min-h-0 flex overflow-hidden border-t border-border/60 bg-card/30">
        <ResizablePanelGroup
          key={hasRightPanel ? "with-context-panel" : "two-panel-layout"}
          direction="horizontal"
          autoSaveId={hasRightPanel ? "zapflow-inbox-desktop-v4" : "zapflow-inbox-tablet-v4"}
          className="h-full w-full"
        >
          <ResizablePanel
            ref={conversationsPanelRef}
            defaultSize={leftPanelCollapsed ? railSize : (hasRightPanel ? 25 : 42)}
            minSize={leftPanelCollapsed ? railSize : (hasRightPanel ? 18 : 36)}
            maxSize={hasRightPanel ? 34 : 52}
            collapsible
            collapsedSize={railSize}
            onCollapse={() => onLeftPanelCollapsedChange?.(true)}
            onExpand={() => onLeftPanelCollapsedChange?.(false)}
            id="inbox-conversations-panel"
            order={1}
            className="flex flex-col h-full overflow-hidden"
          >
            {leftPanel}
          </ResizablePanel>

          <ResizableHandle
            aria-label="Redimensionar lista de conversas"
            className="group relative w-2 cursor-col-resize bg-transparent transition-colors duration-200 hover:bg-transparent"
          >
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-transparent transition-all duration-200 group-hover:bg-emerald-500 group-data-[resize-handle-state=drag]:bg-emerald-500" />
          </ResizableHandle>

          <ResizablePanel
            defaultSize={
              hasRightPanel
                ? 100 - (leftPanelCollapsed ? railSize : 25) - (rightPanelCollapsed ? railSize : contextDefaultSize)
                : 100 - (leftPanelCollapsed ? railSize : 42)
            }
            minSize={hasRightPanel ? 34 : 48}
            id="inbox-chat-pane"
            order={2}
            className="flex flex-col h-full overflow-hidden min-w-0 relative"
          >
            {centerPanel}
          </ResizablePanel>

          {rightPanel && (
            <>
              <ResizableHandle
                aria-label="Redimensionar painel de detalhes"
                className="group relative w-2 cursor-col-resize bg-transparent transition-colors duration-200 hover:bg-transparent hidden md:flex"
              >
                <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-transparent transition-all duration-200 group-hover:bg-emerald-500 group-data-[resize-handle-state=drag]:bg-emerald-500" />
              </ResizableHandle>
              <ResizablePanel
                ref={contextPanelRef}
                defaultSize={rightPanelCollapsed ? railSize : contextDefaultSize}
                minSize={rightPanelCollapsed ? railSize : contextMinSize}
                maxSize={38}
                collapsible
                collapsedSize={railSize}
                onCollapse={() => onRightPanelCollapsedChange?.(true)}
                onExpand={() => onRightPanelCollapsedChange?.(false)}
                id="inbox-context-panel"
                order={3}
                className="hidden md:flex flex-col h-full overflow-hidden"
              >
                {rightPanel}
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
      {tabletLeadSheet}
      {previewDialog}
    </>
  );
}
