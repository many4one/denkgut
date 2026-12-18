// Vollständige Leseaufgabe im Browser: Desktop und schmale Breite, nur Tastatur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Page } from 'playwright-core';
import { arbeitskopie, skript } from './hilfen.ts';
import { starteRand } from '../scripts/lib/rand.ts';
import { starteChromium } from '../scripts/lib/werkzeuge.ts';

const NACHWEISE = process.env.DENKGUT_NACHWEISE;

/** Kontrastverhältnis nach WCAG für Text eines Elements gegen den ersten nicht durchsichtigen Hintergrund darunter. */
async function kontrast(page: Page, selektor: string): Promise<{ wert: number; vorn: string; hinten: string }> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`Kein Element für ${sel}`);
    const farbe = (c: string) => {
      const m = c.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
      if (!m) throw new Error(`Farbe nicht lesbar: ${c}`);
      const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      return [Number(m[1]), Number(m[2]), Number(m[3]), a];
    };
    const vorn = getComputedStyle(el).color;
    let hinten = 'rgb(255, 255, 255)';
    for (let e: Element | null = el; e; e = e.parentElement) {
      const b = getComputedStyle(e).backgroundColor;
      if (farbe(b)[3] > 0) { hinten = b; break; }
    }
    const lum = (c: number[]) => {
      const k = c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
    };
    const [l1, l2] = [lum(farbe(vorn)), lum(farbe(hinten))].sort((x, y) => y - x);
    return { wert: (l1 + 0.05) / (l2 + 0.05), vorn, hinten };
  }, selektor);
}

test('Leseaufgabe mit Tastatur, Fußnote, Rücksprung, Suche und Übernahme', { timeout: 300_000 }, async (t) => {
  const w = arbeitskopie('oberflaeche');
  assert.equal(skript(w, 'sim', ['einrichten']).status, 0);
  // Ein Beleg wird in Fassung 2 ein zweites Mal zitiert, damit mehrere Rücksprünge geprüft werden.
  const paketPfad = join(w, 'daten/beispiel/paket.json');
  const paket = JSON.parse(readFileSync(paketPfad, 'utf8'));
  const f2 = paket.werke.flatMap((x: any) => x.fassungen).find((f: any) => f.id === 'werk-standmitteilung-f2');
  const letzter = f2.abschnitte.flatMap((a: any) => a.bloecke).filter((b: any) => 'absatz' in b).at(-1);
  letzter.absatz.segmente.push({ beleg: 'b-anregung' });
  writeFileSync(paketPfad, JSON.stringify(paket, null, 2));
  // Abgewandeltes Testpaket: eigenes Adressbuch, denn das eingecheckte hält den Inhalt von Fassung 2 fest.
  const bau = skript(w, 'bauen', [], { DENKGUT_ADRESSBUCH: join(w, '.sim/adressbuch-oberflaeche.json') });
  assert.equal(bau.status, 0, bau.ausgabe);
  const rand = await starteRand({ wurzel: () => join(w, 'ausgabe/site') });
  const browser = await starteChromium();
  if (NACHWEISE) mkdirSync(NACHWEISE, { recursive: true });
  try {
    for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['schmal', { width: 375, height: 740 }]] as const) {
      await t.test(name, async () => {
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: NACHWEISE ? 2 : 1 });
        const page = await ctx.newPage();
        const fehler: string[] = [];
        page.on('pageerror', (e) => fehler.push(String(e)));
        page.on('request', (r) => { if (!r.url().startsWith(rand.url)) fehler.push('Externer Abruf: ' + r.url()); });
        await page.goto(rand.url + '/');
        // Startseite → Artikel nur mit Tastatur
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Zum Inhalt springen');
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'inhalt');
        let gefunden = false;
        for (let i = 0; i < 40 && !gefunden; i++) {
          await page.keyboard.press('Tab');
          gefunden = (await page.evaluate(() => document.activeElement?.getAttribute('href'))) === '/publikationen/standmitteilung-test/f2/';
        }
        assert.ok(gefunden, 'Artikel per Tab erreichbar');
        // Fokus sichtbar
        const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
        assert.notEqual(outline, 'none', 'Fokus sichtbar');
        await page.keyboard.press('Enter');
        await page.waitForURL(/\/f2\/$/);
        assert.equal(await page.locator('h1').textContent(), 'Zwei Seiten, einfache Sprache (Test)');
        // Keine waagerechte Verschiebung bei schmaler Breite
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'kein waagerechtes Scrollen');
        // Fußnote 1 per Tastatur öffnen und zurückspringen
        const ref = page.locator('a.fn-ref').first();
        await ref.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(/#fn-b-anregung$/);
        const note = page.locator('#fn-b-anregung');
        assert.ok(await note.isVisible());
        const text = (await note.textContent())!.replace(/\s+/g, ' ');
        for (const s of ['S. 4, Abschnitt 2.3', 'Zitat geprüft', 'Stützung nicht beurteilt', 'Unabhängige Bestätigung nicht untersucht', 'Einschränkung:']) assert.ok(text.includes(s), s);
        if (NACHWEISE) await page.screenshot({ path: join(NACHWEISE, `${name}-fussnote.png`) });
        await page.locator('#fn-b-anregung [data-ruecksprung]').focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(/#fnref-b-anregung-1$/);
        assert.ok(await page.locator('#fnref-b-anregung-1').isVisible());
        // Mehrfach zitierter Beleg: ein Rücksprung je Verweisstelle
        const rueck = await page.locator('#fn-b-anregung a.ruecksprung').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        assert.deepEqual(rueck, ['#fnref-b-anregung-1', '#fnref-b-anregung-2']);
        await page.locator('#fn-b-anregung [data-ruecksprung-weitere]').first().focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(/#fnref-b-anregung-2$/);
        assert.ok(await page.locator('#fnref-b-anregung-2').isVisible());
        // Allgemein: Rücksprünge jeder Fußnote decken genau ihre Verweisstellen ab
        for (const adresse of ['/publikationen/standmitteilung-test/f2/', '/dossiers/vorsorge-test/f1/']) {
          await page.goto(rand.url + adresse);
          const abweichung = await page.evaluate(() => [...document.querySelectorAll('li.fussnote')].flatMap((li) => {
            const soll = [...document.querySelectorAll(`a.fn-ref[href="#${li.id}"]`)].map((a) => '#' + a.id).sort().join();
            const ist = [...li.querySelectorAll('a.ruecksprung')].map((a) => a.getAttribute('href')).sort().join();
            return soll === ist ? [] : [`${li.id}: ${ist} statt ${soll}`];
          }));
          assert.deepEqual(abweichung, [], adresse);
        }
        // Testband liegt in einer Landmarke, Inhaltsverzeichnis-Links sind mindestens 24 px hoch
        await page.goto(rand.url + '/publikationen/standmitteilung-test/f2/');
        assert.equal(await page.locator('header .testband, main .testband').count(), 1);
        if (name === 'desktop') {
          const hoehen = await page.locator('.inhaltsverzeichnis a').evaluateAll((as) => as.map((a) => a.getBoundingClientRect().height));
          assert.ok(hoehen.length > 0 && hoehen.every((h) => h >= 24), hoehen.join());
        }
        // Zitieren wird Screenreadern angesagt
        await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: rand.url });
        assert.equal(await page.locator('#zitier-status[role="status"]').count(), 1);
        await page.locator('[data-zitat-kopie]').first().click();
        await page.waitForFunction(() => /kopiert/.test(document.getElementById('zitier-status')!.textContent ?? ''));
        if (NACHWEISE) { await page.goto(rand.url + '/publikationen/standmitteilung-test/f2/'); await page.screenshot({ path: join(NACHWEISE, `${name}-artikel.png`), fullPage: name === 'desktop' }); }
        // Phrasensuche: nur Fassung 1 und Dossier enthalten die Wortfolge
        await page.goto(rand.url + '/suche/');
        await page.locator('#suchfeld').fill('"siebzehn blaue Ordner"');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => /Treffer/.test(document.getElementById('suchstatus')!.textContent ?? ''));
        const links = await page.locator('#suchtreffer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        assert.ok(links.some((h) => h?.startsWith('/publikationen/standmitteilung-test/f1/')), links.join());
        assert.ok(links.some((h) => h?.startsWith('/dossiers/vorsorge-test/f1/')), links.join());
        assert.ok(!links.some((h) => h?.startsWith('/publikationen/standmitteilung-test/f2/')), links.join());
        assert.ok(!links.some((h) => /\/(publikationen|dossiers)\/.*\/(publikationen|dossiers)\//.test(h ?? '')), links.join());
        // Auszug bleibt wortgetreu (Groß- und Kleinschreibung wie im Text)
        const marken = await page.locator('#suchtreffer mark').allTextContents();
        assert.ok(marken.length > 0 && marken.every((m) => m === 'siebzehn blaue Ordner'), marken.join('|'));
        assert.ok((await page.locator('#suchtreffer p').first().textContent())!.includes('Kontrollsatz Alpha'), 'Auszug mit Originalschreibung');
        // Einem Treffer folgen: Seite existiert und zeigt die erwartete Überschrift
        const erster = page.locator('#suchtreffer a').first();
        const [trefferHref, trefferTitel] = [await erster.getAttribute('href'), (await erster.textContent())!.trim()];
        const antwort = await page.goto(rand.url + trefferHref);
        assert.equal(antwort?.status(), 200, trefferHref!);
        assert.equal((await page.locator('h1').first().textContent())!.trim(), trefferTitel);
        await page.goto(rand.url + '/suche/');
        // Volltext ohne Anführungszeichen; Webexklusiv-Marke ist nicht durchsuchbar
        await page.locator('#suchfeld').fill('Leuchtturm');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => /^1 Treffer/.test(document.getElementById('suchstatus')!.textContent ?? ''));
        await page.locator('#suchfeld').fill('Webexklusiv');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => /^0 Treffer/.test(document.getElementById('suchstatus')!.textContent ?? ''));
        if (NACHWEISE) await page.screenshot({ path: join(NACHWEISE, `${name}-suche.png`) });
        // Übernahme enthält Nachweis mit Fassung, Adresse und Lizenz
        await page.goto(rand.url + '/publikationen/standmitteilung-test/f1/uebernahme/');
        const nachweis = await page.locator('#nachweis').inputValue();
        assert.match(nachweis, /Fassung 1 vom 4\. Mai 2026/);
        assert.match(nachweis, /publikationen\/standmitteilung-test\/f1\//);
        assert.match(nachweis, /CC BY 4\.0/);
        // Dunkle Ansicht schaltbar
        await page.goto(rand.url + '/publikationen/standmitteilung-test/f1/');
        await page.locator('[data-ansicht-wechsel]').click();
        assert.equal(await page.evaluate(() => document.documentElement.dataset.ansicht), 'dunkel');
        // Kontrast in beiden Ansichten (die Wahl bleibt über localStorage erhalten)
        for (const ansicht of ['dunkel', 'hell']) {
          await page.evaluate((a) => localStorage.setItem('dg-ansicht', a === 'dunkel' ? 'dunkel' : ''), ansicht);
          const pruefe = async (sel: string) => {
            const k = await kontrast(page, sel);
            assert.ok(k.wert >= 4.5, `${ansicht} ${sel}: ${k.wert.toFixed(2)}:1 (${k.vorn} auf ${k.hinten})`);
          };
          await page.goto(rand.url + '/ueber/');
          for (const sel of ['thead th', 'tbody th', 'tbody td', '.kern-alert .kern-title', '.kern-alert .kern-body', '.sprungmarke']) await pruefe(sel);
          await page.goto(rand.url + '/publikationen/standmitteilung-test/f1/uebernahme/');
          await pruefe('[data-kopiere] .kern-label');
          await page.locator('[data-kopiere]').first().focus();
          await pruefe('[data-kopiere] .kern-label');
        }
        assert.deepEqual(fehler, []);
        await ctx.close();
      });
    }
  } finally {
    await browser.close();
    rand.server.close();
  }
});
