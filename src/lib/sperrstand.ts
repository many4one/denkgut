// Sperrstand laden. Die Sperre lebt unabhängig vom Mac: in A0 als simulierter
// externer Speicher (Datei) oder bei Cloudflare als WAF-Regeln. Fehlt die Quelle,
// bricht der Aufbau ab (fail closed).
import { readFileSync, existsSync } from 'node:fs';
import { SPERRFORMAT, type Sperre, type Sperrpfad, type Sperrstand } from './vertrag.ts';

export const REGEL_KENNUNG = 'denkgut-sperre';

/** Basis der Cloudflare-API. Nur Tests setzen DENKGUT_CF_API auf eine lokale Nachbildung. */
export const cfApi = () => process.env.DENKGUT_CF_API ?? 'https://api.cloudflare.com/client/v4';

export function quelleAusUmgebung(): string {
  return process.env.DENKGUT_SPERRSTAND ?? 'datei:.sim/extern/sperrstand.json';
}

/** Adressen, für die nur die lokale Simulation gilt (Test-Domains nach RFC 2606, eigener Rechner). */
export function istSimulationshost(host: string): boolean {
  const h = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  return h.endsWith('.invalid') || h.endsWith('.test') || h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '[::1]';
}

/** Host, wie ihn eine Cloudflare-Regel vergleicht: klein, ohne Schema, Port, Pfad oder Punkt am Ende. */
export function istRegelhost(host: string): boolean {
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host);
}

/**
 * Sperrstandquelle für ein Ziel: Für Cloudflare und für jede echte Adresse gilt
 * ausschließlich der Sperrstand bei Cloudflare. Eine abweichende Einstellung bricht ab,
 * statt still die lokale Simulation zu fragen.
 */
export function quelleFuerZiel(ziel: 'lokal' | 'cloudflare', host: string): string {
  const gesetzt = process.env.DENKGUT_SPERRSTAND;
  if (ziel === 'cloudflare' || !istSimulationshost(host)) {
    if (gesetzt !== undefined && gesetzt !== 'cloudflare') {
      throw new Error(`Für ${ziel === 'cloudflare' ? 'das Ziel Cloudflare' : `die Adresse ${host}`} gilt nur der Sperrstand bei Cloudflare; DENKGUT_SPERRSTAND=${gesetzt} ist hier unzulässig.`);
    }
    return 'cloudflare';
  }
  return quelleAusUmgebung();
}

/**
 * Host, auf den sich ein Sperrbefehl bezieht: ausdrücklich genannt, aus dem Verzeichnis
 * oder aus der Basisadresse des Aufbaus. Leer, wenn keiner bekannt ist.
 */
export function bekannterHost(verzeichnisHost = ''): string {
  if (process.env.DENKGUT_TEST_HOST) return process.env.DENKGUT_TEST_HOST;
  if (verzeichnisHost) return verzeichnisHost;
  try { return process.env.DENKGUT_BASIS_URL ? new URL(process.env.DENKGUT_BASIS_URL).host : ''; } catch { return ''; }
}

/**
 * Quelle für Befehle, die den Sperrstand ändern (sperren, entsperren). Sobald ein echter Host
 * oder Cloudflare-Zugangsdaten im Spiel sind, gilt nur Cloudflare – nie still die Simulation.
 */
export function quelleFuerSperrbefehl(host: string): string {
  const echt = (host && !istSimulationshost(host)) || !!process.env.CF_ZONE_ID;
  if (echt) {
    const gesetzt = process.env.DENKGUT_SPERRSTAND;
    if (gesetzt !== undefined && gesetzt !== 'cloudflare') {
      throw new Error(`Für ${host || 'eine Cloudflare-Zone'} gilt nur der Sperrstand bei Cloudflare; DENKGUT_SPERRSTAND=${gesetzt} ist hier unzulässig. Sonst stünde die Sperre nur in der Simulation.`);
    }
    return 'cloudflare';
  }
  return quelleAusUmgebung();
}

export function pruefeSperrstand(s: unknown): Sperrstand {
  const x = s as Sperrstand;
  if (!x || x.format !== SPERRFORMAT || !Array.isArray(x.sperren)) {
    throw new Error(`Sperrstand hat nicht das Format ${SPERRFORMAT}.`);
  }
  for (const sp of x.sperren) {
    if (!sp.id || (sp.art !== 'gezielt' && sp.art !== 'gesamt') || !Array.isArray(sp.pfade)) {
      throw new Error(`Sperrstand enthält einen ungültigen Eintrag (${JSON.stringify(sp).slice(0, 80)}).`);
    }
    if (sp.art === 'gezielt' && (!sp.fassung || sp.pfade.length === 0)) {
      throw new Error(`Gezielte Sperre ${sp.id} braucht Fassung und Pfade.`);
    }
  }
  return x;
}

export function ladeSperrstandDatei(pfad: string): Sperrstand {
  if (!existsSync(pfad)) {
    throw new Error(`Sperrstand nicht erreichbar (${pfad}). Ohne Sperrstand wird nichts gebaut.`);
  }
  return pruefeSperrstand(JSON.parse(readFileSync(pfad, 'utf8')));
}

/** Synchrones Laden für den Astro-Aufbau (nur Dateiquelle). */
export function ladeSperrstandSync(quelle = quelleAusUmgebung()): Sperrstand {
  if (quelle.startsWith('datei:')) return ladeSperrstandDatei(quelle.slice(6));
  if (quelle.startsWith('json:')) return pruefeSperrstand(JSON.parse(readFileSync(quelle.slice(5), 'utf8')));
  throw new Error(`Sperrstandquelle „${quelle}“ ist hier nicht synchron lesbar. Erst mit „npm run sperrstand:abrufen“ abrufen.`);
}

/** Liest Pfade aus einem von uns erzeugten Cloudflare-Ausdruck zurück. */
export function pfadeAusAusdruck(ausdruck: string): Sperrpfad[] {
  const pfade: Sperrpfad[] = [];
  const gesehen = new Set<string>();
  for (const m of ausdruck.matchAll(/starts_with\([^,]+,\s*"([^"]+)"\)/g)) {
    if (!gesehen.has('p' + m[1])) pfade.push({ praefix: m[1] });
    gesehen.add('p' + m[1]);
  }
  for (const m of ausdruck.matchAll(/\beq\s+"([^"]+)"/g)) {
    const v = m[1];
    if (/^http|\./.test(v) && !v.startsWith('/')) continue; // Hostvergleich
    if (pfade.some((p) => 'praefix' in p && p.praefix.replace(/\/$/, '') === v)) continue;
    // Varianten (mit/ohne Schrägstrich, index.html) beschreiben dieselbe Adresse.
    const kanon = v.replace(/\/index\.html$/, '/').replace(/(.)\/$/, '$1');
    if (!gesehen.has('g' + kanon)) pfade.push({ genau: v });
    gesehen.add('g' + kanon);
  }
  return pfade.filter((p) => ('genau' in p ? p.genau.startsWith('/') : true));
}

/**
 * Liest den Sperrstand aus den WAF-Regeln einer Cloudflare-Zone.
 * Nicht im Versuch gegen einen echten Anbieter erprobt (extern offen).
 */
export async function ladeSperrstandCloudflare(): Promise<Sperrstand> {
  const zone = process.env.CF_ZONE_ID;
  // Nur das lesende Token: kein stiller Rückfall auf das Upload-Token (andere, breitere Rechte).
  const token = process.env.CF_API_TOKEN_SPERRE_LESEN;
  if (!zone || !token) throw new Error('CF_ZONE_ID und ein lesendes API-Token fehlen. Ohne Sperrstand wird nichts gebaut.');
  const url = `${cfApi()}/zones/${zone}/rulesets/phases/http_request_firewall_custom/entrypoint`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  return sperrstandAusAntwort(r.status, await r.text());
}

/**
 * Fehlender Einstiegsregelsatz (frische Zone): nur bei genau dieser Fehlermeldung der API,
 * nicht bei einem Echo der angefragten Adresse (z. B. falsche Zonenkennung). Extern offen.
 */
export function istFehlenderEinstieg(status: number, text: string): boolean {
  if (status !== 404) return false;
  try {
    const b = JSON.parse(text) as { success?: boolean; errors?: { message?: string }[] };
    return b.success === false && (b.errors ?? []).some((e) => /could not find entrypoint ruleset/i.test(String(e?.message ?? '')));
  } catch {
    return false;
  }
}

/** Wertet die Antwort der Regel-API fehlersicher aus: Nur eine eindeutige Erfolgsmeldung zählt. */
export function sperrstandAusAntwort(status: number, text: string): Sperrstand {
  if (istFehlenderEinstieg(status, text)) return pruefeSperrstand({ format: SPERRFORMAT, sperren: [] });
  if (status < 200 || status >= 300) throw new Error(`Cloudflare antwortet mit ${status} (${text.slice(0, 160)}). Ohne Sperrstand wird nichts gebaut.`);
  let body: { success?: boolean; result?: { id?: unknown; rules?: unknown } };
  try { body = JSON.parse(text); } catch { throw new Error('Cloudflare-Antwort ist kein lesbares JSON. Ohne Sperrstand wird nichts gebaut.'); }
  if (body?.success !== true || !body.result || typeof body.result.id !== 'string') {
    throw new Error('Cloudflare-Antwort ist nicht eindeutig (success oder Regelsatz fehlt). Ohne Sperrstand wird nichts gebaut.');
  }
  if (body.result.rules !== undefined && !Array.isArray(body.result.rules)) throw new Error('Cloudflare-Antwort: Regeln sind keine Liste. Ohne Sperrstand wird nichts gebaut.');
  return sperrstandAusRegeln((body.result.rules ?? []) as CfRegel[]);
}

export interface CfRegel { id?: string; description?: string; expression: string; enabled?: boolean; action: string }

/** Ausdrücklich zu übergehende fremde Regeln (Kennungen, kommagetrennt), z. B. eine vorhandene Ratenbegrenzung. */
const fremdeRegeln = () => new Set((process.env.DENKGUT_FREMDE_REGELN ?? '').split(',').map((x) => x.trim()).filter(Boolean));

/**
 * Übersetzt die Regeln der Phase in einen Sperrstand – fehlersicher: Jede aktive
 * Regel, die nicht eindeutig als Denkgut-Sperre lesbar ist, stoppt den Aufbau,
 * statt übersehen zu werden. Eine Regel mit Pfaden, aber ohne bekannte Fassung,
 * wirkt über ihre Pfade (siehe erstellePlan).
 */
export function sperrstandAusRegeln(regeln: CfRegel[]): Sperrstand {
  const sperren: Sperre[] = [];
  const unklar: string[] = [];
  for (const regel of regeln) {
    if (regel.enabled === false) continue;
    if (regel.id && fremdeRegeln().has(regel.id)) continue;
    const d = (regel.description ?? '').trim();
    const nenne = `Regel ${regel.id ?? '?'} („${d || 'ohne Beschreibung'}“, Aktion ${regel.action})`;
    if (!d.startsWith(REGEL_KENNUNG + '|')) { unklar.push(`${nenne}: keine Denkgut-Beschreibung`); continue; }
    if (regel.action !== 'block') { unklar.push(`${nenne}: Aktion muss „block“ sein`); continue; }
    // Beschreibung: denkgut-sperre|<id>|<art>|<fassung>|<seit>
    const [, id, art, fassung, seit] = d.split('|').map((x) => x?.trim());
    if (!id || (art !== 'gesamt' && art !== 'gezielt')) { unklar.push(`${nenne}: Kennung oder Art fehlt`); continue; }
    if (art === 'gesamt') {
      sperren.push({ id, art: 'gesamt', pfade: [], seit: seit || 'unbekannt', grund: 'aus Cloudflare-Regel gelesen' });
      continue;
    }
    if (!fassung) { unklar.push(`${nenne}: gezielte Sperre ohne Fassung`); continue; }
    const pfade = pfadeAusAusdruck(regel.expression);
    if (pfade.length === 0) { unklar.push(`${nenne}: Ausdruck enthält keine lesbaren Pfade`); continue; }
    const hosts = [...new Set([...regel.expression.matchAll(/http\.host\s+eq\s+"([^"]+)"/g)].map((m) => m[1].toLowerCase()))];
    sperren.push({ id, art: 'gezielt', fassung: fassung || undefined, pfade, hosts, seit: seit || 'unbekannt', grund: 'aus Cloudflare-Regel gelesen' });
  }
  if (unklar.length) {
    throw new Error(
      'Nicht eindeutig lesbare Regeln in der Firewall der Testzone – Aufbau gestoppt, damit keine Sperre übersehen wird:\n  - ' +
      unklar.join('\n  - ') +
      '\nBeschreibung im Format „denkgut-sperre|<Kennung>|gezielt|<Fassung>|<Datum>“ bzw. „…|gesamt||<Datum>“ ergänzen (siehe Notfallblatt) ' +
      'oder eine wirklich fremde Regel mit DENKGUT_FREMDE_REGELN=<Regelkennung> ausdrücklich übergehen.',
    );
  }
  return pruefeSperrstand({ format: SPERRFORMAT, sperren });
}

