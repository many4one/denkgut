// Gemeinsamer Einstieg für Astro und Skripte: Paket laden, prüfen, Sperrstand
// anwenden. Ein nicht bestandenes Paket bricht den Aufbau ab.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Paket, Sperrstand } from './vertrag.ts';
import { pruefePaket, berichtText, type Pruefergebnis } from './pruefung.ts';
import { ladeSperrstandSync } from './sperrstand.ts';
import { erstellePlan, type Plan } from './adressen.ts';

export function paketPfad(): string {
  return resolve(process.env.DENKGUT_PAKET ?? 'daten/beispiel/paket.json');
}

export function ladePaket(pfad = paketPfad()): { paket: Paket; ordner: string } {
  const paket = JSON.parse(readFileSync(pfad, 'utf8')) as Paket;
  return { paket, ordner: dirname(pfad) };
}

export interface Stand {
  paket: Paket;
  ordner: string;
  pruefung: Pruefergebnis;
  sperrstand: Sperrstand;
  plan: Plan;
}

let zwischenspeicher: Stand | null = null;

export function ladeStand(): Stand {
  if (zwischenspeicher) return zwischenspeicher;
  const { paket, ordner } = ladePaket();
  const pruefung = pruefePaket(paket, ordner);
  if (!pruefung.ok) throw new Error(berichtText(pruefung));
  const sperrstand = ladeSperrstandSync();
  const plan = erstellePlan(paket, sperrstand);
  zwischenspeicher = { paket, ordner, pruefung, sperrstand, plan };
  return zwischenspeicher;
}
