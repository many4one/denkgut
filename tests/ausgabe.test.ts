// Gegenbeweis: Der Aufbau prüft die tatsächlich erzeugten Ausgaben. Eine
// veränderte Vorlage in einer isolierten Testkopie muss den Aufbau stoppen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arbeitskopie, skript, ersetze, gibt, lesen, KONTROLLE_ALPHA, WEBMARKE } from './hilfen.ts';
import { pdfText } from '../scripts/lib/ausgabepruefung.ts';
import { pagefindInhalt } from '../scripts/lib/werkzeuge.ts';

function vorbereiten(name: string) {
  const w = arbeitskopie(name);
  assert.equal(skript(w, 'sim', ['einrichten']).status, 0);
  return w;
}

test('unverfälschter Stand: Aufbau und Ausgabeprüfung bestehen', () => {
  const w = vorbereiten('ok');
  const r = skript(w, 'bauen');
  assert.equal(r.status, 0, r.ausgabe);
  assert.match(r.ausgabe, /Ausgabeprüfung: bestanden/);
  assert.ok(gibt(w, 'ausgabe/site/publikationen/standmitteilung-test/f1/standmitteilung-test-f1.pdf'));
  assert.ok(!gibt(w, 'ausgabe/site/druckvorlage'));
});

test('Rechteprobe: nur-Web-Element fehlt in PDF, Übernahme, Feed und Suchindex', async () => {
  const w = vorbereiten('rechte');
  assert.equal(skript(w, 'bauen').status, 0);
  const s = join(w, 'ausgabe/site');
  const f1 = '/publikationen/standmitteilung-test/f1/';
  assert.ok(lesen(w, `ausgabe/site${f1}index.html`).includes(WEBMARKE), 'Webseite zeigt das Element');
  const pdf = await pdfText(join(s, f1, 'standmitteilung-test-f1.pdf'));
  assert.ok(!pdf.includes(WEBMARKE));
  assert.match(pdf.replace(/\s+/g, ' '), /Hinweis zur Auslassung/);
  assert.ok(!lesen(w, `ausgabe/site${f1}uebernahme/index.html`).includes(WEBMARKE));
  assert.ok(!lesen(w, 'ausgabe/site/feed.xml').includes(WEBMARKE));
  assert.ok(!pagefindInhalt(join(s, f1, '_pagefind')).includes(WEBMARKE));
  assert.ok(pagefindInhalt(join(s, f1, '_pagefind')).includes('siebzehn blaue Ordner'), 'Suchindex enthält den Text');
  // Interne Kontrollangaben bleiben außerhalb der Webausgabe
  assert.ok(!gibt(w, 'ausgabe/site/verzeichnis.json'));
  assert.ok(gibt(w, 'ausgabe/kontrolle/verzeichnis.json'));
  // Dossier bindet Fassung 1, auch wenn Fassung 2 aktuell ist
  const d = lesen(w, 'ausgabe/site/dossiers/vorsorge-test/f1/index.html');
  assert.ok(d.includes(KONTROLLE_ALPHA) && !d.includes('Leuchtturm'));
  // Allgemeiner Link führt zur aktuellen Fassung
  assert.match(lesen(w, 'ausgabe/site/_redirects'), /\/publikationen\/standmitteilung-test \/publikationen\/standmitteilung-test\/f2\/ 302/);
});

test('Gegenbeweis 1: Vorlage verliert die Einschränkung im Kontext → Aufbau stoppt', () => {
  const w = vorbereiten('mut-kontext');
  ersetze(w, 'src/components/Fussnoten.astro', '<p class="fussnote__kontext" data-kontext>{r.stelle.kontext}</p>', '');
  const r = skript(w, 'bauen');
  assert.equal(r.status, 2, r.ausgabe);
  assert.match(r.ausgabe, /Einschränkung im Kontext fehlt/);
  assert.match(r.ausgabe, /Einschränkung zu Fußnote 1 fehlt im PDF/);
  assert.ok(!gibt(w, 'ausgabe/site'), 'keine Ausgabe freigegeben');
});

test('Gegenbeweis 2: Fußnote zeigt auf die falsche Stelle → Aufbau stoppt', () => {
  const w = vorbereiten('mut-fussnote');
  ersetze(w, 'src/components/FassungText.astro', 'href={`#${praefix}fn-${s.beleg}`}', 'href={`#${praefix}fn-${s.beleg === "b-anregung" ? "b-entwurf" : s.beleg}`}');
  const r = skript(w, 'bauen');
  assert.equal(r.status, 2, r.ausgabe);
  assert.match(r.ausgabe, /zeigt auf #fn-b-entwurf statt #fn-b-anregung/);
});

test('Gegenbeweis 3: abgeschnittener Absatz im PDF → Aufbau stoppt', () => {
  const w = vorbereiten('mut-pdf');
  ersetze(w, 'src/layouts/Druck.astro', '.seitenumbruch { break-before: page; }', '.seitenumbruch { break-before: page; } [data-absatz="befund-2"] { display: none; }');
  const r = skript(w, 'bauen');
  assert.equal(r.status, 2, r.ausgabe);
  assert.match(r.ausgabe, /Absatz befund-2 fehlt, ist abgeschnitten oder steht an falscher Stelle/);
});

test('Gegenbeweis 4: Element ohne PDF-Recht im Druck → Aufbau stoppt', () => {
  const w = vorbereiten('mut-rechte');
  ersetze(w, 'src/components/FassungText.astro', "const ausgabe = modus === 'web' ? 'html' : 'pdf';", "const ausgabe = 'html';");
  const r = skript(w, 'bauen');
  assert.equal(r.status, 2, r.ausgabe);
  assert.match(r.ausgabe, /ohne PDF-Recht erscheint im PDF|Auslassungshinweis für abb-nur-web fehlt/);
});

test('manipuliertes Paket und fehlendes Prüffeld stoppen vor dem Aufbau', () => {
  const w = vorbereiten('mut-paket');
  const q = join(w, 'daten/beispiel/quellen/beispielverband-stellungnahme.txt');
  writeFileSync(q, readFileSync(q, 'utf8') + '\nNachträglich angefügt.\n');
  let r = skript(w, 'bauen');
  assert.equal(r.status, 1);
  assert.match(r.ausgabe, /\[datei-geaendert\]/);
  const w2 = vorbereiten('mut-pruefwert');
  const pp = join(w2, 'daten/beispiel/paket.json');
  const paket = JSON.parse(readFileSync(pp, 'utf8'));
  delete paket.werke[0].fassungen[0].belege[0].pruefung.stuetzung;
  writeFileSync(pp, JSON.stringify(paket, null, 2));
  r = skript(w2, 'bauen');
  assert.equal(r.status, 1);
  assert.match(r.ausgabe, /\[pruefwert-fehlt\]/);
  assert.ok(!gibt(w2, 'ausgabe/site'));
});

test('ohne erreichbaren Sperrstand wird nichts gebaut', () => {
  const w = arbeitskopie('ohne-sperrstand');
  const r = skript(w, 'bauen');
  assert.equal(r.status, 1);
  assert.match(r.ausgabe, /Sperrstand nicht erreichbar/);
});
