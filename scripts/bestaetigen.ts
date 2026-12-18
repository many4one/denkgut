// Bindet den geprüften Satz fertiger Dateien an ein Ziel. Ohne Bestätigung kein Upload.
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { dateiliste, leseJson, schreibeJson, jetzt, argument, schalter, ausgabeOrdner } from './lib/werkzeuge.ts';

const AUSGABE = ausgabeOrdner();
const ziel = argument('ziel') || 'lokal';
if (!existsSync(join(AUSGABE, 'kontrolle', 'aufbau.json'))) { console.error('Kein geprüfter Aufbau vorhanden.'); process.exit(1); }
const aufbau = leseJson<{ digest: string; veroeffentlicht: string[]; basis: string }>(join(AUSGABE, 'kontrolle', 'aufbau.json'));
const liste = dateiliste(join(AUSGABE, 'site'));
if (liste.digest !== aufbau.digest) { console.error('Ausgabe wurde nach der Prüfung verändert. Neu bauen.'); process.exit(1); }
const host = new URL(aufbau.basis).host;
const erwartet = argument('digest');
if (erwartet && erwartet !== liste.digest) { console.error(`Digest ${liste.digest} entspricht nicht dem erwarteten ${erwartet}.`); process.exit(1); }
if (ziel !== 'lokal' && ziel !== 'cloudflare') { console.error(`Unbekanntes Ziel „${ziel}“.`); process.exit(1); }
if (ziel === 'cloudflare') {
  // Freigabe für Cloudflare nur für einen Aufbau, der die Sperren bei Cloudflare gelesen hat, und nur für das benannte Testziel.
  const quelle = leseJson<{ sperrstand_quelle?: string }>(join(AUSGABE, 'kontrolle', 'aufbau.json')).sperrstand_quelle;
  if (quelle !== 'cloudflare') { console.error(`Der Aufbau hat die Sperren aus „${quelle}“ gelesen, nicht von Cloudflare. Mit DENKGUT_BASIS_URL der Testadresse neu bauen.`); process.exit(1); }
  if (!process.env.DENKGUT_TEST_HOST) { console.error('DENKGUT_TEST_HOST fehlt: Ohne benanntes Testziel keine Freigabe für Cloudflare.'); process.exit(1); }
  if (process.env.DENKGUT_TEST_HOST !== host) { console.error(`Aufbau ist für ${host} gebaut, freigegebenes Testziel ist ${process.env.DENKGUT_TEST_HOST}.`); process.exit(1); }
}
console.log(`Ziel: ${ziel}${ziel === 'lokal' ? '' : ' · Host ' + host}\nDateien: ${liste.dateien.length}, Digest ${liste.digest}\nFassungen: ${aufbau.veroeffentlicht.join(', ')}`);
if (!schalter('ja')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question('Diesen Stand für dieses Ziel freigeben? Bitte „freigeben“ eintippen: ');
  rl.close();
  if (a.trim() !== 'freigeben') { console.log('Nicht freigegeben.'); process.exit(1); }
}
schreibeJson(join(AUSGABE, 'kontrolle', 'freigabe.json'), { ziel, host, digest: liste.digest, zeit: jetzt(), fassungen: aufbau.veroeffentlicht });
console.log('Freigabe gespeichert. Weiter: npm run hochladen -- --ziel ' + ziel);
