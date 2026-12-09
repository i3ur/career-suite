/**
 * The products the home screen lists, and the tools you use today until each
 * product is built. Shared by the page and the server, so it holds data only.
 */

export type ToolId = "career-tracker" | "self-education" | "gap-checker" | "gap-service";

export interface Tool {
  id: ToolId;
  name: string;
  /** Where the tool listens on this Mac. */
  host: string;
  port: number;
  url: string;
  /** Its repo folder; `~` is your home folder. */
  cwd: string;
  /** The command that runs it in the foreground, as the home screen starts it. */
  command: readonly string[];
}

export const TOOLS: readonly Tool[] = [
  {
    id: "career-tracker",
    name: "Career Tracker",
    host: "127.0.0.1",
    port: 8765,
    url: "http://127.0.0.1:8765/",
    cwd: "~/work/career-tracker",
    command: ["make", "scan", "serve"],
  },
  {
    id: "gap-checker",
    name: "Gap Checker",
    host: "localhost",
    port: 3000,
    url: "http://localhost:3000/",
    cwd: "~/work/gap-checker",
    command: ["pnpm", "dev"],
  },
  {
    // Gap Checker's page calls this service for every report (roadmap 1.1).
    id: "gap-service",
    name: "Gap Checker service",
    host: "127.0.0.1",
    port: 4310,
    url: "http://127.0.0.1:4310/health",
    cwd: "~/work/career-suite",
    command: ["npm", "run", "gap"],
  },
  {
    id: "self-education",
    name: "Self Education",
    host: "127.0.0.1",
    port: 7878,
    url: "http://127.0.0.1:7878/",
    cwd: "~/work/self-education",
    command: ["npm", "run", "learn", "--", "serve"],
  },
];

/** The same command as a line for a terminal. */
export const commandLine = (tool: Tool): string => `cd ${tool.cwd} && ${tool.command.join(" ")}`;

export type ProductId = "evidence-bank" | "cv-letters" | "applications" | "self-education" | "gap-checker";

export interface Product {
  id: ProductId;
  name: string;
  description: string;
  /** When the new app arrives, from the migration roadmap. */
  phase: string;
  /** The tool that does this job today, until the new app replaces it. */
  today?: ToolId;
  /** How you do this job today when no running tool page does it. */
  todayNote?: string;
  /** The new app's page on the home screen, once it has one. */
  href?: string;
}

export const PRODUCTS: readonly Product[] = [
  {
    id: "evidence-bank",
    name: "Evidence Bank",
    description: "Your confirmed facts: Claims, Roles, Projects and Stories, and the questions waiting for review.",
    phase: "Phase 3",
    todayNote: "Now: browse Claims and their links, edit wordings, delete. Other entities: the bank skills in Claude Code",
    href: "/bank",
  },
  {
    id: "cv-letters",
    name: "CV and Letters",
    description: "A CV and cover letter for a job, built only from Claims that match it. Now: save a job and see its fit.",
    phase: "Phase 1",
    todayNote: "Drafting today: Career Tracker's CV and letter skills in Claude Code",
    href: "/cv",
  },
  {
    id: "gap-checker",
    name: "Gap Checker",
    description: "Paste a job posting, get a cited gap report against your evidence.",
    phase: "Phase 1",
    today: "gap-checker",
  },
  {
    id: "applications",
    name: "Applications",
    description: "Saved jobs, stages, interview prep and the outcome report.",
    phase: "Phase 2",
    today: "career-tracker",
  },
  {
    id: "self-education",
    name: "Self Education",
    description: "Your learning library and the gaps you're closing.",
    phase: "Phase 4",
    today: "self-education",
  },
];

/** Entity counts the Evidence Bank tile shows, in order. */
export const BANK_COUNTS = [
  { key: "claim", label: "Claims" },
  { key: "role", label: "Roles" },
  { key: "project", label: "Projects" },
  { key: "story", label: "Stories" },
  { key: "question", label: "To review" },
] as const;

export type BankCountKey = (typeof BANK_COUNTS)[number]["key"];

/** What GET /api/summary returns. */
export interface Summary {
  bank: BankSummary;
  tools: ToolStatus[];
}

export type BankSummary =
  | { ok: true; dir: string; counts: Record<BankCountKey, number>; issues: number }
  | { ok: false; dir?: string; error: string };

export interface ToolStatus {
  id: ToolId;
  /** Something listens on the tool's port. */
  running: boolean;
  /** The process listening, when it can be found. */
  pid?: number;
  /** The home screen started it, so it stops it too (Stop, Ctrl-C, npm run stop). */
  managed: boolean;
  /** When the home screen started it, ISO time. */
  startedAt?: string;
  /** The home screen started it and it has exited (see its log). */
  exited?: boolean;
}
