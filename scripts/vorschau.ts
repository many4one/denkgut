// Lokale Vorschau des Ausgabeordners mit simuliertem Rand (Sperrregeln aktiv).
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { starteRand } from './lib/rand.ts';
import { ladeSperrstandSync, quelleAusUmgebung, istSimulationshost } from '../src/lib/sperrstand.ts';
import { argument, ausgabeOrdner, leseJson } from './lib/werkzeuge.ts';
import { lokalAktiverOrdner } from './lib/ziel.ts';

const ziel = argument('ziel');
const site = ziel === 'lokal' ? null : join(ausgabeOrdner(), 'site');
if (site && !existsSync(site)) { console.error('Kein Ausgabeordner. Erst „npm run bauen“.'); process.exit(1); }
// Für eine echte Adresse gebaut: Die Simulation gilt dort nicht. Die Vorschau zeigt dann den beim Aufbau
// von Cloudflare gelesenen Sperrstand (aktuelle Regeln stehen nur bei Cloudflare).
const aufbauHost = site ? (() => { try { return new URL(leseJson<{ basis: string }>(join(ausgabeOrdner(), 'kontrolle', 'aufbau.json')).basis).host; } catch { return ''; } })() : '';
const quelle = aufbauHost && !istSimulationshost(aufbauHost) ? `json:${join(ausgabeOrdner(), 'kontrolle', 'sperrstand-beim-aufbau.json')}` : quelleAusUmgebung();
const port = Number(argument('port') || 4321);
const r = await starteRand({
  wurzel: () => site ?? lokalAktiverOrdner(),
  // Nicht lesbare Quelle → jede Anfrage 503 (fail closed), nie ohne Sperrprüfung ausliefern.
  sperrstand: () => ladeSperrstandSync(quelle),
  zwischenspeicher: ziel === 'lokal',
}, port);
console.log(`${ziel === 'lokal' ? 'Simuliertes Testziel' : 'Vorschau'}: ${r.url}/  (Sperrstand: ${quelle}; Beenden mit Strg+C)`);
