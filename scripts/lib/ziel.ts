// Übertragungsziele. „lokal“ ist die Simulation einer Bereitstellung mit
// Versionen und Rückrollen (wie Workers). „cloudflare“ nutzt wrangler und ist
// in A0 nicht gegen einen echten Anbieter erprobt.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { alleDateien, dateiliste, leseJson, schreibeJson, STANDDATEI, pruefeErzeugtenOrdner } from './werkzeuge.ts';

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
  const behauptet = existsSync(stand) ? readFileSync(stand, 'utf8') : null;
  // Nur ein in sich stimmiger Stand gilt als Digest – exakt, mit festem Zeilenende; sonst bestätigt nichts diesen Stand.
  if (behauptet !== tatsaechlich + '\n') {
    return { erreichbar: true, version: v, digest: `abweichend:${tatsaechlich}`, hinweis: 'Standdatei fehlt oder weicht von den ausgelieferten Dateien ab' };
  }
  return { erreichbar: true, version: v, digest: tatsaechlich, hinweis: 'Standdatei und Dateien stimmen überein' };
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

export function cloudflareHochladen(site: string, host: string, version: string, digest: string) {
  // Genau den geprüften Satz übertragen: Kopie anlegen, dort erneut prüfen, nur diese hochladen.
  const kopie = resolve('.denkgut', 'upload-' + version);
  rmSync(kopie, { recursive: true, force: true });
  cpSync(site, kopie, { recursive: true });
  if (dateiliste(kopie).digest !== digest) throw new Error('Kopie für den Upload weicht vom freigegebenen Digest ab.');
  if (readFileSync(join(kopie, STANDDATEI), 'utf8') !== digest + '\n') throw new Error('Standdatei der Kopie weicht vom freigegebenen Digest ab.');
  const konfig = cloudflareKonfiguration(kopie, host);
  const r = spawnSync('npx', ['--yes', 'wrangler@4.176.0', 'deploy', '--config', konfig, '--message', `denkgut ${version}`], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`wrangler deploy endete mit Status ${r.status}`);
}

/** Basis der Testadresse. Nur Tests setzen DENKGUT_TEST_RAND auf einen lokalen Server. */
const randBasis = (host: string) => process.env.DENKGUT_TEST_RAND ?? `https://${host}`;

/**
 * Zielstand bei Cloudflare. Die Standdatei muss exakt einen Digest mit Zeilenende enthalten.
 * Mit Dateiliste wird jede Datei abgerufen und gegen ihre Prüfsumme verglichen; eine 403 (gesperrt)
 * ist nicht prüfbar und wird gezählt, jede andere Abweichung macht den Stand „abweichend“.
 */
export async function cloudflareZustand(host: string, dateien: { pfad: string; sha256: string }[] = []): Promise<Zielstand> {
  const id = process.env.CF_ACCESS_CLIENT_ID, geheim = process.env.CF_ACCESS_CLIENT_SECRET;
  if (!id || !geheim) return { erreichbar: false, digest: null, version: null, hinweis: 'CF_ACCESS_CLIENT_ID/SECRET fehlen (Service-Token für den Zugangsschutz)' };
  const kopf = { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': geheim };
  try {
    const r = await fetch(`${randBasis(host)}/${STANDDATEI}`, { headers: kopf, redirect: 'manual' });
    if (r.status === 404) return { erreichbar: true, digest: null, version: null, hinweis: 'keine Standdatei (leeres Ziel?)' };
    if (r.status !== 200) return { erreichbar: false, digest: null, version: null, hinweis: `Status ${r.status}` };
    const roh = await r.text();
    if (!/^[0-9a-f]{64}\n$/.test(roh)) return { erreichbar: true, digest: `abweichend:${roh.slice(0, 80)}`, version: null, hinweis: 'Standdatei enthält nicht genau einen Digest mit Zeilenende' };
    const digest = roh.slice(0, 64);
    let gesperrt = 0;
    for (const d of dateien) {
      const a = await fetch(`${randBasis(host)}${d.pfad}`, { headers: kopf, redirect: 'manual' });
      const ist = createHash('sha256').update(Buffer.from(await a.arrayBuffer())).digest('hex');
      if (a.status === 403) { gesperrt++; continue; }
      if (a.status !== 200 || ist !== d.sha256) return { erreichbar: true, digest: `abweichend:${digest}`, version: null, hinweis: `Datei ${d.pfad} weicht ab (Status ${a.status})` };
    }
    return { erreichbar: true, digest, version: null, hinweis: dateien.length ? `Standdatei gelesen, ${dateien.length - gesperrt} Dateien stimmen, ${gesperrt} gesperrt (nicht prüfbar)` : 'Standdatei gelesen, keine Dateien geprüft' };
  } catch (e) {
    return { erreichbar: false, digest: null, version: null, hinweis: String(e) };
  }
}

export function zielLeeren() {
  rmSync(pruefeErzeugtenOrdner(SIM_ZIEL, ['aktiv.json', 'versionen', 'leer']), { recursive: true, force: true });
}
