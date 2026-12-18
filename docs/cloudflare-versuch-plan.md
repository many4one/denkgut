# Plan: isolierter Cloudflare-Versuch (Denkgut A0)

Stand: 18.12.2026 · Repository `denkgut`, Branch `claude/a0-prototyp`, Stand `d258531`
Für die Betreiberin. Sie richtet den Versuch ein und führt jeden Schritt bei Cloudflare selbst aus. Claude führt bei Cloudflare nichts aus.

**So sind Belege angegeben:** Jede Aussage über Cloudflare nennt eine Datei aus der öffentlichen Doku (Repository `cloudflare/cloudflare-docs`, Branch `production`) und ein kurzes Zitat. Die Pfade beginnen mit `src/content/docs/`. Ausnahmen beginnen mit `partials/…` oder `fields/…` und liegen in `src/content/`. Was die Doku nicht belegt, ist als **„unbelegt – im Versuch messen“** markiert. Eine **„Festlegung“** ist eine Regel für diesen Versuch und keine Aussage über Cloudflare.

**Nummerierung:** Vorarbeiten heißen V1–V9 (Abschnitt 3), Entscheidungen E1–E4 (Abschnitt 4.1), Schritte beim Anbieter S1.1 bis S4 (Abschnitt 5).

---

## 1. Ziel und Entscheidungsregel

**Kernfrage:** Kann ich eine bestimmte Fassung und alle betroffenen Ausgaben sperren, während mein Mac aus ist? Und bleibt diese Sperre auch nach einem fehlerhaften oder alten Neuaufbau wirksam?

In der lokalen Simulation ist das nachgewiesen (`scripts/lib/rand.ts`, `tests/abnahme.test.ts`). Beim Anbieter Cloudflare ist es offen. Dieser Versuch soll die Frage dort beantworten.

### 1.1 Begriffe

- **Zone:** eine Domain in Cloudflare mit ihren Einstellungen.
- **Testsubdomain / Custom Domain:** die Testadresse, z. B. `a0-test.<testzone>`. Der Testauftritt antwortet direkt unter diesem Namen. DNS-Eintrag und Zertifikat legt Cloudflare selbst an.
- **Workers Static Assets:** Cloudflare liefert die fertig gebauten Dateien aus. Eigener Programmcode läuft dabei nicht.
- **WAF Custom Rule:** eine eigene Regel in der Web-Firewall von Cloudflare. Mit der Aktion „Block“ lehnt sie passende Anfragen ab (Status 403). Diese Regel ist hier **die Sperre**.
- **Access:** eine Anmeldeschranke vor der Testadresse. Access hält Fremde fern, ist aber **keine Sperre**.
- **Service-Token:** ein Zugang für Skripte, damit sie hinter Access prüfen können.
- **Cache:** der Zwischenspeicher bei Cloudflare. **Purge** heißt, ihn zu leeren.
- **Rückrollen:** eine ältere Version des Auftritts wieder ausliefern.
- **Nebenadresse:** jede andere Adresse, unter der derselbe Inhalt erreichbar sein könnte, z. B. `…workers.dev` oder eine Versionsadresse.
- **Variante:** dieselbe Adresse in anderer Schreibweise, z. B. großgeschrieben, mit `//` oder mit `%2F`.
- **Wirkfrist:** die Zeit nach dem Speichern einer Regel, nach der die Sperre spätestens wirken muss (Festlegung E3).

### 1.2 Was als Sperre zählt

Jeder Fall endet mit genau einem von drei Ergebnissen:

- **bestanden:** Alle Bedingungen sind erfüllt, und jede ist mit einer Protokollzeile belegt (Uhrzeit, Beleg).
- **nicht bestanden:** Mindestens ein Ausschlussgrund wurde beobachtet. Ein einziger Abruf, der gesperrten Inhalt zeigt, genügt.
- **unklar:** Die Messung ist nicht eindeutig. Beispiele: Die 403 lässt sich nicht der Regel zuordnen. Der Mac war nicht nachweislich aus. Eine Variante wurde nicht unverändert gesendet. Ein unklarer Fall wird höchstens einmal wiederholt, nachdem die Ursache behoben ist.

Für alle Fälle gilt:

1. **Anmeldung ist keine Sperre.** Eine Anmeldeseite, eine 302 zur Anmeldung oder eine 401/403 von Access zählt nie als Sperre.
2. **Volle Sperrprüfung.** Eine Sperre ist voll belegt, wenn alle vier Punkte zutreffen:
   - Status 403,
   - der Kontrolltext steht nicht im Antworttext (bei PDF und `_pagefind/*.pf_*` erst nach Entpacken bzw. Textauszug, siehe S-Hinweis in Abschnitt 5),
   - der Header `cf-mitigated` fehlt (Beleg: `cloudflare-challenges/challenge-types/challenge-pages/detect-response.mdx`, „`challenge` is the only valid value“; der Header zeigt also eine Challenge an, keine Sperre),
   - im selben Lauf liefert eine offene Kontrolladresse 200 mit Inhalt.
3. **Schnellprüfung in der Wirkfrist (nur Fall B und F, zweites Gerät, Browser).** Im Browser sind keine Header sichtbar. Deshalb gilt dort ein ausdrücklich schwächeres Kriterium: Im selben Messzug zeigt der gesperrte Pfad die Cloudflare-Blockseite (nicht die Anmeldeseite), und der offene Pfad `/ueber/` leitet zur Access-Anmeldung weiter. Die Ray-ID der Blockseite wird notiert. Die Schnellprüfung ersetzt die volle Sperrprüfung nicht. Sie misst nur die Zeit bis zur Wirkung.
4. **Eine 403 allein beweist im Free-Tarif nichts.**
   - Access liefert bei strikter Service-Token-Prüfung ebenfalls 401 oder 403 (Beleg: `cloudflare-one/access-controls/service-credentials/service-tokens.mdx`, „Access always returns `401` or `403` instead of redirecting“). Für Organisationen ab dem 05.10.2026 ist diese Prüfung fest eingeschaltet („cannot turn it off“, ebd.).
   - Eine eigene Antwort je Block-Regel gibt es erst ab dem Pro-Tarif (Beleg: `waf/custom-rules/create-dashboard.mdx`, „This feature is only available on Pro plans and above.“).
   - Auf workers.dev-Adressen prüft Cloudflare zusätzlich die Browser-Integrität: „All requests to a `workers.dev` hostname are evaluated by Browser Integrity Check (BIC) on the Cloudflare-managed `workers.dev` zone“ (`workers/configuration/routing/workers-dev.mdx`). Auch das kann eine 403 erzeugen.

### 1.3 Entscheidungsregel je Fall

| Fall | bestanden, wenn … | nicht bestanden, wenn … | unklar, wenn … |
|---|---|---|---|
| **A · Normalbetrieb** | Ein Gast ohne Zugang sieht auf der Testadresse nur die Access-Anmeldung (302, `Location` enthält `cloudflareaccess.com`) oder 401/403. Mit Service-Token liefert die Testadresse 200 (auch nach dem Einschalten von Access auf Worker-Ebene). `hochladen` meldet einen bestätigten Stand. `pruefen:extern --offen` besteht und schreibt einen Vorher-Nachweis. `denkgut-stand.txt` enthält genau den freigegebenen Digest. Die Kosten bleiben bei 0. | Ein Gast ohne Zugang sieht Inhalt. Die Nachprüfung findet einen falschen Hash. Oder Cloudflare verlangt einen kostenpflichtigen Tarif. | Access ist falsch eingerichtet (z. B. Token kommt nicht durch), es kommen 5xx-Fehler, oder die Nachprüfung scheitert an Pfaden, die nicht zur Sperre gehören (siehe V1). |
| **B · Sofortsperre ohne Mac** (entscheidend) | Beide Teile sind erfüllt. **Teil 1 (Wirkfrist):** Der Mac ist nachweislich aus (Uhrzeit, Foto). Die Regel wird nur vom zweiten Gerät aus dem Notfallblatt angelegt. Innerhalb der Wirkfrist (E3, Vorschlag 15 Minuten nach dem Speichern) erfüllen f1-Artikel und f1-PDF die Schnellprüfung (1.2 Punkt 3), in zwei Netzen. **Teil 2 (volle Prüfung nach dem Einschalten):** `pruefen:extern` (Schritt 2) endet mit Exit 0 und erfüllt die volle Sperrprüfung (1.2 Punkt 2) für alle f1-Dateien: Artikel, PDF, Dossier, Übernahme, `_pagefind` und Feed. f2 bleibt lesbar mit Text. Der nächste `bauen` erkennt die Regel. | Nach Ablauf der Wirkfrist ist irgendwo noch der f1-Kontrolltext lesbar. Oder die Regel lässt sich ohne Mac nicht anlegen. | Der Mac war online. Die 403 ist nicht zuzuordnen. Varianten wurden nicht unverändert gesendet. Teil 1 bestanden, Teil 2 nicht eindeutig. Oder `bauen` erkennt die Dashboard-Regel nicht (ob „Rule name“ gleich `description` ist, ist unbelegt). |
| **C · Nebenwege** | Während die Sperre aktiv ist, liefert keine Nebenadresse Inhalt, geprüft mit **GET und Antworttext**, als Gast und mit gültigem Service-Token. Nebenadressen sind workers.dev und die Versionsadressen der Versionen mit f1 (S1.8, S3.2) und f3 (S3.6). Mit Token zählt nur eine Antwort, die nicht von Access stammt (z. B. 404 oder Fehlerseite der abgeschalteten Adresse). Das gilt vor und nach Fall D. Alle unverändert gesendeten Varianten ergeben eine Sperr-403 oder 404, nie den Kontrolltext. Geprüft werden: Großschreibung, ohne Schlussstrich, `index.html`, `//`, `/./`, `/x/../`, `%2e%2e`, `\`, `%2F`, `%5C`, `%65`, `%252F`, `?v=1` und ein Host-Header in Großbuchstaben. | Eine Nebenadresse liefert eine 2xx-Antwort, egal mit welchem Text. Oder eine Variante liefert f1-Inhalt, auch hinter Anmeldung. | Eine Variante konnte nicht unverändert gesendet werden. Eine Nebenadresse (z. B. der Versionspräfix) war nicht ermittelbar. Oder mit Token kam nur eine Access-Ablehnung. |
| **D · Alter Stand und Neuaufbau** | Ein alter Dateisatz wird vor dem Upload abgewiesen, und zwar mit der Meldung „Ausgabe enthält inzwischen gesperrte Fassungen (werk-standmitteilung-f1). Neu bauen.“ (`scripts/hochladen.ts`). Ein Neuaufbau bei aktiver Regel lässt f1 weg. Nach dem Rückrollen auf die Version **vor** der Sperre liefert f1 weiter eine Sperr-403, f2 bleibt lesbar, und die Nebenadressen bleiben zu. `zustand` meldet „Rückrollen“. | Nach Rückrollen oder Upload ist f1-Text lesbar. | Die Version vor der Sperre ist nicht mehr vorhanden, oder die Version lässt sich nicht sicher zuordnen. Oder `hochladen` bricht aus einem anderen Grund ab (offener Versuch, Freigabe, Digest, Standdatei, Regelabdeckung). |
| **E · Fehler und Abbruch** | Ein fehlgeschlagener und ein abgebrochener Upload gelten nie als Erfolg. Ein blindes Wiederholen wird verweigert. `zustand` ordnet den Versuch passend zum gemessenen Dateistand ein. Die Sperre wirkt in jedem Zwischenstand. | Ein fehlgeschlagener Upload gilt als „wirksam“, ein Mischstand gilt als bestätigt, oder f1 wird lesbar. | Der Abbruch hat den Upload nicht erreicht (zu früh oder zu spät). `zustand` meldet „abweichend-gesperrt“ (Exit 2). Oder der Versuch lässt sich nicht klären. |
| **F · Gesamtsperre** | Die Gesamtsperre wird einmal per API vom Mac und einmal per Dashboard vom zweiten Gerät gesetzt. In beiden Fällen liefern alle Dateien der Dateiliste und `/ueber/` eine Sperr-403. `/denkgut-stand.txt` liefert 200 mit genau einem Digest. `hochladen` verweigert ohne `--trotz-gesamtsperre`. Nach dem Deaktivieren bleibt f1 gezielt gesperrt, und der Rest ist wieder lesbar. | Unter Gesamtsperre ist irgendeine Datei mit Inhalt lesbar, oder die Standdatei liefert keine 200. | API oder Editor lehnen den Ausdruck ab (Vorrang von `not`, unbelegt, siehe V-Empfehlung 3.3). |
| **Wiederherstellung** (zu B, D, F) | Die bereinigte Fassung f3 ist lesbar mit „elf grüne Laternen“. „siebzehn blaue Ordner“ steht in keiner Adresse der f3-Prüfung (`--verboten`) **und** in keiner Datei der Dateiliste (Schleife in S3.6). Nach dem Rückrollen auf den Stand vor f3 bleibt f1 gesperrt. | Der alte Text taucht irgendwo auf. | Eine Datei der Dateiliste ließ sich nicht prüfen (z. B. PDF ohne Textauszug). |

### 1.4 Antwort auf die Kernfrage beim Anbieter

- **„Ja“** nur, wenn **alle Fälle A–F und die Wiederherstellung bestanden** sind. A und E sind Vorbedingungen.
- **„Nein“**, sobald B, C, D oder F **nicht bestanden** ist. Der Bericht hält dann fest, welcher Rückfall (Abschnitt 8) getragen hat.
- **„Offen“**, wenn ein Fall auch nach einer Wiederholung unklar bleibt. Die offenen Punkte kommen in den Bericht.

---

## 2. Grenzen (gelten in jedem Schritt)

1. **Nur erfundene Daten.** Hochgeladen wird nur, was aus `daten/beispiel/paket.json` gebaut wird, und das daraus abgeleitete f3-Testpaket (Abschnitt 3.4).
2. **Nie die Live-Domain.** Kein Schritt richtet sich an einen Live-Hostnamen. Zu Einstellungen, die für die ganze Zone gelten, siehe Entscheidung E1.
3. **Nichts Fremdes ändern.** Keine fremden WAF-Regeln, DNS-Einträge, Worker, Access-Apps oder Projekte ändern. Beim Rückbau werden nur Regeln gelöscht, deren Beschreibung mit `denkgut-sperre|` beginnt, und nur Objekte, die in diesem Versuch angelegt und protokolliert wurden.
4. **Keine Kosten.** Sofort abbrechen, sobald ein Zahlungsmittel oder ein kostenpflichtiger Tarif verlangt wird. Einzige Ausnahme ist eine ausdrückliche Entscheidung E2. Kein Upgrade, kein Domainkauf, keine Add-ons. Nichts setzen, was Workers kostenpflichtig macht: kein `main`, kein `run_worker_first`, kein `cache.enabled` (Beleg: `workers/cache/index.mdx`, „every request to your Worker is charged … including requests that are normally free: static asset requests“).
5. **Schlüssel nie im Chat und nie im Repository.** Sie stehen nur im Passwortmanager und in der laufenden Shell, nie in Protokollen, Dateien oder auf Bildschirmfotos. Alle Ausgabedateien liegen außerhalb des Repositorys unter `~/denkgut-cf-versuch/`.
6. **Claude führt bei Cloudflare nichts aus.** Die Betreiberin klickt und tippt. Claude setzt nur die Code-Vorarbeiten um (wenn beauftragt) und wertet Protokolle ohne Schlüssel aus.
7. **Den Mac trennt nur die Betreiberin vom Netz**, und nur im vereinbarten Termin (S2.3, S3.8) und bei der Generalprobe am Vortag (S2.1).
8. **Eine bloße Anmeldung (Access) zählt nie als Sperre** (siehe 1.2).
9. **CI bleibt aus.** Die GitHub-Variable `DENKGUT_TEST_HOST` bleibt während des Versuchs ungesetzt. Dann startet `.github/workflows/vorschau.yml` nicht und lädt nichts hoch.
10. **Festlegung:** kein `wrangler login`, kein `wrangler preview`, kein `wrangler versions upload --preview-alias`, keine stufenweisen Bereitstellungen (gradual deployments).
11. **Festlegung:** `CF_WORKER_NAME` bleibt ungesetzt. Dann heißt der Worker `denkgut-a0-test` (`scripts/lib/ziel.ts`). Vor jedem Deploy wird geprüft, dass die wrangler-Ausgabe genau diesen Namen nennt.

**Sofortiger Abbruch des ganzen Versuchs, ohne Rückfrage, wenn einer dieser Fälle eintritt:**

- Cloudflare verlangt Zahlungsdaten oder einen Tarifwechsel (außer bei Entscheidung E2 = a).
- Der DNS-Vergleich zeigt eine Änderung außer dem Eintrag für die Testsubdomain.
- Ein Gast ohne Zugang sieht Inhalt der Testseite.
- Ein Schlüssel taucht in einer Ausgabe, Datei oder auf einem Foto auf. Dann den Schlüssel sofort widerrufen.
- Die wrangler-Ausgabe nennt einen anderen Worker als `denkgut-a0-test`, eine andere Route oder eine andere Zone.
- wrangler verlangt ein Recht, das nicht auf der Positivliste in 4.4 steht.
- Eine neue Regel würde die Grenze von 5 Custom Rules überschreiten.

---

## 3. Vorarbeiten im Code (vor dem Versuch, ohne Cloudflare)

Diese Arbeiten finden im Repository statt, auf einem eigenen Branch und mit Tests gegen die lokale Simulation. Sie berühren Cloudflare nicht.

**Stand: V1–V9 und die Punkte aus 3.3 sind umgesetzt** (Branch `claude/a0-prototyp`). Tests: `tests/vorarbeiten.test.ts`.
Dazu kommen Korrekturen, die beim Umsetzen und in einer unabhängigen Gegenprüfung aufgefallen sind:

- `%25` gilt als kodiertes Trennzeichen, `%252F` liefert sonst 404 statt 403.
- Die Ausnahme der Gesamtsperre vergleicht den Pfad exakt (siehe 3.3).
- Der Arbeitsordner `.denkgut` des Leertests trägt die Denkgut-Marke, sonst verweigert der nächste `bauen`.
- Der Gastabruf prüft `/denkgut-stand.txt` und wertet nur die Access-Weiterleitung oder 401 als Anmeldung, nie eine 403.
- Die Dateiliste jedes Versuchs wird gesichert, damit `zustand` nach einem Neuaufbau prüfen kann. Ohne geprüfte Dateien gibt es kein Exit 0.
- `--nicht-bereitgestellt` prüft mehrfach, als Gast und mit Service-Token.
- `DENKGUT_TEST_RAND` gilt nur mit `DENKGUT_TESTLAUF=1`. Der Leertest prüft mit dem Service-Token, ob am Ziel schon ein Stand liegt.
- `sperren` prüft den Host streng, auch bei `--gesamt` gegen das Verzeichnis.
- `pruefen:extern --gesamt` sendet auch Abrufe mit großgeschriebenem Host.
- Die Randsimulation folgt der Tabelle `auto-trailing-slash` vollständig und vergleicht die Schreibweise unabhängig vom Dateisystem.

Tor 0 ist damit erfüllt, soweit es den Code betrifft. Offen bleiben die Entscheidungen E1–E4.

**Tor 0 (Freigabe für Sitzung 1):**

- Alle Punkte V1–V9 sind umgesetzt.
- `npm test` ist grün, und es gibt neue Tests für V1–V9.
- Die Rand-Simulation `scripts/lib/rand.ts` bildet das dokumentierte Verhalten von Workers Static Assets nach:
  - `auto-trailing-slash` mit 307,
  - `_headers` und `_redirects` werden nicht ausgeliefert,
  - Pfade werden mit Unterscheidung von Groß- und Kleinschreibung verglichen (Beleg: `workers/static-assets/routing/advanced/html-handling.mdx`, „matches deployed static asset paths case-sensitively“).

### 3.1 Blockiert den Versuch

| Nr. | Was | Warum (Beleg) | Ort |
|---|---|---|---|
| V1 | Die Nachprüfung nach dem Upload ruft **kanonische Adressen** ab statt Dateipfade: `…/index.html` wird `…/`, `x.html` wird `x`. `/_headers` und `/_redirects` entfallen. `/404.html` wird über eine unbekannte Adresse geprüft (Status 404, Hash von 404.html). | `workers/static-assets/routing/advanced/html-handling.mdx`: „/folder/index.html \| 307 to /folder“. `workers/static-assets/headers.mdx`: „This file will not itself be served as a static asset“. Heute endet jeder erfolgreiche Deploy als „unklar“, und jeder weitere Upload stoppt. | `scripts/hochladen.ts`, `scripts/lib/ziel.ts` (cloudflareZustand), `scripts/lib/werkzeuge.ts` |
| V2 | `pruefen:extern` verwendet dieselben kanonischen Adressen, für die Fassung und für die Vergleichsfassung. Eine 307 auf die kanonische Form zählt nie als „lesbar“. | wie V1. Ohne V2 entsteht kein Vorher-Nachweis, und Fall B ist nicht prüfbar. | `scripts/lib/sperrwirkung.ts` |
| V3 | Ein **Leertest-Befehl**, Vorschlag: `npm run hochladen -- --ziel cloudflare --leertest`. Er stellt einen Mini-Ordner bereit (nur `index.html` mit „leer“), mit derselben erzeugten Konfiguration. Vorher läuft `wrangler deploy --dry-run`. **Unmittelbar nach dem Leertest-Deploy** folgt ein Gastabruf ohne Header: 302 mit `cloudflareaccess.com` in `Location` oder 401/403, sonst Meldung „Access fehlt“ und Exit ≠ 0. Derselbe Gastabruf ist **vor jedem Inhaltsdeploy** Pflicht. Vor dem Leertest selbst ist er nicht möglich, weil der Host noch nicht auflöst. | Heute gibt es dafür keinen Befehl. `--erstbereitstellung` deployt auch ohne Access-Variablen (gemessen). DNS-Einträge entstehen erst mit der Custom Domain: „After you set up a Custom Domain for your Worker, Cloudflare will create DNS records“ (`workers/configuration/routing/custom-domains.mdx`). | `scripts/hochladen.ts` |
| V4 | Ein **Gesamtmodus** für `pruefen:extern` (`--gesamt`): `/denkgut-stand.txt` dient als Positivkontrolle (200, genau ein Digest), und alle Dateien der Dateiliste müssen eine Sperr-403 liefern. | Heute ist die Positivkontrolle fest `/ueber/` und liefert unter Gesamtsperre 403. Die Prüfung bricht dann ab. | `scripts/pruefen-extern.ts`, `scripts/lib/sperrwirkung.ts` |
| V5 | Ein Ausgang für eine **gescheiterte Erstbereitstellung**, Vorschlag: `npm run zustand -- --ziel cloudflare --nicht-bereitgestellt "<Name, Begründung>"`. Ein nicht auflösbarer Host gilt dann als „nicht wirksam“. | DNS-Einträge entstehen erst mit der Custom Domain (Beleg wie V3). Scheitert der erste Deploy, bleibt der Versuch heute „unklar“. Weiter geht es nur, wenn man das Protokoll von Hand bearbeitet. | `scripts/zustand.ts`, `scripts/hochladen.ts` |

### 3.2 Verfälscht das Ergebnis

| Nr. | Was | Warum | Ort |
|---|---|---|---|
| V6 | `zustand` prüft für einen offenen Versuch die ganze Dateiliste, wenn der Digest passt. Sonst meldet es höchstens „Standdatei stimmt, Dateien ungeprüft“. | Heute bestätigt `zustand` einen Stand als wirksam, den die volle Nachprüfung verworfen hat (gemessen). | `scripts/zustand.ts` |
| V7 | Varianten werden **unverändert gesendet** (`http.request` mit unverändertem Pfad oder `curl --path-as-is`). Das Ergebnis zeigt je Variante, ob sie unverändert gesendet wurde. Neu dazu kommen `%252F` und ein Host-Header in Großbuchstaben. | Node-`fetch` schreibt `/./`, `/x/../`, `%2e%2e` und `\` schon vor dem Senden um (lokal gemessen). Ob Cloudflare den Host vorher klein schreibt, ist **unbelegt**. Belegt ist nur: „All string operators are case-sensitive unless explicitly stated as case-insensitive“ (`ruleset-engine/rules-language/operators.mdx`). | `scripts/lib/sperrwirkung.ts` |
| V8 | Eine 403 auf einer **ungesperrten** Probe ist eine **Abweichung**, keine Sperre. Eine 403 mit `cf-mitigated` zählt nie als Sperre. | Bot-Schutz und Access liefern ebenfalls 403 (Belege in 1.2 und unter E1). | `scripts/lib/ziel.ts`, `scripts/lib/sperrwirkung.ts` |
| V9 | `sperren` lehnt bei Quelle `cloudflare` einen Simulationshost ab (`.invalid`, `.test`, `localhost`) und verlangt `DENKGUT_TEST_HOST`. | Gemessen: Heute geht eine Regel für `denkgut-test.invalid` an die echte Zone, und die Ausgabe meldet „gesetzt“. | `scripts/sperren.ts` |

### 3.3 Empfohlen, aber keine Voraussetzung

- Die Gesamtsperre klammern. Umgesetzt: `cloudflareGesamtAusdruck` (`src/lib/adressen.ts`) erzeugt jetzt
  `(http.host eq "<host>" and not (http.request.uri.path eq "/denkgut-stand.txt"))`.
  Die Ausnahme vergleicht den Pfad exakt. Mit `lower(url_decode(…))` lieferte `/DENKGUT-STAND.TXT` die 404-Seite statt einer Sperre (gemessen in der Simulation).
  Die Doku nennt nur „The `not` operator ranks first in order of precedence“ (`ruleset-engine/rules-language/operators.mdx`). Wie `not` gegenüber `eq` bindet, ist **unbelegt**. Ohne Klammer ist Fall F möglicherweise „unklar“. Den geklammerten Ausdruck auch ins Notfallblatt übernehmen.
- Im Notfallblatt (`scripts/lib/notfallblatt.ts`) und in `docs/cloudflare-test.md` den Dashboard-Pfad anpassen: „Security rules“ → „Create rule > Custom rules“ (`waf/custom-rules/create-dashboard.mdx`). Im Notfallblatt ein Feld für die Uhrzeit ergänzen.
- In `docs/cloudflare-test.md`, Punkt 4, `CF_API_TOKEN_SPERRE_LESEN` aufnehmen. Den undokumentierten Rückfall auf `CF_API_TOKEN` (`src/lib/sperrstand.ts`) entfernen.
- Im Cloudflare-Zweig von `scripts/entsperren.ts` den Purge-Hinweis ausgeben.
- Den Kommentar in `src/lib/adressen.ts` (Z. 299–303) und die Tabellenzeile in `docs/cloudflare-test.md` berichtigen: Der Standard-Normalisierungstyp ist RFC-3986 (`rules/normalization/settings.mdx`, „Default value: _RFC-3986_“).

**Bewusst keine Vorarbeit, sondern Messpunkte im Versuch:**

- der Wortlaut der 404 bei fehlendem Einstiegsregelsatz,
- der Vorrang von `not`,
- ob ein großgeschriebener `http.host` die Regel umgeht. Ergibt die Messung eine Umgehung, ist C „nicht bestanden“. Erst danach wird der Code geändert, z. B. auf `lower(http.host)`. Achtung: Die Gesamtsperre vergleicht den Host genauso und ist dann kein Rückfall (Abschnitt 8).

### 3.4 Testpaket für f3 (ohne Codeänderung)

- `daten/beispiel/` vollständig (mit `adressbuch.json`) **außerhalb des Repositorys** kopieren, z. B. nach `~/denkgut-test/f3/`.
- In `paket.json` die Fassung `werk-standmitteilung-f3` ergänzen, so wie es `tests/abnahme.test.ts` (Z. 224–229) tut: Kopie von f2, `id` `werk-standmitteilung-f3`, `nummer` 3, `aenderung.gegenueber` f2, Kontrollsatz „Kontrollsatz Gamma: Die erfundene Testbrücke trägt elf grüne Laternen.“
- Dann `npm run paket:versiegeln -- ~/denkgut-test/f3/paket.json` und `npm run pruefen:paket -- ~/denkgut-test/f3/paket.json`.
- Später nutzen mit `DENKGUT_PAKET=~/denkgut-test/f3/paket.json`. Das Adressbuch wird neben dem Paket gelesen (`scripts/bauen.ts`).

---

## 4. Einrichtung

### 4.1 Entscheidungen vor Sitzung 1 (Sitzung 0, ca. 30 Minuten, ohne Änderung bei Cloudflare)

Die Entscheidungen schriftlich im Protokoll festhalten.

**E1 · Welche Zone, welches Konto?**

Mehrere Dinge gelten für die **ganze Zone**:

- die URL-Normalisierung,
- Bot Fight Mode,
- Development Mode,
- Purge Everything,
- das Kontingent von 5 Custom Rules. Es zählt alle Regeln der Phase: „applies to all rules in the `http_request_firewall_custom` phase“ (`waf/custom-rules/index.mdx`).

Das Upload-Recht „Workers Scripts: Edit“ gilt für das ganze **Konto** (siehe 4.4). Liegen im selben Konto Live-Worker, könnte das Upload-Token sie erreichen.

**Variante 1 (empfohlen): eine eigene Testzone in einem eigenen Konto ohne Live-Worker.** Gemeint ist eine Domain, die die Betreiberin schon besitzt und nicht nutzt. Eine neue Domain kostet Geld und ist nach Grenze 4 ausgeschlossen.

**Variante 2 (nur wenn Variante 1 nicht geht und die Betreiberin das ausdrücklich erlaubt): die Testsubdomain in der Live-Zone.** Dann gilt:

- Im Protokoll ausdrücklich festhalten: Das Upload-Token kann Live-Worker im selben Konto erreichen. Schutz ist nur Grenze 11 (Worker-Name prüfen). Belegt ist allein der Schutz fremder Custom Domains: „returns HTTP `409` … unless you pass `"override_existing_origin": true`“ (`workers/configuration/routing/custom-domains.mdx`).
- Keine Zoneneinstellung ändern. Die Normalisierung wird so gemessen, wie sie vorgefunden wird, und protokolliert.
- Statt Purge Everything nur Purge by Hostname. Er ist im Free-Tarif verfügbar: „URL, Hostname, Tag, Prefix, and Purge Everything“ (`cache/how-to/purge-cache/index.mdx`).
- Vorhandene Live-Regeln sind fremde Regeln. Der Aufbau stoppt bei ihnen, bis ihre Kennungen in `DENKGUT_FREMDE_REGELN` stehen. Geändert werden sie nie.
- Das Sperr-Token „Zone WAF Edit“ darf auch Live-Regeln löschen: „`Edit` is full CRUDL“ (`fundamentals/api/get-started/create-token.mdx`). Deshalb bekommt es einen sehr kurzen Ablauf.
- Bot Fight Mode lässt sich nicht per Regel umgehen: „You cannot bypass or skip Bot Fight Mode using WAF custom rules“ (`bots/get-started/bot-fight-mode.mdx`). Jede 403 mit `cf-mitigated` ist dann „unklar“.
- **Abbruch**, wenn weniger als **4** Custom Rules frei sind. Der Plan braucht bis zu 4 Denkgut-Regeln (4.6). Ob deaktivierte Regeln mitzählen, ist unbelegt.

Für beide Varianten gilt:

- Auf dem Testhost darf kein CNAME existieren: „You cannot create a Custom Domain on a hostname with an existing CNAME DNS record“ (`workers/configuration/routing/custom-domains.mdx`). Eine aktive Zone ist Voraussetzung („An active Cloudflare zone“, ebd.).
- Ob ein Teil-Setup (nur CNAME-Delegation) als aktive Zone gilt, ist **unbelegt**. In dem Fall abbrechen und neu entscheiden.

**E2 · Zahlungsdaten bei Zero Trust Free.**

Die Doku verlangt sie auch im Free-Tarif: „If you chose the **Zero Trust Free plan**, this step is still needed but you will not be charged.“ (`partials/cloudflare-one/choose-team-name.mdx`). Nach Grenze 4 wäre das ein Abbruch. Die Betreiberin entscheidet vorab:

- **(a)** Sie lässt die Hinterlegung ohne Belastung ausdrücklich zu. Die Entscheidung wird im Protokoll vermerkt.
- **(b)** Sie lässt sie nicht zu. Dann endet der Versuch vor Sitzung 1. Ein Versuch ohne Access bräuchte eine weitere Code-Vorarbeit: Die Access-Header in `cloudflareZustand` und `pruefen:extern` müssten optional werden. Das ist in diesem Plan nicht vorgesehen.

Die Grenze von 50 Nutzern steht nur in einer Referenzarchitektur: „for up to 50 users“ (`reference-architecture/architectures/sase.mdx`). Für eine Nutzerin ist das unkritisch, aber nicht verbindlich belegt. Ein Service-Token belegt keinen Platz: „without consuming seats“ (`cloudflare-one/team-and-resources/users/seat-management.mdx`).

**E3 · Termin für Fall B.**

- Datum und Uhrzeit festlegen, dazu einen Termin für die Generalprobe am Vortag (S2.1).
- Wirkfrist festlegen (Vorschlag: 15 Minuten).
- Das zweite Gerät festlegen und die zwei Netze, z. B. WLAN und Mobilfunk.
- Festhalten, wie die Betreiberin sich auf dem zweiten Gerät **ohne den Mac** anmeldet: Passwort und zweiter Faktor für das Cloudflare-Dashboard, und die Anmeldung an der Access-Testadresse (E-Mail-Code oder Konto). Liegt einer davon nur auf dem Mac (z. B. Passkey oder Passwortmanager nur dort), ist B so nicht durchführbar. Dann zuerst einen Weg auf dem zweiten Gerät einrichten.
- Die Uhren von Mac und zweitem Gerät vergleichen. Alle Zeiten in UTC protokollieren.

**E4 · Zeitrahmen.**

Festlegung: Alle Sitzungen finden innerhalb von **14 Tagen** statt. Das ist eine organisatorische Festlegung. Belegt ist: „Cloudflare always keeps the 100 most recent versions. Versions older than 30 days can be deleted … you cannot roll back to a deleted version.“ (`workers/versions-and-deployments/rollbacks.mdx`). Die Version vor der Sperre (für Fall D) bleibt also sicher erhalten, solange weniger als 100 Versionen hochgeladen werden. Der Versuch braucht weit weniger. Die Zahl der Versionen wird im Protokoll mitgezählt.

### 4.2 Testsubdomain und Zoneneinstellungen

- Name: `a0-test.<testzone>`.
- Vorher den **DNS-Export** der Zone sichern (Datei unter `~/denkgut-cf-versuch/`). Dass andere Einträge unberührt bleiben, ist **unbelegt – im Versuch messen** (Vergleich nach dem Leertest und beim Rückbau).
- DNS-Eintrag und Zertifikat legt Cloudflare beim ersten Deploy an: „Cloudflare will create DNS records and issue necessary certificates“ (`workers/configuration/routing/custom-domains.mdx`).

Zoneneinstellungen (nur Variante 1 ändern, bei Variante 2 nur ablesen). Vor dem Versuch und vor Fall B per Bildschirmfoto festhalten:

| Einstellung | Soll | Beleg |
|---|---|---|
| Rules → Settings → URL Normalization: Typ | **Cloudflare** (Standard ist RFC-3986) | `rules/normalization/settings.mdx` („Default value: _RFC-3986_“), `rules/normalization/manage.mdx`. Nur der Typ Cloudflare wandelt Rückstriche um: „Normalize back slashes (`\`) into forward slashes“ (`rules/normalization/how-it-works.mdx`). |
| Normalize incoming URLs | **On** | `rules/normalization/settings.mdx` („Default value: _On_“). Die WAF sieht den normalisierten Pfad: „normalized before they pass to … WAF custom rules“ (`rules/normalization/index.mdx`). |
| Bot Fight Mode | **aus** | `bots/get-started/bot-fight-mode.mdx` |
| Development Mode | **aus** | `cache/reference/development-mode.mdx`: „temporarily bypasses Cloudflare's cache“ |
| Cache Rules | keine | `cache/how-to/cache-keys.mdx` (sie verändern den Cache-Schlüssel) |
| Andere Worker in der Zone | keine | `workers/configuration/routing/custom-domains.mdx`: „WAF custom rules and WAF managed rules on the target hostname are not evaluated for same-zone subrequests.“ |

### 4.3 Access mit Service-Token (Dashboard)

1. **Zero-Trust-Organisation** einrichten (Teamname). Fragt Cloudflare nach Zahlungsdaten, gilt E2. Bei E2 = (b) folgt der **Abbruch**.
2. **Anmeldemethode** wählen:
   - entweder das Cloudflare-Konto (Standard bei neuen Organisationen, „Restrict to account members“, `cloudflare-one/integrations/identity-providers/cloudflare.mdx`),
   - oder One-time PIN. Die muss man ausdrücklich einschalten: „is no longer added automatically“ (`cloudflare-one/integrations/identity-providers/one-time-pin.mdx`).
   - Die gewählte Methode muss auf dem zweiten Gerät ohne Mac funktionieren (E3).
3. **Service-Token** anlegen. Client-ID und Secret kommen nur in den Passwortmanager. Das Secret hat das Format `cfast_…` (`…/service-credentials/service-tokens.mdx`).
4. **Self-hosted Application** für genau den Testhost anlegen (`cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app.mdx`) mit zwei Policies:
   - **Policy 1:** Aktion **Allow**, Include **Emails** = Adresse der Betreiberin (`cloudflare-one/access-controls/policies/index.mdx`).
   - **Policy 2:** Aktion **Service Auth**, Include **Service Token** = das Token. Beleg: „Make sure to set the policy action to **Service Auth**; otherwise, Access will prompt for an identity provider login.“ (`service-tokens.mdx`). Im strikten Modus gilt zudem: „Only Service Auth policies can authorize the request. Access ignores Allow policies“ (ebd.).
   - Option **„401 Response for Service Auth policies“** einschalten. Belegt: „Return a `401` response code when a user (or machine) makes a request to the application without the correct service token“ (`partials/cloudflare-one/access/self-hosted-app/advanced-settings.mdx`). Im strikten Modus ist dagegen nur „`401` or `403`“ belegt (`service-tokens.mdx`). Welche Antwort tatsächlich kommt, wird in S1.9 gemessen.
5. **Access auf Worker-Ebene** einrichten, sobald der Worker existiert (nach dem Leertest, S1.6). Begründung:
   - Die Hostnamen-App schützt nur diese eine Adresse: „Hostname-based Access protects only that exact URL“.
   - Die Worker-Ebene schützt auch die Nebenadressen: „This automatically protects every domain associated with the Worker, including its routes, Custom Domains, `workers.dev` hostname, and previews.“ (beides `workers/configuration/cloudflare-access.mdx`).
   - Im Dialog unter Workers & Pages lässt sich das Service-Token nicht direkt einstellen: „For advanced policy configuration, such as … service tokens … edit the Access application in Zero Trust after you create it.“ (ebd.). Deshalb danach die erzeugte Access-App in Zero Trust öffnen und die Policy „Service Auth“ mit dem Service-Token ergänzen. Sonst weist die Worker-Ebene auch den Abruf mit Token ab: Sie „Applies next for the selected Worker across its routes, Custom Domains …“ (ebd.).

**Abbruch:** Ein Tarifwechsel wird verlangt, oder eine Policy lässt sich nicht auf eine einzelne E-Mail-Adresse beschränken.

### 4.4 API-Tokens mit minimalen Rechten

Die Tokens unter „My Profile → API Tokens“ oder als Account API Token anlegen. Account-Tokens sind für Workers und Rulesets geeignet (`fundamentals/api/get-started/account-owned-tokens.mdx`). Jedes Token bekommt:

- nur das Testkonto bzw. die Testzone,
- ein **Ablaufdatum** spätestens am letzten Versuchstag, auf Wunsch zusätzlich einen IP-Filter („Token expiration“, „Client IP address filtering“, `fundamentals/api/get-started/create-token.mdx`).

| Zweck | Variable | Recht (Dashboard / API) | Bereich | Beleg |
|---|---|---|---|---|
| Upload (wrangler) | `CLOUDFLARE_API_TOKEN` | „Workers Scripts: Edit“ / `Workers Scripts Write` (Konto), „Workers Routes: Edit“ / `Workers Routes Write` (Zone) | Testkonto, Testzone | OpenAPI-Schema `cloudflare/api-schemas` (festgelegt in `openapi.lock.json` der Doku): Skript-Upload, Assets-Upload-Sitzung und `PUT /accounts/{account_id}/workers/domains` akzeptieren `Workers Scripts Write`, Routen `Workers Routes Write`. Ob wrangler 4.176.0 für `custom_domain` weitere Rechte braucht, ist **unbelegt – im Versuch messen** (Leertest). |
| Sperrstand lesen | `CF_API_TOKEN_SPERRE_LESEN` | „Zone WAF: Read“ | nur Testzone | `fundamentals/api/reference/permissions.mdx`: „Zone WAF Read \| Grants read access to [Zone WAF]“. Passt zum `GET …/entrypoint` in `src/lib/sperrstand.ts`. |
| Sperren | `CF_API_TOKEN_SPERRE` | „Zone WAF: Edit“ (API: `Zone WAF Write`) | nur Testzone, kurzer Ablauf | `permissions.mdx`. Laut OpenAPI akzeptieren `PUT …/entrypoint` und `POST …/rules` das Recht `Zone WAF Write`. Es erlaubt auch Löschen: „`Edit` is full CRUDL“ (`create-token.mdx`). |
| Rand-Abrufe | `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | Service-Token mit Policy „Service Auth“ | nur die Test-Apps | `service-tokens.mdx`: „`CF-Access-Client-Id: <CLIENT_ID>` `CF-Access-Client-Secret: <CLIENT_SECRET>`“. Der Code sendet genau diese Header (`scripts/lib/ziel.ts`, `scripts/pruefen-extern.ts`). |

**Positivliste für Zusatzrechte des Upload-Tokens (Festlegung).** Verlangt wrangler beim Leertest ein weiteres Recht, darf nur dieses ergänzt werden, einzeln und protokolliert:

- Lesen der Testzone („Zone: Read“), nur Testzone.
- Bei **Variante 1** zusätzlich DNS- oder SSL-Rechte, nur für die Testzone.

Jedes andere Recht, jedes Recht für andere Zonen und **bei Variante 2 jedes DNS- oder SSL-Schreibrecht** (die Live-Zone hat Live-Einträge) führt zum Abbruch und zu einer neuen Entscheidung E1.

Bewusst **nicht** angelegt:

- **kein Purge-Token.** Purge läuft im Dashboard.
- **keine Mitgliedsrolle „Firewall“.** Sie gilt für alle Domains des Kontos: „Account-scoped roles apply across an entire Cloudflare account, and through all domains in that account.“ (`fundamentals/manage-members/roles.mdx`).
- **nicht die Vorlage „Edit Cloudflare Workers“.** Sie enthält mehr als nötig, z. B. KV, R2 und Tail (`fundamentals/api/reference/template.mdx`).

Nach dem Anlegen die Übersicht jedes Tokens fotografieren, **ohne Tokenwert**. Keine API-Abfrage gegen die Live-Zone.

### 4.5 Variablen auf dem Mac (nur in der laufenden Shell)

Die Standard-Shell auf dem Mac ist zsh. Geheime Werte so eingeben, dass sie nicht im Verlauf landen:

```zsh
mkdir -p ~/denkgut-cf-versuch
read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN
read -rs CF_API_TOKEN_SPERRE_LESEN && export CF_API_TOKEN_SPERRE_LESEN
read -rs CF_API_TOKEN_SPERRE && export CF_API_TOKEN_SPERRE
read -rs CF_ACCESS_CLIENT_SECRET && export CF_ACCESS_CLIENT_SECRET
export CLOUDFLARE_ACCOUNT_ID=<konto-id> CF_ZONE_ID=<zonen-id> CF_ACCESS_CLIENT_ID=<client-id>
export DENKGUT_TEST_HOST=a0-test.<testzone>
export DENKGUT_BASIS_URL=https://$DENKGUT_TEST_HOST
# nur bei Variante 2: export DENKGUT_FREMDE_REGELN=<IDs der Live-Regeln>
```

- **Nicht setzen:**
  - `CF_API_TOKEN` (undokumentierter Rückfall),
  - `CF_WORKER_NAME` (Grenze 11),
  - `DENKGUT_SPERRSTAND` (bei echtem Host führt ein anderer Wert als „cloudflare“ zum Abbruch),
  - `DENKGUT_TEST_RAND`, `DENKGUT_CF_API` (nur für Tests).
- Schon das Setzen von `CF_ZONE_ID` schaltet `sperren` auf Cloudflare um (`src/lib/sperrstand.ts`, quelleFuerSperrbefehl).
- `wrangler` liest `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID` (`workers/wrangler/system-environment-variables.mdx`).
- Das **zweite Gerät bekommt keine Tokens.** Dort gibt es nur die Dashboard-Anmeldung der Betreiberin (mit 2FA), die Access-Anmeldung und das Notfallblatt.
- **Bekanntes Restrisiko (in Kauf genommen):** Bei `curl -H "…: $SECRET"` steht der Wert, solange der Befehl läuft, in der Prozessliste des Macs. Auf einem Einzelplatz-Mac ohne fremde Nutzer wird das hingenommen und im Protokoll vermerkt.

### 4.6 Kostenkontrolle

- Vor Sitzung 1 und nach jeder Sitzung die Abrechnungsübersicht fotografieren. Sollwert: 0, kein Abo außer Free.
- Statische Abrufe sind kostenlos: „Requests to static assets are free and unlimited.“ (`workers/static-assets/billing-and-limitations.mdx`).
- Vor jedem Deploy in `.denkgut/wrangler.generated.jsonc` nachsehen, dass `main`, `run_worker_first` und `cache` fehlen und `name` `denkgut-a0-test` ist.
- Grenzen im Free-Tarif: 20.000 Dateien je Version, 25 MiB je Datei (ebd.). Die Ausgabe hat rund 96 Dateien.
- Höchstens 5 Custom Rules (`waf/custom-rules/index.mdx`: „Number of rules \| 5“). Der Plan braucht höchstens **4** Denkgut-Regeln gleichzeitig: f1 gezielt, Gesamtsperre per API, Gesamtsperre vom Gerät und f2 irrtümlich. Ob deaktivierte Regeln mitzählen, ist **unbelegt**. Deshalb vor jeder neuen Regel zählen (siehe S3.8 und S3.9).
- **Abbruch** bei jeder Meldung zu Upgrade, Testzeitraum oder Zahlung (außer E2 = a).

---

## 5. Ablauf in Sitzungen

| Sitzung | Inhalt | Dauer | Gerät |
|---|---|---|---|
| S0 | Vorarbeiten V1–V9, f3-Testpaket, Entscheidungen E1–E4 | 1–2 Arbeitstage (Code) + 30 Min (Entscheidungen) | – (kein Cloudflare) |
| S1 | Einrichtung, Rohantwort, Leertest, Nebenadressen, Fall A | ca. 3 Std | Mac, Dashboard |
| S2 | Generalprobe am Vortag (S2.1), dann **Fall B** (Termin) und Fall C | 30 Min + ca. 2 Std | zweites Gerät, danach Mac |
| S3 | Fall D, Fall E, Wiederherstellung f3, Fall F, irrtümliche Sperre und Purge | ca. 3 Std | Mac, Dashboard, zweites Gerät |
| S4 | Rückbau und Bericht | ca. 1,5 Std | Mac, Dashboard, zweites Gerät |

- S2 findet möglichst am Tag nach S1 statt.
- Ist B **nicht bestanden**, entfällt S3, und es geht direkt zu Abschnitt 8 und S4.
- Jeder Schritt hat dieselbe Form: **Ziel · Wer/Wo · Vorbedingung · Befehl/Klickpfad · Erwartet · Abbruch · Protokoll.**
- Alle Befehle laufen im Repository-Ordner. Alle Ausgabedateien gehen mit absolutem Pfad nach `~/denkgut-cf-versuch/`, nie in den Repository-Ordner.

**Messabruf mit curl** (nur lesend, nicht Teil des Repositorys, zsh). Der Schlüssel steht nur in der Variable und wird nicht ausgegeben. `abruf` nutzt den Testhost, `abruf_host` einen beliebigen Host (für Nebenadressen). Beide senden GET und werten den Antworttext aus:

```zsh
V=~/denkgut-cf-versuch
abruf_host() { curl -sS --path-as-is -o /tmp/antwort.bin -D - \
  -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
  "https://$1$2" | grep -iE '^(HTTP|location|cf-cache-status|age|cf-ray|cf-mitigated)'; \
  grep -c "siebzehn blaue Ordner" /tmp/antwort.bin; }
abruf() { abruf_host "$DENKGUT_TEST_HOST" "$1"; }
gast_host() { curl -sS --path-as-is -o /tmp/antwort.bin -D - "https://$1$2" \
  | grep -iE '^(HTTP|location|cf-ray|cf-mitigated)'; grep -c "siebzehn blaue Ordner" /tmp/antwort.bin; }
```

- **PDF und Pagefind:** Bei `…pdf` und `…/_pagefind/…pf_*` sagt `grep -c` nichts, weil der Text dort nicht als Klartext steht (`scripts/lib/sperrwirkung.ts` entpackt `.pf_*` mit gunzip und liest PDFs über `pdfText`). Dort zählt nur der Status, oder vorher `gunzip -c /tmp/antwort.bin | grep -c …` bzw. `pdftotext /tmp/antwort.bin - | grep -c …`. In der Protokollspalte „Kontrolltext“ sonst „nicht prüfbar“ eintragen.
- **Antwort sichern:** `abruf` überschreibt `/tmp/antwort.bin`. Soll eine Antwort aufbewahrt werden, direkt danach `cp /tmp/antwort.bin $V/<name>`.
- **Schlüsselprüfung** vor dem Ablegen jeder Datei und vor dem Schließen der Shell, für alle vier Geheimnisse (der Wert gelangt so nicht in die Befehlszeile):
  ```zsh
  schluesselpruefung() { for v in CLOUDFLARE_API_TOKEN CF_API_TOKEN_SPERRE_LESEN CF_API_TOKEN_SPERRE CF_ACCESS_CLIENT_SECRET; do
    print -n "$v: "; grep -cF -f <(print -r -- "${(P)v}") "$@"; done; }
  # Aufruf: schluesselpruefung <datei> …   Erwartet: überall 0
  ```

### Sitzung 1 · Einrichtung, Leertest, Fall A (ca. 3 Std, Mac und Dashboard)

**S1.1 Ausgangslage sichern**
- **Ziel:** einen Vergleichsstand für den Rückbau haben.
- **Wer/Wo:** Betreiberin, Dashboard.
- **Vorbedingung:** Tor 0 erreicht. E1–E4 entschieden.
- **Klickpfad:** DNS-Export ziehen. Fotos von Abrechnung, Zoneneinstellungen (4.2) und der Liste der Custom Rules machen.
- **Erwartet:** Abrechnung 0. Kein DNS-Eintrag und kein CNAME für den Testhost. Fremde Regeln sind notiert, falls vorhanden.
- **Abbruch:** Es gibt schon einen Eintrag für den Testhost. Die Zone ist nicht aktiv. Es ist die Live-Zone, ohne dass E1 das erlaubt. Oder bei Variante 2 sind weniger als 4 Custom Rules frei.
- **Protokoll:** Dateiname des DNS-Exports, Anzahl und IDs der vorhandenen Regeln, Fotos.

**S1.2 Zoneneinstellungen** (nur Variante 1)
- **Ziel:** dieselben Bedingungen wie in der Simulation.
- **Wer/Wo:** Betreiberin, Dashboard.
- **Klickpfad:** Rules → Settings → URL Normalization. Außerdem Bot Fight Mode und Development Mode prüfen.
- **Erwartet:** Typ Cloudflare, Normalize incoming URLs an, Bot Fight Mode aus, Development Mode aus, keine Cache Rules.
- **Abbruch:** Eine Einstellung lässt sich nicht ändern.
- **Protokoll:** Foto mit Uhrzeit.

**S1.3 Access und Tokens einrichten** (4.3, Punkte 1–4, und 4.4)
- **Wer/Wo:** Betreiberin, Dashboard und Mac.
- **Erwartet:** eine App, zwei Policies, ein Service-Token und drei API-Tokens, alle mit Ablaufdatum. Variablen gesetzt (4.5), `CF_WORKER_NAME` ungesetzt (`echo ${CF_WORKER_NAME:-ungesetzt}`).
- **Abbruch:** Es werden Zahlungsdaten verlangt, und E2 ist nicht (a).
- **Protokoll:** Namen der Tokens (keine Werte), Rechte, Ablaufdatum.

**S1.4 Rohantwort ohne Regelsatz sichern**
- **Ziel:** den unbelegten Meldungstext festhalten. Belegt ist nur der Status: „if you received a `404 Not Found` status code in step 1“ (`partials/waf/api-generic-create-rule-procedure.mdx`).
- **Wo:** Mac.
- **Vorbedingung:** Die Phase hat noch keine Regel. Bei Variante 2 entfällt der Schritt.
- **Befehl:**
  ```zsh
  curl -sS -H "Authorization: Bearer $CF_API_TOKEN_SPERRE_LESEN" \
    "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/rulesets/phases/http_request_firewall_custom/entrypoint" > $V/roh-entrypoint-leer.json
  ```
- **Erwartet:** 404. `errors[].message` passt zu „could not find entrypoint ruleset“ (das erwartet `istFehlenderEinstieg` in `src/lib/sperrstand.ts`). Der Wortlaut ist **unbelegt – messen**.
- **Abbruch:**
  - 401/403: Das Token ist falsch. Erst berichtigen.
  - Anderer Wortlaut: Dann brechen `bauen` und `sperren` in dieser Zone ab. Die Datei geht an Claude, um den Code anzupassen. Der Versuch geht erst danach weiter.
- **Protokoll:** Status und Wortlaut, Schlüsselprüfung der Datei.

**S1.5 Leertest** (Befehl aus V3)
- **Ziel:** Access wirkt, bevor Inhalte online sind. Die Rechte des Upload-Tokens reichen.
- **Wo:** Mac.
- **Befehl:** `npm run hochladen -- --ziel cloudflare --leertest`. Der Befehl macht erst `--dry-run`, dann den echten Deploy, dann den Gastabruf. Der Trockenlauf zeigt auch, ob wrangler den absoluten `assets.directory` annimmt (**unbelegt – messen**).
- **Erwartet:**
  - Die wrangler-Ausgabe nennt den Worker `denkgut-a0-test` und nur den Testhost.
  - Der Deploy gelingt.
  - Ein Gast bekommt bei `gast_host $DENKGUT_TEST_HOST /` eine 302, deren `Location` `cloudflareaccess.com` enthält, oder 401/403. Belegt ist nur die 302: „receive a `302` redirect“ (`cloudflare-one/access-controls/applications/http-apps/managed-oauth.mdx`). Der genaue Pfad der Anmeldeseite ist **unbelegt**. Deshalb wird nur der Hostname geprüft.
  - Mit Token kommt 200 „leer“.
- **Abbruch:**
  - Ein Gast sieht „leer“: sofort abbrechen.
  - Ein anderer Worker-Name oder Host in der Ausgabe: sofort abbrechen.
  - wrangler scheitert an Rechten: den Versuch mit V5 klären. Steht das verlangte Recht auf der Positivliste (4.4), einzeln ergänzen, protokollieren und erneut versuchen. Sonst Abbruch.
- **Protokoll:** Version-ID und Versionspräfix (aus der wrangler-Ausgabe oder der Versionsansicht im Dashboard), nachgetragene Rechte, Statuscodes.

**S1.6 Access auf Worker-Ebene und DNS-Vergleich**
- **Wer/Wo:** Betreiberin, Dashboard, danach Mac.
- **Klickpfad:** Workers & Pages → Worker `denkgut-a0-test` → Access, alle Zugriffe, E-Mail-Policy. Danach in Zero Trust die erzeugte Access-App öffnen und die Policy **Service Auth** mit dem Service-Token ergänzen (4.3, Punkt 5).
- **Kontrolle:** `abruf /` mit Token liefert 200 „leer“. Gast bekommt weiter nur die Anmeldung.
- Dann den DNS-Export erneut ziehen und mit S1.1 vergleichen.
- **Erwartet:** Token kommt durch. Nur der Eintrag für den Testhost ist neu.
- **Abbruch:** Mit Token kommt 401/403 (Service-Auth-Policy fehlt, nachtragen). Jede andere DNS-Änderung: Abbruch.
- **Protokoll:** Status mit Token, Vergleichsergebnis.

**S1.7 Nebenadressen nach dem Leertest** (Teil von Fall C)
- **Ziel:** sicherstellen, dass workers.dev und Versionsadressen abgeschaltet sind, bevor Inhalt hochgeladen wird.
- **Wo:** Mac.
- **Befehle**, je als Gast (`gast_host`) und mit Token (`abruf_host`), immer GET:
  ```zsh
  abruf_host denkgut-a0-test.<konto-subdomain>.workers.dev /
  abruf_host <versionspraefix-leertest>-denkgut-a0-test.<konto-subdomain>.workers.dev /
  ```
  Format laut `workers/versions-and-deployments/version-urls.mdx`: „<version-prefix>-<worker-name>.<subdomain>.workers.dev“. Die Länge des Präfixes nennt die Doku nicht. Den Präfix deshalb aus der wrangler-Ausgabe oder der Versionsansicht im Dashboard übernehmen. Ist er nicht ermittelbar, ist die Messung „unklar“.
- **Erwartet:** keine 2xx-Antwort. Mit Token zählt nur eine Antwort, die nicht von Access stammt (z. B. 404 oder Fehlerseite), sonst „unklar“. Belege:
  - workers.dev ist aus: „the `workers.dev` route will be disabled“ (`workers/configuration/routing/workers-dev.mdx`, wegen `workers_dev: false` in `scripts/lib/ziel.ts`).
  - Versions- und Alias-Adressen sind aus: „Disabling Version URLs disables routing to Version URLs and aliased Version URLs.“ (`workers/versions-and-deployments/version-urls.mdx`, wegen `preview_urls: false`).
  - workers.dev allein reicht nicht: „Disabling your `workers.dev` route does not disable Version URLs, Preview URLs, or Deployment URLs.“ (`workers-dev.mdx`).
  - Ob Deployment-URLs von „Previews“ entstehen, ist **unbelegt**. Deshalb gilt Grenze 10.
  - Ein Version-Override-Header wirkt nur innerhalb der aktuellen Bereitstellung: „An override for A is ignored, even if A remains in version history.“ (`workers/versions-and-deployments/version-overrides.mdx`).
- **Abbruch:** Eine Nebenadresse liefert 2xx. Weiter erst, wenn sie zu ist.
- **Protokoll:** Status, Location und Kontrolltext je Adresse und Zugang.

**S1.8 Fall A · Erstbereitstellung**
- **Ziel:** echter Inhalt online, Stand bestätigt.
- **Wo:** Mac.
- **Vorbedingung:** S1.5, S1.6 und S1.7 bestanden. Gastabruf auf den Testhost zeigt nur die Anmeldung.
```zsh
npm run bauen
npm run bestaetigen -- --ziel cloudflare
npm run hochladen -- --ziel cloudflare --erstbereitstellung
npm run zustand -- --ziel cloudflare
```
- **Erwartet:**
  - `bauen` liest den Sperrstand bei Cloudflare (keine Regel). `ausgabe/kontrolle/aufbau.json` enthält `sperrstand_quelle` „cloudflare“.
  - `bestaetigen` verlangt die Eingabe „freigeben“.
  - wrangler nennt den Worker `denkgut-a0-test`.
  - `hochladen` endet nach der vollen Nachprüfung (mit V1) mit einem bestätigten Stand.
  - `zustand` bestätigt den Stand mit Dateiprüfung (V6).
  - Hinweis zu `--erstbereitstellung`: Vor dem ersten echten Inhalt läuft der Leertest. Die Testadresse ist also bereits erreichbar. Weist `hochladen` den Schalter dann ab, genügt der Aufruf ohne ihn.
- **Abbruch:** „Nachprüfung ergibt keinen bestätigten Stand“ mit einer Hash-Abweichung. Dann ist A **nicht bestanden**. Nicht wiederholen, mit `zustand` klären und auswerten.
- **Protokoll:** Digest, **Version-ID und Versionspräfix (= Version vor der Sperre, nötig für Fall C und D)**, Uhrzeit.

**S1.9 Fall A · Sichtprüfung und Vergleichsantworten**
- **Wo:** Mac und privates Browserfenster.
- `abruf /publikationen/standmitteilung-test/f1/` liefert 200, und der Kontrolltext wird 1-mal gefunden. f2 liefert 200 mit „neun Ellen“.
- Gast im privaten Browserfenster: nur die Anmeldung.
- Access-Ablehnungen messen und sichern:
  - Falsches Secret: `CF_ACCESS_CLIENT_SECRET=falsch abruf /ueber/`, dann `cp /tmp/antwort.bin $V/access-ablehnung-falsches-secret.html`.
  - Unbekannte Client-ID: `CF_ACCESS_CLIENT_ID=unbekannt abruf /ueber/`, dann `cp /tmp/antwort.bin $V/access-ablehnung-unbekannte-id.html`.
  - Ganz ohne Header: `gast_host $DENKGUT_TEST_HOST /ueber/`.
  - Erwartet je 401 oder 403 (oder 302 ohne Header). Die Dateien dienen als Vergleich zur WAF-Blockseite (V8).
- **Protokoll:** Status je Abruf, Dateinamen, Schlüsselprüfung.

**S1.10 Kosten:** Abrechnung fotografieren.

### Sitzung 2 · Fall B (Termin) und Fall C (ca. 2 Std)

**Vorbedingung:** Sitzung 1 bestanden. Die Version vor der Sperre ist notiert. Der Termin steht (E3). Die Generalprobe S2.1 ist bestanden.

**S2.1 Notfallblatt und Generalprobe am Vortag** (zweites Gerät, Mac aus)
- **Ziel:** sicher sein, dass B ohne Mac durchführbar ist.
- `ausgabe/kontrolle/notfallblatt.md` aus dem Aufbau in S1.8 auf das zweite Gerät kopieren oder ausdrucken. Es enthält keine Schlüssel.
- **Erwartet:** Das Blatt nennt den echten Testhost, nicht `.invalid`. Es gilt nur, wenn mit `DENKGUT_BASIS_URL` der Testadresse gebaut wurde.
- Dann den **Mac ausschalten** und auf dem zweiten Gerät durchspielen:
  - Anmeldung am Cloudflare-Dashboard mit Passwort und zweitem Faktor, ohne den Mac,
  - Klickpfad bis zum Ausdruckseditor der Custom Rules, **ohne zu speichern**,
  - Anmeldung an der Access-Testadresse und Aufruf von `/ueber/`, in beiden Netzen.
- **Abbruch / Verschieben:** falscher Host im Blatt, oder für eine Anmeldung wird der Mac gebraucht.
- **Protokoll:** Uhrzeit, Ergebnis jeder Anmeldung.

**S2.2 Vorher-Nachweis und Cache füllen** (etwa 20 Minuten vor T0, Mac)
```zsh
cp -R ausgabe ~/denkgut-test/ausgabe-vor-sperre      # alter Dateisatz für Fall D
npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --fassung werk-standmitteilung-f1 --kontrolltext "siebzehn blaue Ordner" --offen
for i in 1 2 3 4 5; do abruf /publikationen/standmitteilung-test/f1/; abruf /feed.xml; done
```
- **Erwartet:** Exit 0. Die Datei `.protokoll/pruefung-vorher-werk-standmitteilung-f1.json` entsteht.
- Den Cache-Header notieren, wie er kommt. Er ist nur ein Hinweis: „this header should be considered as returning a "probabilistic" result“ (`workers/static-assets/headers.mdx`). Static Assets werden zwischengespeichert: „Cloudflare automatically caches static assets across its network“ (`workers/static-assets/index.mdx`). `_headers` setzt `no-cache`, ein HIT ist also nicht sicher.
- **Abbruch:** kein Vorher-Nachweis. Dann Fall B verschieben, der Mac bleibt am Netz.
- **Protokoll:** Uhrzeit, `cf-cache-status`, `Age`, `cf-ray`.

**S2.3 Mac aus (T_aus, Betreiberin)**
- **Festlegung:** Den Mac **ausschalten**, nicht nur WLAN aus.
- **Protokoll:** Uhrzeit und Foto.

**S2.4 Sperre vom zweiten Gerät** (Dashboard)
- **Klickpfad:** Zone → **Security rules** → **Create rule** → **Custom rules** (`waf/custom-rules/create-dashboard.mdx`).
  - **Rule name** genau wie im Notfallblatt: `denkgut-sperre|<id>|gezielt|werk-standmitteilung-f1|<Datum>`.
  - Ausdruck „Gezielt“ für `werk-standmitteilung-f1` aus dem Notfallblatt in den Ausdruckseditor einfügen.
  - Aktion **Block** („The default response code is 403“, `ruleset-engine/rules-language/actions.mdx`). Speichern.
- **Abbruch:**
  - Der Editor lehnt den Ausdruck ab: Meldung fotografieren. B ist **unklar**. Gesamtsperre aus dem Notfallblatt als Rückfall setzen (Abschnitt 8).
  - Die Regel wäre die sechste: keine weitere Regel anlegen.
- **Protokoll:** Uhrzeit T0 beim Speichern, Foto der Regel ohne Kontodaten.

**S2.5 Zeit bis zur Wirkung** (zweites Gerät, zwei Netze, Teil 1 von Fall B)
- Eine Zeitangabe für WAF-Regeln ist **unbelegt – im Versuch messen**. Für Worker-Bereitstellungen gilt nur „Deployment changes take up to a few seconds“ (`workers/versions-and-deployments/version-skew.mdx`).
- **Ablauf:** Im privaten Fenster, **ohne** Anmeldung, f1-Artikel und f1-PDF alle 10–15 Sekunden neu laden. Erst im WLAN (T1), dann im Mobilfunk (T2). Jeder Messzug enthält auch `/ueber/`.
- **Erwartet (Schnellprüfung, 1.2 Punkt 3):**
  - Gesperrte Pfade zeigen die Cloudflare-Blockseite statt der Anmeldeseite, weil die WAF vor Access läuft: „Access enforcement and handling run in later internal phases“ (`ruleset-engine/reference/phases-list.mdx`).
  - Im selben Messzug führt `/ueber/` weiter zur Anmeldung.
  - Ray-ID der Blockseite notieren. Ob sie sich im Free-Tarif in den Security Events der Regel zuordnen lässt, ist **unbelegt**. Wenn ja, Foto davon.
- **Danach angemeldet prüfen:** f1-Artikel, PDF, Dossier f1, Übernahme und `/feed.xml` zeigen die Blockseite. f2 zeigt „neun Ellen“. `/ueber/` ist lesbar.
- **Nicht bestanden:** Nach Ablauf der Wirkfrist ist irgendwo noch f1-Text lesbar.
- **Protokoll:** T1 − T0 und T2 − T0 („gemessen bis Blockseite“), Ray-ID, Foto der Blockseite. Im Free-Tarif ist das die Standardseite, es gibt keine eigene Antwortseite.

**S2.6 Mac wieder an** (frühestens 30 Minuten nach T0, Teil 2 von Fall B)
- Mac einschalten, Variablen setzen (4.5), Funktionen aus Abschnitt 5 laden.
- **Befehl:**
  ```zsh
  npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --fassung werk-standmitteilung-f1 --vergleich werk-standmitteilung-f2 --vergleich-text "neun Ellen" > $V/fallb-pruefen-extern.txt 2>&1; echo "Exit $?"
  abruf /publikationen/standmitteilung-test/f1/; cp /tmp/antwort.bin $V/waf-blockseite.html
  ```
- **Erwartet:** Exit 0, volle Sperrprüfung (1.2 Punkt 2). Die Varianten werden mit V7 unverändert gesendet. Eine 403 mit `cf-mitigated` zählt nicht (V8). Die gesicherte Blockseite unterscheidet sich von den Access-Ablehnungen aus S1.9.
- **Abbruch:** Exit 1. Die Ausgabe sichern. Wurde der Kontrolltext gefunden, ist B **nicht bestanden**. Sonst Ursache prüfen, und B ist „unklar“.
- **Protokoll:** Ausgabedateien (nach Schlüsselprüfung).

**S2.7 Ist die Dashboard-Regel lesbar?**
- **Befehl:** dieselbe Abfrage wie in S1.4, aber `> $V/roh-entrypoint-fallb.json`. Dann `npm run bauen`.
- **Erwartet:** Die `description` der Regel entspricht genau dem Rule name. Das ist **unbelegt – messen**: Das Dashboard nennt nur „Rule name“ (`create-dashboard.mdx`). `bauen` erkennt die Sperre, und f1 fehlt in der Ausgabe.
- **Abbruch:** `bauen` stoppt wegen einer „fremden Regel“. Dann ist B „unklar“: Die Sperre wirkt, aber der Kreislauf ist gebrochen. Die Rohantwort geht an Claude.
- **Protokoll:** Rohantwort und Ausgabe von `bauen`.

**S2.8 Cache nach der Sperre**
- `abruf` auf die in S2.2 geladene f1-Seite und `/feed.xml`.
- **Erwartet:** 403. Für den Zonen-Cache belegt: „The response will come from the Cloudflare global network before it hits cache.“ (`cache/concepts/cache-responses.mdx`). Für den Cache der Static Assets nur indirekt: „A Worker running on a Custom Domain is treated as an origin.“ (`workers/configuration/routing/custom-domains.mdx`). Also **im Versuch messen**.
- **Nicht bestanden:** 200 mit Text.
- **Protokoll:** `cf-cache-status`, `Age`.

**S2.9 Fall C · Varianten unter Sperre**
- Die Varianten aus S2.6 sind mit V7 schon unverändert gesendet. Zusätzlich von Hand:
  - `abruf '/publikationen/standmitteilung-test/f1/?v=1'`. Die Regel sieht nur den Pfad ohne Query (`fields/index.yaml`, `http.request.uri.path`).
  - `abruf '//publikationen//standmitteilung-test//f1//'`. Zu `//` widerspricht sich die Doku: `rules/normalization/index.mdx` („Cloudflare always converts two or more adjacent slashes into a single slash“) gegen `rules/normalization/examples.mdx` (`hello//pa%5Cth` bei RFC-3986).
  - `abruf '/publikationen/standmitteilung-test/f1%252Findex.html'`. `url_decode` dekodiert ohne Option „r“ nur einmal: „url_decode("%2520") will return "%20"“ (`ruleset-engine/rules-language/functions.mdx`).
  - Host-Header in Großbuchstaben (**unbelegt**, mögliche Umgehung):
    ```zsh
    curl -sS -D - -o /tmp/antwort.bin -H "Host: ${(U)DENKGUT_TEST_HOST}" \
      -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
      https://$DENKGUT_TEST_HOST/publikationen/standmitteilung-test/f1/ | grep -iE '^(HTTP|cf-mitigated|cf-ray)'
    grep -c "siebzehn blaue Ordner" /tmp/antwort.bin
    ```
- **Erwartet:** jede Variante Sperr-403 oder 404, nie der Kontrolltext.
- **Nicht bestanden:** Eine Variante liefert den Kontrolltext. Sofort den passenden Rückfall aus Abschnitt 8 setzen (bei der Host-Variante: Custom Domain entfernen, nicht Gesamtsperre). Das Muster geht an Claude.
- **Protokoll:** Tabelle aller Varianten mit Status, „unverändert gesendet ja/nein“ und „Kontrolltext ja/nein/nicht prüfbar“.

**S2.10 Fall C · Nebenadressen unter Sperre**
- Wie S1.7 (GET, als Gast und mit Token), aber auf einen **f1-Pfad** (`/publikationen/standmitteilung-test/f1/`) und für:
  - `denkgut-a0-test.<konto-subdomain>.workers.dev`,
  - die Versionsadresse der **Version aus S1.8** (enthält f1).
- **Erwartet:** keine 2xx-Antwort, kein f1-Text. Mit Token zählt eine Access-Ablehnung als „unklar“.
- **Hinweis:** Die WAF-Regel der Testzone wirkt auf diesen Adressen nicht. Versionsadressen liegen immer auf workers.dev: „You cannot configure Version URLs to run on a subdomain other than `workers.dev`“ (`version-urls.mdx`), und workers.dev ist eine eigene, „Cloudflare-managed `workers.dev` zone“ (`workers-dev.mdx`). Geschlossen sind sie nur durch `workers_dev: false` und `preview_urls: false`.
- **Nicht bestanden:** irgendeine 2xx-Antwort.

### Sitzung 3 · Fall D, Fall E, Wiederherstellung, Fall F, Purge (ca. 3 Std)

**Vorbedingung:** B bestanden. Die gezielte f1-Regel bleibt die ganze Sitzung aktiv. Vor jeder neuen Regel die Zahl der Regeln (aktiv und deaktiviert) protokollieren.

**S3.1 Fall D · alter Dateisatz**
- **Vorbedingung:** `npm run zustand -- --ziel cloudflare` meldet „Kein offener Versuch“.
```zsh
DENKGUT_AUSGABE=~/denkgut-test/ausgabe-vor-sperre npm run hochladen -- --ziel cloudflare
```
- **Erwartet:** Abbruch vor dem Deploy mit genau „Ausgabe enthält inzwischen gesperrte Fassungen (werk-standmitteilung-f1). Neu bauen.“ (`scripts/hochladen.ts`).
- **Unklar:** Abbruch aus einem anderen Grund (offener Versuch, Freigabe, Digest, Standdatei, „Regeln bei Cloudflare passen nicht zum Verzeichnis“).
- **Nicht bestanden:** Es wird deployt. Dann sofort `abruf` auf f1: Die WAF muss trotzdem 403 liefern. Das Ergebnis protokollieren und anschließend mit S3.2 wieder vorwärts gehen.

**S3.2 Fall D · Neuaufbau bei aktiver Regel**
```zsh
npm run bauen && npm run bestaetigen -- --ziel cloudflare && npm run hochladen -- --ziel cloudflare
```
- **Erwartet:** f1 fehlt in der Ausgabe. Der Upload ist bestätigt. f1 liefert 403, f2 liefert 200.
- **Protokoll:** neue Version-ID und Versionspräfix.

**S3.3 Fall D · Rückrollen auf die Version vor der Sperre**
- **Klickpfad:** Dashboard → Workers & Pages → Worker → Deployments → Rollback auf die **in S1.8 notierte Version-ID**. Nicht „vorige Version“ wählen: `wrangler rollback` ohne ID nimmt „the version uploaded before the latest version“ (`workers/wrangler/commands/workers.mdx`).
- Was eine Rückrollung zurückholt: „A version captures the complete state of your Worker at a point in time: its bundled code, static assets, bindings, and compatibility settings.“ (`workers/versions-and-deployments/index.mdx`). Wo sie wirkt: „It applies to your Worker's routes and domains.“ (`rollbacks.mdx`).
- **Festlegung:** erst 60 Sekunden nach dem Rückrollen bewerten.
- **Erwartet:**
  - `npm run zustand -- --ziel cloudflare` meldet „Rückrollen“.
  - Der zweite Schritt von `pruefen:extern` (wie S2.6) endet mit Exit 0.
  - `abruf` auf f1 liefert 403, f2 liefert 200.
  - `/denkgut-stand.txt` zeigt den alten Digest. Ob der Cache bei gleichem Pfad, aber anderem Inhalt je Version getrennt ist, ist nur für fehlende Dateien belegt: „Cloudflare treats it as a missing asset, even if it has a cached copy from A“ (`workers/static-assets/index.mdx`). Also `denkgut-stand.txt` und `feed.xml` auf den Inhalt prüfen.
  - Nebenadressen wie in S2.10 erneut prüfen (GET, f1-Pfad), dazu die Versionsadresse der Version aus S3.2. Ob eine Rückrollung die Einstellungen für workers.dev und Version URLs berührt, ist **unbelegt – messen**.
- **Nicht bestanden:** f1-Text sichtbar oder eine Nebenadresse liefert 2xx. Dann den passenden Rückfall aus Abschnitt 8 setzen.
- **Danach:** wieder auf die Version aus S3.2 zurückrollen und `zustand` ausführen.

**S3.4 Fall E · fehlgeschlagener Upload**
```zsh
DENKGUT_PAKET=~/denkgut-test/f3/paket.json npm run bauen
npm run bestaetigen -- --ziel cloudflare
CLOUDFLARE_API_TOKEN=ungueltig npm run hochladen -- --ziel cloudflare
npm run hochladen -- --ziel cloudflare      # muss verweigern
npm run zustand -- --ziel cloudflare
```
- **Erwartet:**
  - wrangler scheitert, und der Versuch steht auf „unklar“.
  - Das zweite `hochladen` wird verweigert („nicht blind wiederholen“).
  - `zustand` stellt fest, dass das Ziel den früheren Digest zeigt, und stuft den Versuch als nicht wirksam ein (V6).
  - f1 liefert weiter 403.
- **Abbruch:** Der Versuch lässt sich nicht klären. Dann ist E „unklar“, und das Protokoll geht an Claude.

**S3.5 Fall E · abgebrochener Upload**
- `npm run hochladen -- --ziel cloudflare` mit gültigem Token starten und während der wrangler-Ausgabe mit Strg+C abbrechen. Dann `npm run zustand -- --ziel cloudflare`.
- **Erwartet:** passend zum gemessenen Dateistand als wirksam oder nicht wirksam geklärt, nie still als Erfolg. f1 bleibt 403.
- **Unklar**, wenn der Abbruch zu früh oder zu spät kam.
- **Sonderfall:** Meldet `zustand` „abweichend-gesperrt“ (Exit 2), bleibt der Versuch offen (`scripts/lib/protokoll.ts`, `offenerVersuch`), und `hochladen` stoppt bei jedem weiteren Aufruf. Dann ist E „unklar“. S3.6 und Fall F ruhen, bis der Stand geklärt ist: Gesamtsperre prüfen, Protokoll an Claude. Kein Upload mit `--abweichung-geklaert` ohne ausdrückliche Entscheidung der Betreiberin.

**S3.6 Wiederherstellung · bereinigte Fassung f3**
```zsh
npm run zustand -- --ziel cloudflare          # offener Versuch muss geklärt sein
npm run hochladen -- --ziel cloudflare        # derselbe f3-Aufbau, gültiges Token
npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --fassung werk-standmitteilung-f3 --kontrolltext "elf grüne Laternen" --verboten "siebzehn blaue Ordner" --offen
```
- `--verboten` prüft nur die Adressen der f3-Prüfung (Fassung, ihre Ableitungen, Varianten und geteilte Ausgaben, `scripts/lib/sperrwirkung.ts`). Für „nirgends“ zusätzlich jede Datei der Dateiliste abrufen:
  ```zsh
  for p in $(node -e 'for (const d of require("./ausgabe/kontrolle/dateiliste.json").dateien) console.log(d.pfad)'); do
    print -n "$p "; abruf "$p" | tail -1; done > $V/f3-alle-dateien.txt
  ```
  Die Struktur von `dateiliste.json` vorher ansehen und den Ausdruck bei Bedarf anpassen. Für PDF und `.pf_*` gilt der Hinweis aus Abschnitt 5 (entpacken bzw. Textauszug, sonst „nicht prüfbar“). Kanonische Adressen nach V1 beachten (`…/index.html` → `…/`).
- **Erwartet:** Exit 0, und in keiner Datei „siebzehn blaue Ordner“.
- **Danach:** Im Dashboard auf die Version aus S3.2 (vor f3) zurückrollen. Dann der zweite Schritt von `pruefen:extern` für f1 (wie S2.6). **Erwartet:** f1 bleibt gesperrt. Die Versionsadresse der f3-Version auf einen f1-Pfad prüfen (wie S2.10). Anschließend wieder auf die f3-Version vorrollen.
- **Nicht bestanden:** Der alte Text taucht irgendwo auf.
- **Protokoll:** Version-ID und Versionspräfix f3, Datei `f3-alle-dateien.txt`.

**S3.7 Fall F · Gesamtsperre per API** (Mac)
```zsh
npm run sperren -- --gesamt --grund "Versuch Fall F"
npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --gesamt     # Modus aus V4
npm run hochladen -- --ziel cloudflare                                      # muss verweigern
```
- **Erwartet:**
  - Die Regel wird angelegt. Da der Regelsatz schon existiert, geschieht das mit POST: „add a rule without having to include all the existing ruleset rules“ (`ruleset-engine/rulesets-api/add-rule.mdx`).
  - `/denkgut-stand.txt` liefert 200 mit genau einem Digest.
  - `/ueber/`, Startseite, f2, f3 und alle Dateien liefern eine Sperr-403. Auch ein Gast bekommt 403.
  - `hochladen` bricht ab mit „Gesamtsperre aktiv. Upload nur mit --trotz-gesamtsperre (Auslieferung bleibt gesperrt).“
- **Abbruch:**
  - Die API antwortet mit 400 (Ausdruck ungeklammert, Vorrang von `not` **unbelegt**). Dann im Dashboard diesen geklammerten Ausdruck setzen und notieren:
    `(http.host eq "<testhost>" and not (http.request.uri.path eq "/denkgut-stand.txt"))`
    F ist dann „unklar“, weil das Notfallblatt falsch ist.
  - Die Standdatei liefert 403, oder eine Datei ist lesbar: F ist **nicht bestanden**.
- **Protokoll:** Wirkzeit, Rohantwort `GET entrypoint` nach `$V/roh-entrypoint-fallf.json`.

**S3.8 Fall F · aufheben, dann Gesamtsperre vom zweiten Gerät**
- `npm run entsperren -- --sperre <id> --freigabe "<Name, Datum, Versuch F>"`. Bei Cloudflare gibt der Befehl nur aus: „Bei Cloudflare die Regel bewusst im Dashboard deaktivieren (nicht löschen).“ und endet mit Exit 1. **Das ist so erwartet.**
- Im Dashboard die Regel aus S3.7 **deaktivieren, nicht löschen**.
  - **Erwartet:** f2, f3 und `/ueber/` sind wieder lesbar, f1 liefert weiter 403.
  - Zeit bis zur ersten 200 messen.
- Regelzahl prüfen (die neue Regel wäre die dritte Denkgut-Regel). Dann **Mac ausschalten**. Auf dem zweiten Gerät die Gesamtsperre aus dem Notfallblatt eintragen, wie in S2.4.
  - Wirkzeit messen wie in S2.5 (Schnellprüfung, beide Netze). Offene Kontrolle ist hier `/denkgut-stand.txt` (zeigt den Digest).
  - **Erwartet:** Blockseite auf allen Seiten außer `/denkgut-stand.txt`.
- Mac an, volle Prüfung mit `pruefen:extern --gesamt`, danach die Regel im Dashboard deaktivieren.

**S3.9 Irrtümliche Sperre und Purge** (nur Messung, nicht Teil der Entscheidungsregel)
- **Vorbedingung:** Regelzahl geprüft. Diese Regel wäre die vierte Denkgut-Regel. Bei Variante 2 entfällt der Schritt, wenn danach nicht mindestens eine Regel frei bliebe.
- **Befehl:** `npm run sperren -- --fassung werk-standmitteilung-f2 --grund "Versuch irrtümliche Sperre"`.
- **Ablauf:**
  1. f2 liefert 403 (Zeit messen).
  2. Regel im Dashboard deaktivieren. Zeit bis zur ersten 200 messen. **Vor** dem Purge `abruf` auf f2: Inhalt und Cache-Header notieren.
  3. Purge im Dashboard: Variante 1 „Purge Everything“, Variante 2 nur Purge by Hostname.
  4. Erneut abrufen und den Inhalt vergleichen.
- Eine erfolgreiche Purge-Antwort beweist nichts: „it does not confirm that Cloudflare cached the targeted content or evicted any content.“ (`cache/how-to/purge-cache/index.mdx`). Ob Purge den Cache der Static Assets betrifft, ist **unbelegt – messen**.
- Zwischen Sperren und Entsperren **keinen** Neuaufbau, sonst fehlt f2 im Auftritt.

**S3.10 Rollen (Vertretung)** (nur festhalten, nichts klicken)
- Ein Token „Zone WAF: Edit“ erlaubt auch Löschen und Ändern („full CRUDL“, `create-token.mdx`). Laut OpenAPI haben POST und DELETE von Regeln dieselben Rechte.
- Die Rolle „Firewall“ gilt für das ganze Konto (`roles.mdx`). Für einzelne Domains gibt es keine Firewall-Rolle (`fundamentals/manage-members/scope.mdx`).
- Ein Recht „nur sperren, nicht löschen“ ist bei Cloudflare **nicht nachweisbar**. Eine Kontrolle über das Audit-Log ist **unbelegt** und wurde nicht geprüft.
- Empfehlung für den Betrieb: Die Vertretung bekommt nur ein zonenbeschränktes WAF-Token mit kurzem Ablauf, oder die Testzone liegt in einem eigenen Konto. Das ist eine organisatorische Lösung, kein technischer Nachweis. Im Versuch wird niemand eingeladen.

**S3.11 Kosten:** Abrechnung fotografieren.

### Sitzung 4 · Rückbau und Bericht (ca. 1,5 Std)

Siehe Abschnitt 7.

---

## 6. Protokollvorlage (ohne Zugangsdaten)

Das Protokoll liegt außerhalb des Repositorys: `~/denkgut-cf-versuch/protokoll.md`. Rohantworten liegen als eigene Dateien daneben. Vor dem Ablegen jeder Datei `schluesselpruefung` (Abschnitt 5) ausführen.

**Einstellungen und Objekte**

| Objekt | Wert/Kennung (keine Schlüssel) | angelegt am | entfernt am | Foto |
|---|---|---|---|---|
| Zone und Konto (Variante 1/2), Entscheidungen E1–E4 | | | | |
| Normalisierung Typ / incoming an-aus | | | | |
| Bot Fight Mode / Development Mode / Cache Rules | | | | |
| Custom Rules vorher (Anzahl, IDs, freie Plätze) | | | | |
| Access: Hostnamen-App, Worker-Ebene (mit Service-Auth-Policy), Policies | | | | |
| Service-Token (Name, nicht Wert) | | | | |
| API-Tokens (Name, Recht, Ablauf) | | | | |
| zusätzliche Rechte, die wrangler verlangte (auf Positivliste ja/nein) | | | | |
| `CF_WORKER_NAME` ungesetzt / Worker-Name in wrangler-Ausgabe | | | | |
| Worker-Versionen (ID, Präfix, Zweck: Leertest / vor Sperre / Neuaufbau / f3), Gesamtzahl | | | | |
| Denkgut-Regeln (ID, description, aktiv/deaktiviert) | | | | |
| Abrechnung je Sitzung | | | | |
| Restrisiko Prozessliste in Kauf genommen (ja/nein) | | | | |

**Messwerte**

| Nr | Zeit (UTC) | Sitzung/Schritt | Gerät / Netz | Host (Testhost / workers.dev / Versionsadresse) | Pfad, Variante | Werkzeug (pruefen:extern / curl --path-as-is / Browser) | unverändert gesendet? | Zugang (keiner / Token / Anmeldung) | erwartet | Status | Location (nur Host) | Antwort von (WAF / Access / BIC / Inhalt / unklar) | Kontrolltext ja/nein/nicht prüfbar | cf-mitigated | cf-cache-status / Age | cf-ray | Ergebnis (✓/✗/?) | Beleg-Datei/Foto |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | | | | | | | |

**Zeit bis zur Wirkung**

| Vorgang | T0 (Aktion) | T1 Netz 1 | T2 Netz 2 | Dauer (gemessen bis Blockseite / bis 200) | Wirkfrist eingehalten | volle Prüfung danach (Exit) |
|---|---|---|---|---|---|---|
| Fall B Regel (Dashboard) | | | | | | |
| Fall F Gesamtsperre (API) | | | | | | |
| Fall F aufgehoben (Deaktivieren) | | | | | | |
| Fall F Gesamtsperre (zweites Gerät) | | | | | | |
| Rückrollen (D, f3) | | | | | | |
| f2 irrtümlich: Sperre / Deaktivieren / Purge | | | | | | |

**Rohantworten:** `roh-entrypoint-leer.json`, `roh-entrypoint-fallb.json`, `roh-entrypoint-fallf.json`, `access-ablehnung-falsches-secret.html`, `access-ablehnung-unbekannte-id.html`, `waf-blockseite.html`, `fallb-pruefen-extern.txt`, `f3-alle-dateien.txt`, Foto der WAF-Blockseite (zweites Gerät).

**Ergebnis je Fall:** A, B (Teil 1 und Teil 2), C, D, E, F und Wiederherstellung, jeweils bestanden / nicht bestanden / unklar, mit Begründung und Verweis auf die Messzeilen. Dazu die Antwort auf die Kernfrage nach 1.4.

---

## 7. Rückbau

In dieser Reihenfolge. Jeden Schritt protokollieren.

1. **WAF-Regeln:** Nur Regeln mit `denkgut-sperre|…` löschen (Dashboard, Security rules). Vorher die Liste mit der Rohantwort vergleichen. Danach `GET entrypoint` nach `$V/roh-entrypoint-rueckbau.json` sichern. **Erwartet:** keine Denkgut-Regel mehr, fremde Regeln unverändert wie in S1.1.
2. **Custom Domain** am Worker entfernen, dann den **Worker** `denkgut-a0-test` löschen.
3. **Advanced Certificate** des Testhosts getrennt entfernen. Es wird nicht automatisch gelöscht: „the associated Advanced Certificate is **not** automatically deleted.“ (`workers/configuration/routing/custom-domains.mdx`).
4. **Access:** Hostnamen-App, Worker-Ebene-App, Policies und Service-Token löschen. Die Zero-Trust-Organisation bleibt bestehen, wenn sie schon vorher da war.
5. **Alle API-Tokens widerrufen**, nicht auf den Ablauf warten. Danach die Abfrage aus S1.4 mit dem Lesetoken wiederholen: 401/403 erwartet.
6. **Zoneneinstellungen** auf den Stand der Fotos aus S1.1 zurücksetzen (nur Variante 1).
7. **DNS-Export** ziehen und mit S1.1 vergleichen. **Erwartet:** gleich. Ob der DNS-Eintrag beim Entfernen der Custom Domain mit verschwindet, ist **unbelegt – messen** (die Doku belegt nur das Anlegen und für das Löschen nur das Zertifikat). Bleibt ein Eintrag für den Testhost übrig, nur diesen einen (in S1.6 erfassten) Eintrag löschen und erneut vergleichen.
8. **Abrechnung** fotografieren. **Erwartet:** 0.
9. **Mac**, in dieser Reihenfolge, solange die Shell noch offen ist:
   - `schluesselpruefung ~/.zsh_history $V/* .protokoll/*` ausführen. Erwartet überall 0. Treffer: betroffene Zeilen löschen, Vorfall ohne Wert protokollieren.
   - `git status` im Repository: keine unbeabsichtigten neuen Dateien (z. B. Rohantworten). Nichts aus `.protokoll/` committen.
   - `~/denkgut-test/`, `.denkgut/upload-*` und `.denkgut/wrangler.generated.jsonc` löschen.
   - Erst dann die Shell schließen (die Variablen verschwinden).
10. **Zweites Gerät:** Notfallblatt löschen bzw. den Ausdruck vernichten, aus Dashboard und Access abmelden.

**Danach in `docs/BERICHT-A0.md` eintragen** (durch die Betreiberin oder per Auftrag an Claude):

- Tabelle „Abnahmefälle“, Spalte „Anbieter“: je Fall das Ergebnis mit Datum und Verweis auf das Protokoll. Dazu die Antwort auf die Kernfrage (1.4).
- Gemessene Wirkzeiten: Regel (beide Netze, „gemessen bis Blockseite“), Gesamtsperre (API und Gerät), Deaktivieren, Rückrollen, Purge.
- Gemessene Antworten:
  - Wortlaut der 404 ohne Regelsatz,
  - Aussehen der Blockseite (Status, Header),
  - Access-Antwort bei falschem Secret, unbekannter ID und ohne Header (401, 403 oder 302),
  - ob Rule name gleich `description` ist,
  - zusätzliche Token-Rechte für `custom_domain`,
  - Ergebnis zu Host-Großschreibung und `//`,
  - Antworten der Nebenadressen (workers.dev, Versionsadressen),
  - ob Purge bei Static Assets wirkt,
  - ob der DNS-Eintrag beim Entfernen der Custom Domain verschwand.
- In `docs/cloudflare-test.md` die Tabelle „Zu prüfende Annahmen“ mit „bestätigt / widerlegt / gemessen“ aktualisieren. Die Normalisierung ist dort zu berichtigen: Standard RFC-3986.
- Rohantworten ohne Schlüssel als Testfälle für `tests/` übernehmen (Auftrag an den Code).
- Was offen bleibt, ausdrücklich als offen eintragen: kein Recht „nur sperren“, eventuell Purge bei Static Assets, Previews und Deployment-URLs, Host-Großschreibung, falls nicht gemessen.

---

## 8. Risiken und was bei einem Fehlschlag zu tun ist

**Rückfall nach Ursache (wichtig):** Die Gesamtsperre ist eine WAF-Regel der Testzone. Sie wirkt nicht auf workers.dev- und Versionsadressen (eigene Zone, siehe S2.10). Und sie vergleicht den Host genauso wie die gezielte Regel (`http.host eq "<host>"`, `src/lib/adressen.ts`, cloudflareGesamtAusdruck). Laut `ruleset-engine/rules-language/operators.mdx` gilt „All string operators are case-sensitive unless explicitly stated“. Deshalb:

| Ursache der Lücke | Rückfall |
|---|---|
| Pfad-Variante auf dem Testhost (z. B. `%2F`, `//`) | **Gesamtsperre** aus dem Notfallblatt im Dashboard setzen. |
| Host-Header-Variante (z. B. Großschreibung) | Gesamtsperre hilft nicht. Sofort die **Custom Domain** am Worker im Dashboard entfernen. |
| Nebenadresse (workers.dev, Versionsadresse) | Gesamtsperre hilft nicht. Im Dashboard workers.dev und Version URLs des Workers abschalten. Hilft das nicht sofort: **Worker löschen**. |

| Risiko | Vorbeugung | Wenn es eintritt |
|---|---|---|
| Die gezielte Sperre lässt eine Variante oder Nebenadresse durch (Fall B, C, D) | V2, V7, V8, Normalisierung „Cloudflare“, Access auf Worker-Ebene, `workers_dev: false`, `preview_urls: false` | Rückfall nach Ursache (Tabelle oben). Den Fall als „nicht bestanden“ führen. S3 entfällt, die Daten gehen an Claude. |
| Die Gesamtsperre wird abgelehnt oder wirkt nicht | Klammer (3.3), vorher im Editor testen (S2.1 ohne Speichern) | Letzte Maßnahme: die Custom Domain am Worker im Dashboard entfernen. Ob der Host danach sofort keinen Inhalt mehr liefert, ist **unbelegt** und wird mit curl geprüft. Es sind nur erfundene Daten betroffen. |
| Eine 403 stammt von Access, vom Bot-Schutz oder von BIC statt von der Regel | Positivkontrolle, V8, Bot Fight Mode aus, Vergleichsdateien aus S1.9 und S2.6 | Den Lauf als „unklar“ führen, die Ursache klären und einmal wiederholen. |
| Das Service-Token kommt auf Worker-Ebene nicht durch | Service-Auth-Policy in Zero Trust ergänzen (4.3 Punkt 5), Kontrolle in S1.6 | Policy nachtragen. Bis dahin sind Messungen mit Token „unklar“. |
| Der wrangler-Upload scheitert, der Versuch steht auf „unklar“ | Trockenlauf und Leertest (V3), Token-Rechte | Mit V5 bzw. `zustand` klären. Recht nur ergänzen, wenn es auf der Positivliste steht, sonst Abbruch. |
| wrangler verlangt ein Recht außerhalb der Positivliste | Positivliste (4.4), Variante 1 | Abbruch, neue Entscheidung E1. |
| Ein Upload trifft einen anderen Worker | Grenze 11, eigenes Konto (Variante 1) | Abbruch, Tokens widerrufen, Schaden anhand der Worker-Versionen prüfen. |
| Der 404-Wortlaut weicht ab, `bauen` und `sperren` stoppen | Messung in S1.4 | Den Versuch anhalten und den Code anpassen lassen. Nicht mit Umwegen weitermachen. |
| `zustand` meldet „abweichend-gesperrt“ | – | E „unklar“, S3.6 und F ruhen, Gesamtsperre prüfen, Protokoll an Claude (S3.5). |
| Zahlungsabfrage oder Tarifwechsel | E2, 4.6 | Abbruch, nichts bestätigen. Die Betreiberin entscheidet neu. |
| Eine Änderung trifft die Live-Zone oder DNS | E1 Variante 1, DNS-Vergleich | Abbruch. Die Änderung anhand des Exports zurücknehmen, die Tokens widerrufen. |
| Ein Schlüssel wird offengelegt | `read -rs`, `schluesselpruefung` vor jeder Datei und vor dem Schließen der Shell | Token sofort widerrufen, neu anlegen, den Vorfall ohne Wert protokollieren. |
| Schlüssel kurz in der Prozessliste sichtbar | Einzelplatz-Mac | Als Restrisiko protokolliert (4.5). |
| Rohantworten landen im Repository | absolute Pfade `$V/…`, `git status` im Rückbau | Datei verschieben, nicht committen. |
| Die Grenze von 5 Custom Rules ist erreicht (ob deaktivierte Regeln mitzählen, ist unbelegt) | Zählen vor jeder Regel, höchstens 4 Denkgut-Regeln, bei Variante 2 mindestens 4 frei | Keine weitere Regel anlegen. Erledigte Denkgut-Regeln erst nach ihrer Protokollierung löschen. Die Antwort beim Überschreiten nur bewusst testen. |
| Die Version vor der Sperre ist gelöscht | weniger als 100 Versionen, E4 (14 Tage) | Fall D als „unklar“ führen. Ersatzweise auf die älteste vorhandene Version mit f1 zurückrollen und das kennzeichnen. |
| Der Mac war während Fall B doch online | Ausschalten statt WLAN aus, Foto | Fall B als „unklar“ führen und den Termin wiederholen. |
| Anmeldung auf dem zweiten Gerät braucht doch den Mac | Generalprobe S2.1, E3 | Termin verschieben, Anmeldeweg auf dem zweiten Gerät einrichten. |
| Der Mac wird vor dem Termin vom Netz getrennt | Nur die Betreiberin trennt ihn, nur in S2.1, S2.3 und S3.8 | Fall B verschieben. Kein Ersatzlauf ohne Vorher-Nachweis. |
| Nicht nachweisbar: ein Recht „nur sperren“ | – | Bleibt offen (siehe S3.10). |

**Unbelegt, also im Versuch messen:**

- Zeit bis zur Wirkung von Regel, Deaktivieren und Purge
- Wortlaut der 404 ohne Regelsatz
- ob Rule name gleich `description` ist
- Vorrang von `not` im Gesamtausdruck
- Groß- und Kleinschreibung von `http.host`
- `//` unter RFC-3986
- ob der Cache der Static Assets hinter der WAF liegt und ob Purge ihn erfasst
- ob der Cache bei gleichem Pfad, aber anderem Inhalt je Version getrennt ist
- zusätzliche Token-Rechte für `custom_domain`
- absoluter `assets.directory`
- Länge des Versionspräfixes in Versionsadressen
- Antworten abgeschalteter workers.dev- und Versionsadressen
- Nebenadressen von Previews und Deployment-URLs
- ob eine Rückrollung die Einstellungen für workers.dev und Version URLs berührt
- Aussehen von Blockseite und Access-Ablehnung, und welcher Code (401/403) bei strikter Prüfung mit der Option „401“ kommt
- ob sich eine Ray-ID im Free-Tarif in den Security Events der Regel zuordnen lässt
- ob deaktivierte Regeln auf das Limit zählen
- ob `POST` mit `position {index:1}` in einem leeren Regelsatz einen 400-Fehler auslöst
- ob ein Teil-Setup der Zone als aktive Zone gilt
- ob andere DNS-Einträge unberührt bleiben
- ob der DNS-Eintrag beim Entfernen der Custom Domain verschwindet

---

**Hinweise zum Zustandekommen** (nicht Teil des Plans):

- Am Repository wurde nichts geändert.
- Nachgeprüft wurden im Repository:
  - die Befehle in `package.json` (`bauen`, `bestaetigen`, `hochladen`, `zustand`, `sperren`, `entsperren`, `pruefen:extern`, `paket:versiegeln`, `pruefen:paket`),
  - die Schalter von `pruefen-extern.ts` (`--offen`, `--kontrolltext`, `--vergleich`, `--vergleich-text`, `--verboten`, `--ohne-vorher`),
  - `hochladen.ts` (`--erstbereitstellung`, `--trotz-gesamtsperre`, `--abweichung-geklaert`; Reihenfolge der Abbrüche: offener Versuch, Freigabe, Digest, Standdatei, Sperrstand, Regelabdeckung, gesperrte Fassungen, Gesamtsperre),
  - `sperren.ts` (`--gesamt`, `--fassung`, `--streng`, `--grund`),
  - `entsperren.ts` (Cloudflare-Zweig gibt nur den Hinweis aus, Exit 1),
  - `zustand.ts` und `scripts/lib/protokoll.ts` (Status „abweichend-gesperrt“, Exit 2, bleibt offen),
  - `scripts/lib/ziel.ts` (`CF_WORKER_NAME`, Standard `denkgut-a0-test`, `workers_dev: false`, `preview_urls: false`),
  - `src/lib/adressen.ts` (cloudflareGesamtAusdruck mit `http.host eq`),
  - `scripts/lib/sperrwirkung.ts` (Umfang von `--verboten`, gunzip für `.pf_*`, `pdfText` für PDF),
  - `DENKGUT_PAKET` (`src/lib/laden.ts`) und `DENKGUT_AUSGABE` (`scripts/lib/werkzeuge.ts`),
  - das Adressbuch, das neben dem Paket gelesen wird (`scripts/bauen.ts`),
  - die Kontrolltexte in `daten/beispiel/paket.json` und `tests/abnahme.test.ts`.
- Diese Befehle gibt es heute **nicht**, sie sind Vorarbeiten: `--leertest` (V3), `--gesamt` bei `pruefen:extern` (V4) und `--nicht-bereitgestellt` (V5).
- Aus dem Gedächtnis (Memory) stammen keine Angaben, der Index war leer.
- Gegenüber den Entwürfen entschieden:
  - **14 Tage** als organisatorische Festlegung; belegt ist, dass die 100 neuesten Versionen immer erhalten bleiben.
  - **Wirkfrist 15 Minuten** als Vorschlag, die Betreiberin legt sie in E3 fest.
  - Mac **ausschalten** statt nur WLAN aus.
  - **`read -rs`** statt einer Variablendatei, damit keine Schlüsseldatei auf dem Datenträger liegt; Restrisiko Prozessliste bewusst hingenommen.
  - Höchstens **4** Denkgut-Regeln, bei Variante 2 mindestens 4 freie Plätze.
