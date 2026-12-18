// Sperre setzen – ohne Mac möglich: braucht nur eine Kopie des Verzeichnisses
// (Notfallblatt) und Zugriff auf den Sperrstand. Baut nichts und liest keine Inhalte.
//   npm run sperren -- --fassung <id> [--streng] --grund "<Text>" [--verzeichnis <datei>]
//   npm run sperren -- --gesamt --grund "<Text>"
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { argument, schalter, leseJson, schreibeJson, jetzt } from './lib/werkzeuge.ts';
import { ladeSperrstandDatei, quelleFuerSperrbefehl, istSimulationshost, istRegelhost, bekannterHost, istFehlenderEinstieg, REGEL_KENNUNG, cfApi } from '../src/lib/sperrstand.ts';
import { cloudflareAusdruck, cloudflareGesamtAusdruck } from '../src/lib/adressen.ts';
import type { Sperre, Sperrpfad } from '../src/lib/vertrag.ts';
import { SPERRFORMAT } from '../src/lib/vertrag.ts';

const grund = argument('grund');
if (!grund) { console.error('Bitte --grund "<Text>" angeben.'); process.exit(1); }
const gesamt = schalter('gesamt');
const fassung = argument('fassung');
if (!gesamt && !fassung) { console.error('Bitte --fassung <Kennung> oder --gesamt angeben.'); process.exit(1); }

const verzeichnisPfad = resolve(argument('verzeichnis') || process.env.DENKGUT_VERZEICHNIS || 'ausgabe/kontrolle/verzeichnis.json');
let pfade: Sperrpfad[] = [];
// Host aus Umgebung, sonst aus dem Verzeichnis (auch für die Gesamtsperre), sonst aus der Basisadresse.
const verzeichnisHost = existsSync(verzeichnisPfad) ? (leseJson<{ host?: string }>(verzeichnisPfad).host ?? '') : '';
let host = process.env.DENKGUT_TEST_HOST ?? '';
if (!gesamt) {
  if (!existsSync(verzeichnisPfad)) { console.error(`Verzeichnis ${verzeichnisPfad} fehlt. Im Notfall: Gesamtsperre (--gesamt).`); process.exit(1); }
  const v = leseJson<{ host: string; fassungen: { fassung: string; sperrpfade_gezielt: Sperrpfad[]; sperrpfade_streng: Sperrpfad[] }[] }>(verzeichnisPfad);
  if (host && v.host && host !== v.host) {
    console.error(`DENKGUT_TEST_HOST (${host}) und Verzeichnis (${v.host}) nennen verschiedene Hosts. Abbruch: eine Regel für den falschen Host sperrt nichts. Im Zweifel --gesamt.`);
    process.exit(1);
  }
  host = host || v.host;
  const e = v.fassungen.find((x) => x.fassung === fassung);
  if (!e) { console.error(`Fassung ${fassung} steht nicht im Verzeichnis. Bei unklarer Reichweite: --gesamt.`); process.exit(1); }
  pfade = schalter('streng') ? e.sperrpfade_streng : e.sperrpfade_gezielt;
}
const sperre: Sperre = {
  id: 's-' + jetzt().replace(/[-:.TZ]/g, '').slice(0, 17),
  art: gesamt ? 'gesamt' : 'gezielt',
  fassung: fassung || undefined,
  pfade,
  seit: jetzt(),
  grund,
};

host = host || bekannterHost(verzeichnisHost);
let quelle = '';
try {
  quelle = quelleFuerSperrbefehl(host);
} catch (e) {
  console.error(`ABGEBROCHEN: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
// Eine Regel an Cloudflare muss den echten Testhost treffen. Ein Simulationshost (aus einem
// Simulations-Verzeichnis) ergäbe eine Regel, die nichts sperrt – und eine falsche Erfolgsmeldung.
if (quelle === 'cloudflare') {
  if (!process.env.DENKGUT_TEST_HOST) {
    console.error('ABGEBROCHEN: Für eine Sperre bei Cloudflare DENKGUT_TEST_HOST setzen (der Host aus dem Notfallblatt). Ohne benannten Host wird nichts gesperrt.');
    process.exit(1);
  }
  if (istSimulationshost(host)) {
    console.error(`ABGEBROCHEN: Host „${host}“ ist ein Simulationshost. Eine Regel dafür sperrt bei Cloudflare nichts. Verzeichnis der Testadresse verwenden.`);
    process.exit(1);
  }
  if (!istRegelhost(host)) {
    console.error(`ABGEBROCHEN: Host „${host}“ ist keine reine Testadresse (nur Kleinbuchstaben, ohne Schema, Port, Pfad oder Punkt am Ende). Eine Regel dafür träfe die Testadresse nicht.`);
    process.exit(1);
  }
  // Auch die Gesamtsperre gegen ein vorhandenes Verzeichnis einer echten Adresse abgleichen.
  if (verzeichnisHost && !istSimulationshost(verzeichnisHost) && verzeichnisHost !== host) {
    console.error(`ABGEBROCHEN: DENKGUT_TEST_HOST (${host}) und Verzeichnis (${verzeichnisHost}) nennen verschiedene Hosts. Eine Regel für den falschen Host sperrt nichts.`);
    process.exit(1);
  }
}
if (quelle.startsWith('datei:')) {
  const datei = quelle.slice(6);
  const stand = existsSync(datei) ? ladeSperrstandDatei(datei) : { format: SPERRFORMAT, sperren: [] };
  stand.sperren.push(sperre);
  schreibeJson(datei, stand);
  console.log(`Sperre ${sperre.id} (${sperre.art}${fassung ? ' ' + fassung : ''}) im SIMULIERTEN Sperrstand ${datei} gesetzt (Host ${host || 'Simulation'}). ${pfade.length} Pfadregeln.`);
} else if (quelle === 'cloudflare') {
  // Nicht gegen einen echten Anbieter erprobt (extern offen).
  const zone = process.env.CF_ZONE_ID, token = process.env.CF_API_TOKEN_SPERRE;
  if (!zone || !token || !host) { console.error('CF_ZONE_ID, CF_API_TOKEN_SPERRE und Host nötig. Alternative: Ausdruck aus dem Notfallblatt im Dashboard eintragen.'); process.exit(1); }
  const api = `${cfApi()}/zones/${zone}/rulesets/phases/http_request_firewall_custom/entrypoint`;
  const h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const r = await fetch(api, { headers: h });
  const regel = {
    description: `${REGEL_KENNUNG}|${sperre.id}|${sperre.art}|${fassung ?? ''}|${sperre.seit}`,
    expression: gesamt ? cloudflareGesamtAusdruck(host) : cloudflareAusdruck(host, pfade),
    action: 'block',
    enabled: true,
    position: { index: 1 },
  };
  let antwort: Response;
  const text = await r.text();
  if (istFehlenderEinstieg(r.status, text)) {
    // Frische Zone: Einstiegsregelsatz der Phase mit genau dieser Regel anlegen.
    const { position: _p, ...ohnePosition } = regel;
    antwort = await fetch(api, { method: 'PUT', headers: h, body: JSON.stringify({ rules: [ohnePosition] }) });
  } else if (!r.ok) {
    console.error(`Regelsatz nicht lesbar (${r.status}). Regel mit dem Ausdruck aus dem Notfallblatt im Dashboard anlegen.`); process.exit(1);
  } else {
    let rulesetId = '';
    try { rulesetId = (JSON.parse(text) as { success?: boolean; result?: { id?: string } }).result?.id ?? ''; } catch { /* unten */ }
    if (!rulesetId) { console.error('Regelsatz-Antwort nicht eindeutig. Regel mit dem Ausdruck aus dem Notfallblatt im Dashboard anlegen.'); process.exit(1); }
    // Fügt genau eine Regel hinzu; bestehende Regeln bleiben unverändert.
    antwort = await fetch(`${cfApi()}/zones/${zone}/rulesets/${rulesetId}/rules`, { method: 'POST', headers: h, body: JSON.stringify(regel) });
  }
  if (!antwort.ok) { console.error(`Cloudflare lehnt ab: ${antwort.status} ${await antwort.text()}`); process.exit(1); }
  console.log(`Cloudflare-Regel für ${sperre.id} gesetzt. Wirkung jetzt von außen prüfen.`);
} else {
  console.error(`Sperrstandquelle ${quelle} wird hier nicht beschrieben.`);
  process.exit(1);
}
console.log('Weiter: Wirkung von außen prüfen (npm run pruefen:extern) und beim nächsten Aufbau bereinigen.');
