import { useSettings } from "@getpaseo/plugin/client";
import { useCallback, useMemo } from "react";
import { forScope } from "../shared/host-scope";
import { useHostDocuments } from "./host-documents";
import { useHostSession } from "./host-session";
import {
  type DisplaySettings,
  type FieldPlacement,
  type HostColor,
  type RowField,
  type SortOrder,
  deviceDisplaySettings,
  displaySettings,
} from "../shared/display-settings";
import { type FilterKind, type Filters, filtersSchema, toggleEntry } from "../shared/filters";
import { useCopyDeviceToHost } from "./copy-to-host";

const NO_FILTERS: Filters = filtersSchema.parse(undefined);

/**
 * Host-scoped display settings (shared across devices) plus setters for a field's placement and the view
 * options, and the device-scoped filters with their setters.
 */
export function useDisplaySettings() {
  const { display: state } = useHostDocuments();
  const session = useHostSession();
  const definition = useMemo(() => session.scoped
    ? forScope(deviceDisplaySettings, session.hostId, session.readOnly) : deviceDisplaySettings, [session]);
  const device = useSettings(definition);
  useCopyDeviceToHost(displaySettings, state, device, ({ hostColors }) => {
    // The old display document also contains device filters. Filters alone don't prove ownership.
    const ids = Object.keys(hostColors);
    return ids.length === 1 && ids[0] === session.hostId;
  });
  const filters = useMemo(() => device.status === "ready"
    ? { ...device.values.filters, hosts: [] } : NO_FILTERS, [device]);
  const update = useCallback(
    (patch: (values: DisplaySettings) => DisplaySettings): Promise<boolean> => {
      if (state.status !== "ready") return Promise.resolve(false);
      return state.save(patch(state.values), state.revision);
    },
    [state],
  );
  const setFieldPlacement = useCallback(
    (field: RowField, placement: FieldPlacement): Promise<boolean> =>
      update((values) => ({ ...values, fields: { ...values.fields, [field]: placement } })),
    [update],
  );
  const setOption = useCallback(
    <Key extends Exclude<keyof DisplaySettings, "fields">>(key: Key, value: DisplaySettings[Key]): Promise<boolean> =>
      update((values) => ({ ...values, [key]: value })),
    [update],
  );
  const setHostColor = useCallback(
    (serverId: string, color: HostColor): Promise<boolean> =>
      serverId === session.hostId
        ? update((values) => ({ ...values, hostColors: { ...values.hostColors, [serverId]: color } }))
        : Promise.resolve(false),
    [update, session],
  );
  const updateFilters = useCallback(
    (patch: (current: Filters) => Filters): Promise<boolean> => {
      if (!session.isCurrent() || session.readOnly || device.status !== "ready") return Promise.resolve(false);
      const filters = { ...patch(device.values.filters), hosts: device.values.filters.hosts };
      return device.save({ ...device.values, filters }, device.revision);
    },
    [device, session],
  );
  /** Toggles one key in a filter's stored list (stale keys stay, as in Paseo). */
  const toggleFilter = useCallback(
    (kind: FilterKind, key: string): Promise<boolean> =>
      updateFilters((current) => ({ ...current, [kind]: toggleEntry(current[kind], key) })),
    [updateFilters],
  );
  /** Clears one filter, or every filter when no kind is given. */
  const clearFilters = useCallback(
    (kind?: FilterKind): Promise<boolean> =>
      updateFilters((current) => (kind ? { ...current, [kind]: [] } : { hosts: [], projects: [], labels: [] })),
    [updateFilters],
  );
  /**
   * The Order row: "manual" turns drag order on and keeps the sort value for undragged workspaces, while a
   * sort choice turns it off. One save, so both fields cannot land on different revisions.
   */
  const setOrder = useCallback(
    (value: SortOrder | "manual"): Promise<boolean> =>
      value === "manual"
        ? update((values) => ({ ...values, manualOrder: true }))
        : update((values) => ({ ...values, manualOrder: false, sort: value })),
    [update],
  );
  return { state, filters, setFieldPlacement, setOption, setHostColor, setOrder, toggleFilter, clearFilters };
}
