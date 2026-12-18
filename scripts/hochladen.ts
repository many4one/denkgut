// Direktupload ausschließlich der zuvor geprüften und bestätigten Dateien an das
// benannte Testziel. Jeder Versuch wird protokolliert; ein unklarer Versuch
// blockiert weitere Uploads bis zur Zustandsprüfung.
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { dateiliste, leseJson, jetzt, argument, schalter, STANDDATEI, ausgabeOrdner } from './lib/werkzeuge.ts';
import { ladeSperrstandCloudflare, ladeSperrstandSync, quelleFuerZiel } from '../src/lib/sperrstand.ts';
import { aktiveSperren, SPERRFORMAT, type Sperrstand, type Sperrpfad } from '../src/lib/vertrag.ts';
import { pfadTrifft, pruefeRegelAbdeckung } from '../src/lib/adressen.ts';
import { lokalHochladen, lokalZustand, cloudflareHochladen, cloudflareZustand, cloudflareLeertest, probenAusserhalbSperren, randBasis } from './lib/ziel.ts';
import { gastAbruf } from './lib/abruf.ts';
import { istSimulationshost } from '../src/lib/sperrstand.ts';
import { offenerVersuch, schreibe, bestaetigteDigests, sichereDateiliste } from './lib/protokoll.ts';

const AUSGABE = ausgabeOrdner();
const site = join(AUSGABE, 'site');
const ziel = argument('ziel') || 'lokal';
const stopp = (m: string): never => { console.error('ABGEBROCHEN: ' + m); process.exit(1); };

if (ziel !== 'lokal' && ziel !== 'cloudflare') stopp(`Unbekanntes Ziel „${ziel}“.`);
// Eine vergessene Testumleitung bricht vor jeder Bereitstellung ab, nicht erst danach.
if (ziel === 'cloudflare') { try { randBasis('pruefung.example'); } catch (e) { stopp(e instanceof Error ? e.message : String(e)); } }
const offen = offenerVersuch();
if (offen) stopp(`Der Versuch ${offen.id} (${offen.status}) ist ungeklärt. Erst „npm run zustand -- --ziel ${offen.ziel ?? ziel}“, nicht blind wiederholen.`);

/** Gastabruf ohne Zugangsdaten; wiederholt, solange der Host (noch) nicht antwortet. */
async function gastGeschuetzt(host: string, wartenS: number) {
  let g = await gastAbruf(randBasis(host));
  for (let t = 0; !g.erreichbar && t < wartenS; t += 10) {
    await new Promise((r) => setTimeout(r, 10_000));
    g = await gastAbruf(randBasis(host));
  }
  return g;
}

// Leertest: Zugangsschutz und Konfiguration ohne Inhalte prüfen (erster Schritt beim Anbieter).
if (schalter('leertest')) {
  if (ziel !== 'cloudflare') stopp('--leertest gibt es nur für --ziel cloudflare.');
  const host = process.env.DENKGUT_TEST_HOST ?? '';
  if (!host || istSimulationshost(host)) stopp('Für den Leertest DENKGUT_TEST_HOST auf die Testadresse setzen.');
  if (bestaetigteDigests('cloudflare', host).length) stopp(`An ${host} wurde schon ein Inhalt bestätigt. Der Leertest ersetzt ihn; er gehört vor den ersten Upload.`);
  // Protokolle sind flüchtig: Mit Service-Token zusätzlich am Ziel nachsehen, ob dort schon ein Stand liegt.
  if (process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET) {
    const vorher = await cloudflareZustand(host);
    if (vorher.digest) stopp(`${host} liefert schon einen Stand (Digest ${vorher.digest.slice(0, 16)}…). Der Leertest würde ihn ersetzen; er gehört vor den ersten Upload.`);
  }
  const lid = 'l-' + jetzt().replace(/[-:.TZ]/g, '').slice(0, 17);
  try {
    cloudflareLeertest(host);
  } catch (e) {
    stopp(`Leertest nicht bereitgestellt: ${e instanceof Error ? e.message : e}`);
  }
  schreibe({ id: lid, status: 'leertest', zeit: jetzt(), ziel, host, hinweis: 'Leerer Ordner bereitgestellt' });
  const g = await gastGeschuetzt(host, Number(process.env.DENKGUT_LEERTEST_WARTEN ?? 180));
  schreibe({ id: lid, status: 'leertest', zeit: jetzt(), hinweis: `Gastabruf: ${g.hinweis}` });
  if (!g.geschuetzt) {
    console.error(`ACCESS FEHLT: ${g.hinweis}. Ein Gast darf die Testadresse nicht ohne Anmeldung sehen. Erst Access einrichten, dann Leertest wiederholen. Kein Inhalt hochladen.`);
    process.exit(1);
  }
  console.log(`Leertest bestanden: ${g.hinweis}. Jetzt Nebenadressen prüfen (Plan, Sitzung 1).`);
  process.exit(0);
}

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
  // Vor jedem Inhalt: Ein Gast ohne Zugangsdaten muss an der Anmeldung enden.
  const g = await gastAbruf(randBasis(host));
  if (!g.erreichbar) stopp(`Testadresse antwortet nicht (${g.hinweis}). Zuerst „npm run hochladen -- --ziel cloudflare --leertest“.`);
  if (!g.geschuetzt) stopp(`ACCESS FEHLT: ${g.hinweis}. Ohne Zugangsschutz wird kein Inhalt hochgeladen.`);
  console.log(`Zugangsschutz: ${g.hinweis}`);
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
sichereDateiliste(liste);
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
// Bei Cloudflare unter der Randadresse jeder Datei (…/index.html → …/); unter Gesamtsperre nicht prüfbar.
const z = ziel === 'lokal' ? lokalZustand() : await cloudflareZustand(host, probenAusserhalbSperren(liste.dateien, aktiv));
if (z.digest === liste.digest && ziel === 'cloudflare' && !z.dateienGeprueft) {
  // Nur die Standdatei stimmt (z. B. unter Gesamtsperre): kein voller Beleg, später mit zustand nachprüfen.
  schreibe({ id, status: 'unklar', zeit: jetzt(), hinweis: `Nachprüfung: ${z.hinweis}` });
  stopp(`Nur die Standdatei stimmt, die Dateien sind ungeprüft (${z.hinweis}). Gilt nicht als bestätigt; nach dem Aufheben der Gesamtsperre „npm run zustand -- --ziel cloudflare“.`);
}
if (z.digest === liste.digest) {
  schreibe({ id, status: 'bestaetigt', zeit: jetzt(), hinweis: z.hinweis });
  console.log(`Bestätigt: Ziel liefert Digest ${liste.digest.slice(0, 16)}… aus.`);
} else {
  schreibe({ id, status: 'unklar', zeit: jetzt(), hinweis: `Nachprüfung: ${z.hinweis}` });
  stopp(`Nachprüfung ergibt keinen bestätigten Stand (${z.hinweis}). Gilt nicht als Veröffentlichung.`);
}
