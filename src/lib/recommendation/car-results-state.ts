import type { RecommendationPresentation } from "../../modules/recommendation/recommendation-presentation.ts";

export type CarResultsViewState = {
    status: "idle" | "searching" | "ready" | "empty" | "error";
    searchId: string | null;
    presentation: RecommendationPresentation | null;
    error: string | null;
};

export type CarResultsStreamEvent =
    | {
          type: "recommendation-reset";
      }
    | {
          type: "car-search";
          searchId: string;
          presentation: RecommendationPresentation;
      }
    | {
          type: "car-ranking";
          searchId: string;
          presentation: RecommendationPresentation;
      }
    | {
          type: "car-search-error";
          error: string;
      };

export const INITIAL_CAR_RESULTS_STATE: CarResultsViewState = {
    status: "idle",
    searchId: null,
    presentation: null,
    error: null,
};

export function beginCarSearch(
    current: CarResultsViewState
): CarResultsViewState {
    return {
        ...current,
        status: "searching",
        error: null,
    };
}

export function reduceCarResultsEvent(
    current: CarResultsViewState,
    event: CarResultsStreamEvent
): CarResultsViewState {
    if (event.type === "recommendation-reset") {
        return INITIAL_CAR_RESULTS_STATE;
    }

    if (event.type === "car-search-error") {
        return {
            ...current,
            status: "error",
            error: event.error,
        };
    }

    if (
        event.type === "car-ranking" &&
        current.searchId !== null &&
        event.searchId !== current.searchId
    ) {
        return current;
    }

    const incomingRevision = event.presentation.rankingRevision ?? 0;
    const currentRevision = current.presentation?.rankingRevision ?? 0;
    if (
        current.searchId === event.searchId &&
        incomingRevision < currentRevision
    ) {
        return current;
    }

    return {
        status:
            event.presentation.status === "empty" ? "empty" : "ready",
        searchId: event.searchId,
        presentation: event.presentation,
        error: null,
    };
}
