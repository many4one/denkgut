// Paketprüfung: jede Abweichung verhindert die Freigabe der betroffenen Ausgabe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pruefePaket } from '../src/lib/pruefung.ts';
import type { Paket } from '../src/lib/vertrag.ts';
import { PROJEKT, F1, DOSSIER } from './hilfen.ts';

const ORDNER = join(PROJEKT, 'daten/beispiel');
const original = (): Paket => JSON.parse(readFileSync(join(ORDNER, 'paket.json'), 'utf8'));
const codes = (p: Paket, o = ORDNER) => pruefePaket(p, o).befunde.map((b) => `${b.code}${b.fassung ? '@' + b.fassung : ''}${b.ausgabe ? '/' + b.ausgabe : ''}`);
const f1 = (p: Paket) => p.werke[0].fassungen[0];

test('das unveränderte Beispielpaket besteht', () => {
  assert.deepEqual(pruefePaket(original(), ORDNER).befunde, []);
});

test('manipulierte Quelldatei nach der Prüfung wird erkannt', () => {
  const o = mkdtempSync(join(tmpdir(), 'dg-paket-'));
  cpSync(ORDNER, o, { recursive: true });
  const q = join(o, 'quellen/musterentwurf.txt');
  writeFileSync(q, readFileSync(q, 'utf8').replace('zwei Seiten', 'drei Seiten'));
  const c = codes(original(), o);
  assert.ok(c.includes('datei-geaendert'), c.join(', '));
  assert.ok(c.some((x) => x.startsWith('quelle-datei')), 'Quelle ohne geprüfte Datei muss gemeldet werden');
});

test('fehlendes Prüffeld stoppt die Fassung und jede Sammlung mit ihr', () => {
  const p = original();
  delete (f1(p).belege[0].pruefung as Partial<{ stuetzung: string }>).stuetzung;
  const c = codes(p);
  assert.ok(c.includes(`pruefwert-fehlt@${F1}`), c.join(', '));
  assert.ok(c.includes(`uebertragen@${DOSSIER}`), 'Dossier muss den Befund erben');
});

test('unbekannter Prüfwert wird nicht still übernommen', () => {
  const p = original();
  (f1(p).belege[0].pruefung as { zitat: string }).zitat = 'vermutlich';
  assert.ok(codes(p).includes(`pruefwert-unbekannt@${F1}`));
});

test('„keine gefunden“ nur nach dokumentierter Prüfung', () => {
  const p = original();
  const b = f1(p).belege.find((x) => x.pruefung.bestaetigung === 'keine-gefunden')!;
  delete b.pruefung.bestaetigung_pruefung;
  assert.ok(codes(p).includes(`keine-gefunden-ohne-pruefung@${F1}`));
});

test('als geprüft markiertes Zitat muss wortgetreu an der Fundstelle stehen', () => {
  const p = original();
  p.quellen[0].fundstellen[0].wortlaut = 'die Standmitteilung auf einer Seite';
  assert.ok(codes(p).includes(`zitat-abweichung@${F1}`));
});

test('automatische Texttreue entscheidet keine inhaltliche Frage', () => {
  // Ein geprüftes Zitat mit „Stützung nicht beurteilt“ ist zulässig und bleibt so stehen.
  const b = f1(original()).belege[0];
  assert.equal(b.pruefung.zitat, 'geprueft');
  assert.equal(b.pruefung.stuetzung, 'nicht-beurteilt');
  assert.equal(b.pruefung.bestaetigung, 'nicht-untersucht');
});

test('fehlende Fundstelle stoppt die Fassung', () => {
  const p = original();
  f1(p).belege[0].fundstelle.stelle = 'gibt-es-nicht';
  assert.ok(codes(p).includes(`fundstelle-fehlt@${F1}`));
});

test('ungeklärte Rechte: Befund nennt genau die betroffene Ausgabe (der Aufbau stoppt insgesamt)', () => {
  const p = original();
  f1(p).elemente[0].rechte.pdf = 'ungeklaert';
  const c = codes(p);
  assert.ok(c.includes(`rechte-ungeklaert@${F1}/pdf`), c.join(', '));
  assert.ok(c.includes(`uebertragen@${DOSSIER}/pdf`));
  assert.ok(!c.some((x) => x.endsWith('/html')));
});

test('Auslassung, die den Sinn verfälscht, stoppt die Ausgabe', () => {
  const p = original();
  f1(p).elemente[0].auslassung.sinn_erhalten = false;
  assert.ok(codes(p).includes(`auslassung-sinn@${F1}/pdf`));
});

test('Dossier mit falscher Fassung wird abgelehnt', () => {
  const p = original();
  p.sammlungen[0].fassungen[0].teile[0].fassung = 'werk-standmitteilung-f9';
  assert.ok(codes(p).includes(`falsche-fassung@${DOSSIER}`));
});

test('nach der Bindung veränderte Fassung wird im Dossier erkannt', () => {
  const p = original();
  const a = f1(p).abschnitte[0].bloecke[0];
  if ('absatz' in a) (a.absatz.segmente[0] as { text: string }).text += ' Nachträglich ergänzt.';
  assert.ok(codes(p).includes(`fassung-geaendert@${DOSSIER}`));
});

test('A0 verarbeitet nur ausdrücklich fiktive Pakete', () => {
  const p = original();
  p.fiktiv = false;
  assert.deepEqual(codes(p), ['nicht-fiktiv']);
});

test('neue Fassung ohne Änderungserklärung wird abgelehnt', () => {
  const p = original();
  delete p.werke[0].fassungen[1].aenderung;
  assert.ok(codes(p).includes('aenderung@werk-standmitteilung-f2'));
});

test('Abschnittsangabe wird strukturiert geprüft, nicht als Teilstring der Seite', () => {
  const p = original();
  // Seite 5 erwähnt „Abschnitt 2.3“ im Fließtext; die Fundstelle liegt aber in 2.4.
  const st = p.quellen.flatMap((q) => q.fundstellen).find((x) => x.seite === 5)!;
  st.abschnitt = '2.3';
  assert.ok(codes(p).some((c) => c.startsWith('zitat-abschnitt')), codes(p).join(', '));
});

test('Dossierbindung erfasst Fundstellen: geänderter Kontext bricht die Bindung', () => {
  const p = original();
  const st = p.quellen.flatMap((q) => q.fundstellen)[0];
  st.kontext = st.kontext + ' (nachträglich ergänzt)';
  assert.ok(codes(p).includes(`fassung-geaendert@${DOSSIER}`), codes(p).join(', '));
});

test('Datumsfelder, Sammlungsangaben und Änderungsbezug werden geprüft', () => {
  const p = original();
  f1(p).datum = '2026-02-30';
  p.werke[0].fassungen[1].aenderung!.gegenueber = 'gibt-es-nicht';
  const sf = p.sammlungen[0].fassungen[0];
  (sf as { lizenz: string }).lizenz = 'alle-rechte-vorbehalten';
  sf.urheber = [];
  sf.finanzierung = '';
  const c = codes(p);
  for (const erwartet of [`datum@${F1}`, 'aenderung@werk-standmitteilung-f2', `lizenz@${DOSSIER}`, `pflichtfeld@${DOSSIER}`]) assert.ok(c.includes(erwartet), `${erwartet} fehlt: ${c.join(', ')}`);
});
