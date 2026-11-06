/**
 * Splits text into lines the way Python's str.splitlines() does, so the
 * reader sees exactly the lines Career Tracker's Python tools see.
 */
const LINE_BREAK = new RegExp("\\r\\n|[\\n\\r\\v\\f\\x1c\\x1d\\x1e\\x85\\u2028\\u2029]");

export function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(LINE_BREAK);
  // A trailing line break does not start another line.
  if (LINE_BREAK.test(text.slice(-1)) || text.endsWith("\r\n")) lines.pop();
  return lines;
}

// Python's str.strip() whitespace: str.isspace() characters.
const PY_SPACE = "\\s\\x1c-\\x1f\\x85";
const LEADING = new RegExp(`^[${PY_SPACE}]+`);
const TRAILING = new RegExp(`[${PY_SPACE}]+$`);

/** Python's str.strip() with no arguments. */
export function pyStrip(value: string): string {
  return value.replace(LEADING, "").replace(TRAILING, "");
}
