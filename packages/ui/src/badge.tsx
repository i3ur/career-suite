import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export type Tone = "neutral" | "good" | "warn" | "bad" | "info";

/** A short status label, such as "Confirmed" or "Phase 2". */
export function Badge(props: { tone?: Tone; children: ReactNode }) {
  return <span className={cx("ck-badge", `ck-badge--${props.tone ?? "neutral"}`)}>{props.children}</span>;
}

/** A green or grey dot with a label, for "running" / "not running". */
export function StatusDot(props: { on: boolean; children: ReactNode }) {
  return <span className={cx("ck-dot", props.on && "ck-dot--on")}>{props.children}</span>;
}
