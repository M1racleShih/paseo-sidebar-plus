import { type PluginHostSummary, type PluginSidebarViewProps, useProjects, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
import type { HostColor } from "../shared/display-settings";
import { hostColorValue } from "./group-editor";
import { type Channel, memberFor, requestPreview, requestRetry } from "./host-channel";
import { PreviewProvider } from "./host-documents";
import { type Documents, previewDocuments } from "./host-preview";
import { HostSessionProvider, useHostSession } from "./host-session";
import { hostName, Notice } from "./host-switcher";
import { useT } from "./i18n";
import { SearchBox } from "./search-box";
import { SidebarPlusView } from "./sidebar-view";
import { onWindowFocus } from "./web";

type ListProps = PluginSidebarViewProps & { query: string; setQuery(value: string): void };

function Partition({ heading, ...props }: ListProps & {
  heading(color?: HostColor | null): ReactNode;
}) {
  const t = useT();
  const { channel, token, generation, hostId } = useHostSession();
  const projects = useProjects({ hosts: [hostId] });
  const workspaces = useWorkspaces({ hosts: [hostId] });
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<{ documents: Documents; color: HostColor | null } | null>();
  useEffect(() => {
    return requestPreview(channel, hostId, token, generation, { kind: "list", projects, workspaces },
      (result) => setData(result?.kind === "list" ? {
        documents: previewDocuments(result), color: result.hostColor,
      } : null));
  }, [channel, hostId, token, generation, projects, workspaces, attempt]);
  const retry = () => {
    setData(undefined);
    setAttempt((n) => n + 1);
  };
  return (
    <>
      {heading(data?.color)}
      {data ? (
        <PreviewProvider data={data.documents}><SidebarPlusView {...props} /></PreviewProvider>
      ) : (
        <Notice theme={props.theme} text={t(data === null ? "hostScope.readError" : "hostScope.loading")}
          retry={data === null ? retry : undefined} />
      )}
    </>
  );
}

export function AllHosts({ channel, hosts, choose, ...props }: ListProps & {
  channel: Channel;
  hosts: readonly PluginHostSummary[];
  choose(hostId: string): void;
}) {
  const { theme, query, setQuery } = props;
  const t = useT();
  const [round, setRound] = useState(0);
  const refresh = () => {
    requestRetry(channel);
    setRound((n) => n + 1);
  };
  useEffect(() => {
    // Browsers may report both visibility and focus for the same return.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onReturn = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 100);
    };
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") onReturn();
    });
    const unsubscribe = onWindowFocus(onReturn);
    return () => {
      clearTimeout(timer);
      sub.remove();
      unsubscribe?.();
    };
  }, [channel]);
  return (
    <View style={{ flex: 1 }} testID="sidebar-all">
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 4 }}>
        <SearchBox value={query} onChange={setQuery} theme={theme} />
        <Pressable onPress={refresh} accessibilityLabel={t("hostScope.refresh")} accessibilityRole="button"
          style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" }}>
          <Icon name="RefreshCw" color={theme.colors.foregroundMuted} size={16} />
        </Pressable>
      </View>
      <Text style={{ paddingHorizontal: 12, paddingBottom: 8, color: theme.colors.foregroundMuted, fontSize: 12 }}>
        {t("hostScope.readOnly")}
      </Text>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
        {hosts.map((host) => {
          const hostId = host.serverId;
          const name = hostName(host, hosts);
          const peer = memberFor(channel, hostId);
          const offline = host.status === "offline" || host.status === "error";
          const connected = host.status === "online" && channel.online.has(hostId);
          const heading = (color?: HostColor | null) => (
            <Pressable accessibilityRole="button" accessibilityLabel={t("hostScope.editHost", { name })}
              onPress={() => choose(hostId)} style={({ pressed }) => ({
                minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14,
                borderTopWidth: 1, borderColor: theme.colors.border,
                backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1,
              })}>
              {color !== null ? (
                <Icon name={offline ? "WifiOff" : "Server"}
                  color={color ? hostColorValue(color, theme) : theme.colors.foregroundMuted} size={15} />
              ) : null}
              <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.foreground, fontSize: theme.fontSize?.sm ?? 13, fontWeight: "600" }}>
                {name}
              </Text>
              <Icon name="ChevronRight" color={theme.colors.foregroundMuted} size={14} />
            </Pressable>
          );
          return (
            <View key={hostId} testID={"sidebar-partition-" + hostId} style={{ paddingBottom: 10 }}>
              {connected && peer ? (
                <HostSessionProvider key={JSON.stringify([peer.token, round, channel.generation])}
                  channel={channel} token={peer.token} generation={channel.generation} hostId={hostId} readOnly scoped>
                  <Partition {...props} heading={heading} />
                </HostSessionProvider>
              ) : (
                <>
                  {heading()}
                  <Notice theme={theme} text={t(offline ? "hostScope.offline" : connected ? "hostScope.pending" : "hostScope.loading")}
                    retry={connected ? () => requestRetry(channel) : undefined} />
                </>
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
