#!/usr/bin/env node
// Takes a logical snapshot of the configured database.
//
//   DATABASE_URL=postgres://... npm run db:backup
//   DATABASE_URL=postgres://... npm run db:backup -- --out ./backups --keep 14
//   npm run db:backup -- --verify backups/pryva-backup-20261030-031500.ndjson.gz
//
// What it writes: one gzipped file. The first line is a manifest (version,
// instant, applied migrations, table list with row counts and a SHA-256 per
// table, and the foreign-key edges a restore needs). Every following line is one
// table's rows as JSON.
//
// Why not pg_dump: see the comment at the top of src/lib/platform/backup.ts. In short,
// the schema is reproducible from migrations/, so this archive carries data and
// the restore rebuilds the schema first.
//
// This is a second copy, not a substitute for the provider's own backups. The
// runbook says so, and says where to put the file.

import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, stat, unlink, link, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { createGunzip, createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import {
  backupFileName,
  expiredBackups,
  sha256Hex,
  verifyManifest,
} from "../src/lib/platform/backup.ts";

function arg(name, fallback = "") {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith("--")
    ? process.argv[index + 1]
    : fallback;
}

function connectionString() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const { PGHOST, PGPORT = "5432", PGUSER, PGPASSWORD, PGDATABASE } = process.env;
  if (PGHOST && PGUSER && PGDATABASE) {
    const password = PGPASSWORD ? `:${encodeURIComponent(PGPASSWORD)}` : "";
    return `postgres://${encodeURIComponent(PGUSER)}${password}@${PGHOST}:${PGPORT}/${PGDATABASE}`;
  }
  return "";
}

async function verify(file) {
  if (!existsSync(file)) {
    console.error(`No such backup: ${file}`);
    throw new Error("Backup verification failed");
  }
  const rowsByTable = Object.create(null);
  let manifest = null;
  const reader = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of reader) {
    if (!line.trim()) continue;
    const parsed = JSON.parse(line);
    if (parsed.__manifest) {
      if (manifest) throw new Error("Duplicate manifest");
      manifest = parsed.__manifest;
      continue;
    }
    if (typeof parsed.table !== "string" || !Array.isArray(parsed.rows) || Object.hasOwn(rowsByTable, parsed.table)) {
      throw new Error("Invalid or duplicate table");
    }
    rowsByTable[parsed.table] = JSON.stringify(parsed.rows);
  }
  const result = verifyManifest(manifest, rowsByTable);
  const size = (await stat(file)).size;
  console.log(`${file} — ${(size / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  taken     ${manifest?.createdAt ?? "unknown"}`);
  console.log(`  label     ${manifest?.label ?? "unknown"}`);
  console.log(`  migrations ${manifest?.migrations?.length ?? 0}`);
  console.log(`  tables    ${result.tables}, rows ${result.rows}`);
  if (!result.ok) {
    for (const problem of result.problems) console.error(`  PROBLEM  ${problem}`);
    throw new Error("Backup verification failed");
  }
  console.log("  checksums OK");
}

async function main() {
  const verifyTarget = arg("verify");
  if (verifyTarget) {
    await verify(verifyTarget);
    return;
  }

  const url = connectionString();
  if (!url) {
    console.error(
      "Set DATABASE_URL (or PGHOST/PGUSER/PGPASSWORD/PGDATABASE) to the database you want to copy.\n" +
        "Refusing to guess: a backup written to the wrong database is worse than none.",
    );
    process.exit(1);
  }
  if (process.env.NODE_ENV === "test") {
    console.error("Refusing to run under NODE_ENV=test.");
    process.exit(1);
  }

  const outDir = path.resolve(arg("out", "backups"));
  const keepDays = Number.parseInt(arg("keep", "14"), 10);
  const label = arg("label", "manual");
  const createdAt = new Date();
  const destination = path.join(outDir, backupFileName(createdAt));
  await mkdir(outDir, { recursive: true, mode: 0o700 });

  const client = new pg.Client({ connectionString: url });
  await client.connect();

  let staging;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query("SET LOCAL row_security = off");
    const tables = (
      await client.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
          ORDER BY table_name`,
      )
    ).rows.map((row) => row.table_name);

    const migrations = await client
      .query(`SELECT filename FROM public.schema_migrations ORDER BY filename`)
      .then((result) => result.rows.map((row) => row.filename));

    const foreignKeys = (
      await client.query(
        `SELECT child.relname AS child, parent.relname AS parent
           FROM pg_constraint c
           JOIN pg_class child ON child.oid = c.conrelid
           JOIN pg_class parent ON parent.oid = c.confrelid
           JOIN pg_namespace n ON n.oid = child.relnamespace
          WHERE c.contype = 'f' AND n.nspname = 'public'`,
      )
    ).rows.map((row) => [row.child, row.parent]);

    const manifest = { version: 1, createdAt: createdAt.toISOString(), label, migrations, tables: [], foreignKeys };

    // Keep one database snapshot across the ledger and every table.
    const payloads = Object.create(null);
    for (const table of tables) {
      const rows = (await client.query(`SELECT * FROM public."${table.replace(/"/g, '""')}"`)).rows;
      const payload = JSON.stringify(rows);
      payloads[table] = { payload, rows: rows.length, sha256: sha256Hex(payload) };
      manifest.tables.push({ name: table, rows: rows.length, sha256: sha256Hex(payload) });
    }

    await client.query("COMMIT");
    staging = await mkdtemp(path.join(outDir, ".pending-"));
    const file = path.join(staging, path.basename(destination));
    async function* lines() {
      yield `${JSON.stringify({ __manifest: manifest })}\n`;
      for (const table of tables) {
        yield `{"table":${JSON.stringify(table)},"rows":${payloads[table].payload}}\n`;
        delete payloads[table];
      }
    }
    await pipeline(lines(), createGzip({ level: 9 }), createWriteStream(file, { flags: "wx", mode: 0o600 }));
    await verify(file);
    // Publish without replacing a concurrent backup with the same timestamp.
    await link(file, destination);
    console.log(`Wrote ${destination}`);

    if (keepDays > 0) {
      const existing = await readdir(outDir);
      const files = await Promise.all(
        existing
          .filter((name) => /^pryva-backup-\d{8}-\d{6}\.ndjson\.gz$/.test(name))
          .map(async (name) => ({ name, createdAt: (await stat(path.join(outDir, name))).mtime })),
      );
      const stale = expiredBackups(files, keepDays, createdAt).filter(
        (name) => path.join(outDir, name) !== destination,
      );
      for (const name of stale) {
        await unlink(path.join(outDir, name));
        console.log(`  pruned ${name}`);
      }
    }
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true });
    await client.end();
  }
}

main().catch(() => {
  console.error("Backup failed. Check database access, archive integrity and storage permissions.");
  process.exitCode = 1;
});
