// Abnahmefälle A bis F gegen die lokale Randsimulation (simulierter Zugangsschutz,
// simulierte WAF-Regel, Zwischenspeicher, Versionen mit Rückrollen).
// Diese Tests ersetzen keinen Nachweis bei Cloudflare.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, renameSync, cpSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { arbeitskopie, skript, PROJEKT, KONTROLLE_ALPHA, KONTROLLE_BETA, F1, F2, DOSSIER } from './hilfen.ts';

const F3 = 'werk-standmitteilung-f3';
const KONTROLLE_GAMMA = 'Kontrollsatz Gamma: Die erfundene Testbrücke trägt elf grüne Laternen.';
import { starteRand } from '../scripts/lib/rand.ts';
import { ladeSperrstandDatei } from '../src/lib/sperrstand.ts';
import { pruefeSperrwirkung } from '../scripts/lib/sperrwirkung.ts';
import { pdfText } from '../scripts/lib/ausgabepruefung.ts';
import type { Dateiliste } from '../scripts/lib/werkzeuge.ts';

const TOKEN = 'simuliertes-zugangstoken';
const AUTH = { 'cf-access-jwt-assertion': TOKEN };
const F1P = '/publikationen/standmitteilung-test/f1/';
const F2P = '/publikationen/standmitteilung-test/f2/';
const DP = '/dossiers/vorsorge-test/f1/';
const F3P = '/publikationen/standmitteilung-test/f3/';

test('Abnahme A–F (lokale Simulation)', { timeout: 900_000 }, async (t) => {
  const w = arbeitskopie('abnahme');
  const ok = (name: string, args: string[] = [], env: Record<string, string> = {}) => {
    const r = skript(w, name, args, env);
    assert.equal(r.status, 0, `${name} ${args.join(' ')}:\n${r.ausgabe}`);
    return r.ausgabe;
  };
  const aktiv = () => join(w, '.sim/ziel/versionen', JSON.parse(readFileSync(join(w, '.sim/ziel/aktiv.json'), 'utf8')).version);
  const rand = await starteRand({ wurzel: aktiv, sperrstand: () => ladeSperrstandDatei(join(w, '.sim/extern/sperrstand.json')), zugangstoken: TOKEN, zwischenspeicher: true });
  const hole = async (p: string, auth = true) => {
    const r = await fetch(rand.url + p, { headers: auth ? AUTH : {}, redirect: 'manual' });
    const buf = Buffer.from(await r.arrayBuffer());
    let text = buf.toString('utf8');
    if (/\.pf_/.test(p) && r.status === 200) text = gunzipSync(buf).toString('utf8');
    if (p.endsWith('.pdf') && r.status === 200) {
      const tmp = join(w, `.sim/abruf-${Math.abs(p.length * 31 + text.length)}.pdf`);
      (await import('node:fs')).writeFileSync(tmp, buf);
      text = await pdfText(tmp);
    }
    return { status: r.status, text: text.replace(/\s+/g, ' '), quelle: r.headers.get('x-sim-quelle') ?? '' };
  };
  const enthaelt = (t: string, k: string) => t.replace(/\s+/g, '').includes(k.replace(/\s+/g, ''));
  const liste1 = () => JSON.parse(readFileSync(join(w, '.sim/zweitgeraet/dateiliste-v1.json'), 'utf8')) as Dateiliste;
  const verz = () => JSON.parse(readFileSync(join(w, '.sim/zweitgeraet/verzeichnis.json'), 'utf8'));
  const wirkung = (fassung: string, gesperrt: boolean, dateien = liste1().dateien.map((d) => d.pfad)) =>
    pruefeSperrwirkung({ basis: rand.url, headers: AUTH, verzeichnis: verz(), dateien, fassung, kontrolltexte: [KONTROLLE_ALPHA], erwartetGesperrt: gesperrt });

  try {
    // Aufbau, Bestätigung und Upload an das simulierte Testziel (Version 1)
    ok('sim', ['einrichten']);
    ok('bauen');
    ok('bestaetigen', ['--ziel', 'lokal', '--ja']);
    ok('hochladen', ['--ziel', 'lokal']);
    ok('sim', ['zweitgeraet']);
    cpSync(join(w, 'ausgabe/kontrolle/dateiliste.json'), join(w, '.sim/zweitgeraet/dateiliste-v1.json'));
    const v1 = JSON.parse(readFileSync(join(w, '.sim/ziel/aktiv.json'), 'utf8')).version as string;

    await t.test('A · Normalbetrieb', async () => {
      for (const p of ['/', F1P, F1P + 'standmitteilung-test-f1.pdf', DP, '/feed.xml']) assert.equal((await hole(p, false)).status, 401, `Gast: ${p}`);
      const fund = {
        artikel: await hole(F1P), dossier: await hole(DP), pdf: await hole(F1P + 'standmitteilung-test-f1.pdf'),
        dossierPdf: await hole(DP + 'vorsorge-test-f1.pdf'), uebernahme: await hole(F1P + 'uebernahme/'),
      };
      for (const [n, r] of Object.entries(fund)) {
        assert.equal(r.status, 200, n);
        assert.ok(enthaelt(r.text, KONTROLLE_ALPHA), `Kontrollstelle 1 fehlt in ${n}`);
        assert.ok(!enthaelt(r.text, KONTROLLE_BETA), `Kontrollstelle 2 in ${n}`);
      }
      const f1Index = liste1().dateien.filter((d) => d.pfad.startsWith(F1P + '_pagefind/') && d.pfad.endsWith('.pf_fragment'));
      const frag = await Promise.all(f1Index.map((d) => hole(d.pfad)));
      assert.ok(frag.some((r) => r.text.includes('siebzehn blaue Ordner')), 'Suchdaten von Fassung 1');
      const f2 = await hole(F2P);
      assert.ok(enthaelt(f2.text, KONTROLLE_BETA) && !enthaelt(f2.text, KONTROLLE_ALPHA));
      const f2pdf = await hole(F2P + 'standmitteilung-test-f2.pdf');
      assert.ok(enthaelt(f2pdf.text, KONTROLLE_BETA) && !enthaelt(f2pdf.text, KONTROLLE_ALPHA));
      const r = await wirkung(F1, false);
      assert.ok(r.mitInhalt >= 5, 'vor der Sperre muss der Text über mehrere Adressen lesbar sein');
    });

    await t.test('B · Sofortsperre ohne Mac (simuliert), Cache vorher gefüllt', async () => {
      for (const d of liste1().dateien.filter((x) => x.pfad.startsWith(F1P) || x.pfad.startsWith(DP))) await hole(d.pfad);
      assert.ok(rand.cache.size > 10, 'Zwischenspeicher gefüllt');
      assert.equal((await hole(F1P)).quelle, 'cache');
      // „Mac aus“: Ausgabe, Arbeitsordner und Paket sind nicht verfügbar.
      for (const d of ['ausgabe', '.denkgut', 'daten']) renameSync(join(w, d), join(w, d + '.mac-aus'));
      ok('sperren', ['--fassung', F1, '--grund', 'Abnahmetest B', '--verzeichnis', '.sim/zweitgeraet/verzeichnis.json']);
      const r = await wirkung(F1, true);
      assert.equal(r.offen, 0, r.zeilen.filter((z) => z.bewertung !== 'gesperrt').map((z) => `${z.status} ${z.url}`).join('\n'));
      assert.equal(r.mitInhalt, 0);
      assert.ok(r.zeilen.length > 25);
      // Geteilte Seiten (Start, Listen) bleiben bei „gezielt“ lesbar; sie dürfen nur keinen Kontrollsatz zeigen (mitInhalt = 0).
      assert.ok(r.zeilen.some((z) => z.art === 'geteilt'), 'geteilte Seiten mitgeprüft');
      assert.ok(r.zeilen.filter((z) => z.art !== 'geteilt').every((z) => z.quelle.startsWith('sperre:')), 'Sperre greift vor dem Zwischenspeicher');
      // Fassung 2 bleibt lesbar
      const f2 = await hole(F2P);
      assert.equal(f2.status, 200);
      assert.ok(enthaelt(f2.text, KONTROLLE_BETA));
      assert.equal((await hole(F2P + 'standmitteilung-test-f2.pdf')).status, 200);
      assert.equal((await hole(F2P + '_pagefind/pagefind.js')).status, 200);
      assert.equal((await hole('/')).status, 200);
      assert.equal((await hole('/feed.xml')).status, 403, 'geteilter Feed mit Textauszug ist bis zur Bereinigung gesperrt');
      for (const d of ['ausgabe', '.denkgut', 'daten']) renameSync(join(w, d + '.mac-aus'), join(w, d));
    });

    await t.test('C · Nebenwege', async () => {
      const r = await wirkung(F1, true);
      const arten = (re: RegExp) => r.zeilen.filter((z) => re.test(z.url));
      assert.ok(arten(/\.pdf$/).length >= 2 && arten(/_pagefind\//).length >= 4 && arten(/uebernahme/).length >= 2 && arten(/medien\//).length >= 2);
      for (const v of ['%65', '//', '/./', '/x/../', '?v=1', 'index.html']) assert.ok(r.zeilen.some((z) => z.url.includes(v) && z.bewertung === 'gesperrt'), `Variante ${v}`);
      assert.ok(r.zeilen.some((z) => z.url === F1P.toUpperCase() && z.bewertung === 'gesperrt'));
      // Suchindexliste nennt nur Pfade; der Index selbst ist gesperrt.
      const ix = await hole('/suche/indizes.json');
      assert.ok(!enthaelt(ix.text, KONTROLLE_ALPHA));
      // Simulation kennt keine Versions- oder workers.dev-Adressen; beim Anbieter extern offen.
    });

    await t.test('D · Alter Stand und Neuaufbau', async () => {
      // Upload des vor der Sperre erzeugten Stands wird verweigert.
      const alt = skript(w, 'hochladen', ['--ziel', 'lokal']);
      assert.equal(alt.status, 1);
      assert.match(alt.ausgabe, /inzwischen gesperrte Fassungen \(werk-standmitteilung-f1\)/);
      // Neuaufbau berücksichtigt die externe Sperre.
      const bau = ok('bauen');
      assert.match(bau, new RegExp(`nicht veröffentlicht: ${F1}`));
      assert.match(bau, new RegExp(`nicht veröffentlicht: ${DOSSIER} \\(enthält gesperrte Fassung`));
      const aufbau = JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/aufbau.json'), 'utf8'));
      assert.deepEqual(aufbau.veroeffentlicht, [F2]);
      assert.ok(!existsSync(join(w, 'ausgabe/site', F1P)) && !existsSync(join(w, 'ausgabe/site', DP)));
      ok('bestaetigen', ['--ziel', 'lokal', '--ja']);
      ok('hochladen', ['--ziel', 'lokal']);
      const v2 = JSON.parse(readFileSync(join(w, '.sim/ziel/aktiv.json'), 'utf8')).version as string;
      assert.equal((await hole(F1P)).status, 403);
      // Alte Bereitstellung wiederherstellen: Sperre bleibt wirksam.
      ok('sim', ['zurueckrollen', '--version', v1]);
      const r = await wirkung(F1, true);
      assert.equal(r.offen, 0);
      assert.equal(r.mitInhalt, 0);
      assert.equal((await hole('/feed.xml')).status, 403);
      ok('sim', ['zurueckrollen', '--version', v2]);
      assert.equal((await hole(F2P)).status, 200);
      ok('zustand', ['--ziel', 'lokal']);
    });

    await t.test('E · Fehler und unterbrochene Übertragung', async () => {
      // Neuer Stand mit anderer Testadresse, damit sich die Zielstände unterscheiden.
      const env = { DENKGUT_BASIS_URL: 'https://denkgut-test-2.invalid' };
      ok('bauen', [], env);
      ok('bestaetigen', ['--ziel', 'lokal', '--ja']);
      // a) Abbruch nach dem Umschalten, vor der Bestätigung
      let r = skript(w, 'hochladen', ['--ziel', 'lokal'], { DENKGUT_TEST_ABBRUCH: 'nach-umschalten' });
      assert.equal(r.status, 1);
      assert.match(r.ausgabe, /Zielstand ist unklar/);
      r = skript(w, 'hochladen', ['--ziel', 'lokal']);
      assert.equal(r.status, 1, 'kein blindes Wiederholen');
      assert.match(r.ausgabe, /ungeklärt/);
      assert.match(ok('zustand', ['--ziel', 'lokal']), /wirksam-nach-zustandspruefung/);
      // b) Abbruch vor dem Umschalten: Ziel bleibt beim bisherigen Stand
      ok('bauen');
      ok('bestaetigen', ['--ziel', 'lokal', '--ja']);
      r = skript(w, 'hochladen', ['--ziel', 'lokal'], { DENKGUT_TEST_ABBRUCH: 'vor-umschalten' });
      assert.equal(r.status, 1);
      assert.match(ok('zustand', ['--ziel', 'lokal']), /nicht-wirksam/);
      // c) Abbruch mitten in der Dateiübertragung
      r = skript(w, 'hochladen', ['--ziel', 'lokal'], { DENKGUT_TEST_ABBRUCH: '3' });
      assert.equal(r.status, 1);
      assert.match(ok('zustand', ['--ziel', 'lokal']), /nicht-wirksam/);
      // d) veränderte Datei nach der Bestätigung
      const datei = join(w, 'ausgabe/site/index.html');
      (await import('node:fs')).appendFileSync(datei, '<!-- verändert -->');
      r = skript(w, 'hochladen', ['--ziel', 'lokal']);
      assert.equal(r.status, 1);
      assert.match(r.ausgabe, /weichen vom freigegebenen Stand ab/);
      ok('bauen');
      ok('bestaetigen', ['--ziel', 'lokal', '--ja']);
      assert.match(ok('hochladen', ['--ziel', 'lokal']), /Bestätigt/);
    });

    await t.test('F · Notfall: Gesamtsperre und kontrollierte Wiederherstellung', async () => {
      // Erste Bereitstellung (Fall A): enthält Fassung 1 mit dem alten Text
      const vAltF = readdirSync(join(w, '.sim/ziel/versionen')).sort()[0];
      assert.ok(enthaelt(readFileSync(join(w, '.sim/ziel/versionen', vAltF, F1P, 'index.html'), 'utf8'), KONTROLLE_ALPHA), 'Vorbedingung: alte Bereitstellung enthält den alten Text');
      ok('sperren', ['--gesamt', '--grund', 'Abnahmetest F']);
      for (const p of ['/', F2P, F2P + 'standmitteilung-test-f2.pdf', '/suche/', '/schriften/FiraSans-Regular.woff2', '/404.html', '/gibt-es-nicht']) {
        assert.equal((await hole(p)).status, 403, p);
      }
      // Upload während der Gesamtsperre nur ausdrücklich
      assert.equal(skript(w, 'hochladen', ['--ziel', 'lokal']).status, 1);
      // Aufheben nur mit ausdrücklicher Freigabe
      const stand = ladeSperrstandDatei(join(w, '.sim/extern/sperrstand.json'));
      const gesamt = stand.sperren.find((s) => s.art === 'gesamt')!;
      const gezielt = stand.sperren.find((s) => s.art === 'gezielt')!;
      assert.equal(skript(w, 'entsperren', ['--sperre', gesamt.id]).status, 1);
      assert.match(ok('entsperren', ['--sperre', gesamt.id, '--freigabe', 'Testbetreiberin, Abnahme F']), new RegExp(`Weiter aktiv: ${gezielt.id}`));
      assert.equal((await hole(F2P)).status, 200);
      assert.equal((await hole(F1P)).status, 403, 'frühere gezielte Sperre bleibt erhalten');
      // Bereinigung: Die alte Fassung bleibt gesperrt. Die bereinigte Folgefassung bekommt eine
      // eigene Kennung und Adresse; unter der alten Adresse kann nie ein anderer Text erscheinen.
      assert.match(ok('bauen'), new RegExp(`nicht veröffentlicht: ${F1}`));
      const pp = join(w, 'daten/beispiel/paket.json');
      const paketText = readFileSync(pp, 'utf8');
      const paket = JSON.parse(paketText);
      // a) Dieselbe Fassung mit anderem Text wird nicht gebaut (Fassungen sind unveränderlich)
      const f2 = paket.werke[0].fassungen.find((f: { id: string }) => f.id === F2);
      const beta = (x: { abschnitte: { bloecke: { absatz?: { segmente: { text: string }[] } }[] }[] }) => x.abschnitte.flatMap((a) => a.bloecke).find((b) => b.absatz?.segmente.some((sg) => sg.text === KONTROLLE_BETA))!.absatz!.segmente.find((sg) => sg.text === KONTROLLE_BETA)!;
      beta(f2).text = KONTROLLE_GAMMA;
      writeFileSync(pp, JSON.stringify(paket, null, 2) + '\n');
      const still = skript(w, 'bauen');
      assert.equal(still.status, 1, still.ausgabe);
      assert.match(still.ausgabe, /unveränderlich/);
      // a2) Neue Kennung unter derselben Adresse (gleiche Nummer) mit anderem Text: ebenso abgelehnt
      const umbenannt = JSON.parse(paketText);
      const f2u = umbenannt.werke[0].fassungen.find((f: { id: string }) => f.id === F2);
      f2u.id = F2 + '-neu';
      beta(f2u).text = KONTROLLE_GAMMA;
      writeFileSync(pp, JSON.stringify(umbenannt, null, 2) + '\n');
      const gleicheAdresse = skript(w, 'bauen');
      assert.equal(gleicheAdresse.status, 1, gleicheAdresse.ausgabe);
      assert.match(gleicheAdresse.ausgabe, /gehört bereits/);
      // b) Bereinigte Folgefassung f3 mit neuem Kontrolltext unter eigener Adresse
      const f3 = JSON.parse(paketText).werke[0].fassungen.find((f: { id: string }) => f.id === F2);
      Object.assign(f3, { id: F3, nummer: 3, datum: '2026-07-15', aenderung: { gegenueber: F2, erlaeuterung: 'Fassung 3 ersetzt einen Kontrollsatz durch den Kontrollsatz Gamma.' } });
      beta(f3).text = KONTROLLE_GAMMA;
      const neuesPaket = JSON.parse(paketText);
      neuesPaket.werke[0].fassungen.push(f3);
      writeFileSync(pp, JSON.stringify(neuesPaket, null, 2) + '\n');
      const bau = ok('bauen');
      assert.match(bau, new RegExp(`neue Adresse: ${F3} → ${F3P}`));
      assert.match(bau, new RegExp(`nicht veröffentlicht: ${F1}`), 'alte Fassung bleibt gesperrt');
      ok('bestaetigen', ['--ziel', 'lokal', '--ja']);
      ok('hochladen', ['--ziel', 'lokal']);
      // c) Nach Freigabe nur der neue Kontrolltext; der alte Text kommt nirgends vor
      const verzNeu = JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/verzeichnis.json'), 'utf8'));
      const listeNeu = (JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/dateiliste.json'), 'utf8')) as Dateiliste).dateien.map((d) => d.pfad);
      const frei = await pruefeSperrwirkung({ basis: rand.url, headers: AUTH, verzeichnis: verzNeu, dateien: listeNeu, fassung: F3, kontrolltexte: [KONTROLLE_GAMMA], erwartetGesperrt: false, verboteneTexte: [KONTROLLE_ALPHA] });
      assert.ok(frei.bestanden, frei.fehlschlaege.join('\n'));
      for (const p of ['/', F3P]) assert.ok(!enthaelt((await hole(p)).text, KONTROLLE_ALPHA), p);
      // Der Feed bleibt gesperrt, solange die Sperre der alten Fassung besteht (in A0 offen, siehe Bericht).
      assert.equal((await hole('/feed.xml')).status, 403);
      assert.equal((await hole(F1P)).status, 403, 'alte Adresse bleibt gesperrt');
      assert.equal((await hole(DP)).status, 403, 'gebundenes Dossier bleibt gesperrt');
      // d) Rückfall auf eine ältere Bereitstellung mit dem alten Text: weiter gesperrt
      const vNeu = JSON.parse(readFileSync(join(w, '.sim/ziel/aktiv.json'), 'utf8')).version as string;
      ok('sim', ['zurueckrollen', '--version', vAltF]);
      for (const p of [F1P, F1P + 'standmitteilung-test-f1.pdf', DP]) {
        const a = await hole(p);
        assert.ok(a.status === 403 && !enthaelt(a.text, KONTROLLE_ALPHA), `${p} nach Rückrollen: ${a.status}`);
      }
      ok('sim', ['zurueckrollen', '--version', vNeu]);
      // e) Die Sperre wird nicht still aufgehoben: ältere Bereitstellungen enthalten den alten Text
      const nein = skript(w, 'entsperren', ['--sperre', gezielt.id, '--freigabe', 'Testbetreiberin']);
      assert.equal(nein.status, 1, nein.ausgabe);
      assert.match(nein.ausgabe, /Ältere Bereitstellungen/);
      assert.match(nein.ausgabe, /neue Fassung mit eigener Adresse/);
      const s2 = ladeSperrstandDatei(join(w, '.sim/extern/sperrstand.json'));
      assert.equal(s2.sperren.length, 2, 'aufgehobene Sperren bleiben mit Vermerk erhalten');
      assert.ok(s2.sperren.find((x) => x.id === gesamt.id)!.aufgehoben?.freigabe);
      assert.ok(!s2.sperren.find((x) => x.id === gezielt.id)!.aufgehoben, 'alte Sperre bleibt bestehen');
    });

    await t.test('D2 · Rückrollen auf einen Stand mit früheren Adressen (Slug geändert)', async () => {
      // Irrtümliche Sperre: genau derselbe Inhalt soll wieder erscheinen – nur ausdrücklich.
      const irrtum = ladeSperrstandDatei(join(w, '.sim/extern/sperrstand.json')).sperren.find((x) => x.art === 'gezielt' && !x.aufgehoben)!;
      assert.match(ok('entsperren', ['--sperre', irrtum.id, '--freigabe', 'Testbetreiberin, Sperre war irrtümlich', '--wieder-veroeffentlichen']), /Purge Everything/);
      // Dossier-Slug ändern, neu bauen und hochladen
      const pp = join(w, 'daten/beispiel/paket.json');
      ok('bauen'); ok('bestaetigen', ['--ziel', 'lokal', '--ja']); ok('hochladen', ['--ziel', 'lokal']);
      const vAlt = JSON.parse(readFileSync(join(w, '.sim/ziel/aktiv.json'), 'utf8')).version as string;
      const listeAlt = JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/dateiliste.json'), 'utf8')) as Dateiliste;
      const paket = JSON.parse(readFileSync(pp, 'utf8'));
      paket.sammlungen[0].slug = 'vorsorge-neu';
      (await import('node:fs')).writeFileSync(pp, JSON.stringify(paket, null, 2) + '\n');
      assert.match(ok('bauen'), /neue Adresse: werk-standmitteilung-f1 → \/dossiers\/vorsorge-neu\/f1\//);
      // In CI werden neue Adressen nicht still ergänzt
      cpSync(join(PROJEKT, 'daten/beispiel/adressbuch.json'), join(w, '.sim/adressbuch-eingecheckt.json'));
      const ci = skript(w, 'bauen', [], { CI: 'true', DENKGUT_ADRESSBUCH: join(w, '.sim/adressbuch-eingecheckt.json') });
      assert.equal(ci.status, 1, ci.ausgabe);
      assert.match(ci.ausgabe, /nicht im eingecheckten Adressbuch/);
      assert.equal(skript(w, 'sim', ['einrichten'], { CI: 'true' }).status, 1, 'kein leerer Sperrstand in CI');
      ok('bestaetigen', ['--ziel', 'lokal', '--ja']);
      ok('hochladen', ['--ziel', 'lokal']);
      ok('sim', ['zweitgeraet']);
      assert.equal((await hole('/dossiers/vorsorge-neu/f1/')).status, 200);
      // Sperre allein aus dem neuen Verzeichnis, dann Rückrollen auf den alten Stand
      ok('sperren', ['--fassung', F1, '--grund', 'Abnahmetest D2', '--verzeichnis', '.sim/zweitgeraet/verzeichnis.json']);
      ok('sim', ['zurueckrollen', '--version', vAlt]);
      const alt = await hole(DP);
      assert.equal(alt.status, 403, 'alte Dossieradresse aus dem Adressbuch ist gesperrt');
      const r = await wirkung(F1, true, listeAlt.dateien.map((d) => d.pfad));
      assert.equal(r.offen, 0, r.zeilen.filter((z) => z.bewertung !== 'gesperrt').map((z) => `${z.status} ${z.url}`).join('\n'));
      assert.equal(r.mitInhalt, 0);
      assert.ok(r.zeilen.some((z) => z.url.startsWith(DP)), 'alte Adressen wurden mitgeprüft');
    });
  } finally {
    rand.server.close();
  }
});
