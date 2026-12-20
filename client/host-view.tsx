import { type PluginSidebarViewProps, useHosts, useSettings } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { hostScopeSettings, initialScope } from "../shared/host-scope";
import { ALL, type Channel, memberFor, notify, persistScope, requestRetry, selectScope, subscribe } from "./host-channel";
import { HostDocumentsProvider } from "./host-documents";
import { HostSessionProvider } from "./host-session";
import { HostSwitcher, Notice } from "./host-switcher";
import { AllHosts } from "./all-hosts";
import { useT } from "./i18n";
import { SidebarPlusView } from "./sidebar-view";

type Props = PluginSidebarViewProps & { channel: Channel; token: number; searches: Map<string, string> };

/** This shell survives missing, offline and unapproved targets. The editable list never does. */
export function HostView({ channel, token, searches, ...view }: Props) {
  const t = useT();
  const hosts = useHosts();
  const device = useSettings(hostScopeSettings);
  const subscribeToChannel = useCallback((listener: () => void) => subscribe(channel, listener), [channel]);
  const tick = useSyncExternalStore(subscribeToChannel, () => channel.tick);
  const [refresh, setRefresh] = useState(0);
  const [, setSearchTick] = useState(0);
  const { theme, active } = view;
  const online = hosts.filter((host) => host.status === "online").map((host) => host.serverId);
  const onlineKey = JSON.stringify(online);
  const selected = channel.selected;
  const current = hosts.find((host) => host.serverId === selected);
  const saved = device.status === "ready" ? device.values.selected : null;
  const scoped = hosts.length > 1 || saved !== null || selected === ALL;
  const removed = !!selected && selected !== ALL && !current;
  const query = selected ? (searches.get(selected) ?? "") : "";
  const setQuery = (value: string) => {
    if (!selected || selected !== channel.selected || channel.owner !== token || query === value) return;
    searches.set(selected, value);
    setSearchTick((tick) => tick + 1);
  };

  useLayoutEffect(() => {
    if (channel.owner !== token) return;
    channel.online = new Set(online);
    notify(channel);
  }, [channel, token, onlineKey]);

  useEffect(() => {
    if (channel.owner !== token || device.status !== "ready" || channel.deviceError) return;
    if (!channel.selected) {
      const first = initialScope(saved, active.workspace?.hostId, hosts, (id) => !!memberFor(channel, id));
      if (first) selectScope(channel, first);
      return;
    }
    // Device scope is shared by the runtime installation ID. Coalesce rapid taps across remounts.
    if (scoped && channel.selected !== saved) {
      void persistScope(channel, token, (selected) => device.save({ selected }, device.revision));
    }
  }, [channel, token, tick, device, hosts, saved, scoped, active.workspace?.hostId]);

  const choose = (id: string) => {
    if (channel.owner !== token || channel.deviceError || device.status !== "ready") return;
    if (id === ALL || hosts.some((h) => h.serverId === id)) selectScope(channel, id);
  };
  const retry = () => {
    requestRetry(channel);
    setRefresh((value) => value + 1);
  };
  const loading = <Notice text={t("hostScope.loading")} theme={theme} />;
  const pending = <Notice text={t("hostScope.pending")} retry={retry} theme={theme} />;
  const content = () => {
    if (channel.owner !== token || device.status === "loading") return loading;
    if (device.status !== "ready" || channel.deviceError) {
      const message = channel.deviceError ? "hostScope.deviceSaveError" : "hostScope.deviceError";
      return <Notice text={t(message)} theme={theme} retry={() => {
        const generation = channel.generation;
        void device.reload().then(() => {
          if (channel.owner !== token || channel.generation !== generation) return;
          channel.deviceError = false;
          channel.selected = null;
          channel.generation++;
          notify(channel);
        });
      }} />;
    }
    if (!selected) return pending;
    if (removed) return <Notice text={t("hostScope.removed")} theme={theme} />;
    if (scoped && saved !== selected) return loading;
    if (selected === ALL) {
      return <AllHosts {...view} hosts={hosts} channel={channel} query={query} setQuery={setQuery} choose={choose} />;
    }
    if (!current || current.status === "offline" || current.status === "error") {
      return <Notice text={t("hostScope.offline")} theme={theme} />;
    }
    if (current.status !== "online" || !channel.online.has(selected)) return loading;
    const member = memberFor(channel, selected);
    if (!member) return pending;
    if (member.token !== token) return loading;
    return (
      <HostSessionProvider key={JSON.stringify([selected, token, channel.generation, refresh, scoped])}
        hostId={selected} channel={channel} token={token} generation={channel.generation} readOnly={false} scoped={scoped}>
        <HostDocumentsProvider waiting={loading}
          failed={<Notice text={t("hostScope.readError")} retry={retry} theme={theme} />}
          conflict={<Notice text={t("hostScope.saveError")} retry={retry} theme={theme} />}>
          <SidebarPlusView {...view} query={query} setQuery={setQuery} />
        </HostDocumentsProvider>
      </HostSessionProvider>
    );
  };
  return (
    <View style={{ flex: 1 }} testID="sidebar-plus-dev">
      {hosts.length > 1 || removed || selected === ALL ? (
        <HostSwitcher theme={theme} compact={view.layout.compact} hosts={hosts} selected={selected}
          busy={channel.saving !== null || channel.deviceError || device.status !== "ready"} choose={choose} />
      ) : null}
      {content()}
    </View>
  );
}
