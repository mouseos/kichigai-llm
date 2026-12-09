// The LLM-jp-3-1.8B Instruct3 Unigram vocabulary supplies the comparison token count.
const SPECIAL = /(<(?:unk|s|\/s|(?:MASK|PAD|CLS|SEP|EOD)\|LLM-jp)>)/g;
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

export async function loadTokenCounter(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Tokenizer download failed (${response.status})`);
  return tokenCounter(await response.arrayBuffer());
}

export function tokenCounter(buffer) {
  const input = new DataView(buffer);
  const count = input.getUint32(0, true);
  const pieces = new Map();
  let offset = 4, longest = 0, unknown = Infinity;
  for (let i = 0; i < count; ++i) {
    const length = input.getUint16(offset, true);
    const score = input.getFloat64(offset + 2, true);
    offset += 10;
    const piece = decoder.decode(new Uint8Array(buffer, offset, length));
    offset += length;
    pieces.set(piece, score);
    longest = Math.max(longest, Array.from(piece).length);
    unknown = Math.min(unknown, score);
  }
  if (offset !== input.byteLength) throw new Error("Invalid tokenizer data");
  unknown -= 10;

  function segment(text) {
    if (!text) return 0;
    const glyphs = Array.from("▁" + text.replaceAll(" ", "▁"));
    const scores = new Float64Array(glyphs.length + 1).fill(-Infinity);
    const tokens = new Uint32Array(glyphs.length + 1);
    scores[0] = 0;
    for (let i = 0; i < glyphs.length; ++i) {
      let piece = "";
      for (let j = i; j < glyphs.length && j < i + longest; ++j) {
        piece += glyphs[j];
        const score = pieces.get(piece);
        if (score !== undefined && scores[i] + score > scores[j + 1]) {
          scores[j + 1] = scores[i] + score;
          tokens[j + 1] = tokens[i] + 1;
        }
      }
      if (!pieces.has(glyphs[i]) && scores[i] + unknown > scores[i + 1]) {
        scores[i + 1] = scores[i] + unknown;
        tokens[i + 1] = tokens[i] + encoder.encode(glyphs[i]).length;
      }
    }
    return tokens[glyphs.length];
  }

  return text => text.split(SPECIAL).reduce((total, part, i) => total + (i % 2 ? 1 : segment(part)), 0);
}
