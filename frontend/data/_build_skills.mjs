import fs from "node:fs";
const src = fs.readFileSync(new URL("./_skills.src.txt", import.meta.url), "utf8");
const skills = [];
for (const line of src.split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const p = line.split("|");
  while (p.length < 7) p.push("");
  const [id, name, category, al, rel, par, pk] = p;
  const aliases = [];
  const unsafe = [];
  for (const a of al
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (a.startsWith("!")) unsafe.push(a.slice(1));
    else aliases.push(a);
  }
  skills.push({
    id,
    name,
    aliases,
    textUnsafeAliases: unsafe,
    category,
    related: rel.split(",").filter(Boolean),
    parents: par.split(",").filter(Boolean),
    packages: pk.split(",").filter(Boolean),
  });
}
const ids = new Set(skills.map((s) => s.id));
for (const s of skills)
  for (const r of [...s.related, ...s.parents])
    if (!ids.has(r)) {
      console.error("unknown ref", s.id, r);
      process.exit(1);
    }
fs.writeFileSync(new URL("./skills.json", import.meta.url), JSON.stringify({ version: 1, skills }, null, 1));
console.log(skills.length, "skills");
