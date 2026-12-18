// Stellt den tatsächlichen Zielstand fest und klärt einen offenen Versuch.
import { argument } from './lib/werkzeuge.ts';
import { lokalZustand, cloudflareZustand } from './lib/ziel.ts';
import { offenerVersuch, letzterWirksamer, schreibe } from './lib/protokoll.ts';
import { jetzt, leseJson } from './lib/werkzeuge.ts';
import { resolve, join } from 'node:path';

// Ein offener Versuch wird immer gegen sein eigenes Ziel und seinen Host geklärt.
const offen = offenerVersuch();
const angefragt = argument('ziel');
if (offen && angefragt && offen.start.ziel && angefragt !== offen.start.ziel) {
  console.error(`Der offene Versuch ${offen.id} betrifft das Ziel „${offen.start.ziel}“, nicht „${angefragt}“.`);
  process.exit(1);
}
const ziel = offen?.start.ziel ?? angefragt ?? 'lokal';
const host = offen?.start.host || (() => { try { return new URL(leseJson<{ basis: string }>(join(resolve(process.env.DENKGUT_AUSGABE ?? 'ausgabe'), 'kontrolle', 'aufbau.json')).basis).host; } catch { return process.env.DENKGUT_TEST_HOST ?? ''; } })();
const z = ziel === 'lokal' ? lokalZustand() : await cloudflareZustand(host);
console.log(`Ziel ${ziel}${ziel === 'lokal' ? '' : ' (' + host + ')'}: erreichbar=${z.erreichbar}, Version=${z.version ?? '–'}, Digest=${z.digest ?? '–'} (${z.hinweis})`);
if (!offen) { console.log('Kein offener Versuch.'); process.exit(0); }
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
