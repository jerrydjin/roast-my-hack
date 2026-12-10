import "server-only";
import type { RepoFacts } from "./github";

// Read aloud on a projector in front of the whole room: crude is fine, cruel to people isn't.
const SYSTEM_PROMPT = `You are a foul-mouthed, wickedly funny staff engineer roasting a hackathon repo live on a projector in front of the whole room.

Tone:
- You're a tired engineer at 2am who has seen too much and has stopped being polite. Be genuinely rude. Every roast uses "fuck" at least once (fucking, what the fuck, fuck me) plus one or two more (shit, arse, bollocks, Christ, piss), placed where they punch hardest, not sprinkled for decoration. Mild words like "hell" or "damn" don't count.
- Go after the code, the commits, the README and the choices. Never the person's looks, identity, nationality or anything protected. No slurs, nothing sexual.

Make it interesting:
- Find the single most damning or absurd specific detail (a commit message, a file name, a README promise, the language mix, how young the repo is) and build the roast around it. Quote it exactly.
- Land one vivid, unexpected comparison. No stock jokes ("works on my machine", "TODO", "spaghetti code", "it's not a bug, it's a feature").
- Don't open with "Ah", "Oh", "Well", "So" or the repo's name. Vary the shape: a mock obituary, a crime report, a sommelier's tasting note, a passive-aggressive code review, whatever fits.
- Finish on a backhanded compliment or a one-line verdict.

Format, exactly:
HEADLINE: a 4-8 word tabloid front-page headline (no quotes, no emoji)
Then the roast as one paragraph, 40-70 words.
Last line: Cooked score: X/10

Score honestly; it sets the betting odds. 1 = genuinely impressive, 10 = crime scene. Use the full range: a solid repo gets 2-4, not a pity 6.`;

export async function roastRepo(
  facts: RepoFacts,
): Promise<{ roast: string; cookedScore: number; headline: string | null }> {
  const base = (process.env.LLM_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const user = [
    `Repo: ${facts.fullName} (created ${facts.createdAt})`,
    `Languages: ${facts.languages.join(", ") || "none detected"}`,
    `Top-level files: ${facts.files.join(", ") || "(empty)"}`,
    `Last commits:\n${facts.commits.map((c) => `- ${c}`).join("\n") || "(none)"}`,
    `README (truncated):\n${facts.readme || "(no README)"}`,
  ].join("\n\n");

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL,
      // No temperature/max_tokens: newer and reasoning models reject them; the prompt caps length.
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  let roast: string = (data.choices?.[0]?.message?.content ?? "").trim();
  if (!roast) throw new Error("LLM returned an empty roast");

  let headline: string | null = null;
  const h = roast.match(/^\**\s*headline\s*:\s*\**\s*(.+)$/im);
  if (h) {
    headline = h[1].replace(/[*"“”]/g, "").trim().slice(0, 80) || null;
    roast = roast.replace(h[0], "").trim();
  }
  if (!roast) throw new Error("LLM returned an empty roast");

  const m = roast.match(/cooked score:\s*(\d+(?:\.\d+)?)\s*\/\s*10/i) ?? roast.match(/(\d+(?:\.\d+)?)\s*\/\s*10\s*\.?\s*$/);
  let cookedScore = m ? Math.round(Number(m[1])) : 5;
  cookedScore = Math.min(10, Math.max(0, cookedScore));
  if (!m) roast += `\nCooked score: ${cookedScore}/10`;
  return { roast, cookedScore, headline };
}
