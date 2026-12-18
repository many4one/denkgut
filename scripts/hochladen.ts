// Direktupload ausschließlich der zuvor geprüften und bestätigten Dateien an das
// benannte Testziel. Jeder Versuch wird protokolliert; ein unklarer Versuch
// blockiert weitere Uploads bis zur Zustandsprüfung.
import { resolve, join } from 'node:path';
import { existsSync } from 'node:fs';
import { dateiliste, leseJson, jetzt, argument, schalter } from './lib/werkzeuge.ts';
import { ladeSperrstandCloudflare, ladeSperrstandSync, quelleAusUmgebung } from '../src/lib/sperrstand.ts';
import { aktiveSperren, type Sperrstand } from '../src/lib/vertrag.ts';
import { lokalHochladen, lokalZustand, cloudflareHochladen, cloudflareZustand } from './lib/ziel.ts';
import { offenerVersuch, schreibe } from './lib/protokoll.ts';

const AUSGABE = resolve(process.env.DENKGUT_AUSGABE ?? 'ausgabe');
const site = join(AUSGABE, 'site');
const ziel = argument('ziel') || 'lokal';
const stopp = (m: string) => { console.error('ABGEBROCHEN: ' + m); process.exit(1); };

if (ziel !== 'lokal' && ziel !== 'cloudflare') stopp(`Unbekanntes Ziel „${ziel}“.`);
const offen = offenerVersuch();
if (offen) stopp(`Der Versuch ${offen.id} (${offen.status}) ist ungeklärt. Erst „npm run zustand -- --ziel ${offen.ziel ?? ziel}“, nicht blind wiederholen.`);

const freigabePfad = join(AUSGABE, 'kontrolle', 'freigabe.json');
if (!existsSync(freigabePfad)) stopp('Keine Freigabe. Erst Vorschau prüfen und „npm run bestaetigen“.');
const freigabe = leseJson<{ ziel: string; host?: string; digest: string; fassungen: string[] }>(freigabePfad);
if (freigabe.ziel !== ziel) stopp(`Freigabe gilt für „${freigabe.ziel}“, nicht für „${ziel}“.`);
const liste = dateiliste(site);
if (liste.digest !== freigabe.digest) stopp('Die Dateien weichen vom freigegebenen Stand ab.');

// Unmittelbar vor dem Upload: aktuelle Sperren erneut prüfen
const quelle = quelleAusUmgebung();
const sperrstand: Sperrstand = quelle === 'cloudflare' ? await ladeSperrstandCloudflare() : ladeSperrstandSync(quelle);
const aktiv = aktiveSperren(sperrstand);
const betroffen = aktiv.filter((s) => s.art === 'gezielt' && s.fassung && freigabe.fassungen.includes(s.fassung));
if (betroffen.length) stopp(`Ausgabe enthält inzwischen gesperrte Fassungen (${betroffen.map((s) => s.fassung).join(', ')}). Neu bauen.`);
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
// Stichproben aus Bereichen, die keine Sperrregel trifft (Stil, Schriften, allgemeiner Suchindex).
const proben = liste.dateien.filter((d) => /^\/(_astro|schriften|pagefind)\//.test(d.pfad)).slice(0, 6);
const z = ziel === 'lokal' ? lokalZustand() : await cloudflareZustand(host, proben);
if (z.digest === liste.digest) {
  schreibe({ id, status: 'bestaetigt', zeit: jetzt(), hinweis: z.hinweis });
  console.log(`Bestätigt: Ziel liefert Digest ${liste.digest.slice(0, 16)}… aus.`);
} else {
  schreibe({ id, status: 'unklar', zeit: jetzt(), hinweis: `Nachprüfung: ${z.hinweis}` });
  stopp(`Nachprüfung ergibt keinen bestätigten Stand (${z.hinweis}). Gilt nicht als Veröffentlichung.`);
}
