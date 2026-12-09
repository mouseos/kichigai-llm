import { chatPrompt, generateMondon, loadMondon } from "./runtime.mjs";
import { loadTokenCounter } from "./token-count.mjs";
import { defaultModel, models } from "./models.mjs";
import { twitterShare } from "./share.mjs?v=2";

const form = document.querySelector("#generator");
const input = document.querySelector("#theme");
const generateButton = document.querySelector("#generate");
const modelPicker = document.querySelector("#model");
const status = document.querySelector("#status");
const conversation = document.querySelector("#conversation");
const messages = document.querySelector("#messages");
const replyActions = document.querySelector("#reply-actions");
const casual = ["こんにちは", "おはよう", "元気？", "うん", "ありがとう", "またね"];
const pageURL = new URL("./", location.href).href;
const random = () => crypto.getRandomValues(new Uint32Array(1))[0];
let model;
let loadId = 0;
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
  model = null;
  generateButton.disabled = true;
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

function showSpeed(text, elapsed, speed) {
  if (!tokenization) {
    tokenization = loadTokenCounter("./model/token-count.bin").catch(error => {
      tokenization = undefined;
      throw error;
    });
  }
  tokenization.then(count => {
    const rate = elapsed > 0 ? Math.round(1000 * count(text) / elapsed) : 0;
    speed.textContent = `${rate.toLocaleString("ja")} tok/s`;
  }).catch(() => {
    speed.textContent = "速度を計測できませんでした";
  });
}

function appendMessage(speaker, text, { sent, elapsed } = {}) {
  const message = document.createElement("li");
  message.className = `message ${speaker}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  const name = document.createElement("span");
  name.className = "sr-only";
  name.textContent = speaker === "user" ? "私：" : "キチガイAI：";
  const content = document.createElement("p");
  content.className = "message-text";
  content.textContent = text;
  bubble.append(name, content);
  if (speaker === "assistant") {
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = "🤪";
    avatar.setAttribute("aria-hidden", "true");
    message.append(avatar);
    const actions = replyActions.content.cloneNode(true);
    actions.querySelector(".share").href = twitterShare(sent, text.trim(), pageURL).href;
    const speed = actions.querySelector(".speed");
    bubble.append(actions);
    showSpeed(text, elapsed, speed);
  }
  message.append(bubble);
  messages.append(message);
  conversation.scrollTop = conversation.scrollHeight;
}

function updateButton() {
  generateButton.textContent = input.value.trim() ? "送る" : "ランダム生成";
}

modelPicker.addEventListener("change", initialize);
input.addEventListener("input", updateButton);

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!model || generateButton.disabled) return;
  const sent = input.value.trim() || casual[random() % casual.length];
  generateButton.disabled = true;
  modelPicker.disabled = true;
  status.textContent = "生成中…";
  input.value = "";
  updateButton();
  appendMessage("user", sent);
  // Yield the current task so the status can paint before synchronous inference.
  await new Promise(resolve => setTimeout(resolve, 0));
  try {
    const started = performance.now();
    const prompt = chatPrompt(sent);
    let text = "";
    for (let attempt = 0; attempt < 4 && !text.trim(); ++attempt) {
      const result = generateMondon(model, prompt, { seed: random(), temperature: 0.8, limit: 96 });
      text = result.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "");
    }
    const elapsed = performance.now() - started;
    status.textContent = text.trim() ? "" : "返事が空でした。もう一度どうぞ。";
    if (text.trim()) appendMessage("assistant", text, { sent, elapsed });
  } catch {
    status.textContent = "生成できませんでした。もう一度お試しください。";
  } finally {
    generateButton.disabled = false;
    modelPicker.disabled = false;
  }
});

await initialize();
