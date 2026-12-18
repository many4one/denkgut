// Sperrwirkung von außen prüfen (Simulation oder Testadresse).
//   npm run pruefen:extern -- --basis <url> --fassung <id> [--kontrolltext "<Text>"] [--offen]
// Anmeldung: DENKGUT_PRUEF_TOKEN (Simulation) oder CF_ACCESS_CLIENT_ID/SECRET (Testadresse).
import { resolve } from 'node:path';
import { argument, schalter, leseJson, type Dateiliste } from './lib/werkzeuge.ts';
import { pruefeSperrwirkung } from './lib/sperrwirkung.ts';

const basis = argument('basis') || 'http://127.0.0.1:4322';
const fassung = argument('fassung');
if (!fassung) { console.error('--fassung <id> fehlt'); process.exit(1); }
const headers: Record<string, string> = {};
if (process.env.DENKGUT_PRUEF_TOKEN) headers['cf-access-jwt-assertion'] = process.env.DENKGUT_PRUEF_TOKEN;
if (process.env.CF_ACCESS_CLIENT_ID) { headers['CF-Access-Client-Id'] = process.env.CF_ACCESS_CLIENT_ID; headers['CF-Access-Client-Secret'] = process.env.CF_ACCESS_CLIENT_SECRET ?? ''; }
const verzeichnis = leseJson(resolve(argument('verzeichnis') || 'ausgabe/kontrolle/verzeichnis.json'));
const liste = leseJson<Dateiliste>(resolve(argument('dateiliste') || 'ausgabe/kontrolle/dateiliste.json'));
const r = await pruefeSperrwirkung({ basis, headers, verzeichnis: verzeichnis as never, dateien: liste.dateien.map((d) => d.pfad), fassung, kontrolltexte: argument('kontrolltext') ? [argument('kontrolltext')!] : [], erwartetGesperrt: !schalter('offen') });
for (const z of r.zeilen) console.log(`${z.bewertung.padEnd(10)} ${String(z.status).padEnd(4)} ${z.kontrolltext ? 'TEXT ' : '     '}${z.url} ${z.quelle}`);
console.log(`\n${r.zeilen.length} Adressen geprüft, ${r.offen} offen, unklar (kein 403) oder nur Anmeldung, ${r.mitInhalt} mit Kontrolltext.`);
process.exit(schalter('offen') ? 0 : r.offen ? 1 : 0);
