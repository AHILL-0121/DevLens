// ---------------------------------------------------------------------------
// GitHub API shapes (subset). Optional fields are filled by lib/github.ts
// enrichment and may be absent in older cached payloads.
// ---------------------------------------------------------------------------
export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  updated_at: string;
  created_at: string;
  topics: string[];
  size: number;
  // Added in the engine rewrite (all optional for backward compatibility)
  pushed_at?: string | null;
  fork?: boolean;
  archived?: boolean;
  disabled?: boolean;
  is_template?: boolean;
  has_issues?: boolean;
  open_issues_count?: number;
  watchers_count?: number;
  homepage?: string | null;
  license?: { key?: string; spdx_id?: string | null; name?: string } | null;
  default_branch?: string;
  /** language -> bytes, from /repos/:o/:r/languages (enrichment) */
  languages?: Record<string, number>;
  /** root-level (and .github/workflows) file paths, from the contents API (top repos only) */
  root_files?: string[];
  /** manifest file name -> raw text (package.json, requirements.txt, ...) (top repos only) */
  manifests?: Record<string, string>;
}

export interface GitHubUser {
  login: string;
  name: string | null;
  bio: string | null;
  email?: string | null;
  location?: string | null;
  blog?: string | null;
  company?: string | null;
  type?: "User" | "Organization" | string;
  public_repos: number;
  followers: number;
  following: number;
  created_at: string;
  avatar_url: string;
}

/** Contribution stats for the last 12 months from GraphQL contributionsCollection. */
export interface ContributionStats {
  from: string;
  to: string;
  totalCommits: number;
  totalPullRequests: number;
  totalReviews: number;
  totalIssues: number;
  totalContributions: number;
  activeDays: number;
  /** Longest run of consecutive days with a contribution (computed from `days`). */
  longestStreak?: number;
  /** Per-day contribution counts (ascending by date, YYYY-MM-DD) for the heatmap. */
  days?: { date: string; count: number }[];
}

/** Everything fetched from GitHub for one username (output of fetchGitHubData). */
export interface GitHubData {
  user: GitHubUser;
  /** All fetched repos (forks/archived/empty included), capped at MAX_REPOS. */
  repos: GitHubRepo[];
  /** True when the account has more repos than were fetched. */
  truncated: boolean;
  fetchedRepoCount: number;
  contributions: ContributionStats | null;
  /** Human-readable notes about degraded data (e.g. "No GITHUB_TOKEN: contribution data unavailable"). */
  notes: string[];
}

// ---------------------------------------------------------------------------
// Repo partitioning
// ---------------------------------------------------------------------------
export interface RepoPartition {
  analyzed: GitHubRepo[];
  forks: GitHubRepo[];
  archived: GitHubRepo[];
  empty: GitHubRepo[];
  templates: GitHubRepo[];
}

// ---------------------------------------------------------------------------
// Skill model
// ---------------------------------------------------------------------------
export type SkillSourceId =
  "language-bytes" | "topic" | "text" | "manifest" | "infra" | "implied" | "adjacent";

export interface SkillEvidence {
  source: SkillSourceId;
  repo?: string;
  detail: string;
  /** contribution of this item to the skill score (after repo-weight and recency) */
  weight: number;
  bytes?: number;
}

export type SkillKind = "direct" | "implied" | "adjacent";

export interface SkillEntry {
  id: string;
  name: string;
  category: string;
  kind: SkillKind;
  /** 0 = no direct evidence (adjacent only), 1 familiar .. 4 expert-level evidence */
  proficiency: 0 | 1 | 2 | 3 | 4;
  /** 0..1, how much independent evidence supports the proficiency */
  confidence: number;
  /** raw evidence score (sum over repos); for adjacent entries the partial credit 0..0.3 */
  score: number;
  repoCount: number;
  firstSeen?: string;
  lastSeen?: string;
  evidence: SkillEvidence[];
  /** for adjacent/implied entries: skill ids that caused them */
  via?: string[];
}

export interface SkillModel {
  skills: SkillEntry[];
  repoSkills: Record<string, string[]>;
  repoCount: number;
  sourcesUsed: string[];
}

// ---------------------------------------------------------------------------
// Profile analysis (kept name; extended)
// ---------------------------------------------------------------------------
export interface ProfileAnalysis {
  /** repos that count for analysis (non-fork, non-archived, non-empty, non-template) */
  totalRepos: number;
  totalStars: number;
  topLanguages: string[];
  /** language -> percent of bytes (integers summing to 100 when any bytes exist) */
  languageDistribution: Record<string, number>;
  averageStars: number;
  /** analyzed repos with a push in the last 6 months */
  recentActivity: number;
  techStack: string[];
  topRepos?: Array<{
    name: string;
    description: string | null;
    stars: number;
    language: string | null;
    url: string;
  }>;
  // --- new ---
  forksCount?: number;
  archivedCount?: number;
  emptyCount?: number;
  templateCount?: number;
  /** total repos fetched (before exclusion) */
  fetchedRepos?: number;
  truncated?: boolean;
  languageBytes?: Record<string, number>;
  /** true if language percentages are based on real byte counts (vs repo-primary-language fallback) */
  bytesBased?: boolean;
  contributions?: ContributionStats | null;
  dataNotes?: string[];
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------
export interface RoleRequirementDef {
  /** a single taxonomy id, or `skills` for an any-of group */
  skill?: string;
  skills?: string[];
  weight: number;
}

export interface RoleDefinition {
  id: string;
  name: string;
  description: string;
  must: RoleRequirementDef[];
  nice: RoleRequirementDef[];
}

export interface RoleRequirementResult {
  label: string;
  skillIds: string[];
  level: "must" | "nice";
  weight: number;
  /** 0..1 credit earned */
  credit: number;
  status: "have" | "adjacent" | "gap";
  matchedSkill?: string;
  proficiency?: number;
}

export interface RoleMatch {
  /** display name (kept for backward compat) */
  role: string;
  matchPercentage: number;
  /** display names of unmet requirements (must first) */
  missing: string[];
  /** display names of requirements the profile has direct/implied evidence for */
  matched: string[];
  score: number;
  // --- new ---
  roleId?: string;
  adjacent?: string[];
  breakdown?: RoleRequirementResult[];
  /** 0..1 how much evidence the model has overall (low for tiny profiles) */
  confidence?: number;
  insufficientEvidence?: boolean;
}

/** Keyed by role id (backend, frontend, data-ml, devops, security, mobile). */
export type RoleAnalysis = Record<string, RoleMatch>;

// ---------------------------------------------------------------------------
// Job description matching
// ---------------------------------------------------------------------------
export interface Requirement {
  /** taxonomy skill id */
  skill: string;
  level: "must" | "nice";
  years?: number;
  /** original text snippet (for UI) */
  raw?: string;
}

export interface RequirementResult {
  requirement: Requirement;
  skillName: string;
  status: "have" | "adjacent" | "gap";
  credit: number;
  proficiency: number;
  evidence: SkillEvidence[];
  /** adjacent: skills that gave partial credit */
  via?: string[];
  /** gap/adjacent: repo that is closest to closing the gap */
  closestRepo?: { name: string; url?: string; reason: string } | null;
  evidenceYears?: number;
  yearsShortfall?: boolean;
}

export interface JdMatchResult {
  /** 0..100, computed by code only */
  score: number;
  have: RequirementResult[];
  adjacent: RequirementResult[];
  gap: RequirementResult[];
  mustCoverage: number;
  niceCoverage: number;
  requirementCount: number;
}

// ---------------------------------------------------------------------------
// Profile strength (replaces the "ATS score")
// ---------------------------------------------------------------------------
export interface StrengthSignal {
  id: string;
  label: string;
  max: number;
  points: number;
  available: boolean;
  explanation: string;
}

export interface StrengthComponent {
  id: "consistency" | "repoQuality" | "collaboration" | "impact" | "presentation";
  name: string;
  max: number;
  points: number;
  signals: StrengthSignal[];
}

export interface ProfileStrength {
  rubricVersion: string;
  /** 0..100 */
  total: number;
  /** grade-free band label */
  label: string;
  components: StrengthComponent[];
  /** one sentence per signal, in rubric order */
  explanations: string[];
  /** signals that could not be evaluated (lower bound caveat) */
  unavailable: string[];
  /** fraction (0..1) of rubric points whose signals were observable */
  coverage: number;
}

// ---------------------------------------------------------------------------
// Insights (consumed by lib/ai.ts / UI; unchanged)
// ---------------------------------------------------------------------------
export interface AIInsights {
  resumeBullets: string[];
  linkedinHeadline: string;
  skillsSection: string[];
  improvementRoadmap: string[];
}

export interface DevLensReport {
  user: GitHubUser;
  analysis: ProfileAnalysis;
  roles: RoleAnalysis;
  insights: AIInsights;
  generatedAt: string;
  // --- new, optional ---
  strength?: ProfileStrength;
  skillModel?: SkillModel;
}
