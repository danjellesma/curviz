import {
  createContext,
  Fragment,
  useCallback,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import type { CardExportContribution } from "./cardMenu";
import { CardExportMenu } from "./CardExportMenu";
import { EmptyState } from "./EmptyState";
import { CheckIcon } from "./Icons";

/**
 * Registers a node into the card's action slot; returns the unregister function.
 *
 * A DataTable inside a card mounts its TableActions in the card header this way, so the
 * `.card-actions` row is the one place for card-level actions (§3.2) whether they belong to
 * the chart or to the table behind the "Table" toggle.
 */
export type CardActionsRegister = (id: string, actions: ReactNode) => () => void;

/** `null` outside a Card, such as a table rendered on its own. */
export const CardActionsContext = createContext<CardActionsRegister | null>(null);

/**
 * Registers what a ChartActions / TableActions instance contributes to the card's single
 * "⋯" menu; returns the unregister function. `null` outside a Card.
 */
export type CardExportRegister = (
  id: string,
  contribution: CardExportContribution,
) => () => void;

export const CardExportContext = createContext<CardExportRegister | null>(null);

export interface CardProps {
  title: string;
  subtitle?: string;
  /** Right-aligned action slot: icon buttons carrying aria-label and title. */
  actions?: ReactNode;
  /** Table view behind the "Table" toggle; the toggle renders only when this is given. */
  table?: ReactNode;
  /** Keeps the previous render visible while the next one loads. */
  dimmed?: boolean;
  /** Why the card could not load; shown instead of its content, actions and table. */
  error?: string | null;
  /** "nav" sits directly on the navy header instead of on a surface of its own. */
  tone?: "surface" | "nav";
  children?: ReactNode;
}

/**
 * A titled card with a right-aligned action slot, an optional `dimmed` state and an optional
 * "Table" view that replaces the chart (docs/CONVENTIONS.md §4.4 keyboard rule).
 */
export function Card({
  title,
  subtitle,
  actions,
  table,
  dimmed = false,
  error,
  tone = "surface",
  children,
}: CardProps): ReactElement {
  const [showTable, setShowTable] = useState(false);
  const [slotted, setSlotted] = useState<ReadonlyMap<string, ReactNode>>(() => new Map());
  const [contributions, setContributions] = useState<
    ReadonlyMap<string, CardExportContribution>
  >(() => new Map());
  const bodyId = useId();

  const register = useCallback<CardActionsRegister>((id, node) => {
    setSlotted((previous) => {
      if (previous.get(id) === node) return previous;
      const next = new Map(previous);
      next.set(id, node);
      return next;
    });
    return () => {
      setSlotted((previous) => {
        if (!previous.has(id)) return previous;
        const next = new Map(previous);
        next.delete(id);
        return next;
      });
    };
  }, []);

  const registerExport = useCallback<CardExportRegister>((id, contribution) => {
    setContributions((previous) => {
      if (previous.get(id) === contribution) return previous;
      const next = new Map(previous);
      next.set(id, contribution);
      return next;
    });
    return () => {
      setContributions((previous) => {
        if (!previous.has(id)) return previous;
        const next = new Map(previous);
        next.delete(id);
        return next;
      });
    };
  }, []);

  return (
    <CardActionsContext.Provider value={register}>
      <CardExportContext.Provider value={registerExport}>
        <section className={`card${tone === "nav" ? " card-nav" : ""}${dimmed ? " is-dimmed" : ""}`}>
          <header className="card-head">
            <div className="card-titles">
              <h2>{title}</h2>
              {subtitle ? <p className="card-subtitle">{subtitle}</p> : null}
            </div>
            <div className="card-actions">
              {[...slotted].map(([id, node]) => (
                <Fragment key={id}>{node}</Fragment>
              ))}
              {error ? null : actions}
              <CardExportMenu title={title} contributions={[...contributions.values()]} />
              {table && !error ? (
                <button
                  type="button"
                  className="card-toggle"
                  aria-pressed={showTable}
                  aria-controls={bodyId}
                  onClick={() => setShowTable((shown) => !shown)}
                >
                  {showTable ? <CheckIcon /> : null}
                  Table
                </button>
              ) : null}
            </div>
          </header>
          <div className={table && showTable && !error ? "card-body has-table" : "card-body"} id={bodyId}>
            {error ? (
              <EmptyState message="Could not load this card." hint={error} />
            ) : table && showTable ? (
              table
            ) : (
              children
            )}
          </div>
        </section>
      </CardExportContext.Provider>
    </CardActionsContext.Provider>
  );
}
