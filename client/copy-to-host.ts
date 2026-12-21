import type { SettingsDefinition } from "@getpaseo/plugin";
import type { SettingsState } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import type { ZodType, z } from "zod";
import { useHostSession } from "./host-session";

/** Paseo 0.17.3's revision for a settings document that was never saved, on the host and on a device. */
const NEVER_SAVED = "missing";

/**
 * Copies this device's saved value of a setting that moved from device to host scope, once: only while
 * the host document was never saved and the legacy value can be attributed to this host.
 * A device that loses the race to another device's copy gets a conflict and keeps the host value.
 */
export function useCopyDeviceToHost<Schema extends ZodType>(
  definition: SettingsDefinition<Schema>,
  host: Pick<SettingsState<Schema>, "save"> & { revision: string },
  device: SettingsState<ZodType>,
  belongsToHost: (values: z.output<Schema>) => boolean,
): void {
  const tried = useRef(false);
  const session = useHostSession();
  useEffect(() => {
    // Even a single-host device may previously have been paired with another host.
    if (session.scoped || session.readOnly || !session.isCurrent() || session.channel.saving !== null) return;
    if (tried.current || device.status !== "ready") return;
    if (host.revision !== NEVER_SAVED || device.revision === NEVER_SAVED) return;
    // Device copies hold version 1 values: migrate them like a stored host value before parsing.
    void Promise.resolve(definition.migrate ? definition.migrate(device.values, 1) : device.values).then((values) => {
      const parsed = definition.schema.safeParse(values);
      if (!session.isCurrent() || session.channel.saving !== null || tried.current) return;
      if (!parsed.success || !belongsToHost(parsed.data)) return;
      tried.current = true;
      void host.save(parsed.data, NEVER_SAVED);
    });
  }, [definition, host, device, session, belongsToHost]);
}
