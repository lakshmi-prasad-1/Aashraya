// Full backup: every public table, the login accounts, and every stored file.
// Usage:  npm run backup            (writes ./backups/<timestamp>/)
//         npm run backup -- --out D:/safe/place
// The backup contains personal and financial data and password hashes. Store it somewhere private and encrypted.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) { console.error("SUPABASE_DB_URL is not set"); process.exit(1); }
const outArg = process.argv.indexOf("--out");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = path.resolve(outArg > -1 ? process.argv[outArg + 1] : "backups", outArg > -1 ? stamp : stamp);
fs.mkdirSync(path.join(dir, "files"), { recursive: true });

const client = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await client.connect();

const manifest = { createdAt: new Date().toISOString(), tables: {}, files: 0, filesBytes: 0 };
const tables = (await client.query(
  "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1",
)).rows.map((r) => `public.${r.table_name}`).concat(["auth.users", "auth.identities"]);

for (const t of tables) {
  const [schema, name] = t.split(".");
  // Stream in pages so large tables do not need to fit in one query result.
  const rows = [];
  let last = null;
  const pk = (await client.query(
    `select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = $1::regclass and i.indisprimary order by array_position(i.indkey, a.attnum)`, [`${schema}.${name}`])).rows.map((r) => r.attname);
  if (pk.length === 1) {
    for (;;) {
      const res = await client.query(`select to_jsonb(t) as r from ${schema}."${name}" t ${last === null ? "" : `where "${pk[0]}" > $1`} order by "${pk[0]}" limit 5000`, last === null ? [] : [last]);
      if (!res.rows.length) break;
      rows.push(...res.rows.map((x) => x.r));
      last = res.rows[res.rows.length - 1].r[pk[0]];
      if (res.rows.length < 5000) break;
    }
  } else {
    rows.push(...(await client.query(`select to_jsonb(t) as r from ${schema}."${name}" t`)).rows.map((x) => x.r));
  }
  fs.writeFileSync(path.join(dir, `${t}.json`), JSON.stringify(rows));
  manifest.tables[t] = rows.length;
  process.stdout.write(`  ${t}: ${rows.length}\n`);
}
await client.end();

// stored files (payment proofs, ID documents, bills, complaint photos)
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const attachments = JSON.parse(fs.readFileSync(path.join(dir, "public.attachments.json"), "utf8"));
for (const a of attachments) {
  const { data, error } = await admin.storage.from("attachments").download(a.storage_path);
  if (error || !data) { console.error(`  could not download ${a.storage_path}: ${error?.message}`); continue; }
  const buf = Buffer.from(await data.arrayBuffer());
  const dest = path.join(dir, "files", a.storage_path);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  manifest.files++; manifest.filesBytes += buf.length;
}
// the QR pictures of payment methods
for (const a of JSON.parse(fs.readFileSync(path.join(dir, "public.payment_accounts.json"), "utf8")).filter((x) => x.qr_version && !x.archived_at)) {
  const { data, error } = await admin.storage.from("payment-qr").download(`${a.qr_version}.jpg`);
  if (error || !data) { console.error(`  could not download the QR picture of ${a.label}: ${error?.message}`); continue; }
  const buf = Buffer.from(await data.arrayBuffer());
  fs.mkdirSync(path.join(dir, "payment-qr"), { recursive: true });
  fs.writeFileSync(path.join(dir, "payment-qr", `${a.qr_version}.jpg`), buf);
  manifest.files++; manifest.filesBytes += buf.length;
}
manifest.checksums = Object.fromEntries(tables.map((t) => [t, crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, `${t}.json`))).digest("hex")]));
fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`\nBackup complete: ${dir}\n  ${tables.length} tables, ${manifest.files} files (${(manifest.filesBytes / 1048576).toFixed(1)} MB)`);
