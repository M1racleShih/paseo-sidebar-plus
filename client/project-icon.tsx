import type { PluginTheme } from "@getpaseo/plugin";
import { getPaseoClient, type ProjectRef, useProject, useRpc } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Image, Platform } from "react-native";
import type { Appearance } from "../shared/appearance";
import { projectIconRpc } from "../shared/project-icon";
import { requestPreview } from "./host-channel";
import { type HostSession, useHostSession } from "./host-session";
import { HeadingMark } from "./group-editor";

/** Icons loaded so far, by project key and icon revision (null: none), so a heading that mounts again shows its icon at once. */
const icons = new WeakMap<HostSession, Map<string, string | null>>();

// An automatic icon can change on disk without updating the app's project snapshot.
// Coalesce simultaneous heading mounts, but never keep the directory after the read.
const pending = new WeakMap<HostSession, Promise<Map<string, string | null>>>();

function readRevisions(session: HostSession) {
  const current = pending.get(session);
  if (current) return current;
  const read = (async () => {
    const { projects } = await getPaseoClient(session.hostId).projects.list();
    return new Map(projects.map((p) => [p.projectId, p.projectCustomIconRevision ?? p.projectIconRevision ?? null]));
  })().finally(() => pending.delete(session));
  pending.set(session, read);
  return read;
}

function useIconRevision(reference: ProjectRef, enabled: boolean, session: HostSession) {
  const snapshot = useProject(reference, (project) => project.iconRevision);
  const [checked, setChecked] = useState<{ key: string; snapshot: string | null; revision: string | null }>();
  useEffect(() => {
    if (!enabled || reference.hostId !== session.hostId || !session.isCurrent()) return;
    let current = true;
    const accept = (revision: string | null) => {
      if (current && session.isCurrent()) setChecked({ key: reference.key, snapshot, revision });
    };
    // Only resolve the revision here. The owning installation still checks it before serving bytes.
    void readRevisions(session).then(
      (revisions) => accept(revisions.get(reference.id) ?? snapshot),
      () => accept(snapshot),
    );
    return () => { current = false; };
  }, [session, reference.hostId, reference.id, reference.key, snapshot, enabled]);
  return enabled && checked?.key === reference.key && checked.snapshot === snapshot ? checked.revision : null;
}

/** React Native's Image draws SVG and ICO data only on web. */
function drawable(icon: string): boolean {
  return Platform.OS === "web" || !/^data:image\/(svg\+xml|x-icon)/.test(icon);
}

/**
 * Paseo's own icon for the project as a data URI, or null: off, not loaded yet, or no icon.
 * Asked again when Paseo reports another icon revision.
 */
function useProjectIcon(reference: ProjectRef, enabled: boolean): string | null {
  const session = useHostSession();
  let loaded = icons.get(session);
  if (!loaded) {
    loaded = new Map();
    icons.set(session, loaded);
  }
  const revision = useIconRevision(reference, enabled, session);
  const getIcon = useRpc(projectIconRpc);
  const [, setLoads] = useState(0);
  // "automatic:none:…" is Paseo's revision for a project without an icon.
  const wanted = enabled && session.hostId === reference.hostId && revision && !revision.startsWith("automatic:none");
  const key = wanted ? `${reference.key}\n${revision}` : null;
  useEffect(() => {
    if (key === null || !revision || loaded.has(key) || !session.isCurrent()) return;
    let current = true;
    const accept = (icon: string | null) => {
      if (!current || !session.isCurrent()) return;
      loaded.set(key, icon && drawable(icon) ? icon : null);
      setLoads((count) => count + 1);
    };
    if (session.readOnly) {
      return requestPreview(session.channel, session.hostId, session.token, session.generation,
        { kind: "icon", project: reference, revision },
        (result) => { if (result?.kind === "icon") accept(result.icon); });
    }
    void getIcon({ projectId: reference.id, revision }).then(({ icon }) => accept(icon), () => {});
    return () => { current = false; };
  }, [key, reference, revision, getIcon, session, loaded]);
  return key === null ? null : (loaded.get(key) ?? null);
}

/** A project heading's mark: Paseo's project icon when `paseoIcon` is on and the project has one, else the Sidebar+ mark. */
export function ProjectMark({
  reference,
  paseoIcon,
  appearance,
  theme,
  fontSize,
}: {
  reference: ProjectRef;
  paseoIcon: boolean;
  appearance: Appearance;
  theme: PluginTheme;
  fontSize: number;
}) {
  const icon = useProjectIcon(reference, paseoIcon);
  if (!icon) return <HeadingMark appearance={appearance} theme={theme} fontSize={fontSize} />;
  return <Image source={{ uri: icon }} style={{ width: fontSize + 3, height: fontSize + 3, borderRadius: 3 }} />;
}
