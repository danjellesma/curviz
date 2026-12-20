/**
 * The Breakdown tab's controls (plan chunk 5.1): the level selects and the drill breadcrumb.
 *
 * Level 1 and level 2 are always offered; level 3 appears once a drill has made level 2 the
 * top level. The options are the group-by menu's (`levelOptions`), and picking a key a
 * neighbour already holds swaps them (`withLevel`), so the selects never show a repeat. The
 * breadcrumb is a row of buttons: every crumb but the last returns to its path.
 */
import type { ReactElement } from "react";

import { levelOptions } from "./plan";
import type { Crumb } from "./plan";
import type { Meta } from "../data/source";

export interface BreakdownControlsProps {
  meta: Meta;
  /** The resolved level dimensions. */
  dims: readonly string[];
  /** How many selects to show (2, or 3 once a drill has happened and a third level exists). */
  selects: number;
  crumbs: readonly Crumb[];
  onLevelChange: (index: number, key: string) => void;
  onCrumb: (path: string[]) => void;
}

export function BreakdownControls({
  meta,
  dims,
  selects,
  crumbs,
  onLevelChange,
  onCrumb,
}: BreakdownControlsProps): ReactElement {
  const options = levelOptions(meta);
  return (
    <>
      <div className="explorer-controls">
        {dims.slice(0, selects).map((key, index) => (
          <label className="explorer-control" key={index}>
            <span>{`Level ${index + 1}`}</span>
            <select
              aria-label={`Level ${index + 1} dimension`}
              value={key}
              onChange={(event) => onLevelChange(index, event.target.value)}
            >
              {options.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <nav className="breadcrumb" aria-label="Drill path">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <span className="breadcrumb-item" key={index}>
              {index > 0 ? <span className="breadcrumb-sep" aria-hidden="true">›</span> : null}
              {last ? (
                <span aria-current="location">{crumb.label}</span>
              ) : (
                <button type="button" className="breadcrumb-link" onClick={() => onCrumb(crumb.path)}>
                  {crumb.label}
                </button>
              )}
            </span>
          );
        })}
      </nav>
    </>
  );
}
