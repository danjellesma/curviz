import type { ReactElement } from "react";

export interface EmptyStateProps {
  message: string;
  hint?: string;
}

/** The §4.3 empty state: the reason first, an optional hint under it. */
export function EmptyState({ message, hint }: EmptyStateProps): ReactElement {
  return (
    <div className="empty-state">
      <p className="empty-state-message">{message}</p>
      {hint ? <p className="empty-state-hint">{hint}</p> : null}
    </div>
  );
}
