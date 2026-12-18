// Stellt den tatsächlichen Zielstand fest und klärt einen offenen Versuch.
import { argument } from './lib/werkzeuge.ts';
import { lokalZustand, cloudflareZustand } from './lib/ziel.ts';
import { offenerVersuch, letzterWirksamer, schreibe, bestaetigteDigests } from './lib/protokoll.ts';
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
const host = offen?.start.host || (() => { try { return new URL(leseJson<{ basis: string }>(join(ausgabeOrdner(), 'kontrolle', 'aufbau.json')).basis).host; } catch { return process.env.DENKGUT_TEST_HOST ?? ''; } })();
const z = ziel === 'lokal' ? lokalZustand() : await cloudflareZustand(host);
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
  console.log(`Kein offener Versuch. Ziel liefert ${bestaetigt ? 'den zuletzt bestätigten Stand' : 'keinen bestätigten Stand (noch nichts hochgeladen)'}.`);
  process.exit(0);
}
const vorher = letzterWirksamer(ziel, ziel === 'lokal' ? undefined : host);
let status: 'wirksam-nach-zustandspruefung' | 'nicht-wirksam' | 'abweichend-gesperrt';
if (!z.erreichbar) { console.log(`Versuch ${offen.id} bleibt ungeklärt: Ziel nicht prüfbar.`); process.exit(1); }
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
