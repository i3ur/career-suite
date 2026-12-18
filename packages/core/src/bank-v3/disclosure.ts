import { nearest } from "./confirmation.ts";
import type { Citation } from "./context.ts";
import { fieldValue } from "./file.ts";
import type { Entity } from "./schemas.ts";

export type IntendedUse = { audience: string; purpose: string };
export type PermissionRequest = IntendedUse & {
  citation: Citation;
  confirmationHash: string;
  instructions: string;
  value: string | string[];
};
export type AskUser = (request: PermissionRequest) => Promise<boolean> | boolean;

export function policy(entity: Entity, path: string) {
  const d = entity.frontmatter.disclosure;
  if (typeof d === "string") return d;
  return nearest(d.fields, path) ?? (d.default === "restricted"
    ? { default: d.default, instructions: d.instructions } : d.default);
}

function checkUse(use: IntendedUse) {
  const { audience, purpose } = use ?? {};
  if (typeof audience !== "string" || !audience.trim() || typeof purpose !== "string" || !purpose.trim()) {
    throw new Error("An audience and a specific purpose are required");
  }
}

export function disclosure(get: (id: string) => Entity, isInternal: (id: string, field: string) => boolean) {
  // Review is internal. Only individual values can leave the bank. Containers
  // could include protected children, relationship values contain raw IDs.
  function checkDisclosure({ id, path }: Citation, use: IntendedUse) {
    checkUse(use);
    const entity = get(id);
    const denied = { status: "denied" } as const;
    if (!path || isInternal(id, path)) return denied;
    const value = fieldValue(entity, path);
    if (typeof value !== "string" && !Array.isArray(value)) return denied;
    const rule = policy(entity, path);
    if (rule === "private") return denied;
    if (rule === "public") return { status: "allowed", value } as const;
    const request: PermissionRequest = {
      audience: use.audience, purpose: use.purpose, citation: { id, path },
      confirmationHash: entity.frontmatter.confirmation_hash, instructions: rule.instructions, value,
    };
    return { status: "requires-permission", request } as const;
  }

  async function release(citations: Citation[], use: IntendedUse, askUser?: AskUser) {
    checkUse(use);
    const reviews = citations.map(citation => checkDisclosure(citation, use));
    const result: { label: string; value: string | string[] }[] = [];
    for (const review of reviews) {
      if (review.status === "denied") continue;
      if (review.status === "requires-permission" && (await askUser?.(structuredClone(review.request))) !== true) continue;
      const value = review.status === "allowed" ? review.value : review.request.value;
      result.push({ label: `[${result.length + 1}]`, value });
    }
    return result;
  }

  // Synchronous consumers have already collected one batch of explicit answers.
  function releaseField(citation: Citation, use: IntendedUse, permission?: PermissionRequest) {
    const review = checkDisclosure(citation, use);
    if (review.status === "allowed") return review.value;
    if (review.status === "requires-permission" && permission &&
        permission.citation.id === citation.id && permission.citation.path === citation.path &&
        permission.audience === use.audience && permission.purpose === use.purpose &&
        permission.confirmationHash === review.request.confirmationHash &&
        permission.instructions === review.request.instructions && JSON.stringify(permission.value) === JSON.stringify(review.request.value))
      return review.request.value;
    return undefined;
  }

  return { checkDisclosure, release, releaseField };
}
