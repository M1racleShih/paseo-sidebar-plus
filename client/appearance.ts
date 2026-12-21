import { useHostDocuments, useOpeningRevision } from "./host-documents";
import { useHostSession } from "./host-session";
import { useCallback } from "react";
import {
  type Appearance,
  NO_APPEARANCE,
  isEmptyAppearance,
} from "../shared/appearance";

/** Host-scoped project and Pinned heading appearance (shared across devices), with lookups and setters. */
export function useAppearance(editing: boolean) {
  const { appearance: state } = useHostDocuments();
  const revision = useOpeningRevision(state.revision, editing);
  const session = useHostSession();
  const doc = state.values;
  const projectAppearance = useCallback(
    (projectKey: string): Appearance => doc.projects[projectKey] ?? NO_APPEARANCE,
    [doc],
  );
  /** Saves a project's appearance; none removes its entry. */
  const setProjectAppearance = useCallback(
    (projectKey: string, value: Appearance): Promise<boolean> => {
      if (!session.ownsProject(projectKey)) return Promise.resolve(false);
      const { [projectKey]: _previous, ...rest } = state.values.projects;
      const projects = isEmptyAppearance(value) ? rest : { ...rest, [projectKey]: value };
      return state.save({ ...state.values, projects }, revision);
    },
    [state, session, revision],
  );
  const setPinnedAppearance = useCallback(
    (value: Appearance): Promise<boolean> => {
      return state.save({ ...state.values, pinned: value }, revision);
    },
    [state, revision],
  );
  return { state, projectAppearance, pinnedAppearance: doc.pinned, setProjectAppearance, setPinnedAppearance };
}
