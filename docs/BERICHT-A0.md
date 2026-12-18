# Bericht Denkgut A0

Stand: 18. Dezember 2026, nach der externen Prüfung · Branch `claude/a0-prototyp` · nur erfundene Daten

## Kernfrage und Urteil

> Kann ich eine bestimmte Fassung und alle betroffenen Ausgaben sperren, während mein
> Mac aus ist, und bleibt diese Sperre auch nach einem fehlerhaften oder alten
> Neuaufbau wirksam?

**Urteil: Die gezielte Sperre ist lokal nachgewiesen. Beim Anbieter ist sie noch nicht nachgewiesen.
Deshalb gibt es heute noch keine nachweislich verlässliche Sperre.**

In der lokalen Simulation greift die gezielte Sperre auch bei ausgeschaltetem Mac. Sie wirkt vor dem
Zwischenspeicher, nach einem alten Aufbau, nach dem Rückrollen auf eine alte Bereitstellung und
auch für frühere Adressen nach einem Slug-Wechsel. Gesperrt werden der Artikel, das Dossier, das PDF,
die Übernahme, die Medien, der Suchindex und der Feed. Fassung 2 bleibt dabei lesbar.

Die Wirkung bei Cloudflare ist **extern offen**. In dieser Umgebung gab es kein Konto, keine Testzone
und keine Zugänge. Bis zum externen Versuch gilt deshalb: Verlässlich ist nur, was
lokal gezeigt ist. Wird beim Anbieter vor dem Versuch eine Sperre gebraucht, ist die
Gesamtsperre der sicherere Weg, weil sie keine Annahme über Pfadnormalisierung braucht.

**Kleinste nächste Änderung:** Eine isolierte Testsubdomain mit Access und drei eng begrenzten Tokens
einrichten (siehe [`cloudflare-test.md`](cloudflare-test.md)). Dann Fall B mit der Betreiberin
vereinbaren und durchführen, und zwar als Erstes, vor jedem weiteren Ausbau.

## Abnahmefälle

„Lokal“ heißt hier: Randsimulation mit simuliertem Access, simulierter WAF-Regel vor dem Cache,
Zwischenspeicher sowie Versionen mit Umschalten und Rückrollen (`tests/abnahme.test.ts`).

| Fall | Lokal (Simulation) | Anbieter (Cloudflare) |
| --- | --- | --- |
| A · Normalbetrieb | **bestanden** | extern offen |
| B · Sofortsperre ohne Mac | **bestanden** (simuliert: Ausgabe, Arbeitsordner und Paket nicht verfügbar; Sperre nur aus der Notfallkopie) | extern offen, Termin mit der Betreiberin nötig |
| C · Nebenwege | **bestanden** | extern offen (workers.dev, Versions- und Vorschauadressen nur beim Anbieter prüfbar) |
| D · Alter Stand und Neuaufbau | **bestanden**, dazu D2: Rückrollen auf frühere Adressen | extern offen |
| E · Fehler und unterbrochener Upload | **bestanden** | extern offen |
| F · Notfall-Gesamtsperre | **bestanden** | extern offen |

Fehlgeschlagen ist kein Fall. Alle Anbieterteile sind offen, nicht fehlgeschlagen.

### Was die Fälle lokal zeigen

- **A**: Gäste werden auf allen Adressen zur Anmeldung geschickt (401). Angemeldet steht der Kontrollsatz von
  Fassung 1 in Leseansicht, Dossier, beiden PDFs, Übernahme und Suchindex von f1, nicht aber in f2.
- **B**: Der Cache wird vorher gefüllt, und die Sperre wird nur mit dem Notfallverzeichnis gesetzt. Geprüft werden mehr
  als 25 Adressen samt Nebenformen. Keine ist offen, keine enthält den Kontrolltext, und jede Antwort kommt von der
  Sperrregel, nicht aus dem Cache. Fassung 2, ihr PDF, ihr Suchindex und die Startseite bleiben lesbar.
  Der Feed ist bis zur Bereinigung gesperrt, weil er Textauszüge enthält.
- **C**: Gesperrt sind PDF, `_pagefind`, Übernahme, Medien und folgende Schreibweisen: Großschreibung, ohne Schrägstrich,
  `index.html`, `//`, `%65`, `/./`, `/x/../`, `?v=1`, `%2F`, `%5C`, `\` und `%2e%2e`.
- **D**: Ein alter Dateisatz wird beim Upload abgewiesen. Der Neuaufbau lässt f1 und das Dossier weg (kein
  stiller Austausch gegen f2). Nach dem Rückrollen auf die alte Version greift die Sperre weiter.
  **D2**: Nach einer Slug-Änderung des Dossiers und dem Rückrollen auf den Stand mit dem alten
  Slug ist die alte Adresse über das Adressbuch gesperrt. In CI bricht ein Aufbau mit neuen,
  nicht eingecheckten Adressen ab, und `sim einrichten` verweigert dort.
- **E**: Getestet sind drei Abbrüche: nach dem Umschalten, vor dem Umschalten und mitten in der Übertragung. Keiner gilt als Erfolg,
  ein blindes Wiederholen wird verweigert, und `zustand` klärt jeden Versuch richtig. Ein veränderter Dateisatz
  nach der Freigabe wird abgewiesen.
- **F**: Unter Gesamtsperre ist alles gesperrt, auch 404-Seiten, Schriften und Suche. Ein Upload geht nur
  ausdrücklich, ein Aufheben nur mit Freigabevermerk. Frühere gezielte Sperren bleiben bestehen.

## Getestete Adressen (ohne Zugangsdaten)

Lokal `http://127.0.0.1:<Port>` mit simuliertem Zugangstoken. Geprüft wurden unter anderem:

- `/publikationen/standmitteilung-test/f1/` mit `standmitteilung-test-f1.pdf`, `uebernahme/`, `medien/…`, `_pagefind/…`
- `/dossiers/vorsorge-test/f1/` mit PDF, Übernahme und Suchindex; nach D2 auch `/dossiers/vorsorge-neu/f1/`
- `/publikationen/standmitteilung-test/f2/` (muss offen bleiben), `/`, `/feed.xml`, `/suche/`, `/ueber/` (Positivkontrolle)
- Nebenformen wie oben unter C

Eine echte Testadresse wurde nicht angesprochen. Die Konfiguration nutzt `https://denkgut-test.invalid`.

## Beobachtete Sperrwirkung

In der Simulation wirkt die Sperre sofort mit der nächsten Anfrage. Sie greift vor Cache und Auslieferung und
unabhängig von der ausgelieferten Version: Gesperrte Adressen bekommen 403. Ein Login allein
zählt nicht als Sperre. Die Prüfung verlangt zuerst eine offene Kontrolladresse mit Status 200.
Wie schnell eine WAF-Regel bei Cloudflare greift, ist nicht gemessen (extern offen).

## Rollen

- **Betreiberin**: Sie baut, prüft, gibt frei und lädt hoch, und zwar nur vom Mac oder über die CI-Vorschau mit
  menschlicher Freigabe.
- **Vertretung**: Sie sperrt vom zweiten Gerät mit dem Notfallblatt (Dashboard oder `npm run sperren`).
  Ein Recht, das **nur** sperren erlaubt, ist bei Cloudflare nicht nachgewiesen. Die Rolle „Firewall“ und ein Token
  „Zone WAF: Edit“ erlauben auch das Ändern und Löschen von Regeln. Eine reine Sperrrolle wäre nur über
  einen eigenen kleinen Dienst mit festem Befehlsumfang möglich, das ist nicht Teil von A0.
- Zum Lesen des Sperrstands (Aufbau, CI) reicht ein eigenes Token „Zone WAF: Read“.

## Unabhängige Prüfung und behobene Befunde

Nach dem ersten Stand haben vier unabhängige Prüfagenten gezielt nach Fehlern gesucht:
Sperrlücken, Prüflücken, Betrieb und Sicherheit, Auftrag und Oberfläche. Jeder Befund wurde
gegengeprüft. Behoben und mit Tests abgesichert sind unter anderem:

- **CI baute mit leerem Sperrstand (fail open).** Jetzt hat die CI zwei Jobs. Der erste liest den echten
  Sperrstand mit einem Lesetoken, der zweite lädt nach menschlicher Freigabe genau das angezeigte Artefakt hoch.
  Beide laufen nur aus `main`, und `sim einrichten` verweigert in CI.
- **Alte Adressen nach Slug-Wechsel und Rückrollen blieben offen.** Neu ist ein Adressbuch aller je vergebenen Adressen;
  das Verzeichnis und das Notfallblatt sperren sie mit.
- **Die Simulation normalisierte stärker als der Cloudflare-Ausdruck.** Jetzt wertet sie dieselbe Semantik aus
  (Zonen-Normalisierung, dann `lower(url_decode(…))`), und kodierte Trennzeichen werden pauschal gesperrt. Ein Test liest den
  erzeugten Regeltext selbst aus und vergleicht ihn mit der Simulation.
- **Weitere Lücken im Ablauf**: Die Vorschau ohne lesbaren Sperrstand antwortet jetzt mit 503. Der Zustand eines offenen
  Versuchs wird gegen sein eigenes Ziel geklärt. Die Freigabe bindet den Host, und `sperren` bricht ab, wenn die Hosts nicht übereinstimmen.
  Vor jedem Cloudflare-Upload wird der Zielstand abgefragt, danach folgen Stichproben. Hochgeladen wird eine geprüfte Kopie.
  Unter Gesamtsperre bleibt die Standdatei lesbar, und ein fehlender Einstiegsregelsatz wird behandelt.
- **Ausgabeprüfung**: Die Sollwerte werden jetzt unabhängig von der Darstellungsschicht berechnet. Hinzugekommen sind:
  - Fußnoten im PDF je Nummer in fester Reihenfolge, mit Quellentitel;
  - Nachweis und Belege der Übernahme;
  - kanonische Adresse und Zitier-Adressen;
  - Alternativtext und Dateiname nicht freigegebener Elemente;
  - eine Druckvorlagenprüfung vor dem PDF;
  - Fremdtext im Dossier über alle Ausgaben;
  - Kennung, Adressbereich und Kurzfassung gesperrter Fassungen;
  - Sperrgründe, Pfade und Rechnername als verbotene Angaben.

  Dazu kommen acht neue Gegenbeweise (`tests/gegenbeweise.test.ts`), bei denen jeweils eine verfälschte Vorlage den Aufbau stoppt.
- **Paketprüfung**: Die Abschnittsangabe wird strukturiert geprüft, nicht mehr als Teilstring. Die Dossierbindung erfasst jetzt
  aufgelöste Fundstellen und Elementdateien. Geprüft werden außerdem echte Kalenderdaten, die Pflichtfelder von Sammlungen,
  der Änderungsbezug und doppelte Kennungen.
- **Oberfläche**:
  - Suchtreffer führten auf 404, das ist behoben, und der Test folgt jetzt dem Link;
  - der Kontrast im Dunkelmodus reicht jetzt, auch bei Tabelle, Knöpfen und Sprunglink (Test mit mindestens 4,5:1);
  - der Phrasenauszug ist wortgetreu;
  - die Zielgröße im Inhaltsverzeichnis stimmt;
  - Mehrfachverweise haben je einen Rücksprung;
  - das Kopieren wird für Screenreader angesagt;
  - das Testband liegt in einer Landmarke.

Bewusst nicht geändert: Die Änderungserklärung von f2 nennt den „Kontrollsatz Alpha“ nur als
Bezeichnung. Diese Erklärung ist redaktioneller Text der Folgefassung; der Befund wurde in der
Gegenprüfung widerlegt.

## Externe Prüfung von e06509d: sechs Befunde

Eine externe Prüfung (Codex, auf dem Mac der Betreiberin) fand sechs Fehler. Alle sechs habe ich
unabhängig nachgestellt, und alle sechs ließen sich bestätigen. Vier davon traten in einer Wegwerfkopie
tatsächlich auf. Zwei waren aus Code und Anleitung eindeutig belegt. Die Korrekturen sind mit Gegenproben in
`tests/korrekturen.test.ts` abgesichert; jede Gegenprobe stellt den gemeldeten Fehlerfall nach.
Die ausführliche Prüfdatei lag auf dem Mac und war in dieser Umgebung nicht lesbar. Grundlage waren
die sechs zusammengefassten Befunde.

| # | Befund | Bestätigt durch | Korrektur | Gegenprobe |
|---|---|---|---|---|
| 1 | 🔴 `DENKGUT_AUSGABE=.` löscht das ganze Projekt | Nachstellung: Kopie war danach leer | Aufbau löscht nur Ordner, die leer sind, die Marke `.denkgut-erzeugt` tragen oder nur bekannte Erzeugnisse enthalten. Nie gelöscht werden Wurzel, Benutzerordner, Projekt, Arbeitsverzeichnis, ein Vorfahr davon oder ein symbolischer Link. Die Prüfung läuft, bevor irgendetwas gelöscht wird. | Prüffunktion lehnt `/`, Benutzerordner, Projekt und Elternordner ab, ohne zu löschen. Der echte Aufbau mit `.` und `daten` endet mit Fehler, das Projekt bleibt unversehrt. Ordner außerhalb der Kopie bekommt der Test nie. |
| 2 | 🔴 Cloudflare-Upload fragt die lokale Simulation | Code und Anleitung: `DENKGUT_SPERRSTAND` war nicht gesetzt, Upload las `.sim` | Für das Ziel Cloudflare und für jede echte Adresse gilt nur noch der Sperrstand bei Cloudflare; jede andere Quelle wird abgelehnt. Fehlen Zone oder Lesetoken, wird nicht gebaut. Hochgeladen wird nur ein Stand, der mit dem Cloudflare-Sperrstand gebaut wurde. | Nachgebildete Cloudflare-API: Eine Gesamtsperre dort stoppt den Upload, obwohl die Simulation leer ist. Eine ausdrücklich gesetzte Simulationsquelle wird abgelehnt. Ein lokal gebauter Stand wird nicht hochgeladen. |
| 3 | 🟠 Manuelle Sperre wird beim nächsten Aufbau übersehen | Code: Regeln ohne Denkgut-Beschreibung wurden still übergangen; das Notfallblatt nannte die Beschreibung nur für die Gesamtsperre | Eine aktive Regel, die nicht eindeutig lesbar ist, stoppt den Aufbau. Das gilt für Regeln ohne Denkgut-Beschreibung, mit anderer Aktion als „block“ und für gezielte Regeln ohne Fassung. Bekannte fremde Regeln trägt man in `DENKGUT_FREMDE_REGELN` ein. Eine vertippte Fassung sperrt trotzdem, weil der Aufbau den Adressbereich aus dem Ausdruck liest. Das Notfallblatt nennt je Fassung die fertige Beschreibung. | Vier Arten unklarer Regeln stoppen. Eine vertippte Fassung sperrt Fassung 1 und das Dossier trotzdem. Die Beschreibung aus dem Notfallblatt wird vom Aufbau richtig gelesen. |
| 4 | 🔴 Nach dem Entsperren kommt alter Text aus dem Cache | Nachstellung: 200 aus dem Cache, alter Text | Simulation: Der Zwischenspeicher gilt je Bereitstellung. `entsperren` verweigert, solange die aktive Bereitstellung noch Dateien im gesperrten Bereich hat; `--wieder-veroeffentlichen` macht das zu einer bewussten Entscheidung. Danach ist der Cache-Purge eine Pflichtanweisung. Anleitung und Notfallblatt geben die Reihenfolge vor: bereinigt neu bauen, hochladen, prüfen, entsperren, Cache leeren, alte Adresse prüfen. | Sperren, Entsperren-Versuch wird verweigert, bereinigt hochladen, entsperren. Artikel, PDF und Dossier liefern danach 404 ohne alten Text. |
| 5 | 🔴 79 Serverfehler, trotzdem „bestanden“ | Nachstellung: 65 Adressen mit 500, offen = 0 | Bei erwarteter Sperre zählt nur eine 403 ohne Kontrolltext. 5xx, 404, Weiterleitungen und Anmeldung zählen als Fehlschlag. Ohne geprüfte Adressen gibt es keinen Nachweis. Ein unlesbares PDF bricht die Prüfung nicht mehr ab. | Nachgebildeter Rand mit 500, 503, 404, 302 und 200: alle als Fehlschlag gezählt; nur 403 besteht. Ohne Positivkontrolle gibt es keinen Nachweis. |
| 6 | 🟠 Veränderte Standdatei wird akzeptiert | Nachstellung: Upload „bestätigt“ | Die Standdatei muss vor dem Upload genau den freigegebenen Digest tragen, lokal und in der Cloudflare-Kopie. Beim Zustand zählt nicht mehr der Inhalt der Standdatei, sondern der Digest der tatsächlich ausgelieferten Dateien. | Eine manipulierte Standdatei stoppt den Upload, und nichts wird übertragen. Eine am Ziel veränderte Standdatei zeigt „abweichend“. |

Die Architektur bleibt unverändert.
Das Urteil bleibt ebenfalls: Die gezielte Sperre ist lokal nachgewiesen, die Wirkung beim Anbieter ist extern offen.
Der Cloudflare-Lesepfad (Befunde 2 und 3) ist jetzt gegen eine nachgebildete API getestet, aber nicht gegen
Cloudflare selbst.

## Restrisiken

1. **Der Anbieter ist nicht erprobt.** Offen sind:
   - ob WAF-Regeln vor dem Cache und vor Static Assets greifen;
   - wie die Zonen-Normalisierung im Detail arbeitet;
   - ob workers.dev, Versions- und Vorschauadressen wirklich geschlossen sind;
   - wie lange eine Regel braucht, bis sie wirkt;
   - wie sich die API bei einem fehlenden Einstiegsregelsatz verhält.

   Die Cloudflare-Pfade in `sperren` und `ziel` sind ungetestet. Das Lesen des Sperrstands und der Abbruch
   des Uploads sind gegen eine nachgebildete API getestet.
2. **Keine reine Sperrrolle**: Die Vertretung könnte auch Regeln löschen (siehe Rollen).
3. **wrangler** wird zur Laufzeit über `npx` geladen, also mit fester Version, aber außerhalb der Lockfile. Seine
   Abhängigkeiten laufen mit den Upload-Zugängen. Vor dem Echtbetrieb sollte es als fest gepinnte devDependency eingebunden werden.
4. **Geteilte Seiten**: Startseite und Listen zeigen bei „gezielt“ den Titel weiter, bis neu gebaut ist.
   Wer das nicht will, nutzt „streng“.
5. **Rückrollen beim Anbieter** liefert alte Bereitstellungen wieder aus. Die Sperre deckt das über das Adressbuch
   ab, aber nur, wenn es eingecheckt ist und das Notfallblatt aktuell gehalten wird.
6. **Das Protokoll ist lokal.** Bei Cloudflare ersetzt die Zustandsabfrage am Ziel das gemeinsame Protokoll. Einen
   gleichzeitigen Upload von Mac und CI verhindert nur die Concurrency-Gruppe der CI, nicht der Mac.
7. **Git-Verlauf**: Der erste Commit des Repositorys (vor A0) trug als Autor-E-Mail einen lokalen
   Rechnernamen. Er wurde mit der GitHub-noreply-Adresse neu geschrieben. GitHub kann den alten Commit
   über den geschlossenen Pull Request #1 noch eine Zeit lang zeigen. Ganz entfernen kann ihn nur der
   GitHub-Support.
   In A0-Code, Tests, erzeugten Dateien und PDF-Metadaten wurden keine vertraulichen Angaben gefunden.
   Die PDF-Metadaten enthalten nur Titel, „HeadlessChrome“ und „Skia“.
8. **Zwischenspeicher nach dem Entsperren**: Die Simulation hält den Cache je Bereitstellung getrennt. Ob Cloudflare
   das ebenso tut, ist nicht belegt. Deshalb ist „Purge Everything“ nach jedem Entsperren Pflicht, und
   `entsperren` sagt das ausdrücklich. Ein vergessener Purge könnte alten Text bis zum Ablauf der Cache-Zeit
   wieder ausliefern. Das gehört in den externen Versuch.
9. **Fremde Regeln in der Zone**: Jede aktive Regel ohne Denkgut-Beschreibung stoppt den Aufbau, bis sie in
   `DENKGUT_FREMDE_REGELN` eingetragen ist. Diese Liste ist bewusst eine Ausnahme und muss gepflegt werden.
10. Die **PDF-Lesezeichen** wiederholen teils die erste Überschrift einer Seite. Das ist ein kosmetischer Fehler und noch offen.

## Kosten

- **Lokal**: 0 Euro.
- **Cloudflare**: Nach der Dokumentation werden für den Test 0 Euro erwartet: statische Abrufe ohne Worker-Aufruf,
  Custom Rules und Access für wenige Nutzer im freien Tarif. Das ist beim Einrichten zu bestätigen. Es wurden keine
  Konten eröffnet und keine Kosten verursacht.

## Nachweise

- `npm test`: 58 Tests, 58 bestanden. Enthalten sind Paket, Adressen, Ausgabe mit Gegenbeweisen, Abnahme A–F mit D2,
  Oberfläche (Desktop und schmal, nur Tastatur, Kontrast) und die sieben Gegenproben zur externen Prüfung.
- `npm run typen` (`astro check`): 0 Fehler, 0 Warnungen, 0 Hinweise.
- Demo-Pfad und Bedienung: [`README.md`](../README.md). Entscheidungen: [`ENTSCHEIDUNGEN.md`](ENTSCHEIDUNGEN.md).
