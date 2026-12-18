// Direktupload ausschließlich der zuvor geprüften und bestätigten Dateien an das
// benannte Testziel. Jeder Versuch wird protokolliert; ein unklarer Versuch
// blockiert weitere Uploads bis zur Zustandsprüfung.
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { dateiliste, leseJson, jetzt, argument, schalter, STANDDATEI, ausgabeOrdner } from './lib/werkzeuge.ts';
import { ladeSperrstandCloudflare, ladeSperrstandSync, quelleFuerZiel } from '../src/lib/sperrstand.ts';
import { aktiveSperren, SPERRFORMAT, type Sperrstand, type Sperrpfad } from '../src/lib/vertrag.ts';
import { pfadTrifft, pruefeRegelAbdeckung } from '../src/lib/adressen.ts';
import { lokalHochladen, lokalZustand, cloudflareHochladen, cloudflareZustand } from './lib/ziel.ts';
import { offenerVersuch, schreibe, bestaetigteDigests } from './lib/protokoll.ts';

const AUSGABE = ausgabeOrdner();
const site = join(AUSGABE, 'site');
const ziel = argument('ziel') || 'lokal';
const stopp = (m: string): never => { console.error('ABGEBROCHEN: ' + m); process.exit(1); };

if (ziel !== 'lokal' && ziel !== 'cloudflare') stopp(`Unbekanntes Ziel „${ziel}“.`);
const offen = offenerVersuch();
if (offen) stopp(`Der Versuch ${offen.id} (${offen.status}) ist ungeklärt. Erst „npm run zustand -- --ziel ${offen.ziel ?? ziel}“, nicht blind wiederholen.`);

const freigabePfad = join(AUSGABE, 'kontrolle', 'freigabe.json');
if (!existsSync(freigabePfad)) stopp('Keine Freigabe. Erst Vorschau prüfen und „npm run bestaetigen“.');
const freigabe = leseJson<{ ziel: string; host?: string; digest: string; fassungen: string[] }>(freigabePfad);
if (freigabe.ziel !== ziel) stopp(`Freigabe gilt für „${freigabe.ziel}“, nicht für „${ziel}“.`);
const liste = dateiliste(site);
if (liste.digest !== freigabe.digest) stopp('Die Dateien weichen vom freigegebenen Stand ab.');
// Die Standdatei ist nicht Teil des Digests, behauptet ihn aber: sie muss genau ihn enthalten.
const standPfad = join(site, STANDDATEI);
const stand = existsSync(standPfad) ? readFileSync(standPfad, 'utf8') : null;
if (stand !== liste.digest + '\n') stopp(`Standdatei ${STANDDATEI} fehlt oder weicht vom freigegebenen Digest ab.`);

// Unmittelbar vor dem Upload: aktuelle Sperren erneut prüfen – bei Cloudflare immer dort.
let quelle = '';
let sperrstand: Sperrstand = { format: SPERRFORMAT, sperren: [] };
try {
  quelle = quelleFuerZiel(ziel as 'lokal' | 'cloudflare', freigabe.host ?? '');
  sperrstand = quelle === 'cloudflare' ? await ladeSperrstandCloudflare() : ladeSperrstandSync(quelle);
} catch (e) {
  stopp(`Sperrstand nicht feststellbar: ${e instanceof Error ? e.message : e}`);
}
const aufbauQuelle = leseJson<{ sperrstand_quelle?: string }>(join(AUSGABE, 'kontrolle', 'aufbau.json')).sperrstand_quelle;
if (ziel === 'cloudflare' && aufbauQuelle !== 'cloudflare') stopp(`Der Aufbau hat den Sperrstand aus „${aufbauQuelle}“ gelesen, nicht von Cloudflare. Mit DENKGUT_BASIS_URL der Testadresse neu bauen.`);
const aktiv = aktiveSperren(sperrstand);
// Betroffen ist eine freigegebene Fassung, wenn die Sperre sie nennt ODER ihren Adressbereich trifft
// (eine Regel mit falscher Kennung, aber richtigem Ausdruck sperrt trotzdem).
const verz = leseJson<{ fassungen: { fassung: string; direkt: string[]; sperrpfade_gezielt: Sperrpfad[] }[] }>(join(AUSGABE, 'kontrolle', 'verzeichnis.json'));
if (quelle === 'cloudflare') {
  const probleme = pruefeRegelAbdeckung(sperrstand, verz.fassungen, freigabe.host ?? '');
  if (probleme.length) stopp(`Regeln bei Cloudflare passen nicht zum Verzeichnis: ${probleme.join(' ')}`);
}
const betroffen = aktiv.filter((s) => s.art === 'gezielt' && (
  (s.fassung && freigabe.fassungen.includes(s.fassung)) ||
  verz.fassungen.some((v) => freigabe.fassungen.includes(v.fassung) && v.direkt.some((d) => s.pfade.some((sp) => pfadTrifft(d, sp))))
));
if (betroffen.length) stopp(`Ausgabe enthält inzwischen gesperrte Fassungen (${betroffen.map((s) => s.fassung ?? s.id).join(', ')}). Neu bauen.`);
if (aktiv.some((s) => s.art === 'gesamt') && !schalter('trotz-gesamtsperre')) stopp('Gesamtsperre aktiv. Upload nur mit --trotz-gesamtsperre (Auslieferung bleibt gesperrt).');

// Host nur aus der Freigabe; Abweichungen von Aufbau oder erwartetem Testziel stoppen.
const host = freigabe.host ?? '';
const aufbauHost = new URL(leseJson<{ basis: string }>(join(AUSGABE, 'kontrolle', 'aufbau.json')).basis).host;
if (!host || host !== aufbauHost) stopp(`Freigabe nennt Host „${host}“, Aufbau „${aufbauHost}“. Neu bestätigen.`);
if (ziel === 'cloudflare') {
  if (process.env.DENKGUT_TEST_HOST !== host) stopp(`DENKGUT_TEST_HOST („${process.env.DENKGUT_TEST_HOST ?? ''}“) muss dem freigegebenen Host ${host} entsprechen.`);
  // Protokolle sind flüchtig (z. B. in CI): Vorzustand am Ziel selbst feststellen.
  const vorher = await cloudflareZustand(host);
  if (!vorher.erreichbar && !schalter('erstbereitstellung')) stopp(`Zielstand vor dem Upload nicht feststellbar (${vorher.hinweis}). Erst klären; beim allerersten Upload --erstbereitstellung.`);
  console.log(`Zielstand vorher: ${vorher.digest ?? 'keiner'}`);
}
// Das Ziel muss vor dem Upload einem bestätigten Stand entsprechen (letzter oder früherer, z. B. nach Rückrollen).
// Eine erkannte Abweichung (veränderte oder fehlende Standdatei, fremde Dateien) wird nicht still überschrieben.
{
  const vorZustand = ziel === 'lokal' ? lokalZustand() : await cloudflareZustand(host);
  const bestaetigte = new Set(bestaetigteDigests(ziel, ziel === 'lokal' ? undefined : host));
  const abweichend = (vorZustand.digest ?? '').startsWith('abweichend:') || (vorZustand.digest && bestaetigte.size && !bestaetigte.has(vorZustand.digest));
  if (abweichend && !argument('abweichung-geklaert')) {
    stopp(`Das Ziel entspricht keinem bestätigten Stand (${vorZustand.hinweis}). Erst „npm run zustand“ und klären; bewusst überschreiben mit --abweichung-geklaert "<Name, Begründung>".`);
  }
  if (abweichend) console.log(`Abweichung am Ziel bewusst übergangen: ${argument('abweichung-geklaert')}`);
}
const id = 'u-' + jetzt().replace(/[-:.TZ]/g, '').slice(0, 17);
schreibe({ id, status: 'begonnen', zeit: jetzt(), ziel, host, digest: liste.digest, version: id });
console.log(`Übertragung ${id} an ${ziel} (${liste.dateien.length} Dateien) …`);
try {
  const a = process.env.DENKGUT_TEST_ABBRUCH;
  if (ziel === 'lokal') lokalHochladen(site, id, a === undefined ? undefined : /^\d+$/.test(a) ? Number(a) : (a as 'vor-umschalten' | 'nach-umschalten'));
  else cloudflareHochladen(site, host, id, liste.digest);
} catch (e) {
  schreibe({ id, status: 'unklar', zeit: jetzt(), hinweis: String(e instanceof Error ? e.message : e) });
  stopp(`Übertragung unterbrochen: ${e instanceof Error ? e.message : e}. Zielstand ist unklar. Jetzt „npm run zustand -- --ziel ${ziel}“.`);
}
// Nachprüfung: jede Datei, die keine aktive Sperre trifft, per Prüfsumme (bei Cloudflare über den Rand).
const proben = liste.dateien.filter((d) => !aktiv.some((s) => s.pfade.some((sp) => pfadTrifft(d.pfad, sp))));
const z = ziel === 'lokal' ? lokalZustand() : await cloudflareZustand(host, proben);
if (z.digest === liste.digest) {
  schreibe({ id, status: 'bestaetigt', zeit: jetzt(), hinweis: z.hinweis });
  console.log(`Bestätigt: Ziel liefert Digest ${liste.digest.slice(0, 16)}… aus.`);
} else {
  schreibe({ id, status: 'unklar', zeit: jetzt(), hinweis: `Nachprüfung: ${z.hinweis}` });
  stopp(`Nachprüfung ergibt keinen bestätigten Stand (${z.hinweis}). Gilt nicht als Veröffentlichung.`);
}
