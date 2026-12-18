// Sperre nur ausdrücklich aufheben. Die Sperre bleibt mit Aufhebungsvermerk erhalten.
//   npm run entsperren -- --sperre <id> --freigabe "<Name, Datum, Begründung>"
import { relative, sep } from 'node:path';
import { argument, schalter, schreibeJson, jetzt, alleDateien } from './lib/werkzeuge.ts';
import { lokalAktiverOrdner } from './lib/ziel.ts';
import { pfadTrifft } from '../src/lib/adressen.ts';
import { ladeSperrstandDatei, quelleAusUmgebung } from '../src/lib/sperrstand.ts';

const id = argument('sperre'), freigabe = argument('freigabe');
if (!id || !freigabe) { console.error('Bitte --sperre <id> und --freigabe "<Name, Datum, Begründung>" angeben.'); process.exit(1); }
const quelle = quelleAusUmgebung();
if (!quelle.startsWith('datei:')) { console.error('Bei Cloudflare die Regel bewusst im Dashboard deaktivieren (nicht löschen).'); process.exit(1); }
const datei = quelle.slice(6);
const stand = ladeSperrstandDatei(datei);
const s = stand.sperren.find((x) => x.id === id);
if (!s) { console.error(`Sperre ${id} nicht gefunden.`); process.exit(1); }
if (s.aufgehoben) { console.error(`Sperre ${id} ist bereits aufgehoben.`); process.exit(1); }
// Würde das Aufheben gesperrte Inhalte sofort wieder ausliefern? Dann nur ausdrücklich.
const ordner = lokalAktiverOrdner();
const wieder = s.art === 'gesamt' ? [] : alleDateien(ordner).map((d) => '/' + relative(ordner, d).split(sep).join('/')).filter((p) => s.pfade.some((sp) => pfadTrifft(p, sp)) && !p.endsWith('/feed.xml'));
if (wieder.length && !schalter('wieder-veroeffentlichen')) {
  console.error(`Die aktive Bereitstellung enthält noch ${wieder.length} Dateien im gesperrten Bereich (z. B. ${wieder[0]}).`);
  console.error('Aufheben würde sie sofort wieder ausliefern. Erst bereinigt neu bauen und hochladen, oder bewusst mit --wieder-veroeffentlichen.');
  process.exit(1);
}
s.aufgehoben = { am: jetzt(), freigabe };
schreibeJson(datei, stand);
const rest = stand.sperren.filter((x) => !x.aufgehoben).map((x) => x.id);
console.log(`Sperre ${id} aufgehoben (${freigabe}). Weiter aktiv: ${rest.length ? rest.join(', ') : 'keine'}.`);
console.log('Pflicht: Zwischenspeicher am Rand leeren (bei Cloudflare: Purge Everything) und die frühere Adresse prüfen.');
