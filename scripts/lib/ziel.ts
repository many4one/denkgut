// Übertragungsziele. „lokal“ ist die Simulation einer Bereitstellung mit
// Versionen und Rückrollen (wie Workers). „cloudflare“ nutzt wrangler und ist
// in A0 nicht gegen einen echten Anbieter erprobt.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { alleDateien, dateiliste, leseJson, schreibeJson, STANDDATEI } from './werkzeuge.ts';

export const SIM_ZIEL = resolve(process.env.DENKGUT_SIM_ZIEL ?? '.sim/ziel');

export interface Zielstand { erreichbar: boolean; digest: string | null; version: string | null; hinweis: string }

export function lokalAktiveVersion(): string | null {
  const p = join(SIM_ZIEL, 'aktiv.json');
  return existsSync(p) ? leseJson<{ version: string }>(p).version : null;
}

export function lokalAktiverOrdner(): string {
  const v = lokalAktiveVersion();
  return v ? join(SIM_ZIEL, 'versionen', v) : join(SIM_ZIEL, 'leer');
}

export function lokalVersionen(): string[] {
  const o = join(SIM_ZIEL, 'versionen');
  return existsSync(o) ? readdirSync(o).sort() : [];
}

/** Lädt in eine neue Version hoch und schaltet erst danach um. */
export function lokalHochladen(site: string, version: string, abbruch?: 'vor-umschalten' | 'nach-umschalten' | number) {
  const ziel = join(SIM_ZIEL, 'versionen', version);
  mkdirSync(ziel, { recursive: true });
  const dateien = alleDateien(site);
  dateien.forEach((d, i) => {
    if (typeof abbruch === 'number' && i === abbruch) throw new Error(`SIMULIERTER ABBRUCH nach ${i} Dateien`);
    const rel = d.slice(site.length);
    mkdirSync(join(ziel, rel, '..'), { recursive: true });
    cpSync(d, join(ziel, rel));
  });
  if (abbruch === 'vor-umschalten') throw new Error('SIMULIERTER ABBRUCH vor dem Umschalten');
  schreibeJson(join(SIM_ZIEL, 'aktiv.json'), { version });
  if (abbruch === 'nach-umschalten') throw new Error('SIMULIERTER ABBRUCH nach dem Umschalten, vor der Bestätigung');
}

export function lokalZurueckrollen(version: string) {
  if (!lokalVersionen().includes(version)) throw new Error(`Version ${version} unbekannt.`);
  schreibeJson(join(SIM_ZIEL, 'aktiv.json'), { version });
}

export function lokalZustand(): Zielstand {
  const v = lokalAktiveVersion();
  if (!v) return { erreichbar: true, digest: null, version: null, hinweis: 'keine aktive Version' };
  const ordner = join(SIM_ZIEL, 'versionen', v);
  const stand = join(ordner, STANDDATEI);
  const tatsaechlich = dateiliste(ordner).digest;
  const behauptet = existsSync(stand) ? readFileSync(stand, 'utf8').trim() : null;
  return {
    erreichbar: true, version: v, digest: tatsaechlich,
    hinweis: behauptet === tatsaechlich ? 'Standdatei und Dateien stimmen überein' : 'Standdatei fehlt oder weicht von den Dateien ab',
  };
}

// ---- Cloudflare (extern offen) ----------------------------------------------

export function cloudflareKonfiguration(site: string, host: string): string {
  const name = process.env.CF_WORKER_NAME ?? 'denkgut-a0-test';
  const pfad = resolve('.denkgut/wrangler.generated.jsonc');
  schreibeJson(pfad, {
    name,
    compatibility_date: '2026-12-01',
    workers_dev: false,
    preview_urls: false,
    routes: [{ pattern: host, custom_domain: true }],
    assets: { directory: resolve(site), html_handling: 'auto-trailing-slash', not_found_handling: '404-page' },
  });
  return pfad;
}

export function cloudflareHochladen(site: string, host: string, version: string) {
  const konfig = cloudflareKonfiguration(site, host);
  const r = spawnSync('npx', ['--yes', 'wrangler@4.176.0', 'deploy', '--config', konfig, '--message', `denkgut ${version}`], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`wrangler deploy endete mit Status ${r.status}`);
}

export async function cloudflareZustand(host: string): Promise<Zielstand> {
  const id = process.env.CF_ACCESS_CLIENT_ID, geheim = process.env.CF_ACCESS_CLIENT_SECRET;
  if (!id || !geheim) return { erreichbar: false, digest: null, version: null, hinweis: 'CF_ACCESS_CLIENT_ID/SECRET fehlen (Service-Token für den Zugangsschutz)' };
  try {
    const r = await fetch(`https://${host}/${STANDDATEI}`, { headers: { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': geheim }, redirect: 'manual' });
    if (r.status !== 200) return { erreichbar: false, digest: null, version: null, hinweis: `Status ${r.status}` };
    return { erreichbar: true, digest: (await r.text()).trim(), version: null, hinweis: 'Standdatei gelesen (nur Behauptung der Auslieferung; Stichproben empfohlen)' };
  } catch (e) {
    return { erreichbar: false, digest: null, version: null, hinweis: String(e) };
  }
}

export function zielLeeren() {
  rmSync(SIM_ZIEL, { recursive: true, force: true });
}
