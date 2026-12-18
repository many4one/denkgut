// Sperre nur ausdrücklich aufheben. Die Sperre bleibt mit Aufhebungsvermerk erhalten.
//   npm run entsperren -- --sperre <id> --freigabe "<Name, Datum, Begründung>"
import { relative, sep, join } from 'node:path';
import { argument, schalter, schreibeJson, jetzt, alleDateien } from './lib/werkzeuge.ts';
import { lokalAktiverOrdner, lokalAktiveVersion, lokalVersionen, SIM_ZIEL } from './lib/ziel.ts';
import { pfadTrifft } from '../src/lib/adressen.ts';
import { ladeSperrstandDatei, quelleFuerSperrbefehl, bekannterHost } from '../src/lib/sperrstand.ts';
import { existsSync } from 'node:fs';
import { leseJson } from './lib/werkzeuge.ts';

const id = argument('sperre'), freigabe = argument('freigabe');
if (!id || !freigabe) { console.error('Bitte --sperre <id> und --freigabe "<Name, Datum, Begründung>" angeben.'); process.exit(1); }
const vPfad = 'ausgabe/kontrolle/verzeichnis.json';
let quelle = '';
try {
  quelle = quelleFuerSperrbefehl(bekannterHost(existsSync(vPfad) ? (leseJson<{ host?: string }>(vPfad).host ?? '') : ''));
} catch (e) {
  console.error(`ABGEBROCHEN: ${e instanceof Error ? e.message : e}`); process.exit(1);
}
if (!quelle.startsWith('datei:')) { console.error('Bei Cloudflare die Regel bewusst im Dashboard deaktivieren (nicht löschen), nur bei einer irrtümlichen Sperre. Hier wird nichts aufgehoben.\nDanach PFLICHT: Cache der Testzone leeren (Purge Everything, in einer geteilten Zone nur Purge by Hostname) und die Adresse mit „npm run pruefen:extern“ prüfen. Ob der Cache bei Static Assets je Bereitstellung getrennt ist, ist beim Anbieter nicht belegt.'); process.exit(1); }
const datei = quelle.slice(6);
const stand = ladeSperrstandDatei(datei);
const s = stand.sperren.find((x) => x.id === id);
if (!s) { console.error(`Sperre ${id} nicht gefunden.`); process.exit(1); }
if (s.aufgehoben) { console.error(`Sperre ${id} ist bereits aufgehoben.`); process.exit(1); }
// Würde das Aufheben gesperrte Inhalte wieder ausliefern – sofort (aktive Bereitstellung) oder
// nach einem Rückrollen (ältere Bereitstellung)? Dann nur ausdrücklich.
const imBereich = (ordner: string) => alleDateien(ordner).map((d) => '/' + relative(ordner, d).split(sep).join('/')).filter((p) => s.pfade.some((sp) => pfadTrifft(p, sp)) && !p.endsWith('/feed.xml'));
const wieder = s.art === 'gesamt' ? [] : imBereich(lokalAktiverOrdner());
const aktiv = lokalAktiveVersion();
const aeltere = s.art === 'gesamt' ? [] : lokalVersionen().filter((v) => v !== aktiv && imBereich(join(SIM_ZIEL, 'versionen', v)).length);
if ((wieder.length || aeltere.length) && !schalter('wieder-veroeffentlichen')) {
  if (wieder.length) {
    console.error(`Die aktive Bereitstellung enthält noch ${wieder.length} Dateien im gesperrten Bereich (z. B. ${wieder[0]}).`);
    console.error('Aufheben würde sie sofort wieder ausliefern.');
  }
  if (aeltere.length) console.error(`Ältere Bereitstellungen (${aeltere.join(', ')}) enthalten den gesperrten Bereich; ein Rückrollen würde ihn nach dem Aufheben wieder ausliefern.`);
  console.error('Empfohlen: Sperre bestehen lassen und die bereinigte Fassung als neue Fassung mit eigener Adresse veröffentlichen.');
  console.error('Nur wenn die Sperre irrtümlich war und genau dieser Inhalt wieder erscheinen soll: --wieder-veroeffentlichen.');
  process.exit(1);
}
s.aufgehoben = { am: jetzt(), freigabe };
schreibeJson(datei, stand);
const rest = stand.sperren.filter((x) => !x.aufgehoben).map((x) => x.id);
console.log(`Sperre ${id} aufgehoben (${freigabe}). Weiter aktiv: ${rest.length ? rest.join(', ') : 'keine'}.`);
console.log('Pflicht: Zwischenspeicher am Rand leeren (bei Cloudflare: Purge Everything) und die frühere Adresse prüfen.');
if (s.art === 'gezielt') console.log('Hinweis: Der Inhalt dieser Fassung ist unverändert (Fassungen sind unveränderlich). Er erscheint wieder, sobald er gebaut und hochgeladen wird.');
