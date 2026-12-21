import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginHostSummary } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { ALL } from "./host-channel";
import { useT } from "./i18n";

function shortName(value: string) {
  const chars = Array.from(value);
  return chars.length <= 18 ? value : chars.slice(0, 10).join("") + "…" + chars.slice(-6).join("");
}

export function hostName(host: PluginHostSummary, hosts: readonly PluginHostSummary[]) {
  const name = host.label.trim() || host.serverId;
  const duplicate = hosts.some((h) => h.serverId !== host.serverId && shortName(h.label.trim()) === shortName(name));
  return duplicate ? name + " · " + host.serverId.slice(-5) : name;
}

export function HostSwitcher({ hosts, selected, choose, busy, compact, theme }: {
  hosts: readonly PluginHostSummary[];
  selected: string | null;
  choose(id: string): void;
  busy: boolean;
  compact: boolean;
  theme: PluginTheme;
}) {
  const t = useT();
  const scroll = useRef<ScrollView>(null);
  const positions = useRef(new Map<string, number>());
  const reveal = () => {
    const x = selected ? positions.current.get(selected) : undefined;
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - 16), animated: false });
  };
  useEffect(reveal, [selected]);
  const options = [
    ...hosts.map((host) => ({ id: host.serverId, name: hostName(host, hosts), offline: host.status !== "online" })),
    { id: ALL, name: t("hostScope.all"), offline: false },
  ];
  return (
    <View accessibilityRole="tablist" testID="sidebar-host-switcher" style={{ paddingHorizontal: 8, paddingTop: 6, paddingBottom: 2 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        ref={scroll} onContentSizeChange={reveal} contentContainerStyle={{ flexGrow: 1, gap: 4 }}>
        {options.map(({ id, name, offline }) => {
          const active = selected === id;
          const color = active ? theme.colors.foreground : theme.colors.foregroundMuted;
          const label = id === ALL ? t("hostScope.showAll") : t("hostScope.switchTo", { name });
          return (
            <Pressable key={id} testID={"sidebar-host-" + id} accessibilityRole="tab" aria-selected={active}
              accessibilityState={{ selected: active, disabled: busy }}
              accessibilityLabel={offline ? label + " · " + t("hostScope.disconnected") : label}
              disabled={busy} onPress={() => choose(id)}
              onLayout={(e) => { positions.current.set(id, e.nativeEvent.layout.x); if (active) reveal(); }}
              style={({ pressed }) => ({
                flexGrow: 1, maxWidth: 190, minHeight: compact ? 44 : 34, minWidth: 52,
                alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 4,
                paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8, borderWidth: 1,
                backgroundColor: active || pressed ? theme.colors.surface2 : theme.colors.surface1,
                borderColor: active ? theme.colors.accent : theme.colors.border, opacity: busy ? 0.6 : 1,
              })}>
              {active ? <Icon name="Check" size={14} color={theme.colors.accent} /> : null}
              {offline ? <Icon name="WifiOff" size={13} color={color} /> : null}
              <Text numberOfLines={1} style={{ color, fontWeight: active ? "600" : "400",
                fontSize: theme.fontSize?.sm ?? 13, flexShrink: 1 }}>
                {shortName(name)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function Notice({ text, retry, theme }: { text: string; retry?: () => void; theme: PluginTheme }) {
  const t = useT();
  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 8 }}>
      <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 }}>
        {text}
      </Text>
      {retry ? (
        <Pressable accessibilityRole="button" onPress={retry} style={{
          alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: 8,
          paddingHorizontal: 14, backgroundColor: theme.colors.surface2, alignSelf: "flex-start",
        }}>
          <Text style={{ color: theme.colors.foreground, fontSize: theme.fontSize?.sm ?? 13 }}>{t("hostScope.retry")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
