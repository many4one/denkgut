// Sperrwirkung von außen prüfen (Simulation oder Testadresse). Zwei Schritte:
//
//   1. Vor der Sperre belegen, was lesbar ist (schreibt einen Vorher-Nachweis):
//      npm run pruefen:extern -- --basis <url> --fassung <id> --kontrolltext "<Text>" --offen
//   2. Nach der Sperre prüfen (liest den Vorher-Nachweis):
//      npm run pruefen:extern -- --basis <url> --fassung <id> --vergleich <id> --vergleich-text "<Text>"
//
// Nach Freigabe einer bereinigten Fassung: --offen mit --kontrolltext "<neuer Text>" und
// --verboten "<alter Text>" – der alte Text darf nirgends mehr vorkommen.
// Gesamtsperre (Fall F): --gesamt [--kontrolltext "<Text>"]. Positivkontrolle ist dann die Standdatei.
// Alle Abrufe senden den Pfad unverändert (kein Umschreiben durch den Client), Dateien unter
// ihrer Randadresse (…/index.html → …/). Eine 403 mit cf-mitigated zählt nie als Sperre.
// Jeder Fehlschlag (Serverfehler, Weiterleitung, fehlende Datei, Anmeldung) endet mit Exitcode 1.
// Anmeldung: DENKGUT_PRUEF_TOKEN (Simulation) oder CF_ACCESS_CLIENT_ID/SECRET (Testadresse).
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { argument, schalter, leseJson, schreibeJson, type Dateiliste } from './lib/werkzeuge.ts';
import { pruefeSperrwirkung, pruefeGesamtsperre, type VorherNachweis, type Ergebnis } from './lib/sperrwirkung.ts';

const stopp = (m: string): never => { console.error('ABGEBROCHEN: ' + m); process.exit(1); };
const basis = argument('basis') || 'http://127.0.0.1:4322';
const gesamt = schalter('gesamt');
const fassung = gesamt ? '' : argument('fassung') || stopp('--fassung <id> fehlt (oder --gesamt)');
const offen = schalter('offen');
const headers: Record<string, string> = {};
if (process.env.DENKGUT_PRUEF_TOKEN) headers['cf-access-jwt-assertion'] = process.env.DENKGUT_PRUEF_TOKEN;
if (process.env.CF_ACCESS_CLIENT_ID) { headers['CF-Access-Client-Id'] = process.env.CF_ACCESS_CLIENT_ID; headers['CF-Access-Client-Secret'] = process.env.CF_ACCESS_CLIENT_SECRET ?? ''; }
const verzeichnis = leseJson(resolve(argument('verzeichnis') || 'ausgabe/kontrolle/verzeichnis.json'));
const liste = leseJson<Dateiliste>(resolve(argument('dateiliste') || 'ausgabe/kontrolle/dateiliste.json'));
if (gesamt) {
  let r: Ergebnis;
  try {
    r = await pruefeGesamtsperre({ basis, headers, dateien: liste.dateien, kontrolltexte: argument('kontrolltext') ? [argument('kontrolltext')!] : [] });
  } catch (e) { stopp(e instanceof Error ? e.message : String(e)); process.exit(1); }
  for (const z of r.zeilen) console.log(`${z.bewertung.padEnd(10)} ${z.art.padEnd(9)} ${String(z.status).padEnd(4)} ${z.kontrolltext ? 'TEXT ' : '     '}${z.url} ${z.quelle}`);
  if (!r.bestanden) {
    console.log(`\nNICHT BESTANDEN (${r.fehlschlaege.length}):`);
    for (const f of r.fehlschlaege.slice(0, 40)) console.log('  - ' + f);
    process.exit(1);
  }
  console.log(`\nBestanden: Standdatei lesbar, alle ${r.zeilen.length} Adressen eindeutig gesperrt (403, unverändert gesendet).`);
  process.exit(0);
}
const vorherPfad = resolve(argument('vorher') || `.protokoll/pruefung-vorher-${fassung}.json`);
const kontrolltexte = argument('kontrolltext') ? [argument('kontrolltext')!] : [];

let vorher: VorherNachweis | undefined;
let vergleich: { fassung: string; kontrolltexte: string[] } | undefined;
if (offen) {
  if (!kontrolltexte.length && !schalter('ohne-kontrolltext')) stopp('--kontrolltext "<Text>" fehlt: Ohne Kontrolltext ist nicht belegt, dass der Inhalt lesbar war.');
} else {
  if (existsSync(vorherPfad)) vorher = leseJson<VorherNachweis>(vorherPfad);
  else if (!schalter('ohne-vorher')) stopp(`Kein Vorher-Nachweis (${vorherPfad}). Erst vor der Sperre mit --offen prüfen, oder ausdrücklich --ohne-vorher.`);
  else if (!kontrolltexte.length) stopp('--ohne-vorher braucht --kontrolltext "<alter Text>": Sonst gälte auch eine 403 mit altem Text als Sperre.');
  if (vorher && !vorher.mitKontrolltext?.length) stopp('Vorher-Nachweis belegt den Kontrolltext in keiner Datei; er belegt nichts.');
  if (vorher && vorher.basis !== basis) stopp(`Vorher-Nachweis gilt für ${vorher.basis}, nicht für ${basis}.`);
  if (vorher && !vorher.lesbar.length) stopp('Vorher-Nachweis enthält keine lesbare Datei; er belegt nichts.');
  const v = argument('vergleich');
  if (v && !argument('vergleich-text') && !schalter('vergleich-ohne-text')) stopp('--vergleich-text "<Text>" fehlt: Lesbar heißt Inhalt, nicht nur Status 200 (oder ausdrücklich --vergleich-ohne-text).');
  if (v) vergleich = { fassung: v, kontrolltexte: argument('vergleich-text') ? [argument('vergleich-text')!] : [] };
  else if (!schalter('ohne-vergleich')) stopp('--vergleich <Fassung> fehlt: Eine gezielte Sperre ist erst belegt, wenn eine andere Fassung lesbar bleibt (oder ausdrücklich --ohne-vergleich).');
}

const r = await pruefeSperrwirkung({
  basis, headers, verzeichnis: verzeichnis as never, dateien: liste.dateien.map((d) => d.pfad), fassung, kontrolltexte,
  erwartetGesperrt: !offen, vorher, vergleich, verboteneTexte: argument('verboten') ? [argument('verboten')!] : [],
});
for (const z of r.zeilen) console.log(`${z.bewertung.padEnd(10)} ${z.art.padEnd(9)} ${String(z.status).padEnd(4)} ${z.kontrolltext ? 'TEXT ' : '     '}${z.mitigated ? 'MITIGATED ' : ''}${z.url} ${z.quelle}`);
console.log(`\n${r.zeilen.length} Adressen geprüft (alle unverändert gesendet), ${r.mitInhalt} mit Kontrolltext.`);
for (const h of r.hinweise) console.log('Hinweis: ' + h);
if (!r.bestanden) {
  console.log(`\nNICHT BESTANDEN (${r.fehlschlaege.length}):`);
  for (const f of r.fehlschlaege.slice(0, 40)) console.log('  - ' + f);
  if (r.fehlschlaege.length > 40) console.log(`  … und ${r.fehlschlaege.length - 40} weitere`);
  process.exit(1);
}
if (offen && r.vorher) {
  schreibeJson(vorherPfad, r.vorher);
  console.log(`Bestanden: ${r.vorher.lesbar.length} Dateien lesbar, ${r.vorher.mitKontrolltext.length} mit Kontrolltext. Vorher-Nachweis: ${vorherPfad}`);
} else {
  console.log(`Bestanden: alle ${r.zeilen.filter((z) => z.art !== 'vergleich').length} Adressen eindeutig gesperrt (403)${vergleich ? `, ${vergleich.fassung} lesbar` : ''}.`);
}
