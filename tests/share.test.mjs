import test from "node:test";
import assert from "node:assert/strict";
import { twitterShare } from "../share.mjs";
import { parseTweet } from "../vendor/twitter-text.mjs";

const page = "https://mouseos.github.io/kichigai-llm/";

test("shares the input and response verbatim when they fit", () => {
  const intent = twitterShare("こんにちは", "ェベップです。", page);
  assert.equal(intent.origin + intent.pathname, "https://twitter.com/intent/tweet");
  assert.equal(intent.searchParams.get("url"), page);
  assert.equal(intent.searchParams.get("text"),
    "世界最速キチガイAIに「こんにちは」と送ったら、\n「ェベップです。」って返ってきた。\n\nあなたには何が返ってくる？\n#変な言葉メーカー");
});

test("shortens an over-limit input without cutting emoji or the response", () => {
  const emoji = "👩🏽‍🚀";
  const output = "モンドョンョンーョンドョンョーーョンドョンョーッワョーッワョーッ";
  const original = ("東京" + emoji).repeat(30);
  const text = twitterShare(original, output, page).searchParams.get("text");
  const sent = text.match(/に「(.+)」と送ったら、/u)[1];
  assert.ok(sent.endsWith("…"));
  assert.ok(original.startsWith(sent.slice(0, -1)));
  const boundaries = Array.from(new Intl.Segmenter("ja").segment(original), x => x.index);
  assert.ok(boundaries.includes(sent.length - 1));
  assert.ok(text.includes(`「${output}」`));
  assert.ok(text.endsWith("#変な言葉メーカー"));
  assert.ok(parseTweet(`${text}\n${page}`).weightedLength <= 280);
});

test("also shortens an unusually long response while retaining the hashtag and URL", () => {
  const text = twitterShare("うん", "あ😀".repeat(160), page).searchParams.get("text");
  assert.match(text, /…」って返ってきた。/u);
  assert.ok(text.endsWith("#変な言葉メーカー"));
  assert.ok(parseTweet(`${text}\n${page}`).weightedLength <= 280);
});

test("uses the Twitter URL weight for an input which contains a long URL", () => {
  const input = "https://example.com/" + "a".repeat(110);
  const text = twitterShare(input, "はい", page).searchParams.get("text");
  assert.ok(text.includes(input));
  assert.ok(parseTweet(`${text}\n${page}`).valid);
});
