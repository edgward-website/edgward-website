// Derniers evenements de securite reels pour une page locale.
// Source : l'archive alimentee deux fois par jour par le robot de la carte (/carte).
// Les JSON sont importes (jamais lus via fs : cela casse le build de production).
import archive from '../data/evenements-archive.json';
import doublons from '../data/doublons-exclus.json';

export interface EvenementLocal {
  titre: string;
  lieu: string;
  categorie: string;
  source: string;
  jour: Date;       // jour de l'evenement, a midi UTC
}

const MOIS = ['jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'aoû', 'sep', 'oct', 'nov', 'déc'];
const CHEF_LIEU: Record<string, string> = { VD: 'Lausanne', GE: 'Genève', NE: 'Neuchâtel', FR: 'Fribourg', VS: 'Sion', JU: 'Delémont' };
const NOM_CANTON: Record<string, string> = { VD: 'Vaud', GE: 'Genève', NE: 'Neuchâtel', FR: 'Fribourg', VS: 'Valais', JU: 'Jura' };
const JOUR_MS = 86_400_000;
const exclus = new Set<string>(doublons.exclus);

function jourSuisse(d: Date): Date {
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(d); // AAAA-MM-JJ
  return new Date(`${iso}T12:00:00Z`);
}

// "auj. 09:16", "hier 15:54" et "27 déc. 13:40" se lisent par rapport a la date de collecte.
function jourEvenement(heure: string, dateVue: string): Date | null {
  const vu = jourSuisse(new Date(dateVue));
  if (heure.startsWith('auj')) return vu;
  if (heure.startsWith('hier')) return new Date(vu.getTime() - JOUR_MS);
  const m = heure.match(/^(\d{1,2})\s+([a-zéû]+)/i);
  if (!m) return null;
  const nom = m[2].toLowerCase().replace(/^dec/, 'déc').replace(/^fev/, 'fév').replace(/^aou/, 'aoû');
  const mois = MOIS.findIndex(x => nom.startsWith(x));
  if (mois < 0) return null;
  const d = new Date(Date.UTC(vu.getUTCFullYear(), mois, Number(m[1]), 12));
  // Un evenement de decembre collecte en janvier appartient a l'annee precedente.
  if (d.getTime() > vu.getTime() + 2 * JOUR_MS) d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d;
}

const mots = (t: string) => new Set(
  t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 3),
);

// Meme fait repris par plusieurs medias : meme categorie, lieu compatible, 4 jours d'ecart au plus, titres proches.
function memeFait(a: EvenementLocal, b: EvenementLocal): boolean {
  if (a.categorie !== b.categorie) return false;
  // Un fait situe seulement au niveau du canton peut doubler celui d'une commune.
  const vague = a.lieu.startsWith('Canton d') || b.lieu.startsWith('Canton d');
  if (a.lieu !== b.lieu && !vague) return false;
  if (Math.abs(a.jour.getTime() - b.jour.getTime()) > 4 * JOUR_MS) return false;
  const ma = mots(a.titre), mb = mots(b.titre);
  const communs = [...ma].filter(w => mb.has(w)).length;
  return communs / Math.max(1, Math.min(ma.size, mb.size)) >= 0.5;
}

// Distance approximative en km, suffisante a l'echelle de la Suisse romande.
const distanceKm = (lonA: number, latA: number, lonB: number, latB: number) =>
  Math.hypot((lonA - lonB) * 77, (latA - latB) * 111.2);

export interface Filtre {
  canton?: string;     // code ; sans lui, toute la Suisse romande
  commune?: string;    // une seule commune
  region?: { lon: number; lat: number; km: number };  // autour d'un point, pour les petites communes
  categorie?: string;
  max?: number;
}

export function evenementsLocaux({ canton, commune, region, categorie, max = 4 }: Filtre): EvenementLocal[] {
  const candidats: EvenementLocal[] = [];
  for (const e of archive.evenements) {
    if ((canton && e.canton !== canton) || !e.dateVue || !e.heure) continue;
    const nomCanton = NOM_CANTON[e.canton];
    if (!nomCanton || (categorie && e.categorie !== categorie)) continue;
    if (e.categorie === 'cyber') continue; // pas un evenement de quartier
    if (exclus.has([e.commune, e.dateVue.slice(0, 10), e.titre].join(' | '))) continue;

    // Faute de lieu precis, le robot place certains faits cantonaux au chef-lieu :
    // on ne les attribue pas a la ville si le texte ne parle que du canton.
    const texte = `${e.titre} ${e.resume}`.toLowerCase();
    const sansCommune = /^canton/i.test(e.commune) || (e.commune === nomCanton && e.commune !== CHEF_LIEU[e.canton]);
    const cantonal = sansCommune || (e.commune === CHEF_LIEU[e.canton]
      && texte.includes(`canton de ${nomCanton.toLowerCase()}`)
      && !texte.includes(e.commune.toLowerCase().slice(0, 6)));
    if (commune && (e.commune !== commune || cantonal)) continue;
    if (region && (cantonal || distanceKm(e.lon, e.lat, region.lon, region.lat) > region.km)) continue;

    const jour = jourEvenement(e.heure, e.dateVue);
    if (!jour) continue;
    candidats.push({
      titre: e.titre,
      lieu: cantonal ? `Canton ${e.canton === 'VS' || e.canton === 'JU' ? 'du' : 'de'} ${nomCanton}` : e.commune,
      categorie: e.categorie,
      source: e.source,
      jour,
    });
  }
  candidats.sort((a, b) => b.jour.getTime() - a.jour.getTime());

  const retenus: EvenementLocal[] = [];
  for (const c of candidats) {
    if (retenus.some(r => memeFait(r, c))) continue;
    retenus.push(c);
    if (retenus.length === max) break;
  }
  return retenus;
}

export const dateCollecte = new Date(archive.compileLe);
