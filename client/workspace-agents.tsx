import type { PluginAgentSnapshot, PluginTheme } from "@getpaseo/plugin";
import type { AgentRef, PluginSidebarViewProps, WorkspaceRef } from "@getpaseo/plugin/client";
import { useAgent, useAgents, usePaseo } from "@getpaseo/plugin/client";
import { memo, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import type { DensityMetrics } from "../shared/display-settings";
import { useT } from "./i18n";
import { useHostSession } from "./host-session";
import { StatusIndicator } from "./status-indicator";

type Navigation = PluginSidebarViewProps["navigation"];
type AgentFilter = (agent: PluginAgentSnapshot) => boolean;

/**
 * Workspaces whose agent list is open. In memory only, so a reload starts with every list closed. A list
 * stays open while nothing runs, so it shows again when the next agent starts.
 */
const openLists = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAgentListOpen({ key: workspaceKey, hostId }: WorkspaceRef, open: boolean): void {
  if (openLists.has(workspaceKey) === open) return;
  if (open) openLists.set(workspaceKey, hostId);
  else openLists.delete(workspaceKey);
  for (const listener of listeners) listener();
}

/** Only this host, including rows hidden by search or a folded section. */
export function closeAgentLists(hostId: string): void {
  const before = openLists.size;
  for (const [key, owner] of openLists) if (owner === hostId) openLists.delete(key);
  if (openLists.size === before) return;
  for (const listener of listeners) listener();
}

export function useAgentListOpen(workspaceKey: string): boolean {
  return useSyncExternalStore(subscribe, () => openLists.has(workspaceKey));
}

const NEWEST_FIRST = ["createdAt", "desc"] as const;
const NEST_INDENT = 12;

/** Starting or working, as the chip counts. */
function isRunning(agent: PluginAgentSnapshot): boolean {
  return agent.status === "running" || agent.status === "initializing";
}

function selectItem(agent: PluginAgentSnapshot) {
  return {
    id: agent.id,
    title: agent.title,
    provider: agent.provider,
    needsInput: agent.requiresAttention && agent.attentionReason === "permission",
  };
}

function sameItem(left: ReturnType<typeof selectItem> | null, right: ReturnType<typeof selectItem> | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.id === right.id &&
      left.title === right.title &&
      left.provider === right.provider &&
      left.needsInput === right.needsInput)
  );
}

/**
 * Whether the agent waits on a permission request. Such an agent stays running and its snapshot does not
 * carry the pending requests, so this fetches them from the host, again each time the snapshot changes.
 */
function useWaitsForPermission(reference: AgentRef): boolean {
  const paseo = usePaseo();
  const session = useHostSession();
  const updatedAt = useAgent(reference, (agent) => agent.updatedAt);
  const [waits, setWaits] = useState(false);
  useEffect(() => {
    let stale = false;
    setWaits(false);
    if (reference.hostId !== session.hostId || !session.isCurrent()) return;
    void (async () => {
      // Offline reads fail without publishing results from an old session.
      try {
        const result = await paseo.agents.ref(reference).refresh();
        if (!stale && session.isCurrent()) setWaits((result?.agent.pendingPermissions.length ?? 0) > 0);
      } catch {}
    })();
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paseo, reference.key, updatedAt, session.hostId, session.isCurrent]);
  return waits;
}

/**
 * The running agents of a workspace, under its row: the same agents the chip counts, newest first, with
 * sub-agents nested under their parent. A sub-agent whose parent is not listed (finished, or in another
 * workspace) moves to the top level.
 */
export function WorkspaceAgentList({
  reference,
  navigation,
  activeAgentKey,
  theme,
  metrics,
  inset,
}: {
  reference: WorkspaceRef;
  navigation: Navigation;
  activeAgentKey: string | null;
  theme: PluginTheme;
  metrics: DensityMetrics;
  /** Left edge of the row's title, so the list lines up under it. */
  inset: number;
}) {
  const session = useHostSession();
  const hosts = useMemo(() => [session.hostId], [session.hostId]);
  const inWorkspace = useMemo<AgentFilter>(
    () => (agent) => agent.hostId === reference.hostId && reference.hostId === session.hostId &&
      agent.workspace.key === reference.key && !agent.background && isRunning(agent),
    [reference.key, reference.hostId, session.hostId],
  );
  const ids = useAgents({ hosts, where: inWorkspace })
    .map((agent) => agent.id)
    .join(",");
  const isTop = useMemo<AgentFilter>(() => {
    const present = new Set(ids.split(","));
    return (agent) => inWorkspace(agent) && (agent.parentAgentId === null || !present.has(agent.parentAgentId));
  }, [ids, inWorkspace]);
  const top = useAgents({ hosts, where: isTop, orderBy: NEWEST_FIRST });
  return (
    <View style={{ paddingBottom: 4 }}>
      {top.map((agent) => (
        <AgentItem
          key={agent.key}
          reference={agent}
          depth={0}
          hosts={hosts}
          inWorkspace={inWorkspace}
          navigation={navigation}
          activeAgentKey={activeAgentKey}
          theme={theme}
          metrics={metrics}
          inset={inset}
        />
      ))}
    </View>
  );
}

const AgentItem = memo(function AgentItem({
  reference,
  depth,
  hosts,
  inWorkspace,
  navigation,
  activeAgentKey,
  theme,
  metrics,
  inset,
}: {
  reference: AgentRef;
  depth: number;
  hosts: readonly string[];
  inWorkspace: AgentFilter;
  navigation: Navigation;
  activeAgentKey: string | null;
  theme: PluginTheme;
  metrics: DensityMetrics;
  inset: number;
}) {
  const t = useT();
  const agent = useAgent(reference, selectItem, sameItem);
  const waitsForPermission = useWaitsForPermission(reference);
  const agentId = agent?.id ?? null;
  const isChild = useMemo<AgentFilter>(
    () => (item) => agentId !== null && inWorkspace(item) && item.parentAgentId === agentId,
    [agentId, inWorkspace],
  );
  const children = useAgents({ hosts, where: isChild, orderBy: NEWEST_FIRST });
  if (!agent) return null;
  const title = agent.title ?? t("row.untitledAgent");
  const lineHeight = metrics.secondaryLineHeight + 6;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("a11y.openAgent", { name: title })}
        onPress={() => navigation.openAgent(reference)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          minHeight: lineHeight,
          paddingLeft: inset + depth * NEST_INDENT,
          paddingRight: 12,
          backgroundColor:
            reference.key === activeAgentKey ? theme.colors.surface2 : pressed || hovered ? theme.colors.surface1 : "transparent",
        })}
      >
        <StatusIndicator indicator={agent.needsInput || waitsForPermission ? "needs_input" : "running"} kind="local_checkout" theme={theme} height={lineHeight} />
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.foreground,
            fontSize: metrics.secondaryFontSize,
            lineHeight: metrics.secondaryLineHeight,
          }}
        >
          {title}
        </Text>
        <Text style={{ flexShrink: 0, color: theme.colors.foregroundMuted, fontSize: metrics.secondaryFontSize, lineHeight: metrics.secondaryLineHeight }}>
          {agent.provider}
        </Text>
      </Pressable>
      {children.map((child) => (
        <AgentItem
          key={child.key}
          reference={child}
          depth={depth + 1}
          hosts={hosts}
          inWorkspace={inWorkspace}
          navigation={navigation}
          activeAgentKey={activeAgentKey}
          theme={theme}
          metrics={metrics}
          inset={inset}
        />
      ))}
    </>
  );
});
