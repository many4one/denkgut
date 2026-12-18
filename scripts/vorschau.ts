// Lokale Vorschau des Ausgabeordners mit simuliertem Rand (Sperrregeln aktiv).
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { starteRand } from './lib/rand.ts';
import { ladeSperrstandSync, quelleAusUmgebung } from '../src/lib/sperrstand.ts';
import { argument } from './lib/werkzeuge.ts';
import { lokalAktiverOrdner } from './lib/ziel.ts';

const ziel = argument('ziel');
const site = ziel === 'lokal' ? null : resolve(process.env.DENKGUT_AUSGABE ?? 'ausgabe', 'site');
if (site && !existsSync(site)) { console.error('Kein Ausgabeordner. Erst „npm run bauen“.'); process.exit(1); }
const quelle = quelleAusUmgebung();
const port = Number(argument('port') || 4321);
const r = await starteRand({
  wurzel: () => site ?? lokalAktiverOrdner(),
  // Nicht lesbare Quelle → jede Anfrage 503 (fail closed), nie ohne Sperrprüfung ausliefern.
  sperrstand: () => ladeSperrstandSync(quelle),
  zwischenspeicher: ziel === 'lokal',
}, port);
console.log(`${ziel === 'lokal' ? 'Simuliertes Testziel' : 'Vorschau'}: ${r.url}/  (Sperrstand: ${quelle}; Beenden mit Strg+C)`);
