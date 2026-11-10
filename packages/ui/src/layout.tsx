import type { ReactNode } from "react";

export interface NavItem {
  label: string;
  href: string;
  /** Marks the link as the page you're on. */
  current?: boolean;
}

/** The frame every app shares: a top bar with the suite name and app links, then the page. */
export function AppShell(props: { brand?: string; brandHref?: string; nav?: NavItem[]; children: ReactNode }) {
  const { brand = "Career suite", brandHref = "/", nav = [], children } = props;
  return (
    <div className="ck-shell">
      <header className="ck-topbar">
        <a className="ck-brand" href={brandHref}>
          {brand}
        </a>
        {nav.length > 0 && (
          <nav className="ck-nav" aria-label="Apps">
            {nav.map((item) => (
              <a key={item.href} href={item.href} aria-current={item.current ? "page" : undefined}>
                {item.label}
              </a>
            ))}
          </nav>
        )}
      </header>
      <main className="ck-main">{children}</main>
    </div>
  );
}

/** A page's title, optional one-line description and actions on the right. */
export function Page(props: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="ck-page-head">
        <div>
          <h1>{props.title}</h1>
          {props.description && <p>{props.description}</p>}
        </div>
        {props.actions && <div className="ck-row">{props.actions}</div>}
      </div>
      {props.children}
    </>
  );
}

/** A titled block of a page. */
export function Section(props: { title?: string; children: ReactNode }) {
  return (
    <section className="ck-section">
      {props.title && <h2>{props.title}</h2>}
      {props.children}
    </section>
  );
}

/** Cards laid out in responsive columns. */
export function Grid(props: { children: ReactNode }) {
  return <div className="ck-grid">{props.children}</div>;
}
