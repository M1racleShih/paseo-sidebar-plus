import { retainHiddenOrder } from "../shared/filters";
import { useSettings } from "@getpaseo/plugin/client";
import { useCallback } from "react";
import { useHostDocuments } from "./host-documents";
import { useHostSession } from "./host-session";
import { deviceWorkspaceOrderSettings, workspaceOrderSettings } from "../shared/workspace-order";
import { useCopyDeviceToHost } from "./copy-to-host";

/** Host-scoped manual workspace order per project (shared across devices), with a setter for one project's full order. */
export function useWorkspaceOrder() {
  const { workspaceOrder: state } = useHostDocuments();
  const session = useHostSession();
  useCopyDeviceToHost(workspaceOrderSettings, state, useSettings(deviceWorkspaceOrderSettings), ({ projects }) => {
    const entries = Object.entries(projects);
    return entries.length > 0 && entries.every(([key, order]) =>
      session.ownsProject(key) && order.every(session.ownsWorkspace),
    );
  });
  const orders = state.values.projects;
  const setProjectOrder = useCallback(
    (projectKey: string, next: string[]): Promise<boolean> => {
      if (!session.ownsProject(projectKey) || next.some((key) => !session.ownsWorkspace(key))) return Promise.resolve(false);
      return state.save(
        { ...state.values, projects: { ...state.values.projects, [projectKey]: retainHiddenOrder(orders[projectKey] ?? [], next) } },
        state.revision,
      );
    },
    [state, session, orders],
  );
  return { orders, setProjectOrder };
}
