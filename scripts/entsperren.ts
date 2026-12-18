// Sperre nur ausdrücklich aufheben. Die Sperre bleibt mit Aufhebungsvermerk erhalten.
//   npm run entsperren -- --sperre <id> --freigabe "<Name, Datum, Begründung>"
import { argument, schreibeJson, jetzt } from './lib/werkzeuge.ts';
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
s.aufgehoben = { am: jetzt(), freigabe };
schreibeJson(datei, stand);
const rest = stand.sperren.filter((x) => !x.aufgehoben).map((x) => x.id);
console.log(`Sperre ${id} aufgehoben (${freigabe}). Weiter aktiv: ${rest.length ? rest.join(', ') : 'keine'}.`);
