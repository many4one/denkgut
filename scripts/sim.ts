// Hilfsbefehle für die lokale Simulation.
//   npm run sim -- einrichten | status | zurueckrollen --version <id> | zweitgeraet
import { existsSync, mkdirSync, cpSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { argument, schreibeJson } from './lib/werkzeuge.ts';
import { quelleAusUmgebung, ladeSperrstandSync } from '../src/lib/sperrstand.ts';
import { SPERRFORMAT } from '../src/lib/vertrag.ts';
import { lokalAktiveVersion, lokalVersionen, lokalZurueckrollen } from './lib/ziel.ts';

const befehl = process.argv[2];
const quelle = quelleAusUmgebung();
if (befehl === 'einrichten') {
  // Nie still einen leeren Sperrstand erzeugen, wenn es um ein echtes Ziel oder CI geht.
  if (process.env.CI === 'true' || !quelle.startsWith('datei:')) {
    console.error(`„sim einrichten“ ist nur für die lokale Simulation gedacht (Quelle ${quelle}${process.env.CI === 'true' ? ', CI' : ''}). Kein leerer Sperrstand angelegt.`);
    process.exit(1);
  }
  if (!existsSync(quelle.slice(6))) {
    schreibeJson(quelle.slice(6), { format: SPERRFORMAT, sperren: [] });
    console.log(`Leerer simulierter Sperrstand angelegt: ${quelle.slice(6)}`);
  } else console.log('Sperrstand vorhanden.');
} else if (befehl === 'status') {
  console.log(`Aktive Version: ${lokalAktiveVersion() ?? '–'}; Versionen: ${lokalVersionen().join(', ') || '–'}`);
  const s = ladeSperrstandSync(quelle);
  for (const x of s.sperren) console.log(`  ${x.id} ${x.art} ${x.fassung ?? ''} ${x.aufgehoben ? 'aufgehoben ' + x.aufgehoben.am : 'AKTIV'}`);
} else if (befehl === 'zurueckrollen') {
  const v = argument('version');
  if (!v) { console.error('--version <id> fehlt'); process.exit(1); }
  lokalZurueckrollen(v);
  console.log(`Simuliertes Ziel auf ${v} zurückgerollt.`);
} else if (befehl === 'zweitgeraet') {
  const ziel = resolve('.sim/zweitgeraet');
  mkdirSync(ziel, { recursive: true });
  for (const d of ['verzeichnis.json', 'notfallblatt.md']) cpSync(resolve('ausgabe/kontrolle', d), resolve(ziel, d));
  console.log(`Notfallkopie für das zweite Gerät: ${ziel}`);
} else {
  console.error('Befehle: einrichten | status | zurueckrollen --version <id> | zweitgeraet');
  process.exit(1);
}
void dirname;
