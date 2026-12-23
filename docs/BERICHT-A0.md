# Bericht Denkgut A0

Stand: 18. Dezember 2026, nach der zweiten Korrekturrunde zur externen Prüfung · Branch `claude/a0-prototyp` · nur erfundene Daten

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
Der Plan dazu steht in [`cloudflare-versuch-plan.md`](cloudflare-versuch-plan.md). Der Abgleich mit der Cloudflare-Dokumentation
fand neun Stellen im Code, die vorher behoben werden müssen (V1–V9). Die wichtigste: Die Nachprüfung nach dem Upload
ruft `…/index.html` und `/_headers` ab. Cloudflare leitet die einen um und liefert die anderen nicht aus.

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
  Bereinigt wird als neue Fassung f3 unter eigener Adresse. Sie ist lesbar, der alte Kontrollsatz steht nirgends, und f1
  bleibt auch nach dem Rückrollen gesperrt. Ein geänderter Text unter einer vergebenen Adresse stoppt den Aufbau.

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

Die externe Prüfung (Codex) galt dem Stand e06509d. Er stammt aus dem Verlauf vor dem Neuschreiben der Autor-E-Mail
und ist inhaltlich gleich 8ae85e7. Sie fand sechs Fehler. Die erste Korrekturrunde (c95b8a4) beruhte nur auf der
Zusammenfassung. Die zweite Runde folgt dem ausführlichen Prüfbericht mit seinen genauen Forderungen.

Vorgehen in der zweiten Runde:

- Jede Forderung hat eine Gegenprobe in `tests/korrekturen.test.ts`, nur mit erfundenen Daten und in Wegwerfkopien.
- Dieselbe Testdatei lief gegen den alten Stand 8ae85e7. Dort schlagen alle 15 Tests fehl, und zwar jeweils an
  einer Zusicherung zum gemeldeten Fehler, nicht an fehlenden Funktionen beim Laden.
- Danach suchten sechs unabhängige Prüfer (einer je Befund) nach Lücken in den Korrekturen. Ein weiterer Prüfer
  hat ihre Funde gegengeprüft. Alle bestätigten Lücken sind behoben, siehe unten.

| # | Forderung aus dem Prüfbericht | Korrektur | Gegenprobe | Alter Stand |
|---|---|---|---|---|
| 1 | Leere, übergeordnete und fremde Ziele ablehnen. Nur selbst verwaltete Ausgaben ersetzen. Die neue Ausgabe vollständig auf dem Ziellaufwerk vorbereiten und bei Fehler die letzte geprüfte behalten. | `DENKGUT_AUSGABE=""` bricht ab. Wurzel, Benutzerordner, Projekt, Arbeitsverzeichnis, ihre Vorfahren, symbolische Links und Einhängepunkte werden abgelehnt. Ersetzt wird nur ein leerer Ordner, ein Ordner mit Marke `.denkgut-erzeugt` oder eine Ausgabe der Vorversion mit Denkgut-Dateiliste. Die neue Ausgabe entsteht in `.<name>.neu-<pid>` neben dem Ziel, wird dort geprüft und erst dann getauscht. Reste eines Abbruchs werden beim nächsten Lauf aufgeräumt. Fehlt das Ziel nach einem unterbrochenen Tausch, wird die letzte geprüfte Ausgabe wiederhergestellt. | `.`, `daten`, leere Variable, Testordner mit fremder Markierungsdatei, Ordner mit `site`/`kontrolle` ohne Dateiliste: alle Abbruch, nichts gelöscht. Fehler beim Schreiben: alte Ausgabe unverändert, keine Reste. Unterbrochener Tausch: wiederhergestellt. Anderes Laufwerk (`/dev/shm`): funktioniert. | Projekt gelöscht, Prüffunktion fehlt |
| 2 | Freigabe und Upload für Cloudflare nur mit einem Aufbau aus dem echten Sperrstand. Den externen Sperrstand verbindlich neu lesen. Bei unklarer Antwort abbrechen. Anleitung für Aufbau und Sperren angleichen. | `bestaetigen --ziel cloudflare` verlangt einen Aufbau aus dem Cloudflare-Sperrstand und denselben Testhost. `hochladen` liest den Sperrstand bei Cloudflare neu. Als „keine Sperren“ gilt nur eine eindeutige Antwort: 2xx, `success:true`, Regelsatz-ID und Regelliste, oder die bekannte 404 „could not find entrypoint ruleset“. Alles andere bricht ab. `sperren` und `entsperren` schreiben für echte Hosts nie still in die Simulation. | Nachgebildete API: Gesamtsperre stoppt den Upload, `wrangler` wird nicht aufgerufen. Sechs unklare Antworten (200 mit `success:false`, `{}`, kein JSON, Regeln keine Liste, 404 mit URL-Echo, 403) stoppen den Aufbau. Ein lokal gebauter Stand wird nicht freigegeben. `sperren --gesamt` für den echten Host geht an die API, die Simulation bleibt leer. | Upload las die Simulation |
| 3 | Notfallblatt mit Regelbeschreibung je Fassung. Den Weg Notfallblatt → Dashboard-Regel → nächster Aufbau prüfen; Artikel und gebundenes Dossier müssen fehlen. | Das Notfallblatt nennt je Fassung die fertige Beschreibung. Unklare Regeln stoppen den Aufbau. Neu: Jede gezielte Regel wird gegen das Verzeichnis geprüft. Sie muss eine bekannte Fassung nennen, den richtigen Host treffen und alle Sperrpfade der Fassung abdecken. Sonst stoppen Aufbau und Upload. | Regel aus dem Notfallblatt in der nachgebildeten API, dann Aufbau: f1 und Dossier fehlen, der Kontrollsatz steht nirgends. Eine Regel, die nach der Freigabe gesetzt wurde, stoppt den Upload. Vertippte Fassung, Host oder Pfad, ein Ausdruck von f2 und eine gezielte Beschreibung mit Gesamtausdruck: Aufbau stoppt. | Regel übersehen bzw. Aufbau aus Simulation |
| 4 | Die alte Fassung gesperrt lassen und die bereinigte unter eigener Adresse veröffentlichen. Nach der Freigabe nur den neuen Kontrolltext annehmen. Das Rückrollen prüfen. | Fassungen sind unveränderlich. Das Adressbuch speichert je Fassung einen Inhalts-Fingerabdruck und je Adresse den Eigentümer. Ein geänderter Text unter einer vergebenen Adresse stoppt den Aufbau. Bereinigt wird als neue Fassung mit neuer Nummer und Adresse. `entsperren` verweigert, solange aktive oder ältere Bereitstellungen Dateien im gesperrten Bereich enthalten, und empfiehlt die neue Fassung. Der Cache der Simulation gilt je Bereitstellung. | Abnahme F: geänderter Text von f2 und neue Kennung unter derselben Adresse stoppen. Fassung f3 mit Kontrollsatz Gamma ist lesbar, Alpha steht nirgends, f1 und Dossier bleiben 403, auch nach dem Rückrollen auf den Stand vor der Bereinigung. Entsperren ohne Schalter wird verweigert. Die Folge aus dem Prüfbericht im Simulator liefert nie den alten Text. | alter Text aus dem Cache |
| 5 | Lesbarkeit und Kontrolltext vorher belegen. Nachher eindeutige Sperre, kein alter Text, f2 lesbar. Fehler, Weiterleitungen und bloße Anmeldung sind kein Erfolg. Varianten getrennt von vorher lesbaren Dateien bewerten. | `pruefen:extern` hat zwei Schritte. `--offen` schreibt einen Vorher-Nachweis nur, wenn alle Dateien 200 liefern und der Kontrolltext in einer Datei belegt ist. Der zweite Schritt verlangt den Nachweis, eine 403 ohne Kontrolltext für jede Datei und Variante und eine lesbare Vergleichsfassung mit ihrem Text. Geteilte Seiten dürfen lesbar sein, aber nie den alten Text zeigen. `--ohne-vorher` geht nur mit Kontrolltext. | Befehlszeile gegen einen nachgebildeten Rand: 403 überall vorher → Exit 1, kein Nachweis. Kontrolltext nur in einer Variante → Exit 1. 503 nachher → Exit 1. Alles 403 einschließlich f2 → Exit 1. Anmeldeweiterleitung → Exit 1. 403 mit altem Text → Exit 1. Startseite mit altem Text → Exit 1. Vergleich ohne Text → Exit 1. Nur der eindeutige Fall → Exit 0. | 79 × 503 und 79 × 403 → Exit 0 |
| 6 | Standdatei exakt mit festem Zeilenende prüfen. Keine Bestätigung für ein abweichendes Ziel. Gegenproben für fehlende und veränderte Standdatei. | Vor dem Upload muss die Standdatei genau `<Digest>\n` sein. Am Ziel wird genauso exakt verglichen. Bei Cloudflare ruft die Nachprüfung jede Datei außerhalb aktiver Sperren ab und vergleicht ihre Prüfsumme. `zustand` meldet jede Abweichung mit Exit 2. Der nächste Upload stoppt, bis sie mit `--abweichung-geklaert` bewusst übergangen wird. Unter Gesamtsperre liefert die Simulation nur eine gültige Standdatei aus. | Veränderte oder fehlende Standdatei vor dem Upload: Stopp, nichts übertragen. Am Ziel angehängtes Zeichen, fehlende Datei und vier Leerraumvarianten: Exit 2. Upload danach stoppt. Cloudflare-Zustand gegen einen lokalen Server: Leerraumvarianten und eine abweichende Datei gelten als abweichend. | Upload „bestätigt“ |

### Lücken aus der unabhängigen Gegenprüfung (behoben)

- **1**: Nach einem Abbruch durch ein Signal blieben Vorbereitungsordner liegen, und sie fehlten in `.gitignore`. Wurde der Prozess zwischen den beiden Umbenennungen beendet, fehlte die Ausgabe, und nichts stellte sie wieder her. Ein Einhängepunkt als Ziel hätte die Vorbereitung auf ein anderes Laufwerk gelegt.
- **2**: Unklare API-Antworten wurden zu „keine Sperren“. `sperren` schrieb mit der dokumentierten Umgebung still in die Simulation. Die Freigabe verlangte keinen Aufbau aus dem Cloudflare-Sperrstand.
- **3**: Tippfehler in Ausdrücken, unbekannte Fassungen und eine gezielte Beschreibung mit Gesamtausdruck blieben unentdeckt.
- **4**: Eine neue Kennung mit derselben Adresse wurde nicht erkannt; der Eigentümer je Adresse fehlte. Der Fingerabdruck deckte die Werkfelder nicht ab.
- **5**: Geteilte Seiten wurden nicht auf alten Text geprüft. `--vergleich` nahm jede 200 an. Ein Kontrolltext in einer Variante galt als belegt. `--ohne-vorher` ohne Kontrolltext ließ eine 403 mit altem Text bestehen.
- **6**: Der Vergleich am Ziel schnitt Leerraum ab. Der Cloudflare-Zustand verließ sich auf die Standdatei und sechs Stichproben. Eine erkannte Abweichung hielt den nächsten Upload nicht auf.

Die Architektur bleibt unverändert. Das Urteil bleibt ebenfalls: Die gezielte Sperre ist lokal nachgewiesen, die
Wirkung beim Anbieter ist extern offen. Der Cloudflare-Lesepfad ist gegen eine nachgebildete API getestet,
nicht gegen Cloudflare selbst.

## Vorarbeiten V1–V9 für den Cloudflare-Versuch

Der Plan [`cloudflare-versuch-plan.md`](cloudflare-versuch-plan.md) nennt in Abschnitt 3 neun Voraussetzungen im Code.
Alle neun sind umgesetzt, und jede hat einen Test in `tests/vorarbeiten.test.ts`. Die Tests laufen gegen einen
nachgebildeten Rand: Access vorn, dann die Sperrregeln, dann Workers Static Assets. Dazu kommen eine nachgebildete
Regel-API und ein wrangler-Ersatz, der wirklich in die Simulation „bereitstellt“.

| Nr. | Umsetzung | Alter Stand d258531 |
|---|---|---|
| V1 | Nachprüfung unter Randadressen (`…/` statt `…/index.html`, `x` statt `x.html`, 404-Probe, ohne `_headers`/`_redirects`) | Jeder Upload endet „unklar“ (`/404.html` 307) |
| V2 | `pruefen:extern` nutzt dieselben Adressen, auch für die Vergleichsfassung | Fassung „FEHLT“ (307) |
| V3 | `hochladen --leertest` und Gastprüfung vor jedem Inhalt | Inhalt ohne Access hochgeladen |
| V4 | `pruefen:extern --gesamt` mit Standdatei als Positivkontrolle | Abbruch „--fassung fehlt“ |
| V5 | `zustand --nicht-bereitgestellt "<Begründung>"` | kein Ausweg |
| V6 | `zustand` prüft jede Datei, sonst „ungeprüft“ | bestätigt verworfenen Stand |
| V7 | Rohabruf ohne Umschreiben, `%252F`, großgeschriebener Host | `fetch` normalisiert |
| V8 | 403 außerhalb einer Sperre und 403 mit `cf-mitigated` zählen nie als Sperre | 64 Challenge-403 als „gesperrt“ |
| V9 | `sperren` lehnt einen Simulationshost für Cloudflare ab | Regel ginge an die API |

Gegen den alten Stand schlagen alle acht Tests fehl, und zwar am gemeldeten Fehler. Beim Umsetzen fielen drei weitere
Lücken auf, die jetzt behoben sind:
- `%252F` ergab 404 statt 403.
- Unter Gesamtsperre lieferte `/DENKGUT-STAND.TXT` die 404-Seite, weil die Ausnahme den Pfad mit `lower(url_decode(…))` verglich.
- Der Leertest legte `.denkgut` ohne Marke an.

Eine unabhängige Gegenprüfung (drei Prüfbereiche, adversarial verifiziert) fand weitere Lücken. Alle bestätigten sind behoben:

- **hoch**: Der Gastabruf wertete jede 403 als Zugangsschutz, auch eine vom Bot-Schutz (`cf-mitigated`) oder von der Gesamtsperre. Weil die WAF vor Access läuft, konnte Inhalt ohne Access hochgeladen werden. Jetzt fragt der Gastabruf `/denkgut-stand.txt` ab und zählt nur die Access-Weiterleitung oder 401.
- **mittel**: Ein offener Versuch blieb nach jedem Neuaufbau ungeklärt, weil `zustand` eine lokale Ausgabe mit genau diesem Digest verlangte. Jetzt wird die Dateiliste je Versuch gesichert.
- **mittel**: `zustand` ohne offenen Versuch meldete Exit 0, obwohl keine Datei geprüft war. Jetzt meldet es „ungeprüft“ mit Exit 3.
- **mittel**: `--nicht-bereitgestellt` entschied nach einem einzigen Abruf. Jetzt sind es drei Prüfungen, als Gast und mit Service-Token.
- **mittel**: `sperren --gesamt` verglich den Host nicht mit dem Verzeichnis und nahm einen Host mit Großbuchstaben, Port oder Punkt am Ende an.
- **mittel**: `--gesamt` prüfte keinen großgeschriebenen Host.
- **gering**: `DENKGUT_TEST_RAND` wirkte ohne Testlauf.
- **gering**: Der Leertest prüfte das Ziel nicht selbst.
- **gering**: Die Simulation wich in vier Zeilen von der Tabelle `auto-trailing-slash` ab, und die Schreibweise hing vom Dateisystem ab.
- **gering**: Der Plan nannte noch den alten Ausdruck.

Jede dieser Korrekturen hat eine Gegenprobe. Macht man sie einzeln rückgängig, schlägt genau der zugehörige Test fehl.

### Fehlalarm im echten Versuch: Domain mit „.denkgut“

Beim ersten `bauen` für die echte Testadresse meldete die Ausgabeprüfung „Interne Angabe“ in sieben Dateien. Ursache war
der Ausdruck `\.denkgut`. Er traf auch den Domainbestandteil der öffentlichen Adresse. Jetzt zählen die Arbeitsordner
`.denkgut`, `.protokoll` und `.sim` nur als eigener Pfadbestandteil, ohne ein Zeichen eines Hostnamens unmittelbar davor
(`interneAngabe` in `scripts/lib/ausgabepruefung.ts`). Kodierte Trenner (`%2F`, `%5C`, `\u002F`, `&#x2F;`, auch doppelt
kodiert) werden vor der Prüfung zurückgeführt. Es gibt keine Ausnahme für eine bestimmte Domain. Abgesichert durch drei Tests:

- einen Aufbau für `https://a0-test.denkgut.example`, der mit dem alten Ausdruck an denselben Dateien scheitert;
- eine Liste zulässiger und verbotener Texte;
- einen Gegenbeweis, in dem `.denkgut/…` in die Seite gelangt.

## Restrisiken

1. **Der Anbieter ist nicht erprobt.** Offen sind:
   - ob WAF-Regeln vor dem Cache und vor Static Assets greifen;
   - wie die Zonen-Normalisierung im Detail arbeitet;
   - ob workers.dev, Versions- und Vorschauadressen wirklich geschlossen sind;
   - wie lange eine Regel braucht, bis sie wirkt;
   - wie sich die API bei einem fehlenden Einstiegsregelsatz verhält.

   Gegen eine nachgebildete API getestet sind: Lesen des Sperrstands, Abbruch bei unklaren Antworten, `sperren --gesamt`,
   Regelprüfung und der Cloudflare-Zustand. Ungetestet sind der echte Upload mit `wrangler` und Cloudflare selbst.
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
11. **Feed nach der Bereinigung**: Der Feed bleibt gesperrt, solange die gezielte Sperre der alten Fassung besteht,
    weil er Textauszüge aller Fassungen enthält. Ein eigener Feed je Fassung ist in A0 offen.
12. **Standdatei bei Cloudflare**: Unter der Gesamtsperre nimmt die Regel die Standdatei nur nach dem Pfad aus. Ob sie
    nur einen Digest enthält, prüft allein die Simulation; echt sichern das `bauen` und `hochladen`.
    `zustand --ziel cloudflare` prüft die Dateien mit der beim Upload gesicherten Dateiliste (`.protokoll/dateilisten/`).
    Fehlt sie, meldet es „ungeprüft“ und bestätigt nichts.
15. **Gastabruf und Access im strikten Modus**: Als Anmeldung gelten nur die Weiterleitung zu Access und 401. Liefert Access
    im Versuch eine 403, besteht der Leertest nicht. Das ist gewollt, denn eine 403 kann auch von der WAF stammen. Es muss
    dann im Versuch geklärt werden.
13. **Regeln nach einer Adressänderung**: Weil jede gezielte Regel alle Sperrpfade ihrer Fassung abdecken muss,
    stoppt der Aufbau nach einem Slug-Wechsel, bis die Regel mit dem Ausdruck aus dem neuen Notfallblatt ersetzt ist.
14. **Adressbuch fehlt**: Ohne eingechecktes Adressbuch baut `bauen` nach einem früheren Aufbau nur mit
    `DENKGUT_ADRESSBUCH_NEU=1`. Damit gehen Fingerabdrücke und frühere Adressen verloren; der Schalter ist nur für einen echten Neubeginn gedacht.

## Kosten

- **Lokal**: 0 Euro.
- **Cloudflare**: Nach der Dokumentation werden für den Test 0 Euro erwartet: statische Abrufe ohne Worker-Aufruf,
  Custom Rules und Access für wenige Nutzer im freien Tarif. Das ist beim Einrichten zu bestätigen. Es wurden keine
  Konten eröffnet und keine Kosten verursacht.

## Nachweise

- `npm test`: 83 Tests, 83 bestanden. Enthalten sind:
  - Paket, Adressen und Ausgabe mit Gegenbeweisen;
  - Abnahme A–F mit D2 und der Bereinigung als Fassung f3;
  - Oberfläche (Desktop und schmal, nur Tastatur, Kontrast);
  - die 15 Gegenproben zur externen Prüfung (`tests/korrekturen.test.ts`);
  - 14 Tests zu den Vorarbeiten V1–V9 und zur Gegenprüfung (`tests/vorarbeiten.test.ts`).
- Die acht V-Tests gegen den alten Stand d258531: alle fehlgeschlagen. Die sechs Gegenproben der Gegenprüfung: Jede
  Korrektur, einzeln rückgängig gemacht, lässt genau ihren Test fehlschlagen.
- Dieselben 15 Gegenproben gegen den alten Stand 8ae85e7 (inhaltsgleich mit e06509d): 15 fehlgeschlagen, jeweils an der
  Zusicherung zum gemeldeten Fehler. Beispiele: Befund 1 „Nichts gelöscht“ fehlt, Befund 4 liefert „ALTER TEXT“ statt des
  bereinigten, Befund 5 zählt 500er nicht als Fehlschlag, Befund 6 lädt mit manipulierter Standdatei hoch.
- `tsc --noEmit` ohne Fehler; `npm run typen` (`astro check`): 0 Fehler, 0 Warnungen, 0 Hinweise.
- Demo-Pfad und Bedienung: [`README.md`](../README.md). Entscheidungen: [`ENTSCHEIDUNGEN.md`](ENTSCHEIDUNGEN.md).
