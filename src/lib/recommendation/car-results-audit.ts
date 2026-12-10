export const TOP_CAR_COUNT = 3;

export type CarResultsAuditStatus = "idle" | "searching" | "ready" | "empty" | "error";

export type CarResultsAudit = {
  totalItemCount: number;
  visibleCardCount: number;
  hasVisibleCards: boolean;
  hasMoreItems: boolean;
  moreItemCount: number;
};

/**
 * Keeps the presentation count contract in one place so automated checks can
 * verify the same arithmetic used by the Chat UI without rendering a browser.
 */
export function auditCarResults(
  status: CarResultsAuditStatus,
  itemCount: number,
): CarResultsAudit {
  const totalItemCount = Number.isFinite(itemCount) && itemCount > 0
    ? Math.floor(itemCount)
    : 0;
  const canRenderCards = status === "ready" || status === "searching";
  const visibleCardCount = canRenderCards
    ? Math.min(totalItemCount, TOP_CAR_COUNT)
    : 0;
  const hasMoreItems = canRenderCards && totalItemCount > TOP_CAR_COUNT;

  return {
    totalItemCount,
    visibleCardCount,
    hasVisibleCards: visibleCardCount > 0,
    hasMoreItems,
    moreItemCount: hasMoreItems ? totalItemCount : 0,
  };
}
