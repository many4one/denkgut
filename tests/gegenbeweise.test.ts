// Weitere Gegenbeweise: Je eine verfälschte Vorlage oder Darstellungsregel in einer
// isolierten Kopie. Die Ausgabeprüfung rechnet ihre Sollwerte unabhängig von der
// Darstellungsschicht und muss jede dieser Verfälschungen erkennen (Status 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arbeitskopie, skript, ersetze, gibt } from './hilfen.ts';

const DOSSIERSEITE = 'src/pages/dossiers/[slug]/[fassung]/index.astro';
const ARTIKELSEITE = 'src/pages/publikationen/[slug]/[fassung]/index.astro';
const DRUCK = 'src/pages/druckvorlage/publikationen/[slug]/[fassung]/index.astro';

const faelle: { name: string; datei: string; alt: string; neu: string; erwartet: RegExp }[] = [
  { name: 'falscher Prüfstandtext in der Darstellungstabelle', datei: 'src/lib/vertrag.ts', alt: "unklar: 'Stützung: unklar',", neu: "unklar: 'Stützung: gestützt',", erwartet: /Prüfstand „stuetzung“ falsch/ },
  { name: 'Fundstelle ohne Abschnitt', datei: 'src/lib/darstellung.ts', alt: 'export const fundstelleText = (s: Fundstelle) => `S. ${s.seite}, Abschnitt ${s.abschnitt}`;', neu: 'export const fundstelleText = (s: Fundstelle) => `S. ${s.seite}`;', erwartet: /Fundstelle fehlt/ },
  { name: 'kanonische Adresse zeigt auf eine andere Fassung', datei: ARTIKELSEITE, alt: 'kanonisch={url}', neu: "kanonisch={url.replace(/f\\d\\/$/, 'f2/')}", erwartet: /Kanonische Adresse fehlt oder zeigt auf eine andere Fassung/ },
  { name: 'Nachweis mit falscher Fassungsnummer', datei: 'src/lib/darstellung.ts', alt: 'Fassung ${n.fassung} vom', neu: 'Fassung ${n.fassung + 1} vom', erwartet: /Nachweis \(nachweis\) nennt Urheber, Titel, Fassung oder Datum nicht korrekt/ },
  { name: 'Druckvorlage enthält das Bild eines Elements ohne PDF-Recht', datei: DRUCK, alt: '<Fussnoten paket={paket} fassung={fassung} modus="druck" />', neu: '<Fussnoten paket={paket} fassung={fassung} modus="druck" />{fassung.elemente.map((e) => <img src={e.datei} alt={e.alt} />)}', erwartet: /Druckvorlage .*Bild von abb-nur-web ist enthalten/ },
  { name: 'Feed nennt den Alternativtext eines Elements ohne Feedrecht', datei: 'src/pages/feed.xml.ts', alt: 'text: a.fassung.kurzfassung,', neu: "text: a.fassung.kurzfassung + ' ' + a.fassung.elemente.map((e) => e.alt).join(' '),", erwartet: /Element abb-nur-web ohne Feedrecht steht im Feed/ },
  { name: 'Dossierkapitel nennt eine falsche Fassung', datei: DOSSIERSEITE, alt: 'Dieses Kapitel enthält ausdrücklich Fassung {k.fassung.nummer} vom', neu: 'Dieses Kapitel enthält ausdrücklich Fassung {k.fassung.nummer + 1} vom', erwartet: /nennt die gebundene Fassung nicht korrekt/ },
  { name: 'relativer Arbeitsordner gelangt in die Seite', datei: 'src/layouts/Seite.astro', alt: '</head>', neu: '<meta name="x-diagnose" content=".denkgut/wrangler.generated.jsonc" /></head>', erwartet: /Interne Angabe \(„\.denkgut“\)/ },
  { name: 'Arbeitspfad gelangt in die Seite', datei: 'src/layouts/Seite.astro', alt: '</head>', neu: '<meta name="x-diagnose" content={process.cwd()} /></head>', erwartet: /Interne Angabe/ },
];

for (const fall of faelle) {
  test(`Gegenbeweis: ${fall.name} → Aufbau stoppt`, () => {
    const w = arbeitskopie('gegen');
    assert.equal(skript(w, 'sim', ['einrichten']).status, 0);
    ersetze(w, fall.datei, fall.alt, fall.neu);
    const r = skript(w, 'bauen');
    assert.equal(r.status, 2, r.ausgabe);
    assert.match(r.ausgabe, fall.erwartet);
    assert.ok(!gibt(w, 'ausgabe/site'), 'keine Ausgabe freigegeben');
  });
}
