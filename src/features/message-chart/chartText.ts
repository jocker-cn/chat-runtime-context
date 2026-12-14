interface Segment { text: string }
interface Chunk { source: string; cursor: number; result: string; closedAtEnd: boolean }

export const inlineLimit = 8192;

// Each streaming message has its own Markdown fence state, including split markers.
class ChartEncoder {
  private line = "";
  private fence = "";
  private chart = false;
  private length = 0;
  private part?: Segment;
  private readonly save: (part: Segment) => string;

  constructor(save: (part: Segment) => string) {
    this.save = save;
  }

  private append(value: string) {
    if (!this.chart || !value.length) { return value; }
    this.length += value.length;
    if (this.length <= inlineLimit) { return value; }
    if (this.part) {
      this.part.text += value;
      return "";
    }
    this.part = { text: value };
    return this.save(this.part);
  }

  private open(chunk: Chunk, end: number, marker: string, info: string) {
    if (end === chunk.source.length || (marker[0] === "`" && info.includes("`"))) { return; }
    chunk.result += chunk.source.slice(chunk.cursor, end + 1);
    chunk.cursor = end + 1;
    this.fence = marker;
    this.chart = /^chart(?:\s|$)/i.test(info);
    this.length = 0;
  }

  // Keep line breaks and the first bytes of a closing fence visible to Markdown.
  private restoreFence(overlap: number) {
    if (!this.part) { return ""; }
    let cut = this.part.text.length - Math.max(0, overlap);
    if (this.part.text[cut - 1] === "\n") { cut--; }
    if (this.part.text[cut - 1] === "\r") { cut--; }
    const suffix = this.part.text.slice(cut);
    this.part.text = this.part.text.slice(0, cut);
    return suffix;
  }

  private close(chunk: Chunk, start: number, end: number) {
    chunk.result += this.append(chunk.source.slice(chunk.cursor, start));
    chunk.result += this.restoreFence(chunk.cursor - start);
    chunk.cursor = Math.max(chunk.cursor, start);
    this.fence = "";
    this.chart = false;
    this.part = undefined;
    chunk.closedAtEnd = end === chunk.source.length;
  }

  private scan(chunk: Chunk) {
    const markers = /^ {0,3}(`{3,}|~{3,})([^\n]*)/gm;
    for (let match; (match = markers.exec(chunk.source));) {
      const marker = match[1]!, info = match[2]!.trim();
      if (!this.fence) {
        this.open(chunk, markers.lastIndex, marker, info);
      } else if (marker.startsWith(this.fence) && !info) {
        this.close(chunk, match.index, markers.lastIndex);
      }
    }
  }

  encode(delta: string) {
    const source = this.line + delta;
    const chunk = { source, cursor: this.line.length, result: "", closedAtEnd: false };
    this.scan(chunk);
    const start = source.lastIndexOf("\n") + 1;
    // Only retain a possible marker. Do not copy a multi-MB JSON line for every delta.
    this.line = !chunk.closedAtEnd && source.length - start <= 256 ? source.slice(start) : "x";
    return chunk.result + this.append(source.slice(chunk.cursor));
  }
}

/** One session owns the large portions of its charts. Tokens never leave this scope. */
export class ChartText {
  private readonly prefix = `\uE000${crypto.getRandomValues(new Uint32Array(4)).join("-")}/`;
  private readonly key = new RegExp(this.prefix + "(\\d+)\\uE001", "g");
  private readonly parts: Segment[] = [];
  private readonly closedCharts = new Map<string, string>();

  encoder() {
    const encoder = new ChartEncoder((part) => this.prefix + (this.parts.push(part) - 1) + "\uE001");
    return (delta: string) => encoder.encode(delta);
  }

  compact(content: string) {
    if (content.length <= inlineLimit || content.includes(this.prefix)) { return content; }
    return this.encoder()(content);
  }

  expand(content: string) {
    if (!content.includes(this.prefix)) { return content; }
    return content.replace(this.key, (token, n: string) => this.parts[Number(n)]?.text ?? token);
  }

  // An already closed chart is stable while the remaining prose streams in.
  restoreChart = (body: string) => {
    if (!body.includes(this.prefix)) { return body; }
    const cached = this.closedCharts.get(body);
    if (cached !== undefined) { return cached; }
    const code = this.expand(body);
    this.closedCharts.set(body, code);
    return code;
  };

  dispose = () => {
    this.parts.length = 0;
    this.closedCharts.clear();
  };
}
