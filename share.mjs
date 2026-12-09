import { parseTweet } from "./vendor/twitter-text.mjs";

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;

function graphemes(text) {
  return segmenter ? Array.from(segmenter.segment(text), item => item.segment) : Array.from(text);
}

export function twitterShare(input, output, pageURL) {
  const draft = (sent, reply) =>
    `世界最速キチガイAIに「${sent}」と送ったら、\n「${reply}」って返ってきた。\n\nあなたには何が返ってくる？\n#変な言葉メーカー`;
  const withinLimit = text => parseTweet(`${text}\n${pageURL}`).weightedLength <= 280;
  let text = draft(input, output);
  if (!withinLimit(text)) {
    const sent = graphemes(input);
    const reply = graphemes(output);
    // Preserve the response first. Count the page URL using Twitter's weighted rules.
    while (sent.length && !withinLimit(text)) {
      sent.pop();
      text = draft(sent.join("").trimEnd() + "…", output);
    }
    while (reply.length && !withinLimit(text)) {
      reply.pop();
      text = draft(sent.join("").trimEnd() + "…", reply.join("").trimEnd() + "…");
    }
  }
  const intent = new URL("https://twitter.com/intent/tweet");
  intent.searchParams.set("text", text);
  intent.searchParams.set("url", pageURL);
  return intent;
}
