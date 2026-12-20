import { useProjects, useWorkspaces } from "@getpaseo/plugin/client";
import { createContext, type ReactNode, useContext, useLayoutEffect, useMemo, useRef } from "react";
import { type Channel, isCurrentHost, withWriteLock } from "./host-channel";

interface Scope {
  channel: Channel;
  hostId: string;
  token: number;
  generation: number;
  readOnly: boolean;
  scoped: boolean;
}

export interface HostSession extends Scope {
  isCurrent(): boolean;
  ownsProject(key: string): boolean;
  ownsWorkspace(key: string): boolean;
  run<T>(operation: () => Promise<T>): Promise<T>;
}

const Context = createContext<HostSession | null>(null);

export function useHostSession() {
  const session = useContext(Context);
  if (!session) throw new Error("Missing Sidebar+ host session");
  return session;
}

/** The outer shell unmounts this entire subtree on disconnect, replacement or scope change. */
export function HostSessionProvider({
  channel, token, generation, hostId, readOnly, scoped, children,
}: Scope & { children: ReactNode }) {
  const projects = useProjects({ hosts: [hostId] });
  const workspaces = useWorkspaces({ hosts: [hostId] });
  const keys = useRef({ projects, workspaces });
  const mounted = useRef(true);
  useLayoutEffect(() => { keys.current = { projects, workspaces }; }, [projects, workspaces]);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const session = useMemo<HostSession>(() => {
    const isCurrent = () => mounted.current && isCurrentHost(channel, hostId, token, generation, readOnly);
    return {
      channel, token, generation, hostId, readOnly, scoped, isCurrent,
      ownsProject: (key) => keys.current.projects.some((ref) => ref.hostId === hostId && ref.key === key),
      ownsWorkspace: (key) => keys.current.workspaces.some((ref) => ref.hostId === hostId && ref.key === key),
      async run(operation) {
        if (readOnly || !isCurrent()) throw new Error("Inactive Sidebar+ host");
        return withWriteLock(channel, token, operation);
      },
    };
  }, [channel, token, generation, hostId, readOnly, scoped]);
  return <Context.Provider value={session}>{children}</Context.Provider>;
}
