# @career/ui

React components that every app shares.

- Import `@career/ui/styles.css` once per app.
- Colours are CSS variables on `:root` (`--ck-*`). They follow the system light or dark mode.
- Every class starts with `ck-`.

## Components

- Layout: `AppShell` (a top bar with the suite name and app links, then the page), `Page` (title, description, actions), `Section`, `Grid`.
- `Button`: `primary`, `secondary` or `ghost`; `sm` or `md`. With `href` it renders a link.
- `Card` (title, a badge on the right, footer), `Stat` and `Stats` for counts.
- `Badge` (`neutral`, `good`, `warn`, `bad`, `info`) and `StatusDot`.
- `Table`: typed columns (`cell` renders a cell, `numeric` aligns right), rows, and a message when it is empty.
- `EmptyState` and `Message` (info, warning, error).

Add a component here when a second app needs it. Styles that only one app uses stay in that app.
