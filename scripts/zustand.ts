// Stellt den tatsächlichen Zielstand fest und klärt einen offenen Versuch.
import { argument } from './lib/werkzeuge.ts';
import { lokalZustand, cloudflareZustand, probenAusserhalbSperren, randBasis } from './lib/ziel.ts';
import { gastAbruf } from './lib/abruf.ts';
import { ladeSperrstandCloudflare } from '../src/lib/sperrstand.ts';
import { aktiveSperren } from '../src/lib/vertrag.ts';
import { existsSync } from 'node:fs';
import type { Dateiliste } from './lib/werkzeuge.ts';
import { offenerVersuch, letzterWirksamer, schreibe, bestaetigteDigests, gesicherteDateiliste } from './lib/protokoll.ts';
import { jetzt, leseJson, ausgabeOrdner } from './lib/werkzeuge.ts';
import { join } from 'node:path';

// Ein offener Versuch wird immer gegen sein eigenes Ziel und seinen Host geklärt.
const offen = offenerVersuch();
const angefragt = argument('ziel');
if (offen && angefragt && offen.start.ziel && angefragt !== offen.start.ziel) {
  console.error(`Der offene Versuch ${offen.id} betrifft das Ziel „${offen.start.ziel}“, nicht „${angefragt}“.`);
  process.exit(1);
}
const ziel = offen?.start.ziel ?? angefragt ?? 'lokal';
if (ziel === 'cloudflare') { try { randBasis('pruefung.example'); } catch (e) { console.error('ABGEBROCHEN: ' + (e instanceof Error ? e.message : e)); process.exit(1); } }
const host = offen?.start.host || (() => { try { return new URL(leseJson<{ basis: string }>(join(ausgabeOrdner(), 'kontrolle', 'aufbau.json')).basis).host; } catch { return process.env.DENKGUT_TEST_HOST ?? ''; } })();

// Erstbereitstellung gescheitert (z. B. Rechte für die Custom Domain): Der Host löst nicht auf oder
// antwortet nicht. Nur dann, ausdrücklich begründet und nur vor dem ersten bestätigten Stand,
// gilt der offene Versuch als nicht wirksam.
const nichtBereitgestellt = argument('nicht-bereitgestellt');
if (nichtBereitgestellt !== undefined) {
  const stopp = (m: string): never => { console.error('ABGEBROCHEN: ' + m); process.exit(1); };
  if (!nichtBereitgestellt) stopp('--nicht-bereitgestellt "<Name, Begründung>" braucht eine Begründung.');
  if (!offen || ziel !== 'cloudflare') { stopp('--nicht-bereitgestellt gilt nur für einen offenen Versuch am Ziel cloudflare.'); process.exit(1); }
  if (letzterWirksamer('cloudflare', host)) stopp(`An ${host} gibt es schon einen bestätigten Stand; ein Fehlschlag ist dort mit „zustand“ normal zu klären.`);
  // Ein kurzer Netzausfall darf einen bereitgestellten Versuch nicht als nicht wirksam erscheinen lassen:
  // mehrfach mit Abstand prüfen, ohne und mit Service-Token.
  const versuche = 3, abstandS = Number(process.env.DENKGUT_NB_ABSTAND ?? 30);
  let g = await gastAbruf(randBasis(host));
  for (let i = 1; i <= versuche; i++) {
    if (g.erreichbar) stopp(`${host} antwortet (${g.hinweis}). Dann ist etwas bereitgestellt; normal mit „zustand“ klären.`);
    const mitToken = await cloudflareZustand(host);
    if (mitToken.erreichbar || mitToken.digest) stopp(`${host} antwortet mit Service-Token (${mitToken.hinweis}). Normal mit „zustand“ klären.`);
    if (i === versuche) break;
    await new Promise((r) => setTimeout(r, abstandS * 1000));
    g = await gastAbruf(randBasis(host));
  }
  schreibe({ id: offen.id, status: 'nicht-wirksam', zeit: jetzt(), hinweis: `Nicht bereitgestellt (${g.hinweis}): ${nichtBereitgestellt}` });
  console.log(`Versuch ${offen.id}: nicht-wirksam (Host antwortet nicht). Begründung vermerkt.`);
  process.exit(0);
}

let z = ziel === 'lokal' ? lokalZustand() : await cloudflareZustand(host);
// Cloudflare: Stimmt die Standdatei mit einer lokalen Ausgabe überein, auch jede Datei prüfen
// (außerhalb aktiver Sperren, die bei Cloudflare gelesen werden). Sonst bleiben die Dateien ungeprüft.
let ungeprueft = '';
if (ziel === 'cloudflare' && z.digest && !z.digest.startsWith('abweichend:')) {
  // Zuerst die beim Upload gesicherte Liste (übersteht jeden Neuaufbau), sonst die lokale Ausgabe.
  const listePfad = join(ausgabeOrdner(), 'kontrolle', 'dateiliste.json');
  const lokal = existsSync(listePfad) ? leseJson<Dateiliste>(listePfad) : null;
  const liste = gesicherteDateiliste(z.digest) ?? (lokal && lokal.digest === z.digest ? lokal : null);
  if (!liste) ungeprueft = 'keine gesicherte Dateiliste und keine lokale Ausgabe mit diesem Digest';
  else {
    try {
      const aktiv = aktiveSperren(await ladeSperrstandCloudflare());
      z = await cloudflareZustand(host, probenAusserhalbSperren(liste.dateien, aktiv));
      if (!z.dateienGeprueft) ungeprueft = 'Gesamtsperre aktiv';
    } catch (e) {
      ungeprueft = `Sperrstand nicht feststellbar: ${e instanceof Error ? e.message : e}`;
    }
  }
  if (ungeprueft) z = { ...z, hinweis: `${z.hinweis}; Dateien ungeprüft (${ungeprueft})` };
}
console.log(`Ziel ${ziel}${ziel === 'lokal' ? '' : ' (' + host + ')'}: erreichbar=${z.erreichbar}, Version=${z.version ?? '–'}, Digest=${z.digest ?? '–'} (${z.hinweis})`);
if (!offen) {
  // Auch ohne offenen Versuch: Liefert das Ziel nicht den zuletzt bestätigten Stand, gilt nichts als bestätigt.
  const bestaetigt = letzterWirksamer(ziel, ziel === 'lokal' ? undefined : host);
  const frueher = new Set(bestaetigteDigests(ziel, ziel === 'lokal' ? undefined : host));
  const abweichend = (z.digest ?? '').startsWith('abweichend:') || (bestaetigt && z.erreichbar && z.digest !== bestaetigt.start.digest && !(z.digest && frueher.has(z.digest)));
  if (!abweichend && bestaetigt && z.digest && z.digest !== bestaetigt.start.digest) console.log('Hinweis: Das Ziel liefert einen früher bestätigten Stand (Rückrollen).');
  if (abweichend) {
    console.log(`ABWEICHUNG: Das Ziel liefert nicht den zuletzt bestätigten Stand${bestaetigt ? ` (${bestaetigt.id}, Digest ${String(bestaetigt.start.digest).slice(0, 16)}…)` : ''}.`);
    console.log('Dieser Zielstand gilt nicht als bestätigt; der nächste Upload stoppt, bis die Abweichung geklärt ist. Vorsorglich Gesamtsperre prüfen, Ursache klären, dann einen geprüften Stand mit --abweichung-geklaert "<Name, Begründung>" hochladen.');
    process.exit(2);
  }
  if (!z.erreichbar) { console.log('Kein offener Versuch, Ziel aber nicht prüfbar.'); process.exit(1); }
  if (ungeprueft) {
    console.log(`Kein offener Versuch. Die Standdatei nennt ${bestaetigt ? 'den zuletzt bestätigten Stand' : 'einen Stand'}, die Dateien sind aber ungeprüft (${ungeprueft}). Kein Nachweis.`);
    process.exit(3);
  }
  console.log(`Kein offener Versuch. Ziel liefert ${bestaetigt ? 'den zuletzt bestätigten Stand' : 'keinen bestätigten Stand (noch nichts hochgeladen)'}.`);
  process.exit(0);
}
const vorher = letzterWirksamer(ziel, ziel === 'lokal' ? undefined : host);
let status: 'wirksam-nach-zustandspruefung' | 'nicht-wirksam' | 'abweichend-gesperrt';
if (!z.erreichbar) { console.log(`Versuch ${offen.id} bleibt ungeklärt: Ziel nicht prüfbar.`); process.exit(1); }
if (z.digest && ungeprueft && (z.digest === offen.start.digest || z.digest === vorher?.start.digest)) {
  console.log(`Versuch ${offen.id} bleibt ungeklärt: Standdatei nennt ${z.digest === offen.start.digest ? 'den Versuch' : 'einen Stand'}, Dateien ungeprüft (${ungeprueft}).`);
  process.exit(1);
}
if (z.digest && z.digest === offen.start.digest) status = 'wirksam-nach-zustandspruefung';
else if (z.digest && vorher && z.digest === vorher.start.digest) status = 'nicht-wirksam';
else if (!z.digest && !vorher) status = 'nicht-wirksam';
else status = 'abweichend-gesperrt';
schreibe({ id: offen.id, status, zeit: jetzt(), hinweis: `Zustandsprüfung: Ziel-Digest ${z.digest ?? 'keiner'}` });
console.log(`Versuch ${offen.id}: ${status}.`);
if (status === 'abweichend-gesperrt') {
  console.log('Der Zielstand entspricht weder dem Versuch noch dem letzten bestätigten Stand. Vorsorglich Gesamtsperre prüfen und den Stand manuell klären.');
  process.exit(2);
}
