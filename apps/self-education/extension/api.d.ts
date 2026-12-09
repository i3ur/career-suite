export interface Tab { url?: string; title?: string; [k: string]: unknown }
export type Result =
  | { kind: "saved"; id: string }
  | { kind: "exists"; id: string; message?: string }
  | { kind: "error"; message: string };
export const DEFAULT_SERVER: string;
export const PRIORITIES: string[];
export const DEFAULT_PRIORITY: string;
export function normalizeServer(value?: string | null): string;
export function parseTags(input?: string | null): string[];
export function isSavableUrl(url: unknown): boolean;
export function savableTabs<T extends Tab>(tabs: T[]): T[];
export function defaultSelection(tabs: Tab[], savedUrls: Set<string>): string[];
export function inboxText(urls: string[]): string;
export function mapResult(status: number, body: any): Result;
export function checkHealth(base: string, fetchFn?: typeof fetch): Promise<boolean>;
export function findItems(base: string, url: string, fetchFn?: typeof fetch): Promise<any[]>;
export function saveTab(base: string, tab: Tab, opts?: { priority?: string; tags?: string[] }, fetchFn?: typeof fetch): Promise<Result>;
