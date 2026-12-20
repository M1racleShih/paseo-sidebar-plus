import { defineSettings, type SettingsDefinition } from "@getpaseo/plugin";
import { z, type ZodType } from "zod";

export const hostScopeSettings = defineSettings({
  id: "host-scope",
  scope: "device",
  version: 1,
  schema: z.object({ selected: z.string().min(1).nullable().default(null) }),
});

/** Keep a removed selection until the user explicitly chooses again. */
export function initialScope(
  saved: string | null,
  activeHost: string | undefined,
  hosts: readonly { serverId: string; status: string }[],
  ready: (id: string) => boolean,
) {
  if (saved) return saved;
  if (activeHost && hosts.some((h) => h.serverId === activeHost)) return activeHost;
  if (hosts.length === 1) return hosts[0].serverId;
  return hosts.find((h) => h.status === "online" && ready(h.serverId))?.serverId ?? null;
}

/** Use separate device documents without changing the legacy IDs or their saved host filters. */
export function forScope<S extends ZodType>(definition: SettingsDefinition<S>, hostId: string, readOnly: boolean) {
  const identity = Array.from(hostId, (c) => c.codePointAt(0)!.toString(16)).join("_");
  return defineSettings({
    ...definition, scope: "device", id: definition.id + (readOnly ? "-all-" : "-host-") + identity,
  });
}
