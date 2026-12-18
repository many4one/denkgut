// Lokaler Aufbau: Paket prüfen → Sperrstand abrufen → Astro → PDF → Suchindex je
// Fassung → Ausgabeprüfung → eigenständiger Ausgabeordner mit Dateiliste,
// Verzeichnis und Notfallblatt. Bricht bei jeder Abweichung ab.
import { rmSync, renameSync, writeFileSync, existsSync, cpSync, readFileSync } from 'node:fs';
import { join, resolve, relative, dirname, sep } from 'node:path';
import { ladePaket, paketPfad } from '../src/lib/laden.ts';
import { pruefePaket, berichtText } from '../src/lib/pruefung.ts';
import { ladeSperrstandCloudflare, ladeSperrstandSync, quelleFuerZiel } from '../src/lib/sperrstand.ts';
import { erstellePlan, fassungsPraefix, fassungsPdf, sammlungsPraefix, sammlungsPdf, cloudflareAusdruck, cloudflareGesamtAusdruck, adressbuchErgaenzen, pruefeAdressbuch, leeresAdressbuch, type Adressbuch } from '../src/lib/adressen.ts';
import { aktiveSperren, type Sperrstand } from '../src/lib/vertrag.ts';
import { fuehreAus, schreibeJson, dateiliste, starteChromium, jetzt, STANDDATEI, erneuereErzeugtenOrdner, pruefeErzeugtenOrdner } from './lib/werkzeuge.ts';
import { starteRand } from './lib/rand.ts';
import { pruefeAusgabe, pruefeDruckvorlage } from './lib/ausgabepruefung.ts';
import { userInfo, hostname } from 'node:os';
import { kapitel } from '../src/lib/sammlung.ts';
import { notfallblatt } from './lib/notfallblatt.ts';

const ARBEIT = resolve('.denkgut');
const AUSGABE = resolve(process.env.DENKGUT_AUSGABE ?? 'ausgabe');
const BASIS = process.env.DENKGUT_BASIS_URL ?? 'https://denkgut-test.invalid';
const HOST = new URL(BASIS).host;

async function main() {
  // Vor allem anderen: Ausgabe- und Arbeitsordner dürfen nur erzeugte Ordner sein.
  try {
    pruefeErzeugtenOrdner(AUSGABE, ['site', 'kontrolle']);
    pruefeErzeugtenOrdner(ARBEIT, ['dist', 'sperrstand-beim-aufbau.json', 'wrangler.generated.jsonc', /^upload-/]);
    if (AUSGABE === ARBEIT || AUSGABE.startsWith(ARBEIT + sep) || ARBEIT.startsWith(AUSGABE + sep)) throw new Error('Ausgabe- und Arbeitsordner dürfen sich nicht überschneiden.');
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
  console.log('1/7 Paket prüfen');
  const pfad = paketPfad();
  const { paket, ordner } = ladePaket(pfad);
  const pr = pruefePaket(paket, ordner);
  console.log(berichtText(pr));
  if (!pr.ok) process.exit(1);

  console.log('2/7 Sperrstand abrufen (ohne Sperrstand kein Aufbau)');
  // Für eine echte Adresse gilt nur der Sperrstand bei Cloudflare, nie die Simulation.
  const quelle = quelleFuerZiel('lokal', HOST);
  const sperrstand: Sperrstand = quelle === 'cloudflare' ? await ladeSperrstandCloudflare() : ladeSperrstandSync(quelle);
  erneuereErzeugtenOrdner(ARBEIT, ['dist', 'sperrstand-beim-aufbau.json', 'wrangler.generated.jsonc', /^upload-/]);
  const schnappschuss = join(ARBEIT, 'sperrstand-beim-aufbau.json');
  schreibeJson(schnappschuss, sperrstand);
  // Adressbuch: jede je vergebene Adresse bleibt sperrbar (auch nach Slug-Wechsel und Rückrollen).
  const buchPfad = resolve(process.env.DENKGUT_ADRESSBUCH ?? join(dirname(pfad), 'adressbuch.json'));
  const fest = process.env.CI === 'true' || process.env.DENKGUT_ADRESSBUCH_FEST === '1';
  let buchAlt: Adressbuch;
  if (existsSync(buchPfad)) buchAlt = pruefeAdressbuch(JSON.parse(readFileSync(buchPfad, 'utf8')));
  else if (fest) { console.error(`Adressbuch ${relative(process.cwd(), buchPfad)} fehlt. In CI wird es nicht neu angelegt.`); process.exit(1); }
  else buchAlt = leeresAdressbuch();
  const { buch, neu } = adressbuchErgaenzen(buchAlt, paket);
  if (neu.length) {
    for (const n of neu) console.log(`   neue Adresse: ${n}`);
    if (fest) { console.error('Neue Adressen sind nicht im eingecheckten Adressbuch. Erst lokal bauen und adressbuch.json einchecken.'); process.exit(1); }
  }
  const plan = erstellePlan(paket, sperrstand, buch);
  for (const n of plan.nichtVeroeffentlicht) console.log(`   nicht veröffentlicht: ${n.fassung} (${n.grund})`);
  if (plan.gesamtsperre) console.log('   Hinweis: Gesamtsperre aktiv. Der Aufbau ist möglich, die Auslieferung bleibt gesperrt.');

  console.log('3/7 Astro-Aufbau');
  const dist = join(ARBEIT, 'dist');
  const env = { DENKGUT_PAKET: pfad, DENKGUT_SPERRSTAND: `json:${schnappschuss}`, DENKGUT_ASTRO_AUSGABE: dist, DENKGUT_BASIS_URL: BASIS, ASTRO_TELEMETRY_DISABLED: '1' };
  fuehreAus(process.execPath, [resolve('node_modules/astro/bin/astro.mjs'), 'build', '--silent'], env);

  console.log('4/7 PDF aus den Druckvorlagen erzeugen');
  const vorlagenFehler: string[] = [];
  const rand = await starteRand({ wurzel: () => dist });
  const browser = await starteChromium();
  try {
    const seite = await browser.newPage();
    const auftraege = [
      ...plan.artikel.filter((a) => a.fassung.ausgaben.includes('pdf')).map((a) => ({ vorlage: '/druckvorlage' + fassungsPraefix(a.werk, a.fassung), ziel: fassungsPdf(a.werk, a.fassung), titel: `${a.fassung.titel} · Fassung ${a.fassung.nummer}`, teile: [{ fassung: a.fassung }] })),
      ...plan.sammlungen.filter((s) => s.fassung.ausgaben.includes('pdf')).map((s) => ({ vorlage: '/druckvorlage' + sammlungsPraefix(s.sammlung, s.fassung), ziel: sammlungsPdf(s.sammlung, s.fassung), titel: `${s.fassung.titel} · Fassung ${s.fassung.nummer}`, teile: kapitel(paket, s.fassung) })),
    ];
    for (const a of auftraege) {
      vorlagenFehler.push(...pruefeDruckvorlage(dist, a.vorlage, a.teile));
      const r = await seite.goto(rand.url + a.vorlage, { waitUntil: 'networkidle' });
      if (!r || r.status() !== 200) throw new Error(`Druckvorlage ${a.vorlage} nicht erreichbar.`);
      await seite.evaluate(() => document.fonts.ready);
      const fuss = `<div style="font-size:8px;width:100%;padding:0 20mm;font-family:sans-serif;color:#444;display:flex;justify-content:space-between"><span>Fiktiver Test · ${a.titel.replace(/</g, '&lt;')}</span><span><span class="pageNumber"></span>/<span class="totalPages"></span></span></div>`;
      await seite.pdf({ path: join(dist, a.ziel), format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: fuss, preferCSSPageSize: true, tagged: true, outline: true });
      console.log(`   ${a.ziel}`);
    }
  } finally {
    await browser.close();
    rand.server.close();
  }
  rmSync(join(dist, 'druckvorlage'), { recursive: true, force: true });

  console.log('5/7 Suchindex je Fassung im eigenen Adressbereich');
  const pagefind = await import('pagefind');
  const indizes: { glob: string; ziel: string }[] = [
    { glob: 'quellen/**/*.html', ziel: 'pagefind' },
    ...plan.artikel.filter((a) => a.fassung.ausgaben.includes('suche')).map((a) => {
      const p = fassungsPraefix(a.werk, a.fassung).slice(1);
      return { glob: `${p}index.html`, ziel: `${p}_pagefind` };
    }),
    ...plan.sammlungen.filter((s) => s.fassung.ausgaben.includes('suche')).map((s) => {
      const p = sammlungsPraefix(s.sammlung, s.fassung).slice(1);
      return { glob: `${p}index.html`, ziel: `${p}_pagefind` };
    }),
  ];
  for (const ix of indizes) {
    const { index, errors } = await pagefind.createIndex({ forceLanguage: 'de' });
    if (!index || errors.length) throw new Error(`Pagefind: ${errors.join(', ')}`);
    const r = await index.addDirectory({ path: dist, glob: ix.glob });
    if (r.errors.length || r.page_count === 0) throw new Error(`Pagefind ${ix.glob}: ${r.page_count} Seiten, ${r.errors.join(', ')}`);
    const w = await index.writeFiles({ outputPath: join(dist, ix.ziel) });
    if (w.errors.length) throw new Error(`Pagefind schreiben: ${w.errors.join(', ')}`);
  }
  await pagefind.close();

  // Auslieferungsregeln für Workers Static Assets
  writeFileSync(join(dist, '_headers'), [
    '/*',
    '  X-Robots-Tag: noindex, nofollow',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: interest-cohort=()',
    "  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    '  Cache-Control: no-cache',
    '',
  ].join('\n'));
  const weiter = [
    ...paket.werke.filter((w) => plan.aktuell.has(w.id)).map((w) => `/publikationen/${w.slug} ${fassungsPraefix(w, plan.aktuell.get(w.id)!)} 302`),
  ];
  writeFileSync(join(dist, '_redirects'), weiter.join('\n') + '\n');

  console.log('6/7 Ausgabeprüfung am erzeugten HTML, PDF, Feed, Übernahme und Suchindex');
  const geheim = [
    ...sperrstand.sperren.flatMap((x) => [x.grund, x.id, x.aufgehoben?.freigabe ?? '']),
    pfad, resolve(pfad, '..'), process.cwd(), ARBEIT, AUSGABE, hostname(), `/${userInfo().username}/`,
  ];
  const fehler = [...vorlagenFehler, ...(await pruefeAusgabe(dist, paket, plan, BASIS, geheim))];
  if (fehler.length) {
    console.error('Ausgabeprüfung: FEHLGESCHLAGEN – keine Ausgabe freigegeben.');
    for (const x of fehler) console.error('  - ' + x);
    process.exit(2);
  }
  console.log('   Ausgabeprüfung: bestanden.');

  console.log('7/7 Ausgabeordner schreiben');
  const liste = dateiliste(dist);
  writeFileSync(join(dist, STANDDATEI), liste.digest + '\n');
  erneuereErzeugtenOrdner(AUSGABE, ['site', 'kontrolle']);
  renameSync(dist, join(AUSGABE, 'site'));
  const kontrolle = join(AUSGABE, 'kontrolle');
  schreibeJson(join(kontrolle, 'dateiliste.json'), liste);
  const verzeichnis = {
    format: 'denkgut-a0/verzeichnis/v1',
    host: HOST,
    erstellt: jetzt(),
    fassungen: plan.verzeichnis.map((v) => ({
      ...v,
      cloudflare_gezielt: cloudflareAusdruck(HOST, v.sperrpfade_gezielt),
      cloudflare_streng: cloudflareAusdruck(HOST, v.sperrpfade_streng),
    })),
    gesamtsperre: { cloudflare: cloudflareGesamtAusdruck(HOST) },
  };
  schreibeJson(join(kontrolle, 'verzeichnis.json'), verzeichnis);
  writeFileSync(join(kontrolle, 'notfallblatt.md'), notfallblatt(verzeichnis));
  schreibeJson(join(kontrolle, 'aufbau.json'), {
    zeit: jetzt(),
    paket: relative(process.cwd(), pfad),
    basis: BASIS,
    digest: liste.digest,
    dateien: liste.dateien.length,
    sperrstand_quelle: quelle,
    aktive_sperren: aktiveSperren(sperrstand).map((s) => s.id),
    veroeffentlicht: [...plan.artikel.map((a) => a.fassung.id), ...plan.sammlungen.map((s) => s.fassung.id)],
    nicht_veroeffentlicht: plan.nichtVeroeffentlicht,
  });
  cpSync(schnappschuss, join(kontrolle, 'sperrstand-beim-aufbau.json'));
  if (neu.length || !existsSync(buchPfad)) {
    schreibeJson(buchPfad, { ...buch, hinweis: 'Alle je vergebenen Adressbereiche je Fassung. Einträge nie entfernen; mit dem Paket einchecken.' });
    console.log(`   Adressbuch ergänzt: ${relative(process.cwd(), buchPfad)} (bitte einchecken)`);
  }
  if (existsSync(join(kontrolle, 'freigabe.json'))) rmSync(join(kontrolle, 'freigabe.json'));
  console.log(`Fertig: ${relative(process.cwd(), AUSGABE)}/site (${liste.dateien.length} Dateien, Digest ${liste.digest.slice(0, 16)}…)`);
  console.log('Weiter: npm run vorschau  →  npm run bestaetigen  →  npm run hochladen');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
