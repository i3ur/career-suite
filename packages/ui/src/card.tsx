import type { ReactNode } from "react";

/** A bordered box with an optional title, something on the title's right (a badge) and a footer. */
export function Card(props: { title?: ReactNode; aside?: ReactNode; footer?: ReactNode; children?: ReactNode }) {
  return (
    <article className="ck-card">
      {(props.title || props.aside) && (
        <div className="ck-card-head">
          {props.title && <h3>{props.title}</h3>}
          {props.aside}
        </div>
      )}
      <div className="ck-card-body">{props.children}</div>
      {props.footer && <div className="ck-card-foot">{props.footer}</div>}
    </article>
  );
}

/** A labelled number, for counts. */
export function Stat(props: { label: string; value: ReactNode }) {
  return (
    <div className="ck-stat">
      <div className="ck-stat-value">{props.value}</div>
      <div className="ck-stat-label">{props.label}</div>
    </div>
  );
}

/** A row of Stats that wraps. */
export function Stats(props: { children: ReactNode }) {
  return <div className="ck-stats">{props.children}</div>;
}
