import { StagedItemInput } from "@/lib/repositories/importRepository";

export interface GitHubRepoSummary {
  name: string;
  fullName: string;
  description: string | null;
  language: string | null;
  topics: string[];
  stars: number;
  forks: number;
  url: string;
  updatedAt: string;
}

export type GithubRepoMetadata = GitHubRepoSummary;

export interface FetchUserReposOptions {
  username: string;
  token?: string;
}

export interface GitHubRepoContextSummary {
  fullName: string;
  url: string;
  description: string | null;
  language: string | null;
  topics: string[];
  topFiles: string[];
  readmeExcerpt: string | null;
  contextDigest: string;
}

export class GitHubImportService {
  /**
   * Parses either "owner/repo" or "https://github.com/owner/repo..." strictly to prevent SSRF.
   */
  static parseGitHubRepoSlug(input: string): { owner: string; repo: string } | null {
    const trimmed = input.trim();
    const urlMatch = trimmed.match(
      /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git|\/.*|\?.*|#.*)?$/i
    );
    if (urlMatch?.[1] && urlMatch?.[2]) {
      return { owner: urlMatch[1], repo: urlMatch[2] };
    }
    const slugMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
    if (slugMatch?.[1] && slugMatch?.[2]) {
      return { owner: slugMatch[1], repo: slugMatch[2] };
    }
    return null;
  }

  /**
   * Fetches public repository metadata, top-level files, and README content strictly from api.github.com.
   */
  static async fetchPublicRepoContext(
    repoUrlOrSlug: string,
    token?: string
  ): Promise<GitHubRepoContextSummary> {
    const parsed = this.parseGitHubRepoSlug(repoUrlOrSlug);
    if (!parsed) {
      throw new Error("Enter a valid GitHub repo URL (e.g. https://github.com/owner/repo) or owner/repo.");
    }

    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "ResumeMaker-InterviewCoach/1.0",
    };
    if (token) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    const baseApi = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    try {
      const [metaRes, readmeRes, contentsRes] = await Promise.all([
        fetch(baseApi, { headers, signal: controller.signal }),
        fetch(`${baseApi}/readme`, {
          headers: { ...headers, Accept: "application/vnd.github.raw+json" },
          signal: controller.signal,
        }).catch(() => null),
        fetch(`${baseApi}/contents`, { headers, signal: controller.signal }).catch(() => null),
      ]);

      if (metaRes.status === 404) {
        throw new Error(
          `Repository '${parsed.owner}/${parsed.repo}' was not found or is private. Paste its README or notes directly instead.`
        );
      }
      if (metaRes.status === 403 || metaRes.status === 429) {
        throw new Error(
          "GitHub API rate limit reached for unauthenticated requests. Paste your README or architecture notes directly instead."
        );
      }
      if (!metaRes.ok) {
        throw new Error(`GitHub API error (${metaRes.status}).`);
      }

      const [meta, rawReadme] = await Promise.all([
        metaRes.json(),
        readmeRes && readmeRes.ok ? readmeRes.text() : Promise.resolve(""),
      ]);
      const cleanReadme = rawReadme
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, 4500);

      let topFiles: string[] = [];
      if (contentsRes && contentsRes.ok) {
        const contentsJson = await contentsRes.json().catch(() => []);
        if (Array.isArray(contentsJson)) {
          topFiles = contentsJson
            .slice(0, 20)
            .map((item: any) => (item?.type === "dir" ? `${item.name}/` : String(item?.name || "")))
            .filter(Boolean);
        }
      }

      const parts = [
        `GitHub Repository: ${meta.full_name} (${meta.html_url})`,
        meta.description ? `Description: ${meta.description}` : "",
        meta.language ? `Primary Language: ${meta.language}` : "",
        Array.isArray(meta.topics) && meta.topics.length > 0
          ? `Topics: ${meta.topics.slice(0, 10).join(", ")}`
          : "",
        topFiles.length > 0 ? `Top-Level Files: ${topFiles.join(", ")}` : "",
        cleanReadme ? `\nREADME Excerpt:\n${cleanReadme}` : "",
      ].filter(Boolean);

      return {
        fullName: meta.full_name,
        url: meta.html_url,
        description: meta.description || null,
        language: meta.language || null,
        topics: Array.isArray(meta.topics) ? meta.topics : [],
        topFiles,
        readmeExcerpt: cleanReadme || null,
        contextDigest: parts.join("\n").slice(0, 5800),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetches public repositories for a given GitHub username
   */
  static async listUserRepos(username: string, token?: string): Promise<GitHubRepoSummary[]> {
    const cleanUser = username.trim().replace(/^@/, "");
    if (!cleanUser) throw new Error("GitHub username is required.");

    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "ResumeMaker-Intake/1.0",
    };
    if (token) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    let res: Response;
    try {
      res = await fetch(`https://api.github.com/users/${encodeURIComponent(cleanUser)}/repos?sort=updated&per_page=15`, {
        headers,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 404) {
      throw new Error(`GitHub user '${cleanUser}' not found.`);
    }
    if (res.status === 403 || res.status === 429) {
      throw new Error("GitHub API rate limit exceeded. Provide a personal access token for higher limits.");
    }
    if (!res.ok) {
      throw new Error(`GitHub API error: ${res.statusText}`);
    }

    const data = await res.json();
    if (!Array.isArray(data)) return [];

    return data.map((repo: any) => ({
      name: repo.name,
      fullName: repo.full_name,
      description: repo.description || null,
      language: repo.language || null,
      topics: repo.topics || [],
      stars: repo.stargazers_count || 0,
      forks: repo.forks_count || 0,
      url: repo.html_url,
      updatedAt: repo.updated_at,
    }));
  }

  static async fetchUserRepos(options: FetchUserReposOptions): Promise<GitHubRepoSummary[]> {
    return this.listUserRepos(options.username, options.token);
  }

  /**
   * Converts selected GitHub repositories into staged project entries
   */
  static convertReposToStagedItems(repos: GitHubRepoSummary[]): StagedItemInput[] {
    return repos.map((repo) => {
      const bullets: string[] = [];

      // Headline bullet
      const langPart = repo.language ? ` in ${repo.language}` : "";
      const descPart = repo.description ? ` focused on ${repo.description.replace(/\.$/, "")}` : "";
      bullets.push(`Architected and open-sourced ${repo.name}${langPart}${descPart}.`);

      // Technologies & Topics bullet
      if (repo.topics.length > 0) {
        bullets.push(`Implemented modern distributed patterns leveraging ${repo.topics.slice(0, 6).join(", ")}.`);
      }

      // Metric & Traction bullet
      if (repo.stars > 0 || repo.forks > 0) {
        bullets.push(`Maintained open-source repository reaching ${repo.stars} stars and ${repo.forks} forks.`);
      }

      return {
        entryType: "project",
        rawSnippet: `GitHub Repository: ${repo.url}\n${repo.description || ""}`,
        parsedDataJson: {
          title: repo.name,
          organization: "Open Source / GitHub",
          location: repo.url,
          descriptionContext: repo.description || null,
          bullets: bullets.length > 0 ? bullets : [`Open-source software project: ${repo.name}`],
        },
        confidence: 0.95,
      };
    });
  }

  static transformReposToProjectItems(repos: GitHubRepoSummary[]): StagedItemInput[] {
    return this.convertReposToStagedItems(repos);
  }
}

export const GithubImportService = GitHubImportService;
