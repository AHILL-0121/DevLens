// Trims raw GitHub API responses (saved as _u_<login>.json / _r_<login>.json, fetched unauthenticated
// with: GET /users/:u and GET /users/:u/repos?per_page=100&type=owner&sort=pushed) into fixtures/real/<login>.json.
// Only fields the engine reads are kept. No languages/root_files/manifests were fetched (60 req/h quota),
// so these profiles use the primary-language fallback, exactly like a rate-limited live run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "real");
const recordedAt = process.argv[2] ?? new Date().toISOString();
for (const login of ["octocat", "torvalds", "gaearon", "sindresorhus"]) {
  const u = JSON.parse(fs.readFileSync(path.join(dir, `_u_${login}.json`), "utf8"));
  const raw = JSON.parse(fs.readFileSync(path.join(dir, `_r_${login}.json`), "utf8"));
  const user = Object.fromEntries(
    [
      "login",
      "name",
      "bio",
      "location",
      "blog",
      "company",
      "type",
      "public_repos",
      "followers",
      "following",
      "created_at",
      "avatar_url",
    ].map((k) => [k, u[k] ?? null]),
  );
  const keys = [
    "id",
    "name",
    "full_name",
    "description",
    "html_url",
    "language",
    "stargazers_count",
    "forks_count",
    "updated_at",
    "created_at",
    "pushed_at",
    "topics",
    "size",
    "fork",
    "archived",
    "disabled",
    "is_template",
    "has_issues",
    "open_issues_count",
    "watchers_count",
    "homepage",
    "default_branch",
  ];
  const repos = raw.map((r) => ({
    ...Object.fromEntries(keys.map((k) => [k, r[k] ?? (k === "topics" ? [] : null)])),
    license: r.license ? { key: r.license.key, spdx_id: r.license.spdx_id, name: r.license.name } : null,
  }));
  fs.writeFileSync(
    path.join(dir, `${login}.json`),
    JSON.stringify(
      { recordedAt, data: { user, repos, truncated: user.public_repos > repos.length, contributions: null } },
      null,
      1,
    ),
  );
}
