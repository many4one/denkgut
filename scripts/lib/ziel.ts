// Übertragungsziele. „lokal“ ist die Simulation einer Bereitstellung mit
// Versionen und Rückrollen (wie Workers). „cloudflare“ nutzt wrangler und ist
// in A0 nicht gegen einen echten Anbieter erprobt.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { alleDateien, dateiliste, leseJson, schreibeJson, STANDDATEI, pruefeErzeugtenOrdner, MARKE } from './werkzeuge.ts';
import { rohAbruf, randProben, type Randprobe } from './abruf.ts';
import { pfadTrifft } from '../../src/lib/adressen.ts';
import type { Sperrpfad } from '../../src/lib/vertrag.ts';

export const SIM_ZIEL = resolve(process.env.DENKGUT_SIM_ZIEL ?? '.sim/ziel');

export interface Zielstand {
  erreichbar: boolean; digest: string | null; version: string | null; hinweis: string;
  /** Nur Cloudflare: ob neben der Standdatei auch die Dateien selbst geprüft wurden. */
  dateienGeprueft?: boolean;
}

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

/** Arbeitsordner .denkgut; neu angelegt immer mit Marke, damit ein späterer Aufbau ihn ersetzen darf. */
function arbeitsordner(): string {
  const o = resolve('.denkgut');
  if (!existsSync(o)) { mkdirSync(o, { recursive: true }); writeFileSync(join(o, MARKE), ''); }
  return o;
}

export function cloudflareKonfiguration(site: string, host: string): string {
  arbeitsordner();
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
  const kopie = join(arbeitsordner(), 'upload-' + version);
  rmSync(kopie, { recursive: true, force: true });
  cpSync(site, kopie, { recursive: true });
  if (dateiliste(kopie).digest !== digest) throw new Error('Kopie für den Upload weicht vom freigegebenen Digest ab.');
  if (readFileSync(join(kopie, STANDDATEI), 'utf8') !== digest + '\n') throw new Error('Standdatei der Kopie weicht vom freigegebenen Digest ab.');
  wranglerDeploy(kopie, host, `denkgut ${version}`);
}

export const WRANGLER = 'wrangler@4.176.0';

/** Erst Trockenlauf (prüft Konfiguration und Dateien ohne Änderung bei Cloudflare), dann Bereitstellung. */
export function wranglerDeploy(ordner: string, host: string, nachricht: string) {
  const konfig = cloudflareKonfiguration(ordner, host);
  const probe = spawnSync('npx', ['--yes', WRANGLER, 'deploy', '--dry-run', '--config', konfig], { stdio: 'inherit' });
  if (probe.status !== 0) throw new Error(`wrangler deploy --dry-run endete mit Status ${probe.status}; nichts bereitgestellt`);
  const r = spawnSync('npx', ['--yes', WRANGLER, 'deploy', '--config', konfig, '--message', nachricht], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`wrangler deploy endete mit Status ${r.status}`);
}

/** Leertest: ein Ordner nur mit „leer“, mit derselben Konfiguration wie der Testauftritt. */
export function cloudflareLeertest(host: string): string {
  const ordner = join(arbeitsordner(), 'leertest');
  rmSync(ordner, { recursive: true, force: true });
  mkdirSync(ordner, { recursive: true });
  writeFileSync(join(ordner, 'index.html'), '<!doctype html><meta charset="utf-8"><title>leer</title><p>leer</p>\n');
  wranglerDeploy(ordner, host, 'denkgut leertest');
  return ordner;
}

/** Basis der Testadresse. Nur Tests setzen DENKGUT_TEST_RAND auf einen lokalen Server. */
/**
 * Adresse, unter der der Rand abgefragt wird. DENKGUT_TEST_RAND lenkt nur in Tests um und gilt nur
 * zusammen mit DENKGUT_TESTLAUF=1: wrangler stellt immer beim echten Konto bereit, eine vergessene
 * Umleitung würde Gast- und Nachprüfung auf einen anderen Server schicken.
 */
export const randBasis = (host: string) => {
  const umleitung = process.env.DENKGUT_TEST_RAND;
  if (umleitung === undefined) return `https://${host}`;
  if (process.env.DENKGUT_TESTLAUF !== '1') throw new Error(`DENKGUT_TEST_RAND (${umleitung}) ist gesetzt, aber kein Testlauf (DENKGUT_TESTLAUF=1). Variable entfernen.`);
  return umleitung;
};

/**
 * Zielstand bei Cloudflare. Die Standdatei muss exakt einen Digest mit Zeilenende enthalten.
 * Mit Randproben (randProben, ohne Dateien im Bereich aktiver Sperren) wird jede Datei unter ihrer
 * Randadresse abgerufen und gegen ihre Prüfsumme verglichen. Jede Abweichung macht den Stand
 * „abweichend“ – auch eine 403: Eine Probe liegt außerhalb jeder Sperre, eine 403 dort stammt
 * von Bot-Schutz, Access oder einer unbekannten Regel und ist nie ein Beleg.
 */
export async function cloudflareZustand(host: string, proben: Randprobe[] = []): Promise<Zielstand> {
  const id = process.env.CF_ACCESS_CLIENT_ID, geheim = process.env.CF_ACCESS_CLIENT_SECRET;
  if (!id || !geheim) return { erreichbar: false, digest: null, version: null, hinweis: 'CF_ACCESS_CLIENT_ID/SECRET fehlen (Service-Token für den Zugangsschutz)' };
  const kopf = { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': geheim };
  try {
    const r = await rohAbruf(randBasis(host), `/${STANDDATEI}`, kopf);
    if (r.status === 404) return { erreichbar: true, digest: null, version: null, hinweis: 'keine Standdatei (leeres Ziel?)' };
    if (r.status !== 200) return { erreichbar: false, digest: null, version: null, hinweis: `Status ${r.status}${r.kopf['cf-mitigated'] ? ' (cf-mitigated)' : ''}` };
    const roh = r.body.toString('utf8');
    if (!/^[0-9a-f]{64}\n$/.test(roh)) return { erreichbar: true, digest: `abweichend:${roh.slice(0, 80)}`, version: null, hinweis: 'Standdatei enthält nicht genau einen Digest mit Zeilenende' };
    const digest = roh.slice(0, 64);
    for (const p of proben) {
      const a = await rohAbruf(randBasis(host), p.url, kopf);
      const ist = createHash('sha256').update(a.body).digest('hex');
      if (a.status !== p.status || ist !== p.sha256) {
        const grund = a.status === 403 ? ' – 403 außerhalb jeder aktiven Sperre (Bot-Schutz, Access oder unbekannte Regel?)' : a.status !== p.status ? '' : ' – Inhalt weicht ab';
        return { erreichbar: true, digest: `abweichend:${digest}`, version: null, hinweis: `${p.url} (${p.pfad}) liefert ${a.status} statt ${p.status}${grund}` };
      }
    }
    return { erreichbar: true, digest, version: null, dateienGeprueft: proben.length > 0, hinweis: proben.length ? `Standdatei und ${proben.length} Randadressen stimmen` : 'nur Standdatei gelesen, Dateien ungeprüft' };
  } catch (e) {
    return { erreichbar: false, digest: null, version: null, hinweis: String(e instanceof Error ? e.message : e) };
  }
}

/** Randproben eines Dateisatzes ohne Dateien im Bereich aktiver Sperren. */
export function probenAusserhalbSperren(dateien: { pfad: string; sha256: string }[], aktiv: { art: string; pfade: Sperrpfad[] }[]): Randprobe[] {
  if (aktiv.some((s) => s.art === 'gesamt')) return [];
  return randProben(dateien.filter((d) => !aktiv.some((s) => s.pfade.some((sp) => pfadTrifft(d.pfad, sp)))));
}

export function zielLeeren() {
  rmSync(pruefeErzeugtenOrdner(SIM_ZIEL, ['aktiv.json', 'versionen', 'leer']), { recursive: true, force: true });
}
