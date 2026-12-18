import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { protokolliere } from './werkzeuge.ts';

export const PROTOKOLL = resolve(process.env.DENKGUT_PROTOKOLL ?? '.protokoll/uebertragungen.jsonl');

export type Status = 'begonnen' | 'bestaetigt' | 'unklar' | 'wirksam-nach-zustandspruefung' | 'nicht-wirksam' | 'abweichend-gesperrt';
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
