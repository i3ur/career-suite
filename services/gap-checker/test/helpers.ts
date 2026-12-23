import type { GapBank } from "../src/bank.ts";

/** A bank of one fact, which the model cites as E1. */
export const GO_BANK: GapBank = {
  facts: [{
    label: "E1", citation: { id: "CONTRIBUTION-GO" }, sources: ["SOURCE-TEST"],
    external: { group: "G1", kind: "contribution", field: "body", value: "Wrote services in Go", routes: [] },
  }],
};
