// Gemeinsame Hilfen der Skripte: Dateien, Prüfsummen, Chromium, Pagefind-Inhalt.
import { readdirSync, statSync, readFileSync, existsSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { sha256 } from '../../src/lib/hash.ts';

export function alleDateien(ordner: string): string[] {
  if (!existsSync(ordner)) return [];
  return readdirSync(ordner).flatMap((n) => {
    const p = join(ordner, n);
    return statSync(p).isDirectory() ? alleDateien(p) : [p];
  }).sort();
}

export interface Dateiliste {
  format: 'denkgut-a0/dateiliste/v1';
  digest: string;
  dateien: { pfad: string; bytes: number; sha256: string }[];
}

export const STANDDATEI = 'denkgut-stand.txt';

/** Dateiliste einer Website. Die Standdatei selbst ist ausgenommen. */
export function dateiliste(site: string): Dateiliste {
  const dateien = alleDateien(site)
    .map((p) => ({ pfad: '/' + relative(site, p).split('\\').join('/'), inhalt: readFileSync(p) }))
    .filter((d) => d.pfad !== '/' + STANDDATEI)
    .map((d) => ({ pfad: d.pfad, bytes: d.inhalt.length, sha256: sha256(d.inhalt) }));
  const digest = sha256(dateien.map((d) => `${d.pfad}\t${d.bytes}\t${d.sha256}`).join('\n'));
  return { format: 'denkgut-a0/dateiliste/v1', digest, dateien };
}

export function schreibeJson(pfad: string, wert: unknown) {
  mkdirSync(dirname(pfad), { recursive: true });
  writeFileSync(pfad, JSON.stringify(wert, null, 2) + '\n');
}

export function leseJson<T>(pfad: string): T {
  return JSON.parse(readFileSync(pfad, 'utf8')) as T;
}

export function protokolliere(pfad: string, eintrag: Record<string, unknown>) {
  mkdirSync(dirname(pfad), { recursive: true });
  appendFileSync(pfad, JSON.stringify(eintrag) + '\n');
}

export function jetzt(): string {
  return new Date().toISOString();
}

/** Findet ein Chromium für PDF und Browsertests. */
export function chromiumPfad(): string | undefined {
  if (process.env.DENKGUT_CHROMIUM) return process.env.DENKGUT_CHROMIUM;
  const pw = '/opt/pw-browsers';
  if (existsSync(pw)) {
    for (const d of readdirSync(pw).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
      const p = join(pw, d, 'chrome-linux64', 'chrome');
      if (existsSync(p)) return p;
    }
  }
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(mac)) return mac;
  return undefined; // playwright-core nutzt dann seinen eigenen Browser, falls installiert
}

export async function starteChromium() {
  const { chromium } = await import('playwright-core');
  return chromium.launch({ executablePath: chromiumPfad(), headless: true });
}

/** Entpackte Inhalte aller Pagefind-Dateien eines Ordners (für Inhaltsprüfungen). */
export function pagefindInhalt(ordner: string): string {
  return alleDateien(ordner)
    .filter((p) => /\.pf_(fragment|index|meta)$/.test(p))
    .map((p) => {
      try {
        return gunzipSync(readFileSync(p)).toString('utf8');
      } catch {
        return readFileSync(p).toString('utf8');
      }
    })
    .join('\n');
}

export function fuehreAus(befehl: string, argumente: string[], env: Record<string, string> = {}) {
  const r = spawnSync(befehl, argumente, { stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`${befehl} ${argumente.join(' ')} endete mit Status ${r.status}`);
}

export function argument(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : '';
}
export const schalter = (name: string) => process.argv.includes(`--${name}`);
