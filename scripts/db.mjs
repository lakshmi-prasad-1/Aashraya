// Applies database migrations and generates TypeScript types using SUPABASE_DB_URL (.env.local).
// The URL contains your database password: it is only read from the environment and never printed.
//
//   npm run db:status           show which migrations the remote database has applied
//   npm run db:push             apply every migration the remote database hasn't seen yet
//   npm run db:types            regenerate src/lib/supabase/database.types.ts from the remote schema
//   npm run db:mark-applied -- 20261201000001   record a migration as already applied (ONLY for ones you ran by hand)
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error("SUPABASE_DB_URL is not set in .env.local (see .env.example).");
  process.exit(1);
}

const extra = process.argv.slice(2);
const yes = extra.includes("--yes"); // the CLI refuses to change a hosted database in agent mode without explicit consent
const [command, arg] = extra.filter((a) => a !== "--yes");

if (command === "types") {
  const res = spawnSync(
    "npx",
    ["supabase", "gen", "types", "--lang=typescript", "--schema=public", `--remote=${url}`],
    { encoding: "utf8", shell: true },
  );
  if (res.status !== 0) {
    if (res.stderr) process.stderr.write(res.stderr);
    process.exit(res.status ?? 1);
  }
  const outPath = "src/lib/supabase/database.types.ts";
  writeFileSync(outPath, res.stdout, "utf8");
  console.log(`Wrote ${outPath}`);
  process.exit(0);
}

const cliArgs = {
  status: ["migration", "list", `--remote=${url}`],
  push: ["db", "push", `--remote=${url}`],
  "mark-applied": ["migration", "repair", "--status", "applied", arg ?? "", `--remote=${url}`],
}[command];

if (!cliArgs || (command === "mark-applied" && !arg)) {
  console.error("Usage: node --env-file=.env.local scripts/db.mjs <status|push|types|mark-applied <version>>");
  process.exit(1);
}

const result = spawnSync("npx", ["supabase", ...cliArgs, ...(yes ? ["--yes"] : [])], { stdio: "inherit", shell: true });
process.exit(result.status ?? 1);
