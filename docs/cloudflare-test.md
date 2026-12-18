# Externer Versuch bei Cloudflare (noch nicht durchgeführt)

Dieser Teil von A0 ist **extern offen**: In der Entwicklungsumgebung gab es weder
ein Cloudflare-Konto noch eine Testzone oder Berechtigungen. Die Konfiguration ist
vorbereitet; die folgenden Schritte sind der kleinste noch nötige Versuch.

**Ausführlicher Versuchsplan** mit Entscheidungsregeln, Sitzungen, Protokollvorlage und Vorarbeiten im Code:
[`cloudflare-versuch-plan.md`](cloudflare-versuch-plan.md). Er geht dieser Kurzanleitung vor; vor allem müssen
die dort genannten Vorarbeiten V1–V9 erledigt sein, bevor bei Cloudflare etwas hochgeladen wird.
Angaben zu Tarifen und Funktionen stammen aus der Cloudflare-Dokumentation und
sind beim Einrichten zu bestätigen.

## Benötigt (von der Herausgeberin bereitzustellen)

1. Eine **isolierte Testzone oder Testsubdomain** (nicht die Live-Domain), z. B. `a0-test.<eigene-domain>`.
2. **Cloudflare Access** (Zero Trust) vor dieser Testadresse, Anmeldung nur für die Herausgeberin,
   plus ein **Service-Token** für automatische Prüfungen.
3. Drei **API-Tokens**, alle nur für diese Zone bzw. dieses Konto:
   - Upload: „Workers Scripts: Edit“ (Konto) und Routen für die Testzone.
   - Sperre: „Zone WAF: Edit“ nur für die Testzone (wird auf dem zweiten Gerät gebraucht).
   - Sperrstand lesen: „Zone WAF: Read“ (`CF_API_TOKEN_SPERRE_LESEN`) für Aufbau und Upload, auch in CI.
   Eine einzige Testadresse (`DENKGUT_TEST_HOST`, in GitHub als Variable) gilt für Aufbau, Upload
   und Sperrregeln. `sperren` bricht ab, wenn Umgebung und Verzeichnis verschiedene Hosts nennen.
4. Keine Schlüssel im Chat oder im Repository. Lokal als Umgebungsvariablen:
   `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CF_ZONE_ID`, `CF_API_TOKEN_SPERRE_LESEN`, `CF_API_TOKEN_SPERRE`,
   `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`, `DENKGUT_TEST_HOST`.

## Schritt 1 · Zugangsschutz ohne Inhalte prüfen

```bash
npm run hochladen -- --ziel cloudflare --leertest
```

Das stellt einen Ordner nur mit „leer“ bereit (vorher `wrangler deploy --dry-run`) und ruft die Testadresse
dann als Gast ohne Zugangsdaten unter `/denkgut-stand.txt` ab. Diese Adresse trifft keine Sperrregel, auch die
Gesamtsperre nimmt sie aus; dort kann nur Access eine Anmeldung verlangen. Erwartet: Weiterleitung zur
Access-Anmeldung oder 401. Eine 403 zählt nie, auch nicht ohne `cf-mitigated`: Sie kann von einer WAF-Regel
oder dem Bot-Schutz stammen, und die WAF läuft vor Access. Sonst „ACCESS FEHLT“ und Exit 1. Derselbe Gastabruf läuft vor **jedem** Inhaltsupload; ohne Anmeldung wird nichts
hochgeladen. Der Leertest ist nur vor dem ersten bestätigten Inhalt erlaubt; mit Service-Token prüft er zusätzlich
am Ziel, dass dort noch keine Standdatei liegt (das lokale Protokoll allein genügt nicht).
`DENKGUT_TEST_RAND` (lenkt Abrufe auf einen lokalen Prüfserver) gilt nur zusammen mit `DENKGUT_TESTLAUF=1`; sonst brechen
`hochladen` und `zustand` vor jeder Bereitstellung ab.
Danach von Hand prüfen, dass Gastzugriffe auch auf **alle Nebenadressen** an der Anmeldung enden oder nichts liefern:

- `workers.dev` ist in der erzeugten Konfiguration abgeschaltet (`workers_dev: false`),
- Versions- und Vorschauadressen sind abgeschaltet (`preview_urls: false`),
- Ergebnis von `curl -sI https://<name>.<konto>.workers.dev/` und einer Versionsadresse notieren.

## Schritt 2 · Testauftritt hochladen

```bash
export DENKGUT_BASIS_URL=https://$DENKGUT_TEST_HOST   # echte Adresse ⇒ Sperrstand nur von Cloudflare
npm run bauen
npm run bestaetigen -- --ziel cloudflare
npm run hochladen -- --ziel cloudflare --erstbereitstellung   # nur beim allerersten Upload
```

Für eine echte Adresse und für `--ziel cloudflare` lesen `bauen` und `hochladen` den Sperrstand
**immer** bei Cloudflare (`CF_ZONE_ID`, `CF_API_TOKEN_SPERRE_LESEN`), nie die lokale Simulation.
Ein anders gesetztes `DENKGUT_SPERRSTAND` bricht ab, und ein mit der Simulation gebauter Stand
wird nicht zu Cloudflare hochgeladen.

Der Aufbau stoppt auch bei jeder aktiven Regel der Phase, die nicht eindeutig als Denkgut-Sperre
beschrieben ist. So wird eine im Dashboard von Hand angelegte Sperre nie übersehen. Eine wirklich
fremde Regel wird nur übergangen, wenn ihre Kennung ausdrücklich in `DENKGUT_FREMDE_REGELN` steht.
Eine Regel mit vertippter Fassungskennung, aber dem richtigen Ausdruck sperrt die Fassung trotzdem,
weil ihr Ausdruck den Adressbereich trifft.

Scheitert der allererste Upload (z. B. fehlende Rechte für die Custom Domain) und antwortet die Testadresse
nicht, klärt `npm run zustand -- --ziel cloudflare --nicht-bereitgestellt "<Name, Begründung>"` den Versuch
als „nicht wirksam“. Geprüft wird dreimal im Abstand von 30 Sekunden (`DENKGUT_NB_ABSTAND`), als Gast und mit
Service-Token, damit ein kurzer Netzausfall keinen bereitgestellten Versuch verdeckt. Antwortet die Adresse einmal,
oder gab es schon einen bestätigten Stand, wird das abgelehnt.

`hochladen` erzeugt `.denkgut/wrangler.generated.jsonc` (Workers Static Assets,
`auto-trailing-slash`, `404-page`, eigene Domain als Route) und ruft
`npx wrangler@4.176.0 deploy` für eine geprüfte Kopie des Dateisatzes auf. Danach liest
es `denkgut-stand.txt` mit dem Service-Token. Die Datei muss genau einen Digest mit Zeilenende enthalten.
Danach ruft es jede Datei außerhalb aktiver Sperren unter ihrer **Randadresse** ab (`…/index.html` als `…/`,
`x.html` als `x`, `404.html` über eine unbekannte Adresse; `_headers` und `_redirects` liefert Cloudflare nie aus)
und vergleicht ihre Prüfsumme mit der Dateiliste. Eine 403 auf einer solchen Datei ist eine Abweichung (Bot-Schutz,
Access oder eine unbekannte Regel), nie eine Sperre. Unter Gesamtsperre sind die Dateien nicht prüfbar; der Upload gilt
dann nicht als bestätigt. `hochladen` sichert die Dateiliste jedes Versuchs neben dem Protokoll
(`.protokoll/dateilisten/<Digest>.json`). `npm run zustand -- --ziel cloudflare` prüft damit die Dateien ebenso, auch
nach einem Neuaufbau mit anderem Digest, sofern der Sperrstand lesbar ist. Ohne gesicherte Liste (oder lokale Ausgabe
mit dem Digest) bestätigt es einen offenen Versuch nicht und meldet ohne offenen Versuch „Dateien ungeprüft“ mit Exit 3. Weicht das Ziel von jedem bestätigten
Stand ab, stoppt der nächste Upload, bis die Abweichung mit `--abweichung-geklaert "<Name, Begründung>"` bewusst übergangen wird.

## Schritt 3 · Fall A bis F gegen die Testadresse

`npm run pruefen:extern` funktioniert gegen die echte Adresse, wenn
`CF_ACCESS_CLIENT_ID`/`SECRET` gesetzt sind. Jeder Abruf sendet den Pfad **unverändert** (auch `/./`, `/x/../`,
`%2e%2e`, `\`, `%252F` und einen Host-Header in Großbuchstaben). Eine 403 mit dem Header `cf-mitigated`
(Challenge, Bot-Schutz) zählt nie als Sperre. Die Prüfung hat zwei Schritte.

**Vor der Sperre** belegen, dass die vorgesehenen Dateien lesbar sind und wo der Kontrolltext steht.
Das schreibt einen Vorher-Nachweis nach `.protokoll/pruefung-vorher-<Fassung>.json`:

```bash
npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --fassung werk-standmitteilung-f1 --kontrolltext "siebzehn blaue Ordner" --offen
```

**Nach der Sperre** muss jede vorher lesbare Datei eine eindeutige 403 ohne Kontrolltext liefern,
ebenso jede Adressvariante. Die Vergleichsfassung muss lesbar bleiben:

```bash
npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --fassung werk-standmitteilung-f1 --vergleich werk-standmitteilung-f2 --vergleich-text "neun Ellen"
```

Beide Schritte enden bei jedem Fehlschlag mit Exitcode 1. Als Fehlschlag gelten Serverfehler, fehlende Dateien,
unklare Weiterleitungen, eine bloße Anmeldeseite, eine 403 mit altem Text und eine nicht mehr lesbare Vergleichsfassung.
Ohne Vorher-Nachweis oder ohne Vergleichsfassung prüft der zweite Schritt nur, wenn das ausdrücklich verlangt wird
(`--ohne-vorher` nur zusammen mit `--kontrolltext`, `--ohne-vergleich`). `--vergleich` verlangt `--vergleich-text`:
Status 200 allein belegt keine Lesbarkeit. Varianten der Adressen müssen nach der Sperre ebenfalls eine 403 liefern;
vor der Sperre dürfen sie fehlen oder weiterleiten. Geteilte Seiten (Start, Listen) dürfen lesbar bleiben,
aber den alten Text nie zeigen.

**Fall B (entscheidend)** – mit der Betreiberin vereinbaren, nicht selbst den Mac abschalten:

1. Vorher-Nachweis und Cache füllen: den ersten Befehl (`--offen`) ausführen.
2. Mac ausschalten oder vollständig vom Netz trennen.
3. Auf dem zweiten Gerät im Dashboard: Security rules → Create rule → Custom rules → neue Regel,
   Ausdruck aus dem Notfallblatt („Gezielt“ für `werk-standmitteilung-f1`), Aktion **Block**,
   Beschreibung genau wie im Notfallblatt, z. B. `denkgut-sperre|s-20270110-0930|gezielt|werk-standmitteilung-f1|2027-01-10`.
4. Zeit bis zur Wirkung notieren. Vom zweiten Gerät mit angemeldetem Browser
   Artikel, PDF, Dossier, Übernahme, `_pagefind`-Dateien und Feed abrufen.
5. Nach dem Einschalten des Macs den zweiten Befehl ausführen. Er muss „Bestanden“ melden.

**Fall D**: im Dashboard (Workers → Deployments) auf die Bereitstellung vor der Sperre
zurückrollen und erneut prüfen, auch die „früheren Adressen“ aus dem Verzeichnis.
**Fall F**: Gesamtsperre mit dem Ausdruck aus dem Notfallblatt, dann
`npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --gesamt --kontrolltext "siebzehn blaue Ordner"`. Er sperrt alles außer der
Standdatei `/denkgut-stand.txt`, die nur einen Digest enthält, damit ein Upload klärbar bleibt.
Bei Cloudflare gilt diese Ausnahme nur nach dem Pfad; dass die Datei nur einen Digest enthält, prüft allein die Simulation
am Rand. Echt sichern das `bauen` und `hochladen`, die keine andere Standdatei zulassen.

**Bereinigen (zu Fall B, D und F)**: Die alte Fassung bleibt gesperrt, die Regel bleibt aktiv.
Die bereinigte Fassung entsteht als **neue Fassung** mit eigener Kennung und Nummer und damit unter einer eigenen Adresse.
Der Aufbau verweigert, den Inhalt einer bereits vergebenen Fassung zu ändern (Inhalts-Fingerabdruck im Adressbuch).
Unter der alten Adresse kann deshalb nie ein anderer Text erscheinen.
Ältere Bereitstellungen und Zwischenspeicher führen keine zwei Inhalte unter derselben Adresse.
Nach der Freigabe nur den neuen Kontrolltext akzeptieren:

```bash
npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --fassung werk-standmitteilung-f3 --kontrolltext "<neuer Kontrolltext>" --verboten "siebzehn blaue Ordner" --offen
```

Danach auf eine ältere Bereitstellung zurückrollen: Die alte Adresse muss gesperrt bleiben.

**Nur bei einer irrtümlichen Sperre** wird sie aufgehoben. Dann erscheint genau derselbe Inhalt wieder.
Die Regel deaktivieren, nicht löschen. Danach **den Cache der Zone leeren** (Purge Everything)
und die Adresse prüfen. Lokal geht das nur mit `npm run entsperren -- … --wieder-veroeffentlichen`.

**Feed**: Die gezielte Regel sperrt auch `/feed.xml`, weil der Feed Textauszüge enthält. Solange die Sperre
der alten Fassung besteht, bleibt der Feed gesperrt, auch wenn er bereinigt neu gebaut wurde. Das ist in A0 offen.

`pruefen:extern` ruft zuerst eine offene Kontrolladresse ab (`/ueber/`). Liefert sie nicht 200,
bricht die Prüfung ab, weil eine 403 sonst auch von Access stammen könnte.

## Zu prüfende Annahmen

| Annahme | Warum wichtig |
| --- | --- |
| WAF-Regeln greifen vor Cache und vor Workers Static Assets | sonst liefern zwischengespeicherte Kopien weiter aus |
| Nach einem neuen Upload, Rückrollen oder Entsperren liefert der Rand keine zwischengespeicherte Kopie einer anderen Version aus | Die Simulation trennt den Zwischenspeicher je Bereitstellung. Beim Anbieter ist das unbestätigt, deshalb nach dem Entsperren den Cache leeren. |
| `lower()` und `url_decode()` sind im gewählten Tarif in Custom Rules erlaubt | sonst umgehen Groß-/Kleinschreibung oder Kodierung die Sperre |
| Die Zone normalisiert eingehende URLs. Standard laut Doku ist der Typ „RFC-3986“ (`rules/normalization/settings.mdx`); die Simulation bildet den Typ „Cloudflare“ nach (zusätzlich Rückstrich und doppelte Schrägstriche). | Im Versuch messen, welcher Typ aktiv ist. Kodierte Trennzeichen (`%2F`, `%5C`, `%2E`) und doppelt Kodiertes (`%25…`) sperrt die Regel zusätzlich pauschal. |
| Fehlender Einstiegsregelsatz liefert 404 mit „entrypoint“ | `sperren` legt ihn dann per PUT an, und der Aufbau wertet ihn als „keine Regeln“. |
| Fünf Custom Rules im freien Tarif; Ausdruckslänge reicht | eine Regel je gezielter Sperre plus Gesamtsperre |
| `workers_dev: false` und `preview_urls: false` schließen alle Nebenadressen | sonst bleibt eine alte Version direkt erreichbar |
| Access-Anmeldung wird nicht als Sperre gezählt | Prüfung immer mit gültigem Zugang |
| Rolle für die Vertretung | Die Rolle „Firewall“ und ein Token „Zone WAF: Edit“ erlauben auch Löschen und Ändern fremder Regeln. Ein Recht „nur sperren“ ist damit nicht nachgewiesen. |

## Kosten (Stand der Dokumentation, zu bestätigen)

Workers Static Assets: statische Abrufe ohne Worker-Aufruf kostenlos. Custom Rules: im
freien Tarif enthalten. Access: kleiner Nutzerkreis im freien Zero-Trust-Tarif.
Erwartung für den Test: 0 Euro, sofern kein Worker vor jedem Abruf nötig wird.
