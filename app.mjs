import { chatPrompt, generateMondon, loadMondon } from "./runtime.mjs";
import { loadTokenCounter } from "./token-count.mjs";
import { defaultModel, models } from "./models.mjs";

const form = document.querySelector("#generator");
const input = document.querySelector("#theme");
const generateButton = document.querySelector("#generate");
const shareButton = document.querySelector("#share");
const modelPicker = document.querySelector("#model");
const speed = document.querySelector("#speed");
const status = document.querySelector("#status");
const output = document.querySelector("#result");
const casual = ["こんにちは", "おはよう", "元気？", "うん", "ありがとう", "またね"];
const pageURL = new URL("./", location.href).href;
const random = () => crypto.getRandomValues(new Uint32Array(1))[0];
let model;
let loadId = 0;
let outputId = 0;
let tokenization;

for (const name of models.keys()) modelPicker.add(new Option(name, name));
modelPicker.value = defaultModel;

async function read(url, encoding) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`読み込みに失敗しました (${response.status})`);
  return response[encoding]();
}

async function initialize() {
  const selected = modelPicker.value;
  const files = models.get(selected);
  const id = ++loadId;
  ++outputId;
  model = null;
  generateButton.disabled = true;
  shareButton.hidden = true;
  output.textContent = "";
  speed.textContent = "";
  status.textContent = `${selected}を読み込み中…`;
  try {
    const [wasm, weights, layout] = await Promise.all([
      read(files.wasm, "arrayBuffer"),
      read(files.weights, "arrayBuffer"),
      files.layout ? read(files.layout, "json") : null,
    ]);
    if (id !== loadId) return;
    const loaded = await loadMondon(wasm, new Uint8Array(weights), layout);
    if (id !== loadId) return;
    model = loaded;
    generateButton.disabled = false;
    status.textContent = "";
  } catch {
    if (id === loadId) status.textContent = "モデルを読み込めませんでした。版を選び直してください。";
  }
}

function showSpeed(text, elapsed, id) {
  if (!tokenization) {
    tokenization = loadTokenCounter("./model/token-count.bin").catch(error => {
      tokenization = undefined;
      throw error;
    });
  }
  tokenization.then(count => {
    if (id !== outputId) return;
    const rate = elapsed > 0 ? Math.round(1000 * count(text) / elapsed) : 0;
    speed.textContent = `${rate.toLocaleString("ja")} tok/s`;
  }).catch(() => {
    if (id === outputId) speed.textContent = "速度を計測できませんでした";
  });
}

modelPicker.addEventListener("change", initialize);
input.addEventListener("input", () => {
  generateButton.textContent = input.value.trim() ? "生成する" : "ランダム生成";
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!model || generateButton.disabled) return;
  const id = ++outputId;
  const theme = input.value.trim();
  generateButton.disabled = true;
  modelPicker.disabled = true;
  shareButton.hidden = true;
  speed.textContent = "";
  status.textContent = "生成中…";
  // Yield the current task so the status can paint before synchronous inference.
  await new Promise(resolve => setTimeout(resolve, 0));
  try {
    const started = performance.now();
    let text = "";
    for (let attempt = 0; attempt < 4 && !text.trim(); ++attempt) {
      const prompt = chatPrompt(theme || casual[random() % casual.length]);
      const result = generateMondon(model, prompt, { seed: random(), temperature: 0.8, limit: 96 });
      text = result.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "");
    }
    const elapsed = performance.now() - started;
    output.textContent = text;
    shareButton.hidden = !text.trim();
    status.textContent = text.trim() ? "" : "返事が空でした。もう一度どうぞ。";
    if (text.trim()) {
      const intent = new URL("https://twitter.com/intent/tweet");
      intent.searchParams.set("text", `「世界最速キチガイAI」こと「変な言葉メーカー」に一言送ったら、こう返ってきた。\n\n「${text.trim()}」\n\nあなたには何が返ってくる？`);
      intent.searchParams.set("url", pageURL);
      shareButton.href = intent.href;
      showSpeed(text, elapsed, id);
    }
  } catch {
    output.textContent = "";
    status.textContent = "生成できませんでした。もう一度お試しください。";
  } finally {
    generateButton.disabled = false;
    modelPicker.disabled = false;
  }
});

await initialize();
