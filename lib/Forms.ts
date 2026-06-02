// Projection primitives evaluated with access to `since` (weeks elapsed since
// the projection began). Their arguments are raw quantities, not pre-collapsed.
export const PROJECTION_FORMS = new Set(["grow", "linear", "hold", "ramp"]);

// Time-window aggregations whose first argument is a row reference.
export const WINDOW_FORMS = new Set(["sum", "avg", "count", "lowest", "highest", "cumulative", "prev", "delta"]);

// Distribution wrappers map a period-denominated quantity onto weeks. `spread`
// (the default) divides evenly; `front`/`mid`/`back` land the whole amount on
// the first/middle/last week of each period.
export const DISTRIBUTION_FORMS = new Set(["spread", "even", "front", "atStart", "mid", "atMid", "back", "atEnd"]);

