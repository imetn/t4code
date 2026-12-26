// Migration IDs are persisted in each installation. Only a matching name identifies the same
// step across forks. Never renumber a local entry, fill a hole, or infer a global offset.
export const migrationRegistry = "apps/server/src/persistence/Migrations.ts";
export const migrationDirectory = "apps/server/src/persistence/Migrations/";
export const migrationTests = "apps/server/src/persistence/Migrations.test.ts";
export const isMigrationSource = (path: string) =>
  path === migrationRegistry || (path.startsWith(migrationDirectory) && !path.endsWith(".test.ts"));

const entries = /const migrationEntries = \[\n([\s\S]*?)^\] as const;/mu;
const entry =
  /^  \[\s*(\d+),\s*"(\w+)",\s*\(\) => import\("\.\/Migrations\/(\d+)_(\w+)\.ts"\),?\s*\],\n/gmu;
const longIds = /const LONG_MIGRATION_IDS: ReadonlySet<number> = new Set\(\[([\d,\s]+)\]\);/u;

function parseRegistry(source: string) {
  const rows = entries.exec(source)?.[1];
  const long = longIds.exec(source)?.[1];
  if (
    !rows ||
    !long ||
    rows
      .replace(entry, "")
      .replace(/^ *\/\/.*$/gmu, "")
      .trim()
  )
    return null;
  const names = new Map<string, number>();
  let last = 0;
  let lastName = "";
  for (const [, rawId, name, fileId, fileName] of rows.matchAll(entry)) {
    const id = Number(rawId);
    if (
      !name ||
      name !== fileName ||
      !Number.isSafeInteger(id) ||
      id <= last ||
      fileId !== String(id).padStart(3, "0") ||
      names.has(name)
    )
      return null;
    names.set(name, id);
    last = id;
    lastName = name;
  }
  if (!last) return null;
  return {
    rows,
    names,
    last,
    lastName,
    long,
    slow: long
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number),
    other: source.replace(entries, "").replace(longIds, ""),
  };
}

export interface MigrationMapping {
  readonly name: string;
  readonly upstreamId: number;
  readonly localId: number;
}

export function planMigrationAppend(base: string, next: string, local: string) {
  const before = parseRegistry(base);
  const after = parseRegistry(next);
  const ours = parseRegistry(local);
  if (
    !before ||
    !after ||
    !ours ||
    before.other !== after.other ||
    !after.rows.startsWith(before.rows) ||
    after.slow.length < before.slow.length ||
    before.slow.some((n, i) => after.slow[i] !== n)
  )
    return null;

  const ids = new Map<number, number>();
  for (const [name, id] of before.names) {
    const localId = ours.names.get(name);
    if (localId !== undefined) ids.set(id, localId);
  }
  const anchor = ids.get(before.last);
  if (anchor === undefined) return null;
  const mappings: MigrationMapping[] = [];
  let rows = ours.rows;
  const added = after.rows.slice(before.rows.length);
  if (!added || added.replace(entry, "") !== "") return null;
  for (const [row, rawId, name, fileId] of added.matchAll(entry)) {
    const upstreamId = Number(rawId);
    const localId = anchor + mappings.length + 1;
    if (!name || upstreamId !== before.last + mappings.length + 1) return null;
    if (ours.names.get(name) !== localId) {
      if (ours.names.has(name) || localId <= ours.last) return null;
      rows += row
        .replace(`${rawId},`, `${localId},`)
        .replace(`/${fileId}_`, `/${String(localId).padStart(3, "0")}_`);
    }
    ids.set(upstreamId, localId);
    mappings.push({ name, upstreamId, localId });
  }
  const newSlow = after.slow.slice(before.slow.length);
  if (
    newSlow.some((id) => id <= before.last || !ids.has(id)) ||
    new Set(newSlow).size !== newSlow.length
  )
    return null;
  const appendSlow: number[] = [];
  for (const { upstreamId, localId } of mappings) {
    const slow = newSlow.includes(upstreamId);
    if (localId <= ours.last) {
      if (ours.slow.includes(localId) !== slow) return null;
    } else if (slow) appendSlow.push(localId);
  }
  const registry = local
    .replace(ours.rows, rows)
    .replace(longIds, (match) =>
      appendSlow.length
        ? match.replace(
            ours.long,
            `${ours.long.trimEnd().replace(/,?$/u, ",")} ${appendSlow.join(", ")},\n`,
          )
        : match,
    );
  // Translate both sides of a test diff, so Git still sees any T4-only assertions.
  const translateTest = (source: string) =>
    source.replace(/(\btoMigrationInclusive:\s*)(\d+)\b/gu, (whole, prefix: string, n: string) =>
      ids.has(Number(n)) ? prefix + String(ids.get(Number(n))) : whole,
    );
  const previous = { name: before.lastName, upstreamId: before.last, localId: anchor };
  return { registry, mappings, translateTest, installed: ours.names, previous };
}
