import "server-only";
import type { RepoFacts } from "./github";

const SYSTEM_PROMPT =
  "You're a brutal but funny senior engineer roasting a hackathon repo. Under 60 words. " +
  "Cite real specifics (commit messages, file names, README lines). Punch at the code, not the person. " +
  "End with: Cooked score: X/10.";

export async function roastRepo(facts: RepoFacts): Promise<{ roast: string; cookedScore: number }> {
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

  const m = roast.match(/cooked score:\s*(\d+(?:\.\d+)?)\s*\/\s*10/i) ?? roast.match(/(\d+(?:\.\d+)?)\s*\/\s*10\s*\.?\s*$/);
  let cookedScore = m ? Math.round(Number(m[1])) : 5;
  cookedScore = Math.min(10, Math.max(0, cookedScore));
  if (!m) roast += `\nCooked score: ${cookedScore}/10`;
  return { roast, cookedScore };
}
