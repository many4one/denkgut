// Gegenproben zu den sechs Befunden der externen Prüfung von A0.
// Jeder Test stellt den geprüften Fehlerfall nach; vor der Korrektur schlug er fehl.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { arbeitskopie, skript, PROJEKT, F1, DOSSIER, KONTROLLE_ALPHA } from './hilfen.ts';
import { pruefeErzeugtenOrdner } from '../scripts/lib/werkzeuge.ts';
import { sperrstandAusRegeln } from '../src/lib/sperrstand.ts';
import { cloudflareAusdruck, erstellePlan } from '../src/lib/adressen.ts';
import { starteRand } from '../scripts/lib/rand.ts';
import { ladeSperrstandDatei } from '../src/lib/sperrstand.ts';
import { pruefeSperrwirkung } from '../scripts/lib/sperrwirkung.ts';
import type { Paket } from '../src/lib/vertrag.ts';

const F1P = '/publikationen/standmitteilung-test/f1/';
const paket = (): Paket => JSON.parse(readFileSync(join(PROJEKT, 'daten/beispiel/paket.json'), 'utf8'));
const ok = (w: string, name: string, args: string[] = [], env: Record<string, string> = {}) => {
  const r = skript(w, name, args, env);
  assert.equal(r.status, 0, `${name} ${args.join(' ')}:\n${r.ausgabe}`);
  return r.ausgabe;
};
// Asynchron starten, damit nachgebildete Server im Testprozess antworten können.
const skriptA = (w: string, name: string, args: string[] = [], env: Record<string, string> = {}) => new Promise<{ status: number; ausgabe: string }>((fertig) => {
  const c = spawn(process.execPath, [join('scripts', `${name}.ts`), ...args], { cwd: w, env: { ...process.env, DENKGUT_SPERRSTAND: undefined, DENKGUT_AUSGABE: undefined, CI: undefined, DENKGUT_ADRESSBUCH_FEST: undefined, DENKGUT_TEST_HOST: undefined, ...env } as NodeJS.ProcessEnv });
  let a = '';
  c.stdout.on('data', (d) => (a += d)); c.stderr.on('data', (d) => (a += d));
  c.on('close', (status) => fertig({ status: status ?? -1, ausgabe: a }));
});
const okA = async (w: string, name: string, args: string[] = [], env: Record<string, string> = {}) => {
  const r = await skriptA(w, name, args, env);
  assert.equal(r.status, 0, `${name} ${args.join(' ')}:\n${r.ausgabe}`);
  return r.ausgabe;
};
const aktiv = (w: string) => join(w, '.sim/ziel/versionen', JSON.parse(readFileSync(join(w, '.sim/ziel/aktiv.json'), 'utf8')).version);

async function server(antwort: (url: string) => { status: number; body: string; typ?: string }): Promise<{ s: Server; url: string }> {
  const s = createServer((q, r) => {
    let daten = '';
    q.on('data', (c) => (daten += c));
    q.on('end', () => {
      const a = antwort(`${q.method} ${q.url}`);
      r.writeHead(a.status, { 'content-type': a.typ ?? 'text/plain', connection: 'close' });
      r.end(a.body);
    });
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return { s, url: `http://127.0.0.1:${(s.address() as { port: number }).port}` };
}

// ---- Befund 1: Falsch gesetzte Umgebungsvariable löscht Projektverzeichnis ----
test('Befund 1: Schutzprüfung lehnt Wurzel, Benutzerordner, Projekt und Elternordner ab (ohne zu löschen)', () => {
  // Nur die Prüffunktion; sie löscht nichts.
  for (const p of ['/', homedir(), PROJEKT, join(PROJEKT, '..'), process.cwd()]) assert.throws(() => pruefeErzeugtenOrdner(p), /Nichts gelöscht/, p);
});

test('Befund 1: Aufbau löscht weder das Projekt noch einen fremden Ordner (nur innerhalb der Wegwerfkopie)', () => {
  const w = arbeitskopie('k1');
  ok(w, 'sim', ['einrichten']);
  // a) Projektordner der Kopie selbst
  let r = skript(w, 'bauen', [], { DENKGUT_AUSGABE: '.' });
  assert.equal(r.status, 1, r.ausgabe);
  assert.match(r.ausgabe, /Nichts gelöscht/);
  assert.ok(existsSync(join(w, 'package.json')) && existsSync(join(w, 'daten/beispiel/paket.json')), 'Projekt intakt');
  // b) Fremder Ordner mit eigenen Dateien innerhalb der Kopie
  const fremd = join(w, 'daten');
  r = skript(w, 'bauen', [], { DENKGUT_AUSGABE: fremd });
  assert.equal(r.status, 1, r.ausgabe);
  assert.ok(existsSync(join(fremd, 'beispiel/paket.json')), 'fremder Ordner intakt');
  // c) Normalfall und Wiederholung funktionieren (Marke im erzeugten Ordner)
  ok(w, 'bauen');
  assert.ok(existsSync(join(w, 'ausgabe/.denkgut-erzeugt')));
  ok(w, 'bauen');
});

// ---- Befund 2: Cloudflare-Upload fragt die lokale Simulation statt Cloudflare ----
test('Befund 2: Cloudflare-Upload und Aufbau für echte Adressen lesen nur den Cloudflare-Sperrstand', async () => {
  const w = arbeitskopie('k2');
  ok(w, 'sim', ['einrichten']);
  // a) Aufbau für eine echte Adresse fragt nie die Simulation
  let r = skript(w, 'bauen', [], { DENKGUT_BASIS_URL: 'https://a0-test.example.org' });
  assert.equal(r.status, 1, r.ausgabe);
  assert.match(r.ausgabe, /CF_ZONE_ID und ein lesendes API-Token fehlen/);
  r = skript(w, 'bauen', [], { DENKGUT_BASIS_URL: 'https://a0-test.example.org', DENKGUT_SPERRSTAND: 'datei:.sim/extern/sperrstand.json' });
  assert.equal(r.status, 1);
  assert.match(r.ausgabe, /gilt nur der Sperrstand bei Cloudflare/);
  // b) Externe Gesamtsperre bei Cloudflare (nachgebildete API) stoppt Aufbau-Freigabe und Upload,
  //    obwohl der lokale Simulationssperrstand leer ist.
  const regeln: unknown[] = [];
  const api = await server((u) => u.includes('/rulesets/phases/http_request_firewall_custom/entrypoint')
    ? { status: 200, body: JSON.stringify({ result: { id: 'rs', rules: regeln } }), typ: 'application/json' }
    : { status: 404, body: '{}' });
  const cf = { DENKGUT_CF_API: api.url, CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE_LESEN: 'nur-test', DENKGUT_BASIS_URL: 'https://a0-test.example.org', DENKGUT_TEST_HOST: 'a0-test.example.org' };
  try {
    await okA(w, 'bauen', [], cf);
    assert.equal(JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/aufbau.json'), 'utf8')).sperrstand_quelle, 'cloudflare');
    await okA(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], cf);
    regeln.push({ id: 'r1', description: 'denkgut-sperre|s-1|gesamt||2026-12-18', expression: '(http.host eq "a0-test.example.org")', action: 'block', enabled: true });
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare'], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /Gesamtsperre aktiv/);
    // Ausdrücklich gesetzte Simulation wird für Cloudflare abgelehnt
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare'], { ...cf, DENKGUT_SPERRSTAND: 'datei:.sim/extern/sperrstand.json' });
    assert.equal(r.status, 1);
    assert.match(r.ausgabe, /gilt nur der Sperrstand bei Cloudflare/);
    assert.ok(!existsSync(join(w, '.protokoll/uebertragungen.jsonl')), 'kein Upload-Versuch begonnen');
    // Ein lokal (Simulation) gebauter Stand wird nie zu Cloudflare hochgeladen
    ok(w, 'bauen');
    ok(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja']);
    regeln.length = 0;
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare'], { ...cf, DENKGUT_BASIS_URL: '' });
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /nicht von Cloudflare|Host/);
  } finally {
    api.s.close();
  }
});

// ---- Befund 3: Manuell eingerichtete Sperre wird beim nächsten Aufbau übersehen ----
test('Befund 3: Regeln ohne eindeutige Denkgut-Beschreibung stoppen den Aufbau; Notfallblatt nennt die Beschreibung', async () => {
  const ausdruck = cloudflareAusdruck('a0-test.example.org', [{ praefix: F1P }]);
  assert.throws(() => sperrstandAusRegeln([{ id: 'r1', description: 'Sperre wegen Hinweis', expression: ausdruck, action: 'block' }]), /keine Denkgut-Beschreibung/);
  assert.throws(() => sperrstandAusRegeln([{ id: 'r2', expression: ausdruck, action: 'block' }]), /ohne Beschreibung/);
  assert.throws(() => sperrstandAusRegeln([{ id: 'r3', description: 'denkgut-sperre|s-1|gezielt||2026-12-18', expression: ausdruck, action: 'block' }]), /ohne Fassung/);
  assert.throws(() => sperrstandAusRegeln([{ id: 'r4', description: 'denkgut-sperre|s-1|gezielt|x|2026-12-18', expression: ausdruck, action: 'managed_challenge' }]), /Aktion muss/);
  // Deaktivierte und ausdrücklich fremde Regeln stören nicht
  process.env.DENKGUT_FREMDE_REGELN = 'r9';
  try {
    assert.deepEqual(sperrstandAusRegeln([
      { id: 'r8', description: 'irgendwas', expression: ausdruck, action: 'block', enabled: false },
      { id: 'r9', description: 'Ratenbegrenzung', expression: 'true', action: 'block' },
    ]).sperren, []);
  } finally {
    delete process.env.DENKGUT_FREMDE_REGELN;
  }
  // Falsche Fassungskennung, aber richtiger Ausdruck: Die Pfade sperren Fassung 1 trotzdem.
  const s = sperrstandAusRegeln([{ id: 'r5', description: 'denkgut-sperre|s-1|gezielt|vertippt-f1|2026-12-18', expression: ausdruck, action: 'block' }]);
  const plan = erstellePlan(paket(), s);
  assert.ok(plan.gesperrt.has(F1), 'Fassung 1 über ihren Adressbereich gesperrt');
  assert.ok(!plan.artikel.some((a) => a.fassung.id === F1));
  assert.ok(plan.nichtVeroeffentlicht.some((n) => n.fassung === DOSSIER));
  // Notfallblatt: fertige Beschreibung je Fassung und für die Gesamtsperre
  const w = arbeitskopie('k3');
  ok(w, 'sim', ['einrichten']);
  ok(w, 'bauen');
  const blatt = readFileSync(join(w, 'ausgabe/kontrolle/notfallblatt.md'), 'utf8');
  for (const f of [F1, 'werk-standmitteilung-f2', DOSSIER]) assert.ok(blatt.includes(`denkgut-sperre|s-<JJJJMMTT-HHMM>|gezielt|${f}|<JJJJ-MM-TT>`), f);
  assert.ok(blatt.includes('denkgut-sperre|s-<JJJJMMTT-HHMM>|gesamt||<JJJJ-MM-TT>'));
  // Die Beschreibung aus dem Notfallblatt ist für den Aufbau lesbar
  const beschreibung = blatt.match(new RegExp(`denkgut-sperre\\|s-<JJJJMMTT-HHMM>\\|gezielt\\|${F1}\\|<JJJJ-MM-TT>`))![0].replace('<JJJJMMTT-HHMM>', '20261218-1200').replace('<JJJJ-MM-TT>', '2026-12-18');
  const v = JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/verzeichnis.json'), 'utf8'));
  const gelesen = sperrstandAusRegeln([{ id: 'r6', description: beschreibung, expression: v.fassungen.find((x: { fassung: string }) => x.fassung === F1).cloudflare_gezielt, action: 'block' }]);
  assert.equal(gelesen.sperren[0].fassung, F1);
});

// ---- Befund 4: Alter Text kommt nach dem Entsperren aus dem Zwischenspeicher zurück ----
test('Befund 4: Nach Sperre, bereinigtem Stand und Entsperren erscheint der alte Text nicht wieder', async () => {
  const w = arbeitskopie('k4');
  ok(w, 'sim', ['einrichten']);
  ok(w, 'bauen'); ok(w, 'bestaetigen', ['--ziel', 'lokal', '--ja']); ok(w, 'hochladen', ['--ziel', 'lokal']);
  const v1 = JSON.parse(readFileSync(join(w, '.sim/ziel/aktiv.json'), 'utf8')).version as string;
  const rand = await starteRand({ wurzel: () => aktiv(w), sperrstand: () => ladeSperrstandDatei(join(w, '.sim/extern/sperrstand.json')), zwischenspeicher: true });
  const hole = async (p: string) => { const r = await fetch(rand.url + p); const t = await r.text(); return { status: r.status, alpha: t.includes('siebzehn blaue Ordner'), quelle: r.headers.get('x-sim-quelle') }; };
  try {
    assert.equal((await hole(F1P)).status, 200);
    assert.equal((await hole(F1P)).quelle, 'cache', 'Zwischenspeicher gefüllt');
    ok(w, 'sperren', ['--fassung', F1, '--grund', 'Gegenprobe 4']);
    assert.equal((await hole(F1P)).status, 403);
    // Solange die aktive Bereitstellung Fassung 1 noch enthält, hebt entsperren nicht still auf.
    const id = ladeSperrstandDatei(join(w, '.sim/extern/sperrstand.json')).sperren[0].id;
    const r = skript(w, 'entsperren', ['--sperre', id, '--freigabe', 'Gegenprobe']);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /sofort wieder ausliefern/);
    // Bereinigt neu bauen und hochladen, dann entsperren
    ok(w, 'bauen'); ok(w, 'bestaetigen', ['--ziel', 'lokal', '--ja']); ok(w, 'hochladen', ['--ziel', 'lokal']);
    assert.match(ok(w, 'entsperren', ['--sperre', id, '--freigabe', 'Gegenprobe']), /Zwischenspeicher am Rand leeren/);
    for (const p of [F1P, F1P + 'standmitteilung-test-f1.pdf', '/dossiers/vorsorge-test/f1/']) {
      const a = await hole(p);
      assert.ok(!a.alpha && a.status === 404, `${p}: ${a.status} aus ${a.quelle} (alter Text: ${a.alpha})`);
    }
    // Rückrollen auf den alten Stand ist eine bewusste Wiederveröffentlichung, kein Cache-Rest
    ok(w, 'sim', ['zurueckrollen', '--version', v1]);
    const zurueck = await hole(F1P);
    assert.ok(zurueck.status === 200 && zurueck.alpha, 'Rückrollen liefert v1 bewusst wieder aus');
  } finally {
    rand.server.close();
  }
});

// ---- Befund 5: Falsche Erfolgsmeldung bei Serverfehlern ----
test('Befund 5: Nur 403 gilt als Sperre; Serverfehler, 404 und Weiterleitungen sind Fehlschläge', async () => {
  const v = { fassungen: [{ fassung: F1, direkt: [F1P], abgeleitet: [], frueher: [], geteilt: [], sperrpfade_gezielt: [{ praefix: F1P }, { genau: '/feed.xml' }] }] };
  const dateien = [F1P + 'index.html', F1P + 'standmitteilung-test-f1.pdf'];
  for (const [status, erwartetOffen] of [[500, true], [503, true], [404, true], [302, true], [200, true], [403, false]] as const) {
    const s = await server((u) => (u === 'GET /ueber/' ? { status: 200, body: 'Über' } : { status, body: status === 200 ? KONTROLLE_ALPHA : 'x' }));
    try {
      const r = await pruefeSperrwirkung({ basis: s.url, headers: {}, verzeichnis: v as never, dateien, fassung: F1, kontrolltexte: [KONTROLLE_ALPHA], erwartetGesperrt: true });
      assert.equal(r.offen === r.zeilen.length, erwartetOffen, `Status ${status}: ${r.offen}/${r.zeilen.length} als Fehlschlag gezählt`);
      if (!erwartetOffen) assert.equal(r.offen, 0);
    } finally {
      s.s.close();
    }
  }
  // Positivkontrolle: liefert auch sie keinen Inhalt, gibt es keinen Nachweis
  const s = await server(() => ({ status: 403, body: 'x' }));
  try {
    await assert.rejects(pruefeSperrwirkung({ basis: s.url, headers: {}, verzeichnis: v as never, dateien, fassung: F1, kontrolltexte: [], erwartetGesperrt: true }), /Positivkontrolle/);
  } finally {
    s.s.close();
  }
});

// ---- Befund 6: Nach der Freigabe veränderte Standdatei wird akzeptiert ----
test('Befund 6: Veränderte Standdatei stoppt den Upload; abweichende Standdatei am Ziel bestätigt nichts', () => {
  const w = arbeitskopie('k6');
  ok(w, 'sim', ['einrichten']);
  ok(w, 'bauen'); ok(w, 'bestaetigen', ['--ziel', 'lokal', '--ja']);
  const stand = join(w, 'ausgabe/site/denkgut-stand.txt');
  const echt = readFileSync(stand, 'utf8');
  writeFileSync(stand, 'manipuliert\n');
  let r = skript(w, 'hochladen', ['--ziel', 'lokal']);
  assert.equal(r.status, 1, r.ausgabe);
  assert.match(r.ausgabe, /Standdatei denkgut-stand\.txt fehlt oder weicht/);
  assert.ok(!existsSync(join(w, '.sim/ziel/aktiv.json')), 'nichts hochgeladen');
  // Mit echter Standdatei klappt es; eine danach am Ziel veränderte Standdatei gilt nicht als bestätigt.
  writeFileSync(stand, echt);
  ok(w, 'hochladen', ['--ziel', 'lokal']);
  appendFileSync(join(aktiv(w), 'denkgut-stand.txt'), 'x');
  r = skript(w, 'zustand', ['--ziel', 'lokal']);
  assert.match(r.ausgabe, /Digest=abweichend:/);
});
