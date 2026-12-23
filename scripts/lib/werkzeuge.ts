// Gemeinsame Hilfen der Skripte: Dateien, Prüfsummen, Chromium, Pagefind-Inhalt.
import { readdirSync, statSync, readFileSync, existsSync, writeFileSync, mkdirSync, appendFileSync, rmSync, lstatSync, renameSync } from 'node:fs';
import { join, relative, dirname, resolve, sep, basename, parse as pfadTeile } from 'node:path';
import { homedir } from 'node:os';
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

// ---- Sicheres Löschen erzeugter Ordner ------------------------------------
// Ordner, die die Skripte neu anlegen (Ausgabe, Simulationsziel, Arbeitsordner),
// werden nur gelöscht, wenn sie nachweislich von uns stammen. Eine falsch gesetzte
// Umgebungsvariable (z. B. DENKGUT_AUSGABE=.) darf nie das Projekt oder einen
// fremden Ordner löschen.
export const MARKE = '.denkgut-erzeugt';
export const PROJEKT = resolve(import.meta.dirname, '..', '..');

/** Zulässiger Inhalt eines Ordners ohne Marke: bekannte Namen oder eine eigene Prüfung. */
export type Erlaubt = (string | RegExp)[] | ((ordner: string, inhalt: string[]) => boolean);

/** Prüft, ob ein Ordner als erzeugter Ordner gelöscht oder neu angelegt werden darf. Wirft sonst. */
export function pruefeErzeugtenOrdner(ordner: string, erlaubt: Erlaubt = []): string {
  const p = resolve(ordner);
  const geschuetzt = [pfadTeile(p).root, homedir(), PROJEKT, process.cwd()].map((x) => resolve(x));
  const istVorfahrOderGleich = (x: string) => x === p || x.startsWith(p.endsWith(sep) ? p : p + sep);
  if (geschuetzt.some(istVorfahrOderGleich)) {
    throw new Error(`Ordner „${p}“ enthält das Projekt, das Arbeitsverzeichnis oder den Benutzerordner. Nichts gelöscht. Bitte einen eigenen Ausgabeordner wählen.`);
  }
  if (!existsSync(p)) return p;
  if (lstatSync(p).isSymbolicLink() || !lstatSync(p).isDirectory()) throw new Error(`„${p}“ ist kein gewöhnlicher Ordner. Nichts gelöscht.`);
  if (statSync(p).dev !== statSync(dirname(p)).dev) throw new Error(`„${p}“ ist ein Einhängepunkt (eigenes Laufwerk). Bitte einen Unterordner darauf nennen. Nichts gelöscht.`);
  const inhalt = readdirSync(p);
  if (inhalt.length === 0 || inhalt.includes(MARKE)) return p;
  // Ältere Ordner ohne Marke: nur wenn sie erkennbar von Denkgut stammen.
  const passt = typeof erlaubt === 'function'
    ? erlaubt(p, inhalt)
    : erlaubt.length > 0 && inhalt.every((n) => erlaubt.some((e) => (typeof e === 'string' ? e === n : e.test(n))));
  if (passt) return p;
  throw new Error(`Ordner „${p}“ stammt nicht erkennbar von Denkgut (keine Marke ${MARKE}). Nichts gelöscht.`);
}

/** Ausgabe ohne Marke aus einer früheren Version: genau „site“ und „kontrolle“ mit Denkgut-Dateiliste. */
export function istAlteAusgabe(ordner: string, inhalt: string[]): boolean {
  if (inhalt.some((n) => n !== 'site' && n !== 'kontrolle') || !inhalt.includes('kontrolle')) return false;
  try {
    return leseJson<{ format?: string }>(join(ordner, 'kontrolle', 'dateiliste.json')).format === 'denkgut-a0/dateiliste/v1';
  } catch {
    return false;
  }
}

/** Ausgabeordner aus DENKGUT_AUSGABE. Ein leerer Wert ist ein Fehler, kein Projektordner. */
export function ausgabeOrdner(): string {
  const roh = process.env.DENKGUT_AUSGABE;
  if (roh === undefined) return resolve('ausgabe');
  if (roh.trim() === '') throw new Error('DENKGUT_AUSGABE ist gesetzt, aber leer. Nichts gelöscht. Variable entfernen oder einen eigenen Ordner nennen.');
  return resolve(roh);
}

/** Löscht einen erzeugten Ordner (nach Prüfung) und legt ihn mit Marke neu an. */
export function erneuereErzeugtenOrdner(ordner: string, erlaubt: Erlaubt = []): string {
  const p = pruefeErzeugtenOrdner(ordner, erlaubt);
  rmSync(p, { recursive: true, force: true });
  mkdirSync(p, { recursive: true });
  writeFileSync(join(p, MARKE), 'Von Denkgut erzeugt; darf beim nächsten Lauf ersetzt werden.\n');
  return p;
}

/**
 * Räumt Reste einer unterbrochenen Vorbereitung auf (Abbruch durch Signal oder Stromausfall).
 * Fehlt der Ordner selbst, wird die zuletzt beiseitegelegte geprüfte Ausgabe (.alt) zurückgestellt.
 * Entfernt werden nur markierte Reste, deren Prozess nicht mehr läuft.
 */
export function raeumeVorbereitungAuf(ordner: string): string[] {
  const p = resolve(ordner);
  const eltern = dirname(p);
  if (!existsSync(eltern)) return [];
  const name = basename(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const muster = new RegExp(`^\\.${name}\\.(neu|alt)-(\\d+)$`);
  const laeuft = (pid: number) => { if (pid === process.pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };
  const reste = readdirSync(eltern)
    .map((n) => ({ n, m: muster.exec(n) }))
    .filter((x): x is { n: string; m: RegExpExecArray } => !!x.m && !laeuft(Number(x.m[2])))
    .map((x) => ({ pfad: join(eltern, x.n), art: x.m[1] }))
    .filter((x) => !lstatSync(x.pfad).isSymbolicLink() && lstatSync(x.pfad).isDirectory() && existsSync(join(x.pfad, MARKE)));
  const meldungen: string[] = [];
  if (!existsSync(p)) {
    const alt = reste.filter((x) => x.art === 'alt').sort((a, b) => statSync(b.pfad).mtimeMs - statSync(a.pfad).mtimeMs)[0];
    if (alt) {
      renameSync(alt.pfad, p);
      meldungen.push(`Letzte geprüfte Ausgabe aus ${basename(alt.pfad)} wiederhergestellt (Austausch war unterbrochen).`);
    }
  }
  for (const x of reste) {
    if (!existsSync(x.pfad)) continue;
    rmSync(x.pfad, { recursive: true, force: true });
    meldungen.push(`Rest einer unterbrochenen Vorbereitung entfernt: ${basename(x.pfad)}`);
  }
  return meldungen;
}

/**
 * Ersetzt einen erzeugten Ordner, ohne die letzte geprüfte Fassung zu riskieren:
 * Der neue Inhalt entsteht vollständig in einem Nachbarordner auf demselben Laufwerk.
 * Erst wenn er fertig ist, wird getauscht. Schlägt das Füllen fehl, bleibt der alte Ordner unverändert.
 */
export function ersetzeErzeugtenOrdner(ordner: string, erlaubt: Erlaubt, fuelle: (neu: string) => void): string {
  const p = pruefeErzeugtenOrdner(ordner, erlaubt);
  const eltern = dirname(p);
  mkdirSync(eltern, { recursive: true });
  raeumeVorbereitungAuf(p);
  const neu = join(eltern, `.${basename(p)}.neu-${process.pid}`);
  const alt = join(eltern, `.${basename(p)}.alt-${process.pid}`);
  for (const x of [neu, alt]) rmSync(pruefeErzeugtenOrdner(x), { recursive: true, force: true });
  mkdirSync(neu);
  writeFileSync(join(neu, MARKE), 'Von Denkgut erzeugt; darf beim nächsten Lauf ersetzt werden.\n');
  try {
    fuelle(neu);
  } catch (e) {
    rmSync(neu, { recursive: true, force: true });
    throw e;
  }
  const hatteAlt = existsSync(p);
  if (hatteAlt) {
    writeFileSync(join(p, MARKE), 'Von Denkgut erzeugt; darf beim nächsten Lauf ersetzt werden.\n');
    renameSync(p, alt);
  }
  try {
    renameSync(neu, p);
  } catch (e) {
    if (hatteAlt) renameSync(alt, p);
    rmSync(neu, { recursive: true, force: true });
    throw e;
  }
  if (hatteAlt) rmSync(alt, { recursive: true, force: true });
  return p;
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
