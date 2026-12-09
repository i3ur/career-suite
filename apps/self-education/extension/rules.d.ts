export type Group = "call" | "suggested" | "other" | "work";
export const GROUPS: Group[];
export function siteOf(url: string): { key: string; hasAccount: boolean };
export function classify(url: string): { group: Group; reason: string; mixed: boolean; site: { key: string; hasAccount: boolean } };
