import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { protokolliere } from './werkzeuge.ts';

export const PROTOKOLL = resolve(process.env.DENKGUT_PROTOKOLL ?? '.protokoll/uebertragungen.jsonl');

export type Status = 'begonnen' | 'bestaetigt' | 'unklar' | 'wirksam-nach-zustandspruefung' | 'nicht-wirksam' | 'abweichend-gesperrt' | 'leertest';
export interface Eintrag { id: string; status: Status; zeit: string; ziel?: string; host?: string; digest?: string; version?: string; hinweis?: string }

export function eintraege(): Eintrag[] {
  if (!existsSync(PROTOKOLL)) return [];
  return readFileSync(PROTOKOLL, 'utf8').split('\n').filter(Boolean).map((z) => JSON.parse(z) as Eintrag);
}

/** Letzter Stand je Versuch. */
export function versuche(): Map<string, Eintrag & { start: Eintrag }> {
  const m = new Map<string, Eintrag & { start: Eintrag }>();
  for (const e of eintraege()) {
    const alt = m.get(e.id);
    m.set(e.id, { ...(alt ?? {}), ...e, start: alt?.start ?? e });
  }
  return m;
}

export function offenerVersuch() {
  return [...versuche().values()].find((v) => v.status === 'begonnen' || v.status === 'unklar' || v.status === 'abweichend-gesperrt') ?? null;
}

export function letzterWirksamer(ziel?: string, host?: string) {
  return [...versuche().values()]
    .filter((v) => v.status === 'bestaetigt' || v.status === 'wirksam-nach-zustandspruefung')
    .filter((v) => (!ziel || v.start.ziel === ziel) && (!host || !v.start.host || v.start.host === host))
    .pop() ?? null;
}

export function schreibe(e: Eintrag) {
  protokolliere(PROTOKOLL, e as unknown as Record<string, unknown>);
}

/** Alle Digests, die je an diesem Ziel bestätigt wurden (Rückrollen auf sie ist keine Abweichung). */
export function bestaetigteDigests(ziel?: string, host?: string): string[] {
  return [...versuche().values()]
    .filter((v) => v.status === 'bestaetigt' || v.status === 'wirksam-nach-zustandspruefung')
    .filter((v) => (!ziel || v.start.ziel === ziel) && (!host || !v.start.host || v.start.host === host))
    .map((v) => v.start.digest ?? '')
    .filter(Boolean);
}

// Dateiliste je Versuch: Der Aufbau ist nicht reproduzierbar (PDFs u. a. ändern den Digest).
// Damit zustand einen Versuch auch nach einem Neuaufbau Datei für Datei prüfen kann,
// wird seine Liste beim Beginn neben dem Protokoll gesichert.
interface Liste { digest: string; dateien: { pfad: string; sha256: string }[] }
const listenOrdner = () => join(dirname(PROTOKOLL), 'dateilisten');

export function sichereDateiliste(l: Liste) {
  mkdirSync(listenOrdner(), { recursive: true });
  writeFileSync(join(listenOrdner(), `${l.digest}.json`), JSON.stringify({ digest: l.digest, dateien: l.dateien }) + '\n');
}

/** Gesicherte Dateiliste zu einem Digest; null, wenn keine vorhanden oder sie nicht passt. */
export function gesicherteDateiliste(digest: string): Liste | null {
  if (!/^[0-9a-f]{64}$/.test(digest)) return null;
  const f = join(listenOrdner(), `${digest}.json`);
  if (!existsSync(f)) return null;
  const l = JSON.parse(readFileSync(f, 'utf8')) as Liste;
  return l.digest === digest ? l : null;
}
