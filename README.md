# Denkgut A0 – Versuch mit erfundenen Inhalten

Erster lauffähiger Prototyp für Denkgut.eu (Stufe A0 aus dem Gesamtkonzept 1.1).
**Alle Inhalte sind erfunden.** Das Repository enthält Website-Code, Vorlagen,
Tests und ein synthetisches Beispielpaket, aber keine echten Texte, keine
Zugangsdaten und keine Anbindung an Open Intelligence.

Die entscheidende Frage des Versuchs: Kann eine bestimmte Fassung mit allen
betroffenen Ausgaben gesperrt werden, während der Mac aus ist, und bleibt die
Sperre auch nach einem fehlerhaften oder alten Neuaufbau wirksam?
Antwort und Grenzen stehen in [`docs/BERICHT-A0.md`](docs/BERICHT-A0.md).

## Voraussetzungen

| Werkzeug | Version | Wozu |
| --- | --- | --- |
| Node.js | ≥ 22.18 (getestet 22.23) | führt die TypeScript-Skripte direkt aus |
| npm | ≥ 10 | Abhängigkeiten nach `package-lock.json` |
| Chromium oder Google Chrome | aktuell | PDF-Erzeugung und Browsertests |

Chrome wird auf dem Mac automatisch unter `/Applications/Google Chrome.app`
gefunden. Sonst den Pfad setzen: `export DENKGUT_CHROMIUM=/pfad/zu/chrome`.
Alle Paketversionen sind in `package.json` exakt festgelegt (u. a. Astro 7.5.2,
Pagefind 1.6.0, KERN `@kern-ux/native` 2.10.1).

## Schnellstart

```bash
npm ci
```

```bash
npm run sim -- einrichten
```

```bash
npm run bauen
```

```bash
npm run vorschau
```

Dann <http://127.0.0.1:4321/> öffnen.

## Vorführweg

1. **Start** → „Zwei Seiten, einfache Sprache (Test)“ (Fassung 2 ist aktuell).
2. Oben die **Änderungserklärung**, darunter Metadaten, Fassungsliste, PDF und Übernahme.
3. Fußnote **[1]** wählen: Quelle, Fundstelle (S. 4, Abschnitt 2.3), Wortlaut,
   Einschränkung im Kontext, Prüfstand in drei getrennten Angaben
   („Zitat geprüft · Stützung nicht beurteilt · Unabhängige Bestätigung nicht untersucht“).
   „Zurück zum Text“ springt an die Verweisstelle.
4. Quellentitel öffnen → eigene **Quellenseite** mit allen zulässigen Fundstellen.
5. **Fassung 1** über die Fassungsliste: enthält den Kontrollsatz Alpha, Fassung 2 den Kontrollsatz Beta.
6. **Dossier** (Start oder `/dossiers/`): bindet ausdrücklich Fassung 1, obwohl Fassung 2 aktuell ist.
7. **PDF herunterladen**: die Testgrafik fehlt, an ihrer Stelle steht ein Auslassungshinweis.
8. **Diesen Beitrag übernehmen**: Text und HTML mit Nachweis (Urheber, Titel, Datum, Fassung, Adresse, CC BY 4.0) und Ausnahmen.
9. **Suche**: `Leuchtturm` (Volltext) oder `"siebzehn blaue Ordner"` (exakte Wortfolge).
10. RSS: `/feed.xml`.

## Befehle

| Befehl | Zweck |
| --- | --- |
| `npm run pruefen:paket` | Beispielpaket prüfen (Dateien, Prüfwerte, Fundstellen, Rechte, Bindung) |
| `npm run bauen` | Paket prüfen → Sperrstand abrufen → Astro → PDF → Suchindex je Fassung → Ausgabeprüfung → `ausgabe/` |
| `npm run vorschau` | Ausgabe lokal ansehen (mit simulierten Sperrregeln) |
| `npm run bestaetigen -- --ziel lokal` | geprüften Dateisatz an ein Ziel binden (fragt nach „freigeben“) |
| `npm run hochladen -- --ziel lokal` | nur den bestätigten Satz übertragen, protokollieren, nachprüfen |
| `npm run zustand -- --ziel lokal` | Zielstand feststellen und einen unklaren Versuch klären |
| `npm run sperren -- --fassung <id> --grund "<Text>"` | gezielte Sperre (`--streng` auch Titel-Seiten) |
| `npm run sperren -- --gesamt --grund "<Text>"` | gesamten Auftritt sperren |
| `npm run entsperren -- --sperre <id> --freigabe "<Name, Datum>"` | Sperre ausdrücklich aufheben (bleibt mit Vermerk erhalten); bei vorhandenen Bereitstellungen nur mit `--wieder-veroeffentlichen` |
| `npm run sim -- status \| zweitgeraet \| zurueckrollen --version <id>` | Simulation: Stand, Notfallkopie, alte Bereitstellung |
| `npm run ziel:simulieren` | simuliertes Testziel unter <http://127.0.0.1:4322/> (aktive Version, Sperren, Cache) |
| `npm run pruefen:extern -- --basis <url> --fassung <id> --kontrolltext "<Text>" --offen` | vor der Sperre: Lesbarkeit und Kontrolltext belegen (Vorher-Nachweis) |
| `npm run pruefen:extern -- --basis <url> --fassung <id> --vergleich <id> --vergleich-text "<Text>"` | nach der Sperre: jede vorher lesbare Datei und jede Variante eindeutig 403 (ohne `cf-mitigated`), Vergleichsfassung lesbar |
| `npm run pruefen:extern -- --basis <url> --gesamt --kontrolltext "<Text>"` | Gesamtsperre prüfen: Standdatei als Positivkontrolle, alles andere eindeutig 403 |
| `npm run hochladen -- --ziel cloudflare --leertest` | Cloudflare-Versuch, erster Schritt: leeren Ordner bereitstellen und belegen, dass ein Gast nur die Anmeldung sieht |
| `npm run zustand -- --ziel cloudflare --nicht-bereitgestellt "<Name, Begründung>"` | gescheiterte Erstbereitstellung klären, wenn die Testadresse nicht antwortet |
| `npm test` | alle automatischen Tests (≈ 2–3 Minuten) |
| `npm run typen` | Typprüfung |

Beispielkennungen: `werk-standmitteilung-f1`, `werk-standmitteilung-f2`, `sammlung-vorsorge-f1`.

## Lokaler Veröffentlichungsweg

```
Paket ──prüfen──► Aufbau ──► ausgabe/site  ──Vorschau──► bestaetigen ──► hochladen ──► Ziel
                    ▲             │                                        │
             Sperrstand      ausgabe/kontrolle/                  .protokoll/uebertragungen.jsonl
            (extern, fail      dateiliste.json · verzeichnis.json · notfallblatt.md
              closed)
```

- **Ausgabeordner**: `ausgabe/site` ist die vollständige Website, `ausgabe/kontrolle`
  enthält Dateiliste mit SHA-256, das Verzeichnis jeder Fassung mit allen direkten,
  abgeleiteten und geteilten Ausgaben, fertige Cloudflare-Regelausdrücke und das
  Notfallblatt. Kontrollangaben gelangen nicht in die Website. Mit
  `DENKGUT_AUSGABE=/pfad/außerhalb/von/git` liegt die Ausgabe außerhalb des Repositorys.
  Ersetzt wird nur ein Ordner, den Denkgut selbst angelegt hat (Marke `.denkgut-erzeugt`), eine
  Ausgabe einer früheren Version (nur `site` und `kontrolle` mit Denkgut-Dateiliste) oder ein leerer Ordner.
  Das Projekt, seine Elternordner, der Benutzerordner und fremde Ordner werden nie gelöscht; eine leere
  Variable ist ein Fehler. Der Aufbau bricht dann vorher ab. Die neue Ausgabe entsteht vollständig neben
  der alten (gleiches Laufwerk) und ersetzt sie erst, wenn sie fertig ist; bei einem Fehler bleibt die
  letzte geprüfte Ausgabe unverändert.
- **Vorschau, Prüfung und Übertragung** sind getrennte Befehle. Der Upload verweigert:
  ohne Bestätigung, bei verändertem Dateisatz, bei anderem Ziel, wenn eine
  ausgelieferte Fassung inzwischen gesperrt ist, bei Gesamtsperre und solange ein
  früherer Versuch ungeklärt ist.
- **Unterbrochene Übertragung**: gilt nicht als Erfolg. `npm run zustand` stellt fest,
  ob der Zielstand dem Versuch, dem letzten bestätigten Stand oder keinem entspricht.
  Ein offener Versuch wird immer gegen sein eigenes Ziel und seinen Host geklärt.
  Bei Cloudflare fragt `hochladen` den Zielstand zusätzlich vor dem Upload ab, weil
  das Protokoll in CI flüchtig ist. Der allererste Upload braucht `--erstbereitstellung`.
- **Freigabe** bindet Ziel, Host und Digest. In CI muss der Digest dem angezeigten Wert entsprechen
  (`bestaetigen --digest`).
- **Adressbuch** (`daten/beispiel/adressbuch.json`): Hier steht jede Adresse, die ein Aufbau je
  vergeben hat, je Fassung. Ein Rückrollen kann alte Adressen wieder ausliefern, zum Beispiel
  nach einer Slug-Änderung oder bei einem entfernten Dossier. Das Verzeichnis führt sie deshalb unter
  „frühere Adressen“ und sperrt sie mit. Dazu steht je Fassung ein Inhalts-Fingerabdruck: Eine vergebene
  Fassung ist unveränderlich, eine Änderung ihres Inhalts stoppt den Aufbau. Einträge werden nie entfernt. Neue Einträge legt
  nur ein lokaler Aufbau an; sie werden mit dem Paket eingecheckt. In CI bricht der Aufbau
  bei neuen Adressen ab.

## Sperre, Notfall und Wiederherstellung

**Gezielt sperren** (Fassung 1 und alles, was sie enthält):

```bash
npm run sperren -- --fassung werk-standmitteilung-f1 --grund "Prüfung eines Hinweises"
```

Gesperrt werden der Adressbereich `/publikationen/standmitteilung-test/f1/`
(Leseansicht, PDF, Übernahme, Medien, Suchindex), jedes Dossier mit dieser Fassung
und der Feed, weil er einen Textauszug enthält. Seiten mit nur Titel und Link
(Start, Listen) bleiben erreichbar; `--streng` sperrt auch sie.

**Ohne Mac** genügt das Notfallblatt (`npm run sim -- zweitgeraet` legt die Kopie an;
im Echtbetrieb in einen Passwortmanager). Es enthält für jede Fassung den fertigen
Cloudflare-Ausdruck für eine WAF-Regel mit Aktion „Block“ und die Regelbeschreibung, die genau so
einzutragen ist (`denkgut-sperre|…`). Ohne sie, mit unbekannter Fassung, falschem Host oder einem Ausdruck,
der nicht alle Adressen der Fassung abdeckt, stoppt der nächste Aufbau, statt eine Sperre vorzutäuschen. Siehe
[`docs/cloudflare-test.md`](docs/cloudflare-test.md).

**Nächster Aufbau**: `npm run bauen` liest den Sperrstand zuerst und lässt
gesperrte Fassungen und alle Sammlungen mit ihnen weg. Ohne erreichbaren
Sperrstand wird nichts gebaut.

**Bereinigen**: Die alte Fassung bleibt gesperrt. Die bereinigte Fassung wird als neue Fassung
(neue Kennung und Nummer) mit eigener Adresse angelegt, gebaut, bestätigt und hochgeladen. Danach nur den neuen
Kontrolltext akzeptieren (`pruefen:extern … --offen --kontrolltext "<neu>" --verboten "<alt>"`) und den Rückfall
auf eine ältere Bereitstellung prüfen: Die alte Adresse bleibt gesperrt.

**Irrtümliche Sperre aufheben** (derselbe Inhalt soll wieder erscheinen):

```bash
npm run entsperren -- --sperre <id> --freigabe "Name, Datum, Begründung" --wieder-veroeffentlichen
```

Ohne `--wieder-veroeffentlichen` verweigert `entsperren`, solange die aktive oder eine ältere Bereitstellung
Dateien im gesperrten Bereich enthält. Sonst würden sie sofort oder nach einem Rückrollen wieder ausgeliefert.
Nach jedem Aufheben ist der Zwischenspeicher am Rand zu leeren (bei Cloudflare: Purge Everything).
Danach die Adresse prüfen.

Aufgehobene Sperren bleiben mit Vermerk im Sperrstand. Eine Gesamtsperre aufheben
lässt frühere gezielte Sperren bestehen.

## Geschützte Vorschau und GitHub

- `.github/workflows/tests.yml`: Typprüfung und alle Tests bei jedem Push und Pull
  Request, nur Lesezugriff, keine Geheimnisse.
- `.github/workflows/vorschau.yml`: nur aus `main` (Bedingung im Workflow und
  „Deployment branches: main“ in beiden Umgebungen). Der Ablauf hat zwei Jobs:
  - **bauen** (Umgebung `vorschau-lesen`): liest den echten Sperrstand mit einem nur
    lesenden WAF-Token (`DENKGUT_SPERRSTAND=cloudflare`). Ohne Sperrstand baut er nicht;
    `sim einrichten` verweigert in CI. Digest, Fassungen und aktive Sperren erscheinen in der
    Zusammenfassung des Laufs.
  - **hochladen** (Umgebung `vorschau` mit erforderlicher Freigabe): lädt genau dieses
    Artefakt hoch, prüft Digest und Sperrstand erneut.

  Gebaut wird ausschließlich das fiktive Beispielpaket; A0 lehnt Pakete ohne `"fiktiv": true`
  ab. Kein Git-Ereignis veröffentlicht echte Inhalte.
- Aktionen sind auf Commit-Prüfsummen festgelegt; Checkout ohne gespeicherte Zugangsdaten.

Vor der Öffnung des Repositorys: Verlauf, Protokolle und erzeugte Dateien prüfen
(`ausgabe/`, `.sim/`, `.protokoll/` sind von Git ausgenommen). Eine Softwarelizenz
ist noch nicht festgelegt; die CC-BY-Lizenz gilt nur für die redaktionellen Beispieltexte.

## Aufbau des Codes

| Pfad | Inhalt |
| --- | --- |
| `src/lib/vertrag.ts` | Datenvertrag A0 (Paket, Prüfstand, Rechte, Sperrstand) |
| `src/lib/pruefung.ts` | Prüfstelle: jede Abweichung stoppt die betroffene Ausgabe |
| `src/lib/adressen.ts` | Adressbereiche, Veröffentlichungsplan, Verzeichnis, Pfadvergleich, Cloudflare-Ausdruck |
| `src/lib/sperrstand.ts` | Sperrstand aus Datei (Simulation) oder Cloudflare-Regeln |
| `src/pages/`, `src/components/` | Astro-Seiten und Bausteine (KERN-Teilmenge in `src/styles/denkgut.scss`) |
| `scripts/` | Aufbau, Vorschau, Bestätigung, Upload, Zustand, Sperren, Simulation |
| `scripts/lib/ausgabepruefung.ts` | Vergleich des erzeugten HTML/PDF/Feeds/Suchindex mit dem Paket |
| `scripts/lib/rand.ts` | Simulation von Zugangsschutz, WAF-Regel, Cache und Static Assets |
| `daten/beispiel/` | erfundenes Beispielpaket (ersetzt das spätere F0-Paket) |
| `tests/` | Paketprüfung, Adressen, Gegenbeweise, Abnahme A–F, Oberfläche |
| `docs/` | Bericht, Entscheidungen, Cloudflare-Testanleitung |

## Datenvertrag in Kürze

Ein Paket (`denkgut-a0/beispielpaket/v1`) enthält Quellen mit Fundstellen, Werke mit
Fassungen (Abschnitte, Absätze aus Text- und Belegsegmenten, Belege mit drei
getrennten Prüfwerten, Elemente mit Rechten je Ausgabe), Sammlungen mit an
SHA-256 gebundenen Fassungen und eine Dateiliste mit Größe und SHA-256.
`npm run paket:versiegeln` simuliert die Prüfstelle (später F0) und ist nur für
erfundene Pakete zulässig. Nach jeder Änderung am Beispiel muss
`npm run pruefen:paket` bestehen.
