// Bindet den geprüften Satz fertiger Dateien an ein Ziel. Ohne Bestätigung kein Upload.
import { resolve, join } from 'node:path';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { dateiliste, leseJson, schreibeJson, jetzt, argument, schalter } from './lib/werkzeuge.ts';

const AUSGABE = resolve(process.env.DENKGUT_AUSGABE ?? 'ausgabe');
const ziel = argument('ziel') || 'lokal';
if (!existsSync(join(AUSGABE, 'kontrolle', 'aufbau.json'))) { console.error('Kein geprüfter Aufbau vorhanden.'); process.exit(1); }
const aufbau = leseJson<{ digest: string; veroeffentlicht: string[]; basis: string }>(join(AUSGABE, 'kontrolle', 'aufbau.json'));
const liste = dateiliste(join(AUSGABE, 'site'));
if (liste.digest !== aufbau.digest) { console.error('Ausgabe wurde nach der Prüfung verändert. Neu bauen.'); process.exit(1); }
console.log(`Ziel: ${ziel}\nDateien: ${liste.dateien.length}, Digest ${liste.digest}\nFassungen: ${aufbau.veroeffentlicht.join(', ')}`);
if (!schalter('ja')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question('Diesen Stand für dieses Ziel freigeben? Bitte „freigeben“ eintippen: ');
  rl.close();
  if (a.trim() !== 'freigeben') { console.log('Nicht freigegeben.'); process.exit(1); }
}
schreibeJson(join(AUSGABE, 'kontrolle', 'freigabe.json'), { ziel, digest: liste.digest, zeit: jetzt(), fassungen: aufbau.veroeffentlicht });
console.log('Freigabe gespeichert. Weiter: npm run hochladen -- --ziel ' + ziel);
