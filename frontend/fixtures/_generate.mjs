// Regenerates fixtures/*.json (recorded-GitHub-API-shaped, synthetic). Run: node fixtures/_generate.mjs
// Ground truth (expected.json) is HAND-LABELLED below, not derived from the analyzer.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const NOW = Date.parse("2026-12-01T00:00:00Z");
const MONTH = 30.44 * 86400000;
let nextId = 1000;
let seed = 42;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const iso = (monthsAgo) => new Date(NOW - monthsAgo * MONTH).toISOString().replace(/\.\d+Z$/, "Z");
const KB = 1024;

function repo(login, name, o = {}) {
  const langs = o.langs
    ? Object.fromEntries(Object.entries(o.langs).map(([k, v]) => [k, Math.round(v * KB)]))
    : undefined;
  const primary = o.lang ?? (langs ? Object.entries(langs).sort((a, b) => b[1] - a[1])[0][0] : null);
  const r = {
    id: nextId++,
    name,
    full_name: `${login}/${name}`,
    description: o.desc ?? null,
    html_url: `https://github.com/${login}/${name}`,
    language: primary,
    stargazers_count: o.stars ?? 0,
    forks_count: o.forks ?? 0,
    created_at: iso(o.created ?? 24),
    updated_at: iso(o.pushed ?? 3),
    pushed_at: iso(o.pushed ?? 3),
    topics: o.topics ?? [],
    size: o.size ?? (langs ? Math.round((Object.values(langs).reduce((a, b) => a + b, 0) / KB) * 1.3) : 100),
    fork: !!o.fork,
    archived: !!o.archived,
    disabled: false,
    is_template: !!o.template,
    has_issues: true,
    open_issues_count: o.issues ?? 0,
    watchers_count: o.stars ?? 0,
    homepage: o.homepage ?? null,
    license:
      o.license === false ? null : o.license ? { key: "mit", spdx_id: "MIT", name: "MIT License" } : null,
    default_branch: "main",
  };
  if (langs) r.languages = langs;
  if (o.files) r.root_files = o.files;
  if (o.manifests) r.manifests = o.manifests;
  return r;
}
const user = (login, o = {}) => ({
  login,
  name: o.name === undefined ? login : o.name,
  bio: o.bio ?? null,
  location: o.location ?? null,
  blog: o.blog ?? null,
  company: o.company ?? null,
  type: o.type ?? "User",
  email: null,
  public_repos: o.public_repos ?? 0,
  followers: o.followers ?? 0,
  following: o.following ?? 0,
  created_at: iso(o.joined ?? 60),
  avatar_url: `https://avatars.githubusercontent.com/u/${nextId}`,
});
const pkg = (deps, dev = {}) =>
  JSON.stringify({
    name: "app",
    dependencies: Object.fromEntries(deps.map((d) => [d, "^1.0.0"])),
    devDependencies: Object.fromEntries(Object.keys(dev).length ? Object.entries(dev) : []),
  });
const GOOD_FILES = ["README.md", "LICENSE", "src/", "tests/", ".github/workflows/ci.yml", ".gitignore"];
const contrib = (c, pr, rv, ad) => ({
  from: iso(12),
  to: iso(0),
  totalCommits: c,
  totalPullRequests: pr,
  totalReviews: rv,
  totalIssues: 3,
  totalContributions: c + pr + rv + 3,
  activeDays: ad,
});

const fixtures = {};
const add = (name, u, repos, expected, contributions = null, truncated = false) => {
  fixtures[name] = { data: { user: u, repos, truncated, contributions }, expected };
};

// 1 frontend
{
  const L = "mira-frontend";
  add(
    "frontend-dev",
    user(L, {
      name: "Mira Okafor",
      bio: "Frontend engineer. Design systems, accessibility, React.",
      location: "Lagos",
      blog: "https://mira.dev",
      public_repos: 6,
      followers: 210,
      joined: 70,
    }),
    [
      repo(L, "portfolio-site", {
        langs: { TypeScript: 180, CSS: 40, HTML: 5 },
        topics: ["nextjs", "tailwindcss", "portfolio"],
        desc: "Personal site built with Next.js and Tailwind",
        stars: 34,
        license: true,
        pushed: 1,
        created: 30,
        homepage: "https://mira.dev",
        files: GOOD_FILES,
        manifests: {
          "package.json": pkg(["next", "react", "react-dom", "tailwindcss"], { typescript: "5", jest: "29" }),
        },
      }),
      repo(L, "design-system", {
        langs: { TypeScript: 300, CSS: 60 },
        topics: ["react", "typescript", "storybook", "design-system"],
        desc: "Accessible React component library",
        stars: 120,
        forks: 14,
        license: true,
        pushed: 2,
        created: 22,
        files: GOOD_FILES,
        manifests: { "package.json": pkg(["react", "react-dom"], { typescript: "5", jest: "29" }) },
      }),
      repo(L, "react-dashboard", {
        langs: { JavaScript: 220, CSS: 35, HTML: 3 },
        topics: ["react", "redux", "d3"],
        desc: "Analytics dashboard with React, Redux and D3",
        stars: 18,
        pushed: 7,
        created: 36,
      }),
      repo(L, "weather-app", {
        langs: { JavaScript: 40, HTML: 8, CSS: 12 },
        desc: "Vanilla JS weather widget",
        stars: 3,
        pushed: 20,
        created: 40,
      }),
      repo(L, "blog-nextjs", {
        langs: { TypeScript: 90, CSS: 15 },
        topics: ["next-js", "mdx"],
        desc: "Markdown blog on Next.js",
        stars: 7,
        pushed: 5,
        created: 18,
      }),
      repo(L, "dotfiles", { langs: { Shell: 12, Lua: 20 }, desc: "My dotfiles", pushed: 4, created: 50 }),
    ],
    {
      expectedSkills: ["javascript", "typescript", "react", "nextjs", "css", "tailwind"],
      acceptableExtras: ["html", "d3", "redux", "jest", "shell", "lua", "sass"],
      absentSkills: ["java", "python", "kubernetes", "vue", "angular"],
      bestRole: "frontend",
    },
    contrib(640, 38, 22, 190),
  );
}
// 2 ML engineer
{
  const L = "ravi-ml";
  add(
    "ml-engineer",
    user(L, {
      name: "Ravi Menon",
      bio: "ML engineer. NLP & computer vision.",
      location: "Bengaluru",
      public_repos: 6,
      followers: 95,
      joined: 66,
    }),
    [
      repo(L, "bert-sentiment", {
        langs: { Python: 60, "Jupyter Notebook": 400 },
        topics: ["nlp", "pytorch", "huggingface", "machine-learning"],
        desc: "Fine-tuning transformers for sentiment analysis",
        stars: 85,
        forks: 12,
        license: true,
        pushed: 2,
        created: 20,
        files: GOOD_FILES,
        manifests: { "requirements.txt": "torch==2.1\ntransformers>=4.30\npandas\nnumpy\nscikit-learn\n" },
      }),
      repo(L, "object-detector", {
        langs: { Python: 120, "Jupyter Notebook": 150 },
        topics: ["computer-vision", "deep-learning", "opencv"],
        desc: "YOLO-style detector in PyTorch",
        stars: 40,
        pushed: 6,
        created: 30,
        manifests: { "requirements.txt": "torch\ntorchvision\nopencv-python\nnumpy\n" },
      }),
      repo(L, "churn-model", {
        langs: { Python: 45, "Jupyter Notebook": 200 },
        topics: ["scikit-learn", "xgboost"],
        desc: "Customer churn prediction with gradient boosting",
        stars: 12,
        pushed: 10,
        created: 28,
        manifests: { "requirements.txt": "scikit-learn\nxgboost\npandas\nmatplotlib\n" },
      }),
      repo(L, "ml-serving", {
        langs: { Python: 80, Dockerfile: 2 },
        topics: ["mlops", "fastapi", "docker"],
        desc: "Serving models with FastAPI and Docker",
        stars: 9,
        pushed: 3,
        created: 14,
        files: ["Dockerfile", "README.md", "tests/", ".github/workflows/ci.yml"],
        manifests: { "requirements.txt": "fastapi\nuvicorn\ntorch\nmlflow\n" },
      }),
      repo(L, "kaggle-notebooks", {
        langs: { "Jupyter Notebook": 600, Python: 30 },
        topics: ["kaggle", "data-science"],
        desc: "Competition notebooks",
        stars: 22,
        pushed: 4,
        created: 40,
      }),
      repo(L, "sql-practice", { langs: { PLpgSQL: 15 }, desc: "SQL exercises", pushed: 15, created: 30 }),
    ],
    {
      expectedSkills: [
        "python",
        "pytorch",
        "pandas",
        "numpy",
        "scikit-learn",
        "jupyter",
        "huggingface",
        "machine-learning",
      ],
      acceptableExtras: [
        "nlp",
        "deep-learning",
        "computer-vision",
        "opencv",
        "xgboost",
        "docker",
        "fastapi",
        "mlflow",
        "sql",
        "postgresql",
        "data-analysis",
      ],
      absentSkills: ["javascript", "react", "java", "kubernetes"],
      bestRole: "data-ml",
    },
    contrib(410, 12, 5, 120),
  );
}
// 3 security
{
  const L = "nina-sec";
  add(
    "security-researcher",
    user(L, {
      name: "Nina Volkov",
      bio: "Offensive security. CTF player. Reverse engineering.",
      location: "Tallinn",
      public_repos: 6,
      followers: 180,
      joined: 55,
    }),
    [
      repo(L, "ctf-writeups", {
        langs: { Python: 22, Shell: 3 },
        topics: ["ctf", "hackthebox", "writeups"],
        desc: "CTF writeups and solve scripts",
        stars: 60,
        pushed: 2,
        created: 36,
      }),
      repo(L, "port-scanner", {
        langs: { Python: 35 },
        topics: ["nmap", "network-security", "penetration-testing"],
        desc: "Custom async port scanner",
        stars: 25,
        pushed: 8,
        created: 30,
        license: true,
      }),
      repo(L, "exploit-poc", {
        langs: { C: 85, Python: 14 },
        topics: ["exploit", "cve", "buffer-overflow"],
        desc: "Proof-of-concept exploits for public CVEs",
        stars: 150,
        forks: 30,
        pushed: 3,
        created: 26,
        license: true,
        files: ["README.md", "LICENSE", "poc/"],
      }),
      repo(L, "burp-extensions", {
        langs: { Java: 95 },
        topics: ["burpsuite", "owasp", "web-security"],
        desc: "Burp Suite extensions for XSS and SQL injection testing",
        stars: 45,
        pushed: 5,
        created: 20,
      }),
      repo(L, "malware-lab", {
        langs: { Assembly: 18, C: 40 },
        topics: ["malware-analysis", "reverse-engineering"],
        desc: "Malware analysis notes and unpackers",
        stars: 70,
        pushed: 4,
        created: 24,
      }),
      repo(L, "osint-tools", {
        langs: { Python: 28 },
        topics: ["osint"],
        desc: "OSINT helper scripts",
        stars: 8,
        pushed: 12,
        created: 28,
      }),
    ],
    {
      expectedSkills: [
        "python",
        "c",
        "ctf",
        "exploit-development",
        "reverse-engineering",
        "malware-analysis",
        "owasp",
      ],
      acceptableExtras: [
        "assembly",
        "java",
        "osint",
        "burp-suite",
        "network-security",
        "nmap",
        "penetration-testing",
        "shell",
        "linux",
        "cryptography",
      ],
      absentSkills: ["react", "kubernetes", "django", "javascript"],
      bestRole: "security",
    },
    contrib(300, 9, 4, 95),
  );
}
// 4 student with 3 repos
{
  const L = "sam-student";
  add(
    "student-3-repos",
    user(L, { name: "Sam", bio: "CS student", public_repos: 3, followers: 4, joined: 14 }),
    [
      repo(L, "java-oop-assignments", {
        langs: { Java: 60 },
        desc: "University OOP assignments",
        pushed: 4,
        created: 12,
      }),
      repo(L, "todo-app", {
        langs: { JavaScript: 18, HTML: 6, CSS: 5 },
        desc: "Simple todo app",
        pushed: 6,
        created: 9,
      }),
      repo(L, "iris-classifier", {
        langs: { Python: 9, "Jupyter Notebook": 40 },
        topics: ["machine-learning"],
        desc: "Iris dataset classifier with scikit-learn",
        pushed: 2,
        created: 4,
      }),
    ],
    {
      expectedSkills: ["java", "python", "javascript"],
      acceptableExtras: ["html", "css", "jupyter", "machine-learning", "scikit-learn"],
      absentSkills: ["react", "kubernetes", "rust", "kotlin", "c"],
      bestRole: "backend",
      acceptableRoles: ["backend", "data-ml"],
    },
  );
}
// 5 prolific maintainer (devops)
{
  const L = "devon-oss";
  const rs = [
    repo(L, "kube-reaper", {
      langs: { Go: 420, Shell: 12, Dockerfile: 2, Makefile: 5 },
      topics: ["kubernetes", "operator", "golang"],
      desc: "Kubernetes operator that cleans up idle resources",
      stars: 2400,
      forks: 210,
      license: true,
      pushed: 1,
      created: 40,
      issues: 30,
      files: [
        "README.md",
        "LICENSE",
        "Dockerfile",
        "charts/reaper/Chart.yaml",
        "charts/",
        ".github/workflows/ci.yml",
        "test/",
      ],
      manifests: {
        "go.mod":
          "module github.com/devon-oss/kube-reaper\n\nrequire (\n\tk8s.io/client-go v0.28.0\n\tgithub.com/prometheus/client_golang v1.17.0\n)\n",
      },
    }),
    repo(L, "tf-modules", {
      langs: { HCL: 140, Shell: 6 },
      topics: ["terraform", "aws", "infrastructure-as-code"],
      desc: "Reusable Terraform modules for AWS",
      stars: 890,
      forks: 120,
      license: true,
      pushed: 2,
      created: 36,
      files: ["README.md", "LICENSE", "main.tf", "modules/", ".github/workflows/lint.yml"],
    }),
    repo(L, "helm-charts", {
      langs: { Smarty: 30, Shell: 4 },
      topics: ["helm", "kubernetes", "charts"],
      desc: "Helm charts for common services",
      stars: 330,
      forks: 60,
      license: true,
      pushed: 3,
      created: 30,
      files: ["README.md", "charts/", ".github/workflows/release.yml"],
    }),
    repo(L, "ci-templates", {
      langs: { Shell: 25, Python: 15 },
      topics: ["github-actions", "ci-cd"],
      desc: "Reusable GitHub Actions workflows",
      stars: 410,
      license: true,
      pushed: 1,
      created: 28,
      files: ["README.md", ".github/workflows/build.yml", ".github/workflows/deploy.yml"],
    }),
    repo(L, "dockerfiles", {
      langs: { Dockerfile: 40, Shell: 10 },
      topics: ["docker", "containers"],
      desc: "Hardened base Docker images",
      stars: 520,
      license: true,
      pushed: 2,
      created: 45,
      files: ["README.md", "Dockerfile", "docker-compose.yml"],
    }),
    repo(L, "ansible-playbooks", {
      langs: { Python: 8, Jinja: 20 },
      topics: ["ansible", "linux"],
      desc: "Server hardening with Ansible",
      stars: 150,
      pushed: 9,
      created: 44,
      files: ["README.md", "playbook.yml"],
    }),
    repo(L, "prom-exporters", {
      langs: { Go: 160 },
      topics: ["prometheus", "grafana", "monitoring"],
      desc: "Prometheus exporters for homelab gear",
      stars: 260,
      license: true,
      pushed: 4,
      created: 32,
    }),
    repo(L, "argocd-apps", {
      langs: { YAML: 60 },
      topics: ["argocd", "gitops", "kubernetes"],
      desc: "GitOps application manifests with Argo CD",
      stars: 70,
      pushed: 2,
      created: 20,
    }),
  ];
  for (let i = 0; i < 32; i++)
    rs.push(
      repo(L, `go-util-${i}`, {
        langs: { Go: 10 + Math.round(rnd() * 40), Shell: Math.round(rnd() * 5) + 1 },
        desc: "Small Go utility",
        stars: Math.round(rnd() * 20),
        pushed: 4 + Math.round(rnd() * 30),
        created: 20 + Math.round(rnd() * 30),
      }),
    );
  add(
    "prolific-maintainer",
    user(L, {
      name: "Devon Park",
      bio: "Platform engineer. Maintainer of kube-reaper.",
      company: "@cloudcorp",
      blog: "https://devon.sh",
      location: "Austin",
      public_repos: 40,
      followers: 3100,
      joined: 90,
    }),
    rs,
    {
      expectedSkills: ["go", "docker", "kubernetes", "terraform", "github-actions", "helm", "shell"],
      acceptableExtras: ["ci-cd", "prometheus", "grafana", "ansible", "aws", "linux", "python", "argocd"],
      absentSkills: ["react", "java", "swift"],
      bestRole: "devops",
    },
    contrib(2100, 160, 240, 290),
  );
}
// 6 empty
add("empty-account", user("ghost-empty", { name: null, public_repos: 0, followers: 0, joined: 3 }), [], {
  expectedSkills: [],
  acceptableExtras: [],
  absentSkills: ["javascript", "python"],
  bestRole: null,
});
// 7 fork-heavy
{
  const L = "forky";
  const rs = [];
  const forkLangs = [
    { Python: 900 },
    { Java: 1200 },
    { "C++": 1500 },
    { C: 800 },
    { Python: 400, "Jupyter Notebook": 800 },
  ];
  for (let i = 0; i < 30; i++)
    rs.push(
      repo(L, `tutorial-${i}`, {
        fork: true,
        langs: forkLangs[i % 5],
        stars: 0,
        desc: "Forked tutorial",
        pushed: 1 + (i % 8),
        created: 10,
      }),
    );
  rs.push(
    repo(L, "express-api", {
      langs: { JavaScript: 25 },
      topics: ["express", "nodejs"],
      desc: "REST API with Express and MongoDB",
      stars: 2,
      pushed: 3,
      created: 8,
      manifests: { "package.json": pkg(["express", "mongoose", "cors"]) },
    }),
  );
  rs.push(repo(L, "notes-cli", { langs: { JavaScript: 8 }, desc: "Tiny notes CLI", pushed: 5, created: 7 }));
  add(
    "fork-heavy",
    user(L, { name: "Forky", bio: "learning", public_repos: 32, followers: 6, joined: 12 }),
    rs,
    {
      expectedSkills: ["javascript", "nodejs", "express", "mongodb"],
      acceptableExtras: ["rest-api"],
      absentSkills: ["python", "java", "cpp", "c", "jupyter"],
      bestRole: "backend",
    },
  );
}
// 8 org-like (mobile SDKs)
{
  const L = "acme-mobile";
  add(
    "org-like",
    user(L, {
      name: "Acme Mobile",
      bio: "Official SDKs for Acme on iOS, Android, React Native and Flutter.",
      type: "Organization",
      blog: "https://acme.dev",
      public_repos: 6,
      followers: 900,
      joined: 48,
    }),
    [
      repo(L, "sdk-ios", {
        langs: { Swift: 400, "Objective-C": 40 },
        topics: ["ios", "swift", "sdk"],
        desc: "iOS SDK",
        stars: 600,
        forks: 80,
        license: true,
        pushed: 1,
        created: 40,
        files: GOOD_FILES,
      }),
      repo(L, "sdk-android", {
        langs: { Kotlin: 500, Java: 60 },
        topics: ["android", "kotlin", "sdk"],
        desc: "Android SDK",
        stars: 700,
        forks: 90,
        license: true,
        pushed: 1,
        created: 40,
        files: GOOD_FILES,
      }),
      repo(L, "sdk-react-native", {
        langs: { TypeScript: 150, Swift: 20, Kotlin: 25 },
        topics: ["react-native", "sdk"],
        desc: "React Native bindings",
        stars: 200,
        license: true,
        pushed: 2,
        created: 30,
        manifests: { "package.json": pkg(["react", "react-native"]) },
      }),
      repo(L, "sdk-flutter", {
        langs: { Dart: 200 },
        topics: ["flutter", "dart"],
        desc: "Flutter plugin",
        stars: 150,
        license: true,
        pushed: 3,
        created: 28,
      }),
      repo(L, "sample-apps", {
        langs: { Swift: 60, Kotlin: 70, Dart: 30 },
        topics: ["samples"],
        desc: "Sample apps for each SDK",
        stars: 40,
        pushed: 2,
        created: 26,
      }),
      repo(L, "docs", {
        langs: { MDX: 120, TypeScript: 15 },
        desc: "Documentation site",
        stars: 10,
        pushed: 1,
        created: 36,
      }),
    ],
    {
      expectedSkills: ["swift", "kotlin", "dart", "react-native", "android", "ios", "flutter", "java"],
      acceptableExtras: [
        "typescript",
        "javascript",
        "react",
        "objective-c",
        "jetpack-compose",
        "swiftui",
        "ci-cd",
        "github-actions",
        "css",
      ],
      absentSkills: ["django", "kubernetes", "python"],
      bestRole: "mobile",
    },
  );
}
// 9 non-English bio
{
  const L = "liwei-backend";
  add(
    "non-english-bio",
    user(L, {
      name: "李伟",
      bio: "后端工程师，热爱开源 🚀",
      location: "杭州",
      public_repos: 5,
      followers: 60,
      joined: 50,
    }),
    [
      repo(L, "django-blog", {
        langs: { Python: 70, HTML: 25, CSS: 8 },
        topics: ["django", "blog"],
        desc: "基于 Django 的博客系统",
        stars: 30,
        pushed: 3,
        created: 24,
        files: GOOD_FILES,
        manifests: { "requirements.txt": "Django==4.2\npsycopg2-binary\nredis\ncelery\ngunicorn\n" },
      }),
      repo(L, "api-gateway", {
        langs: { Python: 55 },
        topics: ["fastapi", "redis"],
        desc: "简单的 API 网关，使用 FastAPI 和 Redis",
        stars: 12,
        pushed: 5,
        created: 16,
        manifests: { "requirements.txt": "fastapi\nuvicorn\nredis\n" },
      }),
      repo(L, "pg-tools", {
        langs: { Python: 20, Shell: 6 },
        topics: ["postgresql"],
        desc: "PostgreSQL 备份与监控脚本",
        stars: 5,
        pushed: 8,
        created: 30,
      }),
      repo(L, "shop-backend", {
        langs: { Python: 120, Dockerfile: 1 },
        topics: ["django", "rest-api"],
        desc: "电商后台服务",
        stars: 20,
        pushed: 2,
        created: 12,
        files: ["Dockerfile", "README.md", "tests/"],
        manifests: { "requirements.txt": "django\ndjangorestframework\npsycopg2\nredis\n" },
      }),
      repo(L, "learn-flask", {
        langs: { Python: 12 },
        topics: ["flask"],
        desc: "Flask 学习笔记",
        pushed: 20,
        created: 40,
      }),
    ],
    {
      expectedSkills: ["python", "django", "postgresql", "redis"],
      acceptableExtras: [
        "docker",
        "sql",
        "flask",
        "rest-api",
        "html",
        "css",
        "shell",
        "fastapi",
        "javascript",
        "nginx",
        "linux",
      ],
      absentSkills: ["java", "react", "kubernetes"],
      bestRole: "backend",
    },
  );
}
// 10 huge account (truncated)
{
  const L = "megacorp-dev";
  const rs = [];
  for (let i = 0; i < 12; i++)
    rs.push(
      repo(L, `svc-${i}`, {
        langs: { Java: 150 + i * 10, Kotlin: i % 3 === 0 ? 40 : 0, Dockerfile: 1 },
        topics: ["spring-boot", "microservices", "kafka"],
        desc: `Order domain microservice ${i}`,
        stars: 3 + i,
        pushed: 1 + i,
        created: 30 + i,
        files: ["Dockerfile", "README.md", "pom.xml", "src/", "tests/"],
        manifests: {
          "pom.xml":
            "<project><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency><dependency><artifactId>spring-kafka</artifactId></dependency><dependency><artifactId>postgresql</artifactId></dependency></dependencies></project>",
        },
      }),
    );
  for (let i = 0; i < 230; i++)
    rs.push(
      repo(L, `lib-${i}`, {
        langs: { Java: 10 + Math.round(rnd() * 60), Shell: 1 },
        desc: "Internal library",
        stars: Math.round(rnd() * 3),
        pushed: 12 + Math.round(rnd() * 40),
        created: 40 + Math.round(rnd() * 20),
      }),
    );
  for (let i = 0; i < 40; i++) rs.push(repo(L, `empty-${i}`, { size: 0, desc: null, pushed: 20 }));
  for (let i = 0; i < 18; i++)
    rs.push(repo(L, `fork-${i}`, { fork: true, langs: { Python: 300 }, pushed: 6 }));
  add(
    "huge-account",
    user(L, { name: "Mega Dev", bio: "Backend at scale", public_repos: 612, followers: 400, joined: 100 }),
    rs,
    {
      expectedSkills: ["java", "spring", "kafka", "docker"],
      acceptableExtras: [
        "kotlin",
        "postgresql",
        "microservices",
        "sql",
        "rest-api",
        "maven",
        "shell",
        "kubernetes",
        "ci-cd",
        "gradle",
        "junit",
        "testing",
      ],
      absentSkills: ["python", "react", "swift", "rust"],
      bestRole: "backend",
    },
    contrib(1500, 120, 90, 240),
    true,
  );
}
// 11 JS-only (C-01 regression)
{
  const L = "jay-js-only";
  add(
    "js-only-dev",
    user(L, { name: "Jay", bio: "JavaScript all the way", public_repos: 4, followers: 15, joined: 36 }),
    [
      repo(L, "shop-front", {
        langs: { JavaScript: 160, CSS: 20, HTML: 4 },
        topics: ["react", "nextjs"],
        desc: "Storefront built with React and Next.js",
        stars: 9,
        pushed: 2,
        created: 18,
        manifests: { "package.json": pkg(["react", "react-dom", "next"]) },
      }),
      repo(L, "chat-server", {
        langs: { JavaScript: 70 },
        topics: ["nodejs", "websocket"],
        desc: "Realtime chat server on Node.js",
        stars: 4,
        pushed: 5,
        created: 14,
        manifests: { "package.json": pkg(["socket.io"]) },
      }),
      repo(L, "react-hooks-lab", {
        langs: { JavaScript: 55, CSS: 6 },
        topics: ["react", "hooks"],
        desc: "React hooks experiments",
        stars: 2,
        pushed: 8,
        created: 20,
      }),
      repo(L, "nextjs-landing", {
        langs: { JavaScript: 40, CSS: 14 },
        topics: ["nextjs"],
        desc: "Landing page in Next.js",
        pushed: 3,
        created: 8,
        manifests: { "package.json": pkg(["next", "react"]) },
      }),
    ],
    {
      expectedSkills: ["javascript", "react", "nextjs", "nodejs"],
      acceptableExtras: ["css", "html", "websocket"],
      absentSkills: ["java", "c", "cpp", "r", "vue", "express", "angular", "go"],
      bestRole: "frontend",
    },
  );
}

for (const [name, f] of Object.entries(fixtures)) {
  fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(f.data));
  fs.writeFileSync(path.join(dir, `${name}.expected.json`), JSON.stringify(f.expected, null, 1));
}
console.log(Object.keys(fixtures).length, "fixtures written");
