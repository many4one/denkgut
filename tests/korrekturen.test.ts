import { createHash } from 'node:crypto';
// Gegenproben zu den sechs Befunden der externen Prüfung von A0.
// Jeder Test stellt den geprüften Fehlerfall nach; vor der Korrektur schlug er fehl.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, chmodSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { arbeitskopie, skript, PROJEKT, F1, F2, DOSSIER, KONTROLLE_ALPHA, KONTROLLE_BETA } from './hilfen.ts';
import { cloudflareAusdruck, erstellePlan, adressbuchErgaenzen, leeresAdressbuch } from '../src/lib/adressen.ts';
import { starteRand } from '../scripts/lib/rand.ts';
import { ladeSperrstandDatei } from '../src/lib/sperrstand.ts';
import { pruefeSperrwirkung } from '../scripts/lib/sperrwirkung.ts';
import type { Paket } from '../src/lib/vertrag.ts';

const F1P = '/publikationen/standmitteilung-test/f1/';
const F2P = '/publikationen/standmitteilung-test/f2/';
const DP = '/dossiers/vorsorge-test/f1/';
// Neue Funktionen erst im Test laden: So läuft die Datei auch gegen den Stand vor der Korrektur,
// und jeder Test schlägt dort einzeln fehl.
const neu = { werkzeuge: () => import('../scripts/lib/werkzeuge.ts') as Promise<Record<string, any>>, sperrstand: () => import('../src/lib/sperrstand.ts') as Promise<Record<string, any>> };
const paket = (): Paket => JSON.parse(readFileSync(join(PROJEKT, 'daten/beispiel/paket.json'), 'utf8'));
const ok = (w: string, name: string, args: string[] = [], env: Record<string, string> = {}) => {
  const r = skript(w, name, args, env);
  assert.equal(r.status, 0, `${name} ${args.join(' ')}:\n${r.ausgabe}`);
  return r.ausgabe;
};
// Asynchron starten, damit nachgebildete Server im Testprozess antworten können.
const skriptA = (w: string, name: string, args: string[] = [], env: Record<string, string> = {}) => new Promise<{ status: number; ausgabe: string }>((fertig) => {
  const c = spawn(process.execPath, [name.startsWith('/') ? name : join('scripts', `${name}.ts`), ...args], { cwd: w, env: { ...process.env, DENKGUT_SPERRSTAND: undefined, DENKGUT_AUSGABE: undefined, CI: undefined, DENKGUT_ADRESSBUCH_FEST: undefined, DENKGUT_TEST_HOST: undefined, ...env } as NodeJS.ProcessEnv });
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

async function server(antwort: (url: string) => { status: number; body: string; typ?: string; kopf?: Record<string, string> }): Promise<{ s: Server; url: string }> {
  const s = createServer((q, r) => {
    let daten = '';
    q.on('data', (c) => (daten += c));
    q.on('end', () => {
      const a = antwort(`${q.method} ${q.url}`);
      r.writeHead(a.status, { 'content-type': a.typ ?? 'text/plain', connection: 'close', ...(a.kopf ?? {}) });
      r.end(a.body);
    });
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return { s, url: `http://127.0.0.1:${(s.address() as { port: number }).port}` };
}

// ---- Befund 1: Falsch gesetzte Umgebungsvariable löscht Projektverzeichnis ----
test('Befund 1: Schutzprüfung lehnt Wurzel, Benutzerordner, Projekt und Elternordner ab (ohne zu löschen)', async () => {
  // Nur die Prüffunktion; sie löscht nichts.
  const { pruefeErzeugtenOrdner } = await neu.werkzeuge();
  assert.equal(typeof pruefeErzeugtenOrdner, 'function', 'Schutzprüfung vorhanden');
  for (const p of ['/', homedir(), PROJEKT, join(PROJEKT, '..'), process.cwd()]) assert.throws(() => pruefeErzeugtenOrdner(p), /Nichts gelöscht/, p);
  // Ein Einhängepunkt (eigenes Laufwerk) wird als Ziel abgelehnt; Vorbereitung und Tausch blieben sonst nicht auf einem Laufwerk.
  if (existsSync('/dev/shm') && statSync('/dev/shm').dev !== statSync('/dev').dev) assert.throws(() => pruefeErzeugtenOrdner('/dev/shm'), /Einhängepunkt/);
});

test('Befund 1: Aufbau löscht weder das Projekt noch einen fremden Ordner (nur innerhalb der Wegwerfkopie)', async () => {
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
  // c) Leere Variable ergibt nicht das Projektverzeichnis
  r = skript(w, 'bauen', [], { DENKGUT_AUSGABE: '' });
  assert.equal(r.status, 1, r.ausgabe);
  assert.match(r.ausgabe, /leer/);
  assert.ok(existsSync(join(w, 'package.json')), 'Projekt intakt');
  // d) Entbehrlicher Testordner mit fremder Markierungsdatei (und einem Ordner „site“)
  const markiert = join(w, 'fremd-markiert');
  mkdirSync(join(markiert, 'site'), { recursive: true });
  writeFileSync(join(markiert, 'fremd-markierung.txt'), 'gehört einem anderen Werkzeug\n');
  writeFileSync(join(markiert, 'site', 'index.html'), 'fremd');
  r = skript(w, 'bauen', [], { DENKGUT_AUSGABE: markiert });
  assert.equal(r.status, 1, r.ausgabe);
  assert.match(r.ausgabe, /Nichts gelöscht/);
  assert.equal(readFileSync(join(markiert, 'site', 'index.html'), 'utf8'), 'fremd', 'fremder Ordner unverändert');
  // e) „site“ und „kontrolle“ ohne Denkgut-Dateiliste gelten nicht als alte Ausgabe
  const aehnlich = join(w, 'aehnlich');
  mkdirSync(join(aehnlich, 'site'), { recursive: true }); mkdirSync(join(aehnlich, 'kontrolle'));
  writeFileSync(join(aehnlich, 'kontrolle', 'notiz.txt'), 'fremd');
  r = skript(w, 'bauen', [], { DENKGUT_AUSGABE: aehnlich });
  assert.equal(r.status, 1, r.ausgabe);
  assert.ok(existsSync(join(aehnlich, 'kontrolle', 'notiz.txt')));
  // f) Normalfall und Wiederholung funktionieren (Marke im erzeugten Ordner)
  ok(w, 'bauen');
  assert.ok(existsSync(join(w, 'ausgabe/.denkgut-erzeugt')));
  const geprueft = readFileSync(join(w, 'ausgabe/kontrolle/dateiliste.json'), 'utf8');
  // g) Fehler beim Schreiben der neuen Ausgabe: die letzte geprüfte Ausgabe bleibt vollständig erhalten
  r = skript(w, 'bauen', [], { DENKGUT_TEST_ABBRUCH: 'ausgabe-schreiben' });
  assert.equal(r.status, 1, r.ausgabe);
  assert.equal(readFileSync(join(w, 'ausgabe/kontrolle/dateiliste.json'), 'utf8'), geprueft, 'letzte geprüfte Ausgabe unverändert');
  assert.ok(existsSync(join(w, 'ausgabe/site/index.html')) && existsSync(join(w, 'ausgabe/kontrolle/aufbau.json')));
  assert.deepEqual(readdirSync(w).filter((n) => /^\.ausgabe\.(neu|alt)-/.test(n)), [], 'keine Reste der Vorbereitung');
  ok(w, 'bauen');
  // g2) Austausch unterbrochen (Signal zwischen den Umbenennungen): Ausgabe fehlt, geprüfter Stand liegt in .alt.
  //     Der nächste Lauf stellt ihn zurück und räumt markierte Reste fremder, beendeter Prozesse auf.
  const { renameSync } = await import('node:fs');
  const vorUnterbrechung = readFileSync(join(w, 'ausgabe/kontrolle/dateiliste.json'), 'utf8');
  renameSync(join(w, 'ausgabe'), join(w, '.ausgabe.alt-999999'));
  mkdirSync(join(w, '.ausgabe.neu-999998'));
  writeFileSync(join(w, '.ausgabe.neu-999998', '.denkgut-erzeugt'), '');
  r = skript(w, 'bauen', [], { DENKGUT_TEST_ABBRUCH: 'ausgabe-schreiben' });
  assert.equal(r.status, 1, r.ausgabe);
  assert.match(r.ausgabe, /wiederhergestellt/);
  assert.equal(readFileSync(join(w, 'ausgabe/kontrolle/dateiliste.json'), 'utf8'), vorUnterbrechung, 'geprüfter Stand zurückgestellt');
  assert.deepEqual(readdirSync(w).filter((n) => /^\.ausgabe\.(neu|alt)-/.test(n)), [], 'Reste entfernt');
  // h) Alte Ausgabe ohne Marke (frühere Version) wird erkannt und ersetzt
  rmSync(join(w, 'ausgabe/.denkgut-erzeugt'));
  ok(w, 'bauen');
  assert.ok(existsSync(join(w, 'ausgabe/.denkgut-erzeugt')));
  // i) Ausgabe auf einem anderen Laufwerk (falls vorhanden): wird dort vollständig vorbereitet
  if (existsSync('/dev/shm') && statSync('/dev/shm').dev !== statSync(w).dev) {
    const anders = mkdtempSync('/dev/shm/denkgut-k1-');
    try {
      ok(w, 'bauen', [], { DENKGUT_AUSGABE: join(anders, 'ausgabe') });
      assert.ok(existsSync(join(anders, 'ausgabe/site/denkgut-stand.txt')));
    } finally {
      rmSync(anders, { recursive: true, force: true });
    }
  }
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
  let apiFehler = false;
  const api = await server((u) => apiFehler ? { status: 500, body: '{"success":false}' } : u.includes('/rulesets/phases/http_request_firewall_custom/entrypoint')
    ? { status: 200, body: JSON.stringify({ success: true, result: { id: 'rs', rules: regeln } }), typ: 'application/json' }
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
    // Unklare Antwort der API (Serverfehler) stoppt ebenfalls
    apiFehler = true;
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare'], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /Sperrstand nicht feststellbar/);
    apiFehler = false;
    // Ersetzter Upload-Befehl: Er wird bei Gesamtsperre nie aufgerufen, ohne Sperre schon.
    const bin = join(w, '.sim/ersatz-bin');
    mkdirSync(bin, { recursive: true });
    const aufrufe = join(w, '.sim/upload-aufrufe.txt');
    writeFileSync(join(bin, 'npx'), `#!/bin/sh\necho "$@" >> "${aufrufe}"\nexit 0\n`);
    chmodSync(join(bin, 'npx'), 0o755);
    // Testadresse mit Zugangsschutz: Ein Gast landet an der Anmeldung (sonst stoppt der Upload vorher).
    const rand = await server(() => ({ status: 302, body: '', kopf: { location: 'https://beispiel.cloudflareaccess.com/cdn-cgi/access/login/a0-test.example.org' } }));
    const mitErsatz = { ...cf, PATH: `${bin}:${process.env.PATH}`, DENKGUT_TEST_RAND: rand.url, DENKGUT_TESTLAUF: '1' };
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare', '--erstbereitstellung'], mitErsatz);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /Gesamtsperre aktiv/);
    assert.ok(!existsSync(aufrufe), 'Upload-Befehl bei Gesamtsperre nicht aufgerufen');
    regeln.length = 0;
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare', '--erstbereitstellung'], mitErsatz);
    assert.match(readFileSync(aufrufe, 'utf8'), /wrangler@[\d.]+ deploy --dry-run[^\n]*\n[^\n]*wrangler@[\d.]+ deploy --config/, 'ohne Sperre: erst Trockenlauf, dann Upload');
    rand.s.close();
    // Ohne Zugang zur Nachprüfung gilt der Versuch als unklar, nicht als bestätigt
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /keinen bestätigten Stand|unklar/);
    unlinkSync(join(w, '.protokoll/uebertragungen.jsonl'));
    // Ein lokal (Simulation) gebauter Stand wird schon bei der Freigabe für Cloudflare abgelehnt
    ok(w, 'bauen');
    r = await skriptA(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /nicht von Cloudflare/);
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare'], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /Keine Freigabe/);
    // Freigabe für Cloudflare nur mit benanntem Testziel
    await okA(w, 'bauen', [], cf);
    r = await skriptA(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], { ...cf, DENKGUT_TEST_HOST: '' });
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /DENKGUT_TEST_HOST fehlt|Testziel/);
  } finally {
    api.s.close();
  }
});

test('Befund 2: Unklare Antworten der Cloudflare-API stoppen den Aufbau statt „keine Sperren“', async () => {
  const w = arbeitskopie('k2b');
  let antwort = { status: 200, body: '' };
  const api = await server(() => ({ ...antwort, typ: 'application/json' }));
  const cf = { DENKGUT_CF_API: api.url, CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE_LESEN: 'nur-test', DENKGUT_BASIS_URL: 'https://a0-test.example.org', DENKGUT_TEST_HOST: 'a0-test.example.org' };
  try {
    const unklar = [
      { status: 200, body: JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }) },
      { status: 200, body: '{}' },
      { status: 200, body: 'kein JSON' },
      { status: 200, body: JSON.stringify({ success: true, result: { id: 'rs', rules: 'keine Liste' } }) },
      // Falsche Zonenkennung: Die Fehlermeldung wiederholt die Adresse mit „entrypoint“
      { status: 404, body: JSON.stringify({ success: false, errors: [{ code: 7003, message: 'Could not route to /zones/zzz/rulesets/phases/http_request_firewall_custom/entrypoint, perhaps your object identifier is invalid?' }] }) },
      { status: 403, body: JSON.stringify({ success: false, errors: [{ code: 9109, message: 'Unauthorized to access requested resource' }] }) },
    ];
    for (const a of unklar) {
      antwort = a;
      const r = await skriptA(w, 'bauen', [], cf);
      assert.equal(r.status, 1, `${a.status} ${a.body}:\n${r.ausgabe}`);
      assert.match(r.ausgabe, /Ohne Sperrstand wird nichts gebaut/);
    }
    // Nur die eindeutige Meldung „kein Einstiegsregelsatz“ bedeutet: noch keine Regeln
    antwort = { status: 404, body: JSON.stringify({ success: false, errors: [{ code: 10003, message: 'could not find entrypoint ruleset in the http_request_firewall_custom phase' }] }) };
    await okA(w, 'bauen', [], cf);
  } finally {
    api.s.close();
  }
});

test('Befund 2: sperren und entsperren sind an das Ziel gebunden – nie still in die Simulation', async () => {
  const w = arbeitskopie('k2c');
  ok(w, 'sim', ['einrichten']);
  const sim = join(w, '.sim/extern/sperrstand.json');
  const vorher = readFileSync(sim, 'utf8');
  const aufrufe: string[] = [];
  const api = await server((u) => {
    aufrufe.push(u);
    if (u.startsWith('GET ') && u.includes('/entrypoint')) return { status: 200, body: JSON.stringify({ success: true, result: { id: 'rs', rules: [] } }), typ: 'application/json' };
    if (u.startsWith('POST ') && u.includes('/rulesets/rs/rules')) return { status: 200, body: JSON.stringify({ success: true, result: { id: 'rs' } }), typ: 'application/json' };
    return { status: 404, body: '{}' };
  });
  const cf = { DENKGUT_CF_API: api.url, CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE: 'nur-test', DENKGUT_TEST_HOST: 'a0-test.example.org' };
  try {
    // Umgebung wie in der Anleitung, ohne DENKGUT_SPERRSTAND: Die Regel geht an Cloudflare
    let r = await skriptA(w, 'sperren', ['--gesamt', '--grund', 'Gegenprobe'], cf);
    assert.equal(r.status, 0, r.ausgabe);
    assert.match(r.ausgabe, /Cloudflare-Regel/);
    assert.ok(aufrufe.some((a) => a.startsWith('POST ') && a.includes('/rulesets/rs/rules')), 'Regel bei Cloudflare angelegt');
    assert.equal(readFileSync(sim, 'utf8'), vorher, 'Simulation unverändert');
    // Ausdrücklich die Simulation zu wählen, ist bei echtem Host unzulässig
    r = await skriptA(w, 'sperren', ['--gesamt', '--grund', 'Gegenprobe'], { ...cf, DENKGUT_SPERRSTAND: 'datei:.sim/extern/sperrstand.json' });
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /nur der Sperrstand bei Cloudflare/);
    // Nur die Zone ist bekannt (kein Host): kein stilles Schreiben in die Simulation
    r = await skriptA(w, 'sperren', ['--gesamt', '--grund', 'Gegenprobe'], { CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE: 'nur-test' });
    assert.equal(r.status, 1, r.ausgabe);
    assert.equal(readFileSync(sim, 'utf8'), vorher, 'Simulation unverändert');
    // Entsperren bei echtem Host: nur bewusst im Dashboard
    r = await skriptA(w, 'entsperren', ['--sperre', 's-x', '--freigabe', 'Gegenprobe'], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /Dashboard/);
  } finally {
    api.s.close();
  }
});

// ---- Befund 3: Manuell eingerichtete Sperre wird beim nächsten Aufbau übersehen ----
test('Befund 3: Regeln ohne eindeutige Denkgut-Beschreibung stoppen den Aufbau; Notfallblatt nennt die Beschreibung', async () => {
  const { sperrstandAusRegeln } = await neu.sperrstand();
  assert.equal(typeof sperrstandAusRegeln, 'function', 'Regelauswertung vorhanden');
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
  // … der Aufbau stoppt trotzdem, weil die Beschreibung keine bekannte Fassung nennt
  const { pruefeRegelAbdeckung } = await import('../src/lib/adressen.ts') as Record<string, any>;
  assert.equal(typeof pruefeRegelAbdeckung, 'function', 'Abdeckungsprüfung vorhanden');
  assert.match(pruefeRegelAbdeckung(s, plan.verzeichnis, 'a0-test.example.org').join(' '), /weder im Paket noch im Adressbuch/);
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

// Befund 3, durchgehend: Notfallblatt → von Hand eingetragene Regel (nachgebildetes Dashboard) → nächster Aufbau.
test('Befund 3: Sperre nach Notfallblatt im Dashboard wirkt beim nächsten Aufbau: Artikel und gebundenes Dossier fehlen', async () => {
  const w = arbeitskopie('k3b');
  const regeln: Record<string, unknown>[] = [];
  const api = await server((u) => u.includes('/entrypoint')
    ? { status: 200, body: JSON.stringify({ success: true, result: { id: 'rs', rules: regeln } }), typ: 'application/json' }
    : { status: 404, body: '{}' });
  const cf = { DENKGUT_CF_API: api.url, CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE_LESEN: 'nur-test', DENKGUT_BASIS_URL: 'https://a0-test.example.org', DENKGUT_TEST_HOST: 'a0-test.example.org' };
  try {
    await okA(w, 'bauen', [], cf);
    const aufbau = () => JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/aufbau.json'), 'utf8'));
    assert.ok(aufbau().veroeffentlicht.includes(F1) && aufbau().veroeffentlicht.includes(DOSSIER), 'Vorbedingung: beide veröffentlicht');
    // Was die Betreiberin auf dem zweiten Gerät abschreibt: Ausdruck und Beschreibung aus dem Notfallblatt
    const blatt = readFileSync(join(w, 'ausgabe/kontrolle/notfallblatt.md'), 'utf8');
    const abschnitt = blatt.slice(blatt.indexOf(`Kennung: \`${F1}\``));
    const bloecke = [...abschnitt.matchAll(/```\n([^`]+)\n```/g)].map((m) => m[1]);
    const ausdruck = bloecke[0];
    const beschreibung = bloecke.find((b) => b.startsWith('denkgut-sperre|'))!;
    assert.match(ausdruck, /starts_with/);
    assert.equal(beschreibung, `denkgut-sperre|s-<JJJJMMTT-HHMM>|gezielt|${F1}|<JJJJ-MM-TT>`);
    const v = JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/verzeichnis.json'), 'utf8'));
    regeln.push({ id: 'dash-1', description: beschreibung.replace('<JJJJMMTT-HHMM>', '20261218-2200').replace('<JJJJ-MM-TT>', '2026-12-18'), expression: ausdruck, action: 'block', enabled: true });
    // Nächster Aufbau (Mac wieder an): liest die Regel und baut ohne Artikel und gebundenes Dossier
    await okA(w, 'bauen', [], cf);
    const nachher = aufbau();
    assert.ok(nachher.aktive_sperren.includes('s-20261218-2200'));
    assert.ok(!nachher.veroeffentlicht.includes(F1) && !nachher.veroeffentlicht.includes(DOSSIER));
    assert.ok(!existsSync(join(w, 'ausgabe/site', F1P)), 'Artikel fehlt');
    assert.ok(!existsSync(join(w, 'ausgabe/site', DP)), 'Dossier fehlt');
    const site = readdirSync(join(w, 'ausgabe/site'), { recursive: true }).map(String).filter((n) => /\.(html|xml|txt)$/.test(n));
    for (const n of site) assert.ok(!readFileSync(join(w, 'ausgabe/site', n), 'utf8').replace(/\s+/g, '').includes(KONTROLLE_ALPHA.replace(/\s+/g, '')), `alter Text in ${n}`);
    // Nach Freigabe gesetzte Regel: Upload stoppt
    regeln.length = 0;
    await okA(w, 'bauen', [], cf);
    await okA(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], cf);
    const gezielt = { id: 'dash-1', description: beschreibung.replace('<JJJJMMTT-HHMM>', '20261218-2200').replace('<JJJJ-MM-TT>', '2026-12-18'), expression: ausdruck, action: 'block', enabled: true };
    regeln.push({ ...gezielt });
    let r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare'], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /inzwischen gesperrte Fassungen/);
    // Tippfehler, die am Rand nicht sperren würden, stoppen den Aufbau, statt eine Sperre vorzutäuschen:
    const fehlerfaelle: [string, Record<string, unknown>, RegExp][] = [
      ['Fassung in der Beschreibung vertippt', { description: 'denkgut-sperre|s-20261218-2200|gezielt|werk-standmiteilung-f1|2026-12-18' }, /weder im Paket noch im Adressbuch/],
      ['Host im Ausdruck vertippt', { expression: ausdruck.replaceAll('a0-test.example.org', 'a0-tset.example.org') }, /nennt Host/],
      ['Pfad im Ausdruck vertippt', { expression: ausdruck.replaceAll('/f1/', '/f11/').replaceAll('/f1"', '/f11"') }, /deckt nicht ab/],
      ['Ausdruck einer anderen Fassung', { expression: v.fassungen.find((x: { fassung: string }) => x.fassung === F2).cloudflare_gezielt }, /deckt nicht ab/],
      ['gezielte Beschreibung mit Gesamtausdruck', { expression: v.gesamtsperre.cloudflare }, /deckt nicht ab|keine lesbaren Pfade/],
    ];
    for (const [name, aenderung, meldung] of fehlerfaelle) {
      regeln[0] = { ...gezielt, ...aenderung };
      r = await skriptA(w, 'bauen', [], cf);
      assert.equal(r.status, 1, `${name}:\n${r.ausgabe}`);
      assert.match(r.ausgabe, meldung, name);
    }
    // Streng aus dem Notfallblatt: Artikel und Dossier fehlen, Startseite wird gebaut (am Rand gesperrt)
    const streng = bloecke[1];
    regeln[0] = { ...gezielt, expression: streng };
    await okA(w, 'bauen', [], cf);
    assert.ok(!existsSync(join(w, 'ausgabe/site', F1P)) && !existsSync(join(w, 'ausgabe/site', DP)));
    assert.ok(existsSync(join(w, 'ausgabe/site/index.html')));
    // Gesamtsperre mit Ausdruck und Beschreibung aus dem Notfallblatt: Aufbau ja, Upload nein
    const gesamtBloecke = [...blatt.slice(blatt.indexOf('## Gesamten Testauftritt sperren')).matchAll(/```\n([^`]+)\n```/g)].map((m) => m[1]);
    regeln[0] = { id: 'dash-g', description: gesamtBloecke[1].replace('<JJJJMMTT-HHMM>', '20261218-2300').replace('<JJJJ-MM-TT>', '2026-12-18'), expression: gesamtBloecke[0], action: 'block', enabled: true };
    await okA(w, 'bauen', [], cf);
    await okA(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], cf);
    r = await skriptA(w, 'hochladen', ['--ziel', 'cloudflare'], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /Gesamtsperre aktiv/);
    // Regel ohne Beschreibung: kein stiller Aufbau
    regeln[0] = { ...gezielt, description: '' };
    r = await skriptA(w, 'bauen', [], cf);
    assert.equal(r.status, 1, r.ausgabe);
    assert.match(r.ausgabe, /Nicht eindeutig lesbare Regeln/);
  } finally {
    api.s.close();
  }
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
    // Bereinigt neu bauen und hochladen: Fassung 1 ist nicht mehr enthalten
    ok(w, 'bauen'); ok(w, 'bestaetigen', ['--ziel', 'lokal', '--ja']); ok(w, 'hochladen', ['--ziel', 'lokal']);
    // Ältere Bereitstellung (v1) enthält den alten Text: nicht still aufheben
    const nein = skript(w, 'entsperren', ['--sperre', id, '--freigabe', 'Gegenprobe']);
    assert.equal(nein.status, 1, nein.ausgabe);
    assert.match(nein.ausgabe, /Ältere Bereitstellungen/);
    // Nur als ausdrückliche Wiederveröffentlichung (Sperre war irrtümlich)
    assert.match(ok(w, 'entsperren', ['--sperre', id, '--freigabe', 'Gegenprobe, irrtümlich', '--wieder-veroeffentlichen']), /Zwischenspeicher am Rand leeren/);
    for (const p of [F1P, F1P + 'standmitteilung-test-f1.pdf', DP]) {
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

test('Befund 4: Unter einer vergebenen Adresse erscheint nie ein anderer Text (Fingerabdruck je Fassung, Eigentümer je Adresse)', () => {
  const basis = paket();
  const { buch } = adressbuchErgaenzen(leeresAdressbuch(), basis);
  assert.ok(buch.inhalte && buch.eigentuemer, 'Fingerabdrücke und Eigentümer vorhanden');
  const mutiert = (f: (p: any) => void) => { const p = paket() as any; f(p); return adressbuchErgaenzen(buch, p).veraendert; };
  const f2 = (p: any) => p.werke[0].fassungen.find((x: any) => x.id === F2);
  // Erkannt werden: Absatztext, neue Kennung unter derselben Adresse, Werkangaben auf der Seite, Quelle, Fundstelle, Abbildung, Dossiertext
  assert.deepEqual(mutiert((p) => { f2(p).abschnitte[0].bloecke[0].absatz.segmente[0].text += ' Geändert.'; }), [F2]);
  assert.match(mutiert((p) => { f2(p).id = F2 + '-neu'; }).join(' '), /gehört bereits werk-standmitteilung-f2/);
  assert.ok(mutiert((p) => { p.werke[0].reihe = p.werke[0].reihe === 'analyse' ? 'kompakt' : 'analyse'; }).includes(F1));
  assert.ok(mutiert((p) => { p.quellen[0].titel += ' (geändert)'; }).length > 0);
  assert.ok(mutiert((p) => { p.quellen[0].fundstellen[0].wortlaut = 'anders'; }).length > 0);
  assert.ok(mutiert((p) => { p.dateien[0].sha256 = '0'.repeat(64); }).length > 0);
  assert.ok(mutiert((p) => { p.sammlungen[0].fassungen[0].teile[0].sha256 = '1'.repeat(64); }).includes(DOSSIER));
  // Nicht als Änderung zählt: Slug-Wechsel (neue Adresse, gleicher Text) und eine neue Fassung mit eigener Nummer
  assert.deepEqual(mutiert((p) => { p.sammlungen[0].slug = 'vorsorge-neu'; }), []);
  assert.deepEqual(mutiert((p) => { const n = JSON.parse(JSON.stringify(f2(p))); n.id = 'werk-standmitteilung-f3'; n.nummer = 3; p.werke[0].fassungen.push(n); }), []);
});

// Codex' Gegenprobe am Simulator: zwei Texte unter derselben Adresse, Sperre, Wechsel, Entsperren.
test('Befund 4: Simulator liefert nach Wechsel und Entsperren nie den alten Text aus dem Zwischenspeicher', async () => {
  const basis = mkdtempSync(join(tmpdir(), 'denkgut-k4b-'));
  const alt = join(basis, 'alt'), bereinigt = join(basis, 'bereinigt');
  for (const [o, t] of [[alt, 'ALTER TEXT'], [bereinigt, 'BEREINIGTER TEXT']]) { mkdirSync(join(o, 'x'), { recursive: true }); writeFileSync(join(o, 'x', 'index.html'), t); }
  let wurzel = alt;
  let sperren: any[] = [];
  const rand = await starteRand({ wurzel: () => wurzel, sperrstand: () => ({ format: 'denkgut-a0/sperrstand/v1', sperren }) as never, zwischenspeicher: true });
  const hole = async () => { const r = await fetch(rand.url + '/x/'); return { status: r.status, text: await r.text(), quelle: r.headers.get('x-sim-quelle') }; };
  try {
    const schritte: string[] = [];
    let a = await hole(); schritte.push(`Erstabruf ${a.status} ${a.text} ${a.quelle}`);
    assert.equal(a.text, 'ALTER TEXT');
    await hole();
    sperren = [{ id: 's1', art: 'gezielt', fassung: 'x', pfade: [{ praefix: '/x/' }], seit: '2026-12-18', grund: 'Test' }];
    a = await hole(); schritte.push(`Sperre aktiv ${a.status}`); assert.equal(a.status, 403);
    wurzel = bereinigt;
    a = await hole(); schritte.push(`Bereinigter Ursprung, Sperre aktiv ${a.status}`); assert.equal(a.status, 403);
    sperren = [];
    a = await hole(); schritte.push(`Sperre aufgehoben ${a.status} ${a.text} ${a.quelle}`);
    assert.equal(a.text, 'BEREINIGTER TEXT', schritte.join('\n'));
    // Rückfall auf die alte Bereitstellung: liefert deren Inhalt (bewusst), nie gemischt
    wurzel = alt;
    a = await hole(); assert.equal(a.text, 'ALTER TEXT');
    wurzel = bereinigt;
    a = await hole(); assert.equal(a.text, 'BEREINIGTER TEXT');
  } finally {
    rand.server.close();
    rmSync(basis, { recursive: true, force: true });
  }
});

// ---- Befund 5: Falsche Erfolgsmeldung bei Serverfehlern ----
const VERZ5 = { fassungen: [
  { fassung: F1, direkt: [F1P], abgeleitet: [{ fassung: DOSSIER, praefix: DP }], frueher: [], geteilt: [], sperrpfade_gezielt: [{ praefix: F1P }, { praefix: DP }, { genau: '/feed.xml' }] },
  { fassung: F2, direkt: [F2P], abgeleitet: [], frueher: [], geteilt: [], sperrpfade_gezielt: [{ praefix: F2P }] },
] };
const DATEIEN5 = [F1P + 'index.html', F1P + 'standmitteilung-test-f1.pdf', F1P + 'uebernahme.html', DP + 'index.html', F2P + 'index.html'];

test('Befund 5: Nur 403 gilt als Sperre; Serverfehler, 404 und Weiterleitungen sind Fehlschläge', async () => {
  for (const [status, erwartetOffen] of [[500, true], [503, true], [404, true], [302, true], [200, true], [403, false]] as const) {
    const s = await server((u) => (u === 'GET /ueber/' ? { status: 200, body: 'Über' } : { status, body: status === 200 ? KONTROLLE_ALPHA : 'x' }));
    try {
      const r = await pruefeSperrwirkung({ basis: s.url, headers: {}, verzeichnis: VERZ5 as never, dateien: DATEIEN5, fassung: F1, kontrolltexte: [KONTROLLE_ALPHA], erwartetGesperrt: true });
      assert.equal(r.offen === r.zeilen.length, erwartetOffen, `Status ${status}: ${r.offen}/${r.zeilen.length} als Fehlschlag gezählt`);
      if (!erwartetOffen) assert.equal(r.offen, 0);
    } finally {
      s.s.close();
    }
  }
  // Positivkontrolle: liefert auch sie keinen Inhalt, gibt es keinen Nachweis
  const s = await server(() => ({ status: 403, body: 'x' }));
  try {
    await assert.rejects(pruefeSperrwirkung({ basis: s.url, headers: {}, verzeichnis: VERZ5 as never, dateien: DATEIEN5, fassung: F1, kontrolltexte: [], erwartetGesperrt: true }), /Positivkontrolle/);
  } finally {
    s.s.close();
  }
});

test('Befund 5: pruefen:extern meldet Erfolg nur bei belegter Lesbarkeit vorher und eindeutiger Sperre nachher', async () => {
  const ort = mkdtempSync(join(tmpdir(), 'denkgut-k5-'));
  // Mit geteilter Startseite: darf lesbar sein, aber nie den alten Text zeigen.
  const verzG = { fassungen: VERZ5.fassungen.map((f) => (f.fassung === F1 ? { ...f, geteilt: [{ pfad: '/', art: 'titel-und-link' }] } : f)) };
  writeFileSync(join(ort, 'verzeichnis.json'), JSON.stringify(verzG));
  writeFileSync(join(ort, 'dateiliste.json'), JSON.stringify({ format: 'denkgut-a0/dateiliste/v1', digest: 'x', dateien: DATEIEN5.map((pfad) => ({ pfad, bytes: 1, sha256: 'x' })) }));
  let modus: 'vorher-403' | 'vorher-ok' | 'vorher-nur-variante' | 'nachher-503' | 'nachher-breit' | 'nachher-ok' | 'nachher-anmeldung' | 'nachher-ok-alter-text' | 'nachher-geteilt-alt' = 'vorher-403';
  const antwort = (u: string): { status: number; body: string; kopf?: Record<string, string> } => {
    const pfad = u.replace(/^GET /, '');
    if (pfad === '/ueber/') return { status: 200, body: 'Über' };
    const f2 = pfad.startsWith(F2P);
    // Der Rand liefert Dateien unter ihrer Randadresse (…/index.html → …/, x.html → x).
    const datei = DATEIEN5.map((d) => d.replace(/index\.html$/, '').replace(/\.html$/, '')).includes(pfad);
    switch (modus) {
      case 'vorher-403': return { status: 403, body: 'Gesperrt.' };
      case 'vorher-nur-variante': return datei ? { status: 200, body: 'Ohne Kontrollsatz' } : { status: 200, body: KONTROLLE_ALPHA };
      case 'nachher-geteilt-alt': return pfad === '/' ? { status: 200, body: 'Start ' + KONTROLLE_ALPHA } : f2 ? { status: 200, body: KONTROLLE_BETA } : { status: 403, body: 'Gesperrt.' };
      case 'vorher-ok': return f2 ? { status: 200, body: KONTROLLE_BETA } : datei ? { status: 200, body: KONTROLLE_ALPHA } : { status: 404, body: 'fehlt' };
      case 'nachher-503': return { status: 503, body: 'Dienst nicht verfügbar' };
      case 'nachher-breit': return { status: 403, body: 'Gesperrt.' };
      case 'nachher-anmeldung': return f2 ? { status: 200, body: KONTROLLE_BETA } : { status: 302, body: '', kopf: { location: 'https://beispiel.cloudflareaccess.com/cdn-cgi/access/login' } };
      case 'nachher-ok-alter-text': return f2 ? { status: 200, body: KONTROLLE_BETA } : { status: 403, body: KONTROLLE_ALPHA };
      default: return f2 ? { status: 200, body: KONTROLLE_BETA } : { status: 403, body: 'Gesperrt.' };
    }
  };
  const s = await server(antwort);
  const extern = (args: string[]) => skriptA(ort, join(PROJEKT, 'scripts/pruefen-extern.ts'), ['--basis', s.url, '--fassung', F1, '--verzeichnis', 'verzeichnis.json', '--dateiliste', 'dateiliste.json', ...args]);
  const nachher = ['--vergleich', F2, '--vergleich-text', KONTROLLE_BETA];
  try {
    // Vor der Sperre: alles 403 ist kein „lesbar“ (Codex: 79 × 403 vor Sperre ergab Exitcode 0)
    let r = await extern(['--offen', '--kontrolltext', KONTROLLE_ALPHA]);
    assert.equal(r.status, 1, r.ausgabe);
    assert.ok(!existsSync(join(ort, `.protokoll/pruefung-vorher-${F1}.json`)), 'kein Vorher-Nachweis aus einem Fehlschlag');
    // Nach der Sperre ohne Vorher-Nachweis: kein Erfolg
    r = await extern(nachher);
    assert.equal(r.status, 1); assert.match(r.ausgabe, /Vorher-Nachweis/);
    // Kontrolltext nur in einer Adressvariante, nicht in einer Datei: nicht belegt
    modus = 'vorher-nur-variante';
    r = await extern(['--offen', '--kontrolltext', KONTROLLE_ALPHA]);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /in keiner lesbaren Datei/);
    // --ohne-vorher ohne Kontrolltext: eine 403 mit altem Text würde sonst als Sperre gelten
    modus = 'nachher-ok-alter-text';
    r = await extern(['--ohne-vorher', ...nachher]);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /--ohne-vorher braucht --kontrolltext/);
    // Vor der Sperre lesbar und Kontrolltext belegt
    modus = 'vorher-ok';
    r = await extern(['--offen', '--kontrolltext', KONTROLLE_ALPHA]);
    assert.equal(r.status, 0, r.ausgabe);
    const vorher = JSON.parse(readFileSync(join(ort, `.protokoll/pruefung-vorher-${F1}.json`), 'utf8'));
    assert.equal(vorher.lesbar.length, 4);
    // Codex: 79 × 503 nach Sperre ergab Exitcode 0
    modus = 'nachher-503';
    r = await extern(nachher);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /NICHT BESTANDEN/);
    // Alles 403, auch Fassung 2: kein Nachweis einer gezielten Sperre
    modus = 'nachher-breit';
    r = await extern(nachher);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /Vergleichsfassung/);
    // Bloße Anmeldung (Weiterleitung) ist kein Erfolg
    modus = 'nachher-anmeldung';
    r = await extern(nachher);
    assert.equal(r.status, 1, r.ausgabe);
    // 403, aber mit altem Text im Körper: kein Erfolg
    modus = 'nachher-ok-alter-text';
    r = await extern(nachher);
    assert.equal(r.status, 1, r.ausgabe);
    // Geteilte Startseite zeigt nach der Sperre noch den alten Text: kein Erfolg
    modus = 'nachher-geteilt-alt';
    r = await extern(nachher);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /geteilt \/: 200 mit Kontrolltext/);
    // Vergleichsfassung ohne Vergleichstext: Status 200 allein belegt keine Lesbarkeit
    modus = 'nachher-ok';
    r = await extern(['--vergleich', F2]);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /--vergleich-text/);
    // Eindeutig: Fassung 1 überall 403, Fassung 2 lesbar mit Text
    modus = 'nachher-ok';
    r = await extern(nachher);
    assert.equal(r.status, 0, r.ausgabe); assert.match(r.ausgabe, /Bestanden/);
    // Ohne Vergleichsfassung nur ausdrücklich
    r = await extern([]);
    assert.equal(r.status, 1); assert.match(r.ausgabe, /--vergleich/);
  } finally {
    s.s.close();
    rmSync(ort, { recursive: true, force: true });
  }
});

// ---- Befund 6: Nach der Freigabe veränderte Standdatei wird akzeptiert ----
test('Befund 6: Veränderte Standdatei stoppt den Upload; abweichende Standdatei am Ziel bestätigt nichts', async () => {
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
  assert.equal(skript(w, 'zustand', ['--ziel', 'lokal']).status, 0);
  let amZiel = join(aktiv(w), 'denkgut-stand.txt');
  // Festes Zeilenende: Varianten mit anderem Leerraum gelten nicht als stimmig
  for (const variante of [echt.trimEnd(), echt + '\n', ' ' + echt, echt.replace('\n', '\r\n')]) {
    writeFileSync(amZiel, variante);
    r = skript(w, 'zustand', ['--ziel', 'lokal']);
    assert.equal(r.status, 2, `Variante ${JSON.stringify(variante)}: ${r.ausgabe}`);
  }
  writeFileSync(amZiel, echt);
  assert.equal(skript(w, 'zustand', ['--ziel', 'lokal']).status, 0);
  // Veränderte Standdatei am Ziel: Zustand meldet Abweichung und endet nicht mit Erfolg
  appendFileSync(amZiel, 'x');
  r = skript(w, 'zustand', ['--ziel', 'lokal']);
  assert.match(r.ausgabe, /Digest=abweichend:/);
  assert.equal(r.status, 2, r.ausgabe);
  assert.match(r.ausgabe, /ABWEICHUNG/);
  // Eine erkannte Abweichung wird vom nächsten Upload nicht still überschrieben
  ok(w, 'bestaetigen', ['--ziel', 'lokal', '--ja']);
  r = skript(w, 'hochladen', ['--ziel', 'lokal']);
  assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /keinem bestätigten Stand/);
  r = skript(w, 'hochladen', ['--ziel', 'lokal', '--abweichung-geklaert', 'Test: Standdatei am Ziel absichtlich verändert']);
  assert.equal(r.status, 0, r.ausgabe);
  assert.equal(skript(w, 'zustand', ['--ziel', 'lokal']).status, 0);
  amZiel = join(aktiv(w), 'denkgut-stand.txt');
  appendFileSync(amZiel, 'x');
  // Fehlende Standdatei am Ziel: ebenso
  unlinkSync(amZiel);
  r = skript(w, 'zustand', ['--ziel', 'lokal']);
  assert.equal(r.status, 2, r.ausgabe);
  assert.match(r.ausgabe, /Digest=abweichend:/);
  // Unter Gesamtsperre wird eine Standdatei, die nicht genau einen Digest enthält, nicht ausgeliefert
  writeFileSync(amZiel, 'Inhalt, der nie sichtbar werden darf\n');
  const rand = await starteRand({ wurzel: () => aktiv(w), sperrstand: () => ({ format: 'denkgut-a0/sperrstand/v1', sperren: [{ id: 'g', art: 'gesamt', pfade: [], seit: '2026-12-18', grund: 'Test' }] }) as never });
  try {
    let a = await fetch(rand.url + '/denkgut-stand.txt');
    assert.equal(a.status, 403); assert.ok(!(await a.text()).includes('nie sichtbar'));
    writeFileSync(amZiel, echt);
    a = await fetch(rand.url + '/denkgut-stand.txt');
    assert.equal(a.status, 200); assert.equal(await a.text(), echt);
  } finally {
    rand.server.close();
  }
});

test('Befund 6: Fehlende Standdatei vor dem Upload stoppt; nichts wird übertragen', () => {
  const w = arbeitskopie('k6b');
  ok(w, 'sim', ['einrichten']);
  ok(w, 'bauen'); ok(w, 'bestaetigen', ['--ziel', 'lokal', '--ja']);
  unlinkSync(join(w, 'ausgabe/site/denkgut-stand.txt'));
  const r = skript(w, 'hochladen', ['--ziel', 'lokal']);
  assert.equal(r.status, 1, r.ausgabe);
  assert.match(r.ausgabe, /Standdatei denkgut-stand\.txt fehlt/);
  assert.ok(!existsSync(join(w, '.sim/ziel/aktiv.json')), 'nichts hochgeladen');
});

test('Befund 6 / V1 / V8: Cloudflare-Zustand prüft Standdatei exakt und jede Datei unter ihrer Randadresse', async () => {
  const { cloudflareZustand } = await import('../scripts/lib/ziel.ts');
  const { randProben } = await import('../scripts/lib/abruf.ts');
  const digest = 'a'.repeat(64);
  const sha = (t: string) => createHash('sha256').update(t).digest('hex');
  let stand = digest + '\n';
  let seite = 'Seite';
  let bGesperrt = false;
  const abgerufen: string[] = [];
  // Rand wie Workers Static Assets: …/index.html → 307, _headers nie ausgeliefert, Unbekanntes → 404-Seite
  const s = await server((u) => {
    abgerufen.push(u);
    if (u === 'GET /denkgut-stand.txt') return { status: 200, body: stand };
    if (u.endsWith('/index.html')) return { status: 307, body: '', kopf: { location: u.slice(4, -10) } };
    if (u === 'GET /a/') return { status: 200, body: seite };
    if (u === 'GET /b/') return bGesperrt ? { status: 403, body: 'Gesperrt.' } : { status: 200, body: 'B' };
    if (u === 'GET /feed.xml') return { status: 200, body: 'Feed' };
    return { status: 404, body: 'NF' };
  });
  const alt = { ...process.env };
  Object.assign(process.env, { DENKGUT_TEST_RAND: s.url, DENKGUT_TESTLAUF: '1', CF_ACCESS_CLIENT_ID: 'test-id', CF_ACCESS_CLIENT_SECRET: 'test-geheim' });
  const dateien = [{ pfad: '/a/index.html', sha256: sha('Seite') }, { pfad: '/b/index.html', sha256: sha('B') }, { pfad: '/feed.xml', sha256: sha('Feed') },
    { pfad: '/_headers', sha256: sha('x') }, { pfad: '/_redirects', sha256: sha('y') }, { pfad: '/404.html', sha256: sha('NF') }];
  const proben = randProben(dateien);
  try {
    assert.deepEqual(proben.map((p) => `${p.url} ${p.status}`).sort(), ['/a/ 200', '/b/ 200', '/denkgut-gibt-es-nicht-404-probe/ 404', '/feed.xml 200']);
    let z = await cloudflareZustand('a0-test.example.org', proben);
    assert.equal(z.digest, digest, z.hinweis); assert.equal(z.dateienGeprueft, true);
    assert.ok(!abgerufen.some((u) => u.endsWith('index.html') || u.includes('_headers')), 'nur Randadressen abgerufen');
    // Ohne Proben: nur Standdatei – ausdrücklich „Dateien ungeprüft“
    z = await cloudflareZustand('a0-test.example.org');
    assert.equal(z.dateienGeprueft, false); assert.match(z.hinweis, /ungeprüft/);
    for (const v of [digest, digest + '\n\n', ' ' + digest + '\n', digest + '\r\n']) {
      stand = v;
      z = await cloudflareZustand('a0-test.example.org', proben);
      assert.match(z.digest ?? '', /^abweichend:/, JSON.stringify(v));
    }
    stand = digest + '\n'; seite = 'Anderer Inhalt';
    z = await cloudflareZustand('a0-test.example.org', proben);
    assert.match(z.digest ?? '', /^abweichend:/); assert.match(z.hinweis, /\/a\/ .*Inhalt weicht ab/);
    // V8: 403 auf einer Probe (außerhalb jeder Sperre) ist eine Abweichung, kein „gesperrt“
    seite = 'Seite'; bGesperrt = true;
    z = await cloudflareZustand('a0-test.example.org', proben);
    assert.match(z.digest ?? '', /^abweichend:/); assert.match(z.hinweis, /403 außerhalb jeder aktiven Sperre/);
  } finally {
    for (const k of ['DENKGUT_TEST_RAND', 'DENKGUT_TESTLAUF', 'CF_ACCESS_CLIENT_ID', 'CF_ACCESS_CLIENT_SECRET']) if (alt[k] === undefined) delete process.env[k]; else process.env[k] = alt[k];
    s.s.close();
  }
});
