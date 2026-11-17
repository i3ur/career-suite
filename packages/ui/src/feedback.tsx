import type { ReactNode } from "react";
import { cx } from "./cx.ts";

/** What a list or page shows when it has nothing: a title, a line of help, an action. */
export function EmptyState(props: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ck-empty">
      <h3>{props.title}</h3>
      {props.children}
      {props.action && <div>{props.action}</div>}
    </div>
  );
}

/** An inline notice: a warning, an error or a hint. */
export function Message(props: { tone?: "info" | "good" | "warn" | "bad"; children: ReactNode }) {
  const tone = props.tone ?? "info";
  return (
    <div className={cx("ck-message", `ck-message--${tone}`)} role={tone === "bad" ? "alert" : "status"}>
      {props.children}
    </div>
  );
}
