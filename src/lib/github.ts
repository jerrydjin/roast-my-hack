import "server-only";

export type RepoRef = { owner: string; repo: string };

/** Accepts github.com URLs (with or without scheme, .git, sub-paths) or "owner/repo". */
export function parseRepoUrl(input: string): RepoRef | null {
  const s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m =
    s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)/i) ??
    s.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) return null;
  return { owner: m[1], repo: m[2] };
}

export const canonicalUrl = ({ owner, repo }: RepoRef) =>
  `https://github.com/${owner}/${repo}`.toLowerCase();

export class RepoError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export type RepoFacts = {
  fullName: string;
  createdAt: string;
  readme: string;
  files: string[];
  commits: string[];
  languages: string[];
};

async function gh(path: string, accept = "application/vnd.github+json") {
  const headers: Record<string, string> = {
    Accept: accept,
    "User-Agent": "roast-my-hack",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return fetch(`https://api.github.com${path}`, { headers, cache: "no-store" });
}

export async function fetchRepoFacts({ owner, repo }: RepoRef): Promise<RepoFacts> {
  const base = `/repos/${owner}/${repo}`;
  const meta = await gh(base);
  if (meta.status === 404) throw new RepoError("Repo not found (is it public?)", 404);
  if (meta.status === 403 || meta.status === 429)
    throw new RepoError("GitHub rate limit hit. Try again in a minute.", 503);
  if (!meta.ok) throw new RepoError(`GitHub error ${meta.status}`, 502);
  const info = await meta.json();
  if (info.private) throw new RepoError("Repo is private", 400);

  const [readmeRes, contentsRes, commitsRes, langsRes] = await Promise.all([
    gh(`${base}/readme`, "application/vnd.github.raw+json"),
    gh(`${base}/contents`),
    gh(`${base}/commits?per_page=10`),
    gh(`${base}/languages`),
  ]);

  const readme = readmeRes.ok ? (await readmeRes.text()).slice(0, 1500) : "";
  const contents = contentsRes.ok ? await contentsRes.json() : [];
  const commits = commitsRes.ok ? await commitsRes.json() : [];
  const langs = langsRes.ok ? await langsRes.json() : {};

  return {
    fullName: info.full_name,
    createdAt: info.created_at,
    readme,
    files: Array.isArray(contents)
      ? contents.slice(0, 40).map((f: { name: string; type: string }) =>
          f.type === "dir" ? `${f.name}/` : f.name,
        )
      : [],
    commits: Array.isArray(commits)
      ? commits.map((c: { commit: { message: string } }) => c.commit.message.split("\n")[0])
      : [],
    languages: Object.keys(langs),
  };
}
