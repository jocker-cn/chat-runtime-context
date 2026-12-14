/** Keep narrative text and a small table preview in the analytics copy. */
export function compactAgentResponse(content: string): string {
  const lines = content
    .replace(/^ {0,3}(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, "[代码块已省略]")
    .split(/\r?\n/);
  const result: string[] = [];
  const tableSeparator = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;
  for (let i = 0; i < lines.length; i++) {
    result.push(lines[i]);
    if (!lines[i].includes("|") || !tableSeparator.test(lines[i + 1] ?? "")) { continue; }
    i = appendTablePreview(lines, i + 1, result);
  }
  return result.join("\n");
}

function appendTablePreview(lines: string[], separator: number, result: string[]) {
  result.push(lines[separator]);
  let last = separator;
  while (last + 1 < lines.length && lines[last + 1].includes("|")) {
    last++;
    if (last - separator <= 2) { result.push(lines[last]); }
  }
  const omitted = last - separator - 2;
  if (omitted > 0) { result.push(`[表格其余 ${omitted} 行已省略]`); }
  return last;
}
