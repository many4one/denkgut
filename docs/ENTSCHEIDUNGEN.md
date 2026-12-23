# Technische Entscheidungen in A0

Kurz begründet, damit spätere Stufen sie bewusst übernehmen oder ändern können.

## PDF über Chromium

Die PDF-Dateien entstehen aus eigenen Druckvorlagen (`src/pages/druckvorlage/…`),
die Chromium über `playwright-core` druckt (`page.pdf`, A4, getaggt, mit Gliederung).
Gründe: dieselben Bausteine wie die Website, keine zweite Satzsprache, keine
zusätzliche Laufzeit außer einem Browser, den die Browsertests ohnehin brauchen.
`playwright-core` lädt keinen Browser herunter; genutzt wird ein vorhandenes Chrome
oder Chromium (`DENKGUT_CHROMIUM`). Die Druckvorlagen werden nach dem Drucken aus
der Website entfernt. Grenze: Chromium setzt Erstellungszeit und einen
„HeadlessChrome“-Erzeuger in die Metadaten; Byte-gleiche PDFs je Lauf gibt es nicht.
Die Ausgabeprüfung vergleicht deshalb den Text (über `pdfjs-dist`), nicht die Bytes.

## Suchindex je Fassung

Pagefind schreibt für jede Fassung einen eigenen Index in deren Adressbereich
(`…/f1/_pagefind/`). Die Suchseite lädt jeden Index einzeln und meldet nicht
erreichbare Teile. So erfasst eine Präfix-Sperre auch Suchdaten und Suchauszüge
einer Fassung, ohne die Suche insgesamt abzuschalten. Die exakte Wortfolge wird
nach der Pagefind-Suche im Browser am Seiteninhalt geprüft.

## Adressbereiche und geteilte Ausgaben

Jede Fassung hat einen eigenen Präfix mit Leseansicht, PDF, Übernahme, Medienkopien
und Suchindex. Geteilte Ausgaben sind klassifiziert: Der Feed enthält eine
Kurzfassung (Textauszug) und wird bei gezielter Sperre mitgesperrt; Start- und
Listenseiten enthalten nur Titel und Link und werden nur mit `--streng` gesperrt.
Bereinigt wird beim nächsten Aufbau.

## Sperre unabhängig von der ausgelieferten Version

Vorgesehen ist eine Cloudflare-WAF-Regel auf Zonenebene vor Cache und Workers
Static Assets. Sie wirkt unabhängig davon, welche Bereitstellung aktiv ist, und
lässt sich vom zweiten Gerät im Dashboard setzen. Kein Worker vor jedem Abruf:
das spart Kosten und vermeidet, dass ein Worker-Fehler oder ein Kontingentende die
Sperre aushebelt. Der Aufbau liest den Sperrstand zuerst und bricht ohne ihn ab.
Der Pfadvergleich normalisiert Kodierung, Punktsegmente, doppelte Schrägstriche
und Groß-/Kleinschreibung; Simulation und Regelausdruck nutzen dieselbe Liste.

## KERN-Teilmenge

Statt `kern.min.css` (≈ 365 KB) werden aus den SCSS-Quellen von `@kern-ux/native`
nur Grundlagen, Token, Typografie und die Bausteine Hinweis, Kennzeichen,
Schaltfläche und Tabelle übersetzt (≈ 100 KB unkomprimiert). Farben werden über
KERN-Token auf Papierweiß, Tintenblau und Petrol gesetzt. Schriften liegen lokal:
Fira Sans (Navigation, aus KERN) und Source Serif 4 (Titel und Lesetext).

## Skripte ohne Übersetzungsschritt

Node ≥ 22.18 führt TypeScript direkt aus (Type Stripping). Dieselben Module unter
`src/lib/` dienen Astro und den Skripten. Keine zusätzliche Bauumgebung.

## Was bewusst fehlt

Keine Datenbank, keine Konten, keine Formulare, kein Newsletter, keine Zahlungen,
kein EPUB oder Markdown-Download, keine Anbindung an Open Intelligence (F0).
Keine Softwarelizenz festgelegt (eigene Entscheidung).
