import { chatPrompt, generateMondon, loadMondon } from "./runtime.mjs";

const form = document.querySelector("#generator");
const input = document.querySelector("#theme");
const generateButton = document.querySelector("#generate");
const shareButton = document.querySelector("#share");
const status = document.querySelector("#status");
const output = document.querySelector("#result");
const modelBase = "./model/kichigai-0.0045B";
const casual = ["こんにちは", "おはよう", "元気？", "うん", "ありがとう", "またね"];
const pageURL = new URL("./", location.href).href;
const random = () => crypto.getRandomValues(new Uint32Array(1))[0];
let model;

async function read(url, encoding) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`読み込みに失敗しました (${response.status})`);
  return response[encoding]();
}

async function initialize() {
  try {
    const [wasm, weights, layout] = await Promise.all([
      read(`${modelBase}.wasm`, "arrayBuffer"),
      read(`${modelBase}-INT8.bin`, "arrayBuffer"),
      read(`${modelBase}-INT8.json`, "json"),
    ]);
    model = await loadMondon(wasm, new Uint8Array(weights), layout);
    generateButton.disabled = false;
    status.textContent = "";
  } catch {
    status.textContent = "モデルを読み込めませんでした。ページを再読み込みしてください。";
  }
}

input.addEventListener("input", () => {
  generateButton.textContent = input.value.trim() ? "生成する" : "ランダム生成";
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!model || generateButton.disabled) return;
  const theme = input.value.trim();
  generateButton.disabled = true;
  shareButton.hidden = true;
  status.textContent = "生成中…";
  // Yield the current task so the status can paint before synchronous inference.
  await new Promise(resolve => setTimeout(resolve, 0));
  try {
    let text = "";
    for (let attempt = 0; attempt < 4 && !text.trim(); ++attempt) {
      const prompt = chatPrompt(theme || casual[random() % casual.length]);
      const result = generateMondon(model, prompt, { seed: random(), temperature: 0.8, limit: 96 });
      text = result.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "");
    }
    output.textContent = text;
    shareButton.hidden = !text.trim();
    status.textContent = text.trim() ? "" : "返事が空でした。もう一度どうぞ。";
  } catch {
    output.textContent = "";
    status.textContent = "生成できませんでした。もう一度お試しください。";
  } finally {
    generateButton.disabled = false;
  }
});

shareButton.addEventListener("click", async () => {
  const text = output.textContent;
  if (!text.trim()) return;
  const data = { title: "変な言葉メーカー", text, url: pageURL };
  if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare(data))) {
    try {
      await navigator.share(data);
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
      status.textContent = "共有できませんでした。出力を選択してコピーできます。";
      return;
    }
  }
  const intent = new URL("https://twitter.com/intent/tweet");
  intent.searchParams.set("text", text);
  intent.searchParams.set("url", pageURL);
  window.open(intent, "_blank", "noopener,noreferrer");
});

await initialize();
