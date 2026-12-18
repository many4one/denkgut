// Testhilfen: isolierte Arbeitskopie des Projekts und Skriptaufrufe darin.
import { cpSync, mkdtempSync, symlinkSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

export const PROJEKT = resolve(import.meta.dirname, '..');
const AUSLASSEN = new Set(['node_modules', '.git', 'ausgabe', '.sim', '.denkgut', '.protokoll', '.astro']);

export function arbeitskopie(name: string): string {
  const w = mkdtempSync(join(tmpdir(), `denkgut-${name}-`));
  cpSync(PROJEKT, w, { recursive: true, filter: (q) => !AUSLASSEN.has(relative(PROJEKT, q).split(/[\\/]/)[0]) });
  symlinkSync(join(PROJEKT, 'node_modules'), join(w, 'node_modules'), 'dir');
  return w;
}

export interface Lauf { status: number; ausgabe: string }

export function skript(w: string, name: string, args: string[] = [], env: Record<string, string> = {}): Lauf {
  const r = spawnSync(process.execPath, [join('scripts', `${name}.ts`), ...args], {
    cwd: w, encoding: 'utf8', env: { ...process.env, DENKGUT_SPERRSTAND: undefined, DENKGUT_AUSGABE: undefined, CI: undefined, DENKGUT_ADRESSBUCH_FEST: undefined, DENKGUT_TEST_HOST: undefined, ...env } as NodeJS.ProcessEnv, timeout: 240_000,
  });
  return { status: r.status ?? -1, ausgabe: (r.stdout ?? '') + (r.stderr ?? '') };
}

export function ersetze(w: string, datei: string, alt: string, neu: string) {
  const p = join(w, datei);
  const t = readFileSync(p, 'utf8');
  if (!t.includes(alt)) throw new Error(`Testmutation: „${alt.slice(0, 40)}“ nicht in ${datei}`);
  writeFileSync(p, t.replace(alt, neu));
}

export const lesen = (w: string, p: string) => readFileSync(join(w, p), 'utf8');
export const gibt = (w: string, p: string) => existsSync(join(w, p));

export const KONTROLLE_ALPHA = 'Kontrollsatz Alpha: Im erfundenen Archiv stehen siebzehn blaue Ordner.';
export const KONTROLLE_BETA = 'Kontrollsatz Beta: Der erfundene Leuchtturm am Teststrand misst neun Ellen.';
export const WEBMARKE = 'Webexklusiv-Prüfmarke';
export const F1 = 'werk-standmitteilung-f1';
export const F2 = 'werk-standmitteilung-f2';
export const DOSSIER = 'sammlung-vorsorge-f1';
