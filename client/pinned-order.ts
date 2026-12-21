import { retainHiddenOrder } from "../shared/filters";
import { useSettings } from "@getpaseo/plugin/client";
import { useCallback } from "react";
import { useHostDocuments } from "./host-documents";
import { useHostSession } from "./host-session";
import { devicePinnedOrderSettings, pinnedOrderSettings } from "../shared/pinned-order";
import { useCopyDeviceToHost } from "./copy-to-host";

/** Host-scoped manual order of the Pinned section (shared across devices), with a setter for the full order. */
export function usePinnedOrder() {
  const { pinnedOrder: state } = useHostDocuments();
  const session = useHostSession();
  useCopyDeviceToHost(pinnedOrderSettings, state, useSettings(devicePinnedOrderSettings), ({ order }) =>
    order.length > 0 && order.every(session.ownsWorkspace),
  );
  const order = state.values.order;
  const setOrder = useCallback(
    (next: string[]): Promise<boolean> => {
      if (next.some((key) => !session.ownsWorkspace(key))) return Promise.resolve(false);
      return state.save({ ...state.values, order: retainHiddenOrder(order, next) }, state.revision);
    },
    [state, session, order],
  );
  return { order, setOrder };
}
