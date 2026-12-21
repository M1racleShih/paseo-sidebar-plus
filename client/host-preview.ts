import { settingsRpc, type SettingsDefinition } from "@getpaseo/plugin";
import type { PluginClientContext, ProjectRef, WorkspaceRef } from "@getpaseo/plugin/client";
import type { ZodType, z } from "zod";
import { appearanceSettings, type Appearance, type AppearanceDocument } from "../shared/appearance";
import { displaySettings, type DisplaySettings, type HostColor } from "../shared/display-settings";
import { groupsSettings, type Group, type GroupsDocument } from "../shared/groups";
import { pinnedOrderSettings, type PinnedOrderState } from "../shared/pinned-order";
import { projectIconRpc } from "../shared/project-icon";
import { workspaceOrderSettings, type WorkspaceOrderState } from "../shared/workspace-order";

export interface Documents {
  groups: GroupsDocument;
  appearance: AppearanceDocument;
  display: DisplaySettings;
  workspaceOrder: WorkspaceOrderState;
  pinnedOrder: PinnedOrderState;
}

export type PreviewRequest =
  | { kind: "list"; projects: readonly ProjectRef[]; workspaces: readonly WorkspaceRef[] }
  | { kind: "icon"; project: ProjectRef; revision: string };

type RowStyle = Omit<DisplaySettings, "hostColors" | "showHosts" | "showSearchField" | "openTopWorkspaceOn">;

interface Projection {
  kind: "list";
  style: RowStyle;
  hostColor: HostColor | null;
  groups: Group[];
  projects: {
    key: string;
    ordered: boolean;
    group?: string;
    appearance?: Appearance;
    order?: string[];
  }[];
  pinned: { appearance: Appearance; order: string[] };
}

export type PreviewResult = Projection | { kind: "icon"; icon: string | null };

/** Project only the visible host refs. Neither revisions, stale keys nor device/other-host preferences leave the instance. */
export function projectPreview(
  docs: Documents,
  hostId: string,
  projects: readonly ProjectRef[],
  workspaces: readonly WorkspaceRef[],
): Projection {
  const visible = new Set(workspaces.map((ref) => ref.key));
  const { hostColors, showHosts, showSearchField, openTopWorkspaceOn, ...style } = docs.display;
  const rank = new Map(docs.groups.projectOrder.map((key, index) => [key, index]));
  return {
    kind: "list",
    style,
    hostColor: showHosts ? (hostColors[hostId] ?? "accent") : null,
    groups: style.grouping === "project" ? docs.groups.groups : [],
    projects: projects.map(({ key }) => ({
      key,
      ordered: style.grouping === "project" && rank.has(key),
      group: style.grouping === "project" ? docs.groups.membership[key] : undefined,
      appearance: docs.appearance.projects[key],
      order: docs.display.manualOrder ? docs.workspaceOrder.projects[key]?.filter((id) => visible.has(id)) : undefined,
    })).sort((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity)),
    pinned: { appearance: docs.appearance.pinned, order: docs.pinnedOrder.order.filter((id) => visible.has(id)) },
  };
}

/** Reuse the single-host renderer with a non-editable view of the projection. */
export function previewDocuments(preview: Projection): Documents {
  const groups: GroupsDocument = { groups: preview.groups, membership: {}, projectOrder: [] };
  const appearance: AppearanceDocument = { projects: {}, pinned: preview.pinned.appearance };
  const workspaceOrder: WorkspaceOrderState = { projects: {} };
  for (const { key, ordered, group, appearance: mark, order } of preview.projects) {
    if (ordered) groups.projectOrder.push(key);
    if (group) groups.membership[key] = group;
    if (mark) appearance.projects[key] = mark;
    if (order) workspaceOrder.projects[key] = order;
  }
  return {
    groups, appearance, workspaceOrder, pinnedOrder: { order: preview.pinned.order },
    display: { ...preview.style, showSearchField: true, hostColors: {}, showHosts: false, openTopWorkspaceOn: "off" },
  };
}

export async function readPreview(client: PluginClientContext, hostId: string, request: PreviewRequest): Promise<PreviewResult> {
  if (request.kind === "icon") {
    if (request.project.hostId !== hostId) throw new Error("Wrong project host");
    const { icon } = await client.rpc(projectIconRpc, { projectId: request.project.id, revision: request.revision });
    return { kind: "icon", icon };
  }
  if (request.kind !== "list" || request.projects.some((p) => p.hostId !== hostId) ||
      request.workspaces.some((w) => w.hostId !== hostId)) throw new Error("Wrong preview host");
  async function read<Schema extends ZodType>(definition: SettingsDefinition<Schema>): Promise<z.output<Schema>> {
    const result = await client.rpc(settingsRpc(definition.id).read, {});
    if (result.status !== "ready") throw new Error("Unreadable Sidebar+ settings");
    return definition.schema.parse(result.values);
  }
  const [groups, appearance, display, workspaceOrder, pinnedOrder] = await Promise.all([
    read(groupsSettings), read(appearanceSettings), read(displaySettings), read(workspaceOrderSettings), read(pinnedOrderSettings),
  ]);
  return projectPreview({ groups, appearance, display, workspaceOrder, pinnedOrder }, hostId, request.projects, request.workspaces);
}
