const EOS = 256;
const MASK = 257;
const PATCH = 4;
const VOCAB = 257;
const EDGES = [
  [[0, 0x7f, 0], [0xc2, 0xdf, 1], [0xe0, 0xe0, 3], [0xe1, 0xec, 2],
   [0xed, 0xed, 4], [0xee, 0xef, 2], [0xf0, 0xf0, 6], [0xf1, 0xf3, 5], [0xf4, 0xf4, 7], [EOS, EOS, 8]],
  [[0x80, 0xbf, 0]], [[0x80, 0xbf, 1]], [[0xa0, 0xbf, 1]], [[0x80, 0x9f, 1]],
  [[0x80, 0xbf, 2]], [[0x90, 0xbf, 2]], [[0x80, 0x8f, 2]], [[EOS, EOS, 8]],
];
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function nextState(state, token) {
  const edge = EDGES[state].find(([start, end]) => token >= start && token <= end);
  if (!edge) throw new Error("Invalid UTF-8 transition");
  return edge[2];
}

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ state >>> 15, 1 | state);
    x ^= x + Math.imul(x ^ x >>> 7, 61 | x);
    return (((x ^ x >>> 14) >>> 0) + 0.5) / 4294967296;
  };
}

function legalPatch(scores, fixed, state, random, temperature) {
  let paths = new Map([[state, [0, []]]]);
  for (let i = 0; i < PATCH; ++i) {
    const next = new Map();
    const row = scores.subarray(i * VOCAB, (i + 1) * VOCAB);
    const masked = fixed[i] === MASK;
    const values = masked && temperature
      ? Float64Array.from(row, value => value - temperature * Math.log(-Math.log(random())))
      : row;
    for (const [position, [total, prefix]] of paths) {
      for (const [start, end, destination] of EDGES[position]) {
        let byte = fixed[i];
        if (masked) {
          byte = start;
          for (let j = start + 1; j <= end; ++j) if (values[j] > values[byte]) byte = j;
        } else if (byte < start || byte > end) {
          continue;
        }
        const score = total + (masked ? values[byte] : 0);
        if (!next.has(destination) || score > next.get(destination)[0]) {
          next.set(destination, [score, [...prefix, byte]]);
        }
      }
    }
    paths = next;
  }
  let best;
  for (const candidate of paths.values()) if (!best || candidate[0] > best[0]) best = candidate;
  if (!best) throw new Error("No legal patch");
  return best[1];
}

function halfToFloat(value) {
  const sign = value & 0x8000 ? -1 : 1;
  const exp = value >>> 10 & 31;
  const fraction = value & 1023;
  if (exp === 31) return fraction ? NaN : sign * Infinity;
  if (exp === 0) return sign * fraction * 2 ** -24;
  return sign * (1024 + fraction) * 2 ** (exp - 25);
}

export function unpackWeights(packed, layout, target) {
  const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
  let offset = 0, index = 0;
  for (const section of layout) {
    if (section.encoding === "f32" || section.encoding === "f16") {
      const isHalf = section.encoding === "f16";
      for (let j = 0; j < section.count; ++j) {
        target[index++] = isHalf ? halfToFloat(view.getUint16(offset, true)) : view.getFloat32(offset, true);
        offset += isHalf ? 2 : 4;
      }
    } else if (section.encoding === "affine") {
      const { rows, width, bits } = section;
      const map = offset;
      const mask = (1 << bits) - 1;
      offset += 8 * rows;
      for (let row = 0; row < rows; ++row) {
        const low = view.getFloat32(map + 8 * row, true);
        const step = view.getFloat32(map + 8 * row + 4, true);
        for (let j = 0; j < width; ++j) {
          const position = j * bits;
          const code = (view.getUint8(offset + (position >>> 3)) >>> (position & 7)) & mask;
          target[index++] = low + step * code;
        }
        offset += width * bits / 8;
      }
    } else {
      throw new Error("Unknown weights encoding");
    }
  }
  if (offset !== packed.byteLength || index !== target.length) throw new Error("Incorrect weights layout");
}

export async function loadMondon(binary, weights, layout = null) {
  const { instance } = await WebAssembly.instantiate(binary, { env: {
    expf: Math.exp, tanhf: Math.tanh, logf: Math.log, sqrtf: Math.sqrt,
  } });
  const core = instance.exports;
  const size = core.weight_bytes();
  const address = core.weight_buffer();
  if (layout) {
    unpackWeights(weights, layout, new Float32Array(core.memory.buffer, address, size / 4));
  } else {
    if (weights.byteLength !== size) throw new Error("Incorrect weights size");
    new Uint8Array(core.memory.buffer, address, size).set(weights);
  }
  return core;
}

export function chatPrompt(text) {
  return `利用者：${text}\nアシスタント：`;
}

function prepare(core, prompt) {
  const encoded = encoder.encode(prompt);
  let start = Math.max(0, encoded.length - 4096);
  while (start < encoded.length && (encoded[start] & 0xc0) === 0x80) ++start;
  const bytes = encoded.subarray(start);
  const complete = bytes.length - bytes.length % PATCH;
  core.reset();
  let state = 0;
  for (let i = 0; i < complete; i += PATCH) {
    const patch = bytes.subarray(i, i + PATCH);
    core.advance(...patch);
    for (const byte of patch) state = nextState(state, byte);
  }
  return { prefix: Array.from(bytes.subarray(complete)), state };
}

function logits(core, visible) {
  return new Float32Array(core.memory.buffer, core.score_patch(...visible), PATCH * VOCAB);
}

// Exposes the initial denoising scores for numerical comparison with the FP32 checkpoint.
export function initialScores(core, prompt) {
  const { prefix } = prepare(core, prompt);
  core.read_context();
  const visible = [...prefix, ...Array(PATCH - prefix.length).fill(MASK)];
  return Float32Array.from(logits(core, visible));
}

function denoise(core, prefix, state, random, temperature) {
  const unknown = PATCH - prefix.length;
  const visible = [...prefix, ...Array(unknown).fill(MASK)];
  core.read_context();
  const scores = logits(core, visible);
  const draft = legalPatch(scores, visible, state, random, temperature);
  const eos = draft.indexOf(EOS, prefix.length);
  const end = eos < 0 ? PATCH : eos + 1;
  const unknownSlots = Array.from({ length: unknown }, (_, i) => i + prefix.length);
  const originalScore = i => scores[i * VOCAB + draft[i]];
  if (unknown === 1 || unknownSlots.filter(i => i < end).every(i => originalScore(i) >= Math.log(0.1))) {
    return draft;
  }
  unknownSlots.sort((a, b) => originalScore(b) - originalScore(a));
  for (const i of unknownSlots.slice(0, Math.ceil(unknown / 2))) visible[i] = draft[i];
  return legalPatch(logits(core, visible), visible, state, random, temperature);
}

export function generateMondon(core, prompt, { seed, temperature = 0.65, limit = 96 }) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError("Seed must be a uint32");
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new RangeError("Temperature must be 0–2");
  if (!Number.isInteger(limit) || limit < 1 || limit > 768) throw new RangeError("Limit must be 1–768 bytes");
  const started = performance.now();
  let { prefix, state } = prepare(core, prompt);
  let current = prefix.reduce(nextState, state);
  const ready = performance.now();
  const out = [];
  const random = rng(seed);
  let ended = false, first = null, complete = 0;
  while (out.length < limit && !ended) {
    const patch = denoise(core, prefix, state, random, temperature);
    for (const byte of patch.slice(prefix.length)) {
      if (byte === EOS) {
        ended = true;
        break;
      }
      current = nextState(current, byte);
      out.push(byte);
      if (current === 0) {
        complete = out.length;
        if (first === null) first = performance.now() - started;
      }
      if (out.length === limit) break;
    }
    if (ended || out.length === limit) break;
    core.advance(...patch);
    prefix = [];
    state = current;
  }
  const bytes = Uint8Array.from(out.slice(0, complete));
  const text = decoder.decode(bytes);
  const elapsed = performance.now() - started;
  return { text, ended, seed, bytes: bytes.length, ms: elapsed, prefillMs: ready - started,
           firstMs: first, bytesPerSecond: elapsed ? 1000 * bytes.length / elapsed : null };
}
