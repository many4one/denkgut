import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ladeStand } from '../../../../../lib/laden.ts';
import { kapitel } from '../../../../../lib/sammlung.ts';

export function getStaticPaths() {
  const { plan, paket } = ladeStand();
  return plan.sammlungen.flatMap(({ sammlung, fassung }) => {
    const dateien = new Set(kapitel(paket, fassung).flatMap((k) => k.fassung.elemente.filter((e) => e.rechte.html === 'erlaubt').map((e) => e.datei)));
    return [...dateien].map((d) => ({ params: { slug: sammlung.slug, fassung: `f${fassung.nummer}`, datei: d.split('/').pop()! }, props: { datei: d } }));
  });
}
export function GET({ props }: { props: { datei: string } }) {
  const { ordner } = ladeStand();
  return new Response(readFileSync(join(ordner, props.datei)), { headers: { 'Content-Type': 'image/svg+xml' } });
}
