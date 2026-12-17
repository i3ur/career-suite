import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { BANK_FILE } from "./bank-v2/kinds.ts";
import { BankFormatError } from "./bank-v2/read.ts";

// A link to a bank would give readers and recovery a different sibling lock.
export function checkBankRoot(dir: string) {
  if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new BankFormatError("Bank root cannot be a symbolic link. Use the actual directory.");
  }
}

// A bank can be empty during first intake or absent between publication renames.
function checkAncestorLock(parent: string) {
  if (existsSync(parent + ".lock")) {
    throw new BankFormatError(
      `Unknown owner of ${parent}.lock. Check which tool created it. Use bank recover only for an interrupted bank write.`,
    );
  }
}

// Setup and conversion can create several missing parents. Check the real
// ancestors of the destination before any command starts writing.
export function checkLocation(bankDir: string, { createParents = false } = {}) {
  const dir = resolve(bankDir);
  checkBankRoot(dir);
  let parent = dirname(dir);
  if (createParents) {
    while (!existsSync(parent) && parent !== dirname(parent)) {
      checkAncestorLock(parent);
      parent = dirname(parent);
    }
  }
  parent = realpathSync(parent);
  for (;;) {
    checkAncestorLock(parent);
    if (existsSync(join(parent, BANK_FILE))) throw new BankFormatError(`Cannot maintain a nested bank inside ${parent}`);
    const next = dirname(parent);
    if (next === parent) return;
    parent = next;
  }
}
