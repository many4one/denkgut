# Externer Versuch bei Cloudflare (noch nicht durchgeführt)

Dieser Teil von A0 ist **extern offen**: In der Entwicklungsumgebung gab es weder
ein Cloudflare-Konto noch eine Testzone oder Berechtigungen. Die Konfiguration ist
vorbereitet; die folgenden Schritte sind der kleinste noch nötige Versuch.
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
   `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CF_ZONE_ID`, `CF_API_TOKEN_SPERRE`,
   `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`, `DENKGUT_TEST_HOST`.

## Schritt 1 · Zugangsschutz ohne Inhalte prüfen

Einen leeren Ausgabeordner (nur `index.html` mit „leer“) hochladen und prüfen,
dass Gastzugriffe auf die Testadresse **und alle Nebenadressen** an der Anmeldung enden:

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

`hochladen` erzeugt `.denkgut/wrangler.generated.jsonc` (Workers Static Assets,
`auto-trailing-slash`, `404-page`, eigene Domain als Route) und ruft
`npx wrangler@4.176.0 deploy` für eine geprüfte Kopie des Dateisatzes auf. Danach liest
es `denkgut-stand.txt` mit dem Service-Token, vergleicht den Digest und prüft Stichproben
(Prüfsummen einzelner Dateien).

## Schritt 3 · Fall A bis F gegen die Testadresse

`npm run pruefen:extern` funktioniert gegen die echte Adresse, wenn
`CF_ACCESS_CLIENT_ID`/`SECRET` gesetzt sind:

```bash
npm run pruefen:extern -- --basis https://$DENKGUT_TEST_HOST --fassung werk-standmitteilung-f1 --kontrolltext "siebzehn blaue Ordner" --offen
```

**Fall B (entscheidend)** – mit der Betreiberin vereinbaren, nicht selbst den Mac abschalten:

1. Cache füllen: obigen Befehl mit `--offen` ausführen.
2. Mac ausschalten oder vollständig vom Netz trennen.
3. Auf dem zweiten Gerät im Dashboard: Security → WAF → Custom rules → neue Regel,
   Ausdruck aus dem Notfallblatt („Gezielt“ für `werk-standmitteilung-f1`), Aktion **Block**,
   Beschreibung genau wie im Notfallblatt, z. B. `denkgut-sperre|s-20270110-0930|gezielt|werk-standmitteilung-f1|2027-01-10`.
4. Zeit bis zur Wirkung notieren. Vom zweiten Gerät mit angemeldetem Browser
   Artikel, PDF, Dossier, Übernahme, `_pagefind`-Dateien und Feed abrufen.
5. Nach dem Einschalten des Macs: `npm run pruefen:extern -- --basis … --fassung werk-standmitteilung-f1`
   muss für alle Adressen „gesperrt“ melden; Fassung 2 bleibt lesbar.

**Fall D**: im Dashboard (Workers → Deployments) auf die Bereitstellung vor der Sperre
zurückrollen und erneut prüfen, auch die „früheren Adressen“ aus dem Verzeichnis.
**Fall F**: Gesamtsperre mit dem Ausdruck aus dem Notfallblatt. Er sperrt alles außer der
Standdatei `/denkgut-stand.txt`, die nur einen Digest enthält, damit ein Upload klärbar bleibt.

**Wiederherstellen (zu Fall B/D)**: Erst bereinigt neu bauen und hochladen. Dann die Regel deaktivieren,
nicht löschen. Danach **den Cache der Zone leeren** (Purge Everything) und die frühere Adresse prüfen:
Sie darf den alten Text nicht mehr zeigen, sondern nur noch 404.

`pruefen:extern` ruft zuerst eine offene Kontrolladresse ab (`/ueber/`). Liefert sie nicht 200,
bricht die Prüfung ab, weil eine 403 sonst auch von Access stammen könnte. Als Sperre zählt nur
eine 403. Serverfehler, 404, Weiterleitungen und Anmeldeseiten gelten als Fehlschlag.

## Zu prüfende Annahmen

| Annahme | Warum wichtig |
| --- | --- |
| WAF-Regeln greifen vor Cache und vor Workers Static Assets | sonst liefern zwischengespeicherte Kopien weiter aus |
| Nach einem neuen Upload, Rückrollen oder Entsperren liefert der Rand keine zwischengespeicherte Kopie einer anderen Version aus | Die Simulation trennt den Zwischenspeicher je Bereitstellung. Beim Anbieter ist das unbestätigt, deshalb nach dem Entsperren den Cache leeren. |
| `lower()` und `url_decode()` sind im gewählten Tarif in Custom Rules erlaubt | sonst umgehen Groß-/Kleinschreibung oder Kodierung die Sperre |
| Die Zone normalisiert eingehende URLs (Typ „Cloudflare“: Rückstrich, doppelte Schrägstriche, Punktsegmente, unreservierte Zeichen) | Die Simulation bildet genau das nach. Kodierte Trennzeichen (`%2F`, `%5C`, `%2E`) sperrt die Regel zusätzlich pauschal. |
| Fehlender Einstiegsregelsatz liefert 404 mit „entrypoint“ | `sperren` legt ihn dann per PUT an, und der Aufbau wertet ihn als „keine Regeln“. |
| Fünf Custom Rules im freien Tarif; Ausdruckslänge reicht | eine Regel je gezielter Sperre plus Gesamtsperre |
| `workers_dev: false` und `preview_urls: false` schließen alle Nebenadressen | sonst bleibt eine alte Version direkt erreichbar |
| Access-Anmeldung wird nicht als Sperre gezählt | Prüfung immer mit gültigem Zugang |
| Rolle für die Vertretung | Die Rolle „Firewall“ und ein Token „Zone WAF: Edit“ erlauben auch Löschen und Ändern fremder Regeln. Ein Recht „nur sperren“ ist damit nicht nachgewiesen. |

## Kosten (Stand der Dokumentation, zu bestätigen)

Workers Static Assets: statische Abrufe ohne Worker-Aufruf kostenlos. Custom Rules: im
freien Tarif enthalten. Access: kleiner Nutzerkreis im freien Zero-Trust-Tarif.
Erwartung für den Test: 0 Euro, sofern kein Worker vor jedem Abruf nötig wird.
