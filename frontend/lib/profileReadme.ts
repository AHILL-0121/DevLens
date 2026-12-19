/**
 * Profile README and pinned-repo suggestions. Deterministic and grounded: every name, number and skill in
 * the output comes from the fetched data; nothing is invented and no claims are made about the person.
 */
import type { GitHubRepo, ProfileStrength, SkillModel } from "@/types/profile";
import { isAnalyzable } from "@/lib/github";
import { repoQualityScore } from "@/lib/profileStrength";
import { heldSkills } from "@/lib/skillModel";

export interface ProfileReadmeSuggestion {
  /** The special repository GitHub renders on the profile: `<login>/<login>`. */
  repoName: string;
  /** Present in the fetched repo list (case-insensitive). null when the list was truncated and absence is unproven. */
  exists: boolean | null;
  /** Ordered, concrete steps. */
  suggestions: string[];
}

export interface PinnedSuggestion {
  name: string;
  url: string;
  reason: string;
}

export interface ProfileReadmeInput {
  login: string;
  repos: GitHubRepo[];
  skillModel: SkillModel;
  strength?: ProfileStrength | null;
  /** true when more repos exist than were fetched */
  truncated?: boolean;
  now?: Date;
}

const DAY = 24 * 3600 * 1000;
const SAFE_NAME = /^[A-Za-z0-9._-]{1,100}$/;
const SAFE_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const MAX_PINS = 6;

const list = (xs: string[]) =>
  xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

const pushedMs = (r: GitHubRepo) => {
  const t = Date.parse(r.pushed_at ?? r.updated_at);
  return Number.isFinite(t) ? t : 0;
};

/** Candidate repos for showcasing: original, non-empty, non-archived, safe name, not the profile repo itself. */
function showcasable(repos: GitHubRepo[], login: string): GitHubRepo[] {
  const self = login.trim().toLowerCase();
  return repos.filter(
    (r) =>
      isAnalyzable(r) &&
      SAFE_NAME.test(r.name) &&
      r.name.toLowerCase() !== self &&
      !/^\.github(\.io)?$/i.test(r.name),
  );
}

export function suggestPinnedRepos(
  repos: GitHubRepo[],
  opts: { login?: string; now?: Date } = {},
): PinnedSuggestion[] {
  const now = (opts.now ?? new Date()).getTime();
  const pool = showcasable(repos, opts.login ?? "").map((r) => {
    const quality = Math.round(repoQualityScore(r).score * 100);
    const stars = r.stargazers_count || 0;
    const ageDays = Math.max(0, (now - pushedMs(r)) / DAY);
    const recency = pushedMs(r) ? Math.max(0, 1 - ageDays / (3 * 365)) : 0;
    const base = (quality / 100) * 50 + Math.min(1, Math.log10(1 + stars) / 3) * 30 + recency * 20;
    return { r, quality, stars, ageDays, base };
  });

  const picked: typeof pool = [];
  const langCount = new Map<string, number>();
  const rest = [...pool];
  while (picked.length < MAX_PINS && rest.length) {
    // diversity: each repo already picked in the same language multiplies the score by 0.8
    const scored = rest.map((c) => {
      const lang = c.r.language ?? "";
      const seen = lang ? (langCount.get(lang) ?? 0) : 0;
      return { c, s: c.base * 0.8 ** seen };
    });
    scored.sort((a, b) => b.s - a.s || a.c.r.name.localeCompare(b.c.r.name));
    const best = scored[0].c;
    picked.push(best);
    rest.splice(rest.indexOf(best), 1);
    if (best.r.language) langCount.set(best.r.language, (langCount.get(best.r.language) ?? 0) + 1);
  }

  const firstOfLang = new Set<string>();
  return picked.map((c) => {
    const bits = [`quality ${c.quality}/100`, `${c.stars} star${c.stars === 1 ? "" : "s"}`];
    const pushed = pushedMs(c.r);
    bits.push(
      pushed
        ? c.ageDays <= 30
          ? "pushed in the last 30 days"
          : `last pushed ${new Date(pushed).toISOString().slice(0, 10)}`
        : "no push date",
    );
    if (c.r.language) {
      if (!firstOfLang.has(c.r.language)) bits.push(`adds ${c.r.language} to the mix`);
      else bits.push(c.r.language);
      firstOfLang.add(c.r.language);
    }
    return { name: c.r.name, url: c.r.html_url, reason: bits.join(", ") };
  });
}

export function suggestProfileReadme(input: ProfileReadmeInput): ProfileReadmeSuggestion {
  const login = (input.login ?? "").trim();
  const repoName = login;
  const valid = SAFE_LOGIN.test(login);
  const lower = login.toLowerCase();
  const exists: boolean | null = !valid
    ? null
    : input.repos.some((r) => r.name.toLowerCase() === lower)
      ? true
      : input.truncated
        ? null
        : false;

  const out: string[] = [];
  if (valid) {
    if (exists === false) {
      out.push(
        `Create a public repository named "${login}" (exactly your username) and add a README.md. GitHub shows that README at the top of your profile.`,
      );
    } else if (exists === true) {
      out.push(
        `Your "${login}/${login}" repository exists. Make sure it is public and that README.md follows the structure below.`,
      );
    } else {
      out.push(
        `Only part of your repository list was fetched, so DevLens could not confirm whether "${login}/${login}" exists. Check github.com/${login}/${login}; if it is missing, create it as a public repository with a README.md.`,
      );
    }
  } else {
    out.push(
      "Create a public repository named exactly like your GitHub username and add a README.md; GitHub shows it at the top of your profile.",
    );
  }

  out.push(
    "Open with one or two plain sentences: what you build or study and what you are working on now. State only what is true and checkable.",
  );

  const held = heldSkills(input.skillModel, 2)
    .slice()
    .sort(
      (a, b) => b.proficiency - a.proficiency || b.repoCount - a.repoCount || a.name.localeCompare(b.name),
    );
  const fallbackHeld = held.length ? held : heldSkills(input.skillModel, 1);
  const skillNames = [...new Set(fallbackHeld.map((s) => s.name))].slice(0, 6);
  if (skillNames.length) {
    out.push(
      `Add a short "Skills" section listing the technologies your repositories actually show: ${list(skillNames)}.`,
    );
  } else {
    out.push(
      'Add a short "Skills" section once your repositories show clear use of a language or framework (none had enough evidence yet).',
    );
  }

  const best = suggestPinnedRepos(input.repos, { login, now: input.now }).slice(0, 3);
  if (best.length) {
    out.push(
      `Add a "Projects" section featuring ${list(best.map((b) => b.name))}, each with a one-line description of what it does and a link.`,
    );
  } else {
    out.push('Add a "Projects" section as soon as you have an original, non-empty repository to feature.');
  }

  out.push(
    "Finish with how to reach you (a link to your site, LinkedIn or email) and keep the README under one screen.",
  );

  if (input.strength && input.strength.unavailable.length === 0 && input.strength.total < 50) {
    out.push(
      `Your profile strength is ${input.strength.total}/100 (${input.strength.label}); a clear README plus descriptions and topics on your best repositories is the quickest visible improvement.`,
    );
  }

  return { repoName, exists, suggestions: out };
}
