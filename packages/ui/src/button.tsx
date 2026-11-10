import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx.ts";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** With an href the button is a link, so it opens with a normal click, middle-click or ⌘-click. */
  href?: string;
  /** Opens the link in a new tab. */
  external?: boolean;
  children: ReactNode;
}

export function Button(props: ButtonProps) {
  const { variant = "secondary", size = "md", href, external, children, type = "button", ...rest } = props;
  const className = cx("ck-button", `ck-button--${variant}`, `ck-button--${size}`);
  if (href !== undefined) {
    return (
      <a
        className={className}
        href={rest.disabled ? undefined : href}
        aria-disabled={rest.disabled || undefined}
        target={external ? "_blank" : undefined}
        rel={external ? "noreferrer" : undefined}
      >
        {children}
      </a>
    );
  }
  return (
    <button className={className} type={type} {...rest}>
      {children}
    </button>
  );
}
