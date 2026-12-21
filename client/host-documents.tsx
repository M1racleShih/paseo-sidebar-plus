import { useSettings } from "@getpaseo/plugin/client";
import { type ReactNode, createContext, useContext, useEffect, useRef, useState } from "react";
import { appearanceSettings } from "../shared/appearance";
import { displaySettings } from "../shared/display-settings";
import { groupsSettings } from "../shared/groups";
import { pinnedOrderSettings } from "../shared/pinned-order";
import { workspaceOrderSettings } from "../shared/workspace-order";
import type { Documents } from "./host-preview";
import { type HostSession, useHostSession } from "./host-session";

interface Document<T> {
  status: "ready";
  values: T;
  revision: string;
  saveError: string | null;
  save(values: T, revision: string): Promise<boolean>;
}

type HostDocuments = { [Key in keyof Documents]: Document<Documents[Key]> };
const Context = createContext<HostDocuments | null>(null);

export function useHostDocuments() {
  const documents = useContext(Context);
  if (!documents) throw new Error("Missing Sidebar+ documents");
  return documents;
}

/** A draft always uses the revision seen when the user opened the editor. */
export function useOpeningRevision(revision: string, open: boolean) {
  const opened = useRef<string | null>(null);
  if (!open) opened.current = null;
  else if (opened.current === null) opened.current = revision;
  return opened.current ?? revision;
}

function guarded<T>(
  session: HostSession,
  state: Document<T> & { reload(): Promise<void> },
  failed: () => void,
): Document<T> {
  return {
    status: "ready", values: state.values, revision: state.revision, saveError: state.saveError,
    async save(values, revision) {
      if (!session.isCurrent() || session.readOnly || session.channel.saving !== null) return false;
      return session.run(async () => {
        if (revision === state.revision && await state.save(values, revision)) return true;
        // Conflict, transport error or another editor won. Never replay the draft automatically.
        await state.reload();
        if (session.isCurrent()) failed();
        return false;
      });
    },
  };
}

export function HostDocumentsProvider({ children, waiting, failed, conflict }: {
  children: ReactNode;
  waiting: ReactNode;
  failed: ReactNode;
  conflict: ReactNode;
}) {
  const session = useHostSession();
  const groups = useSettings(groupsSettings);
  const appearance = useSettings(appearanceSettings);
  const display = useSettings(displaySettings);
  const workspaceOrder = useSettings(workspaceOrderSettings);
  const pinnedOrder = useSettings(pinnedOrderSettings);
  const [checked, setChecked] = useState<"loading" | "ready" | "error">("loading");
  const [review, setReview] = useState(false);
  const states = [groups, appearance, display, workspaceOrder, pinnedOrder];
  useEffect(() => {
    // An installation's query cache survives disconnection. Never paint or edit its old snapshot.
    let current = true;
    void Promise.all(states.map((state) => state.reload())).then(
      () => { if (current) setChecked("ready"); },
      () => { if (current) setChecked("error"); },
    );
    return () => { current = false; };
  }, []);
  if (checked === "error") return <>{failed}</>;
  if (checked === "loading" || states.some((state) => state.status === "loading")) return <>{waiting}</>;
  if (groups.status !== "ready" || appearance.status !== "ready" || display.status !== "ready" ||
      workspaceOrder.status !== "ready" || pinnedOrder.status !== "ready") return <>{failed}</>;
  if (review) return <>{conflict}</>;
  const onFailure = () => setReview(true);
  const documents: HostDocuments = {
    groups: guarded(session, groups, onFailure),
    appearance: guarded(session, appearance, onFailure),
    display: guarded(session, display, onFailure),
    workspaceOrder: guarded(session, workspaceOrder, onFailure),
    pinnedOrder: guarded(session, pinnedOrder, onFailure),
  };
  return <Context.Provider value={documents}>{children}</Context.Provider>;
}

function readOnly<T>(values: T): Document<T> {
  return { status: "ready", values, revision: "", saveError: null, save: async () => false };
}

/** No host settings hooks or write actions are mounted in an All partition. */
export function PreviewProvider({ data, children }: { data: Documents; children: ReactNode }) {
  return (
    <Context.Provider value={{
      groups: readOnly(data.groups), appearance: readOnly(data.appearance), display: readOnly(data.display),
      workspaceOrder: readOnly(data.workspaceOrder), pinnedOrder: readOnly(data.pinnedOrder),
    }}>
      {children}
    </Context.Provider>
  );
}
