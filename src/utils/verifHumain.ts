// Verification « je suis un humain » (Cloudflare Turnstile) avant tout envoi vers Brevo.
// Inactive tant que src/data/verif-humain.json n'a pas de cle de site : les formulaires fonctionnent alors comme avant.
// La cle SECRETE ne va jamais ici : elle se saisit dans Brevo, qui controle le jeton a la reception.
import config from '../data/verif-humain.json';

const CLE: string = config.siteKey;
const FORMULAIRES = 'form:has([name="email_address_check"]), #contactForm, form.edg-wait';
const EN = document.documentElement.lang.startsWith('en');
const TXT = EN
  ? { attente: 'Please confirm you are human, then your request will be sent.', echec: 'The check could not load. Please reload the page or write to info@edgward.ch.' }
  : { attente: 'Confirmez que vous êtes humain, votre envoi partira ensuite.', echec: "La vérification n'a pas pu se charger. Rechargez la page ou écrivez à info@edgward.ch." };

interface Etat { boite: HTMLElement; note: HTMLElement; jeton: string; enAttente: boolean; bouton: HTMLElement | null; echec: boolean }
const etats = new WeakMap<HTMLFormElement, Etat>();
let dernier: HTMLFormElement | null = null;
let chargement: Promise<any> | null = null;
const w = window as any;

function charger() {
  return (chargement ??= new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => ok(w.turnstile);
    s.onerror = ko;
    document.head.append(s);
  }));
}

function preparer(form: HTMLFormElement): Etat {
  const deja = etats.get(form);
  if (deja) return deja;
  const boite = document.createElement('div');
  boite.style.cssText = 'margin:4px 0 10px;min-height:65px;';
  const widget = document.createElement('div');
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  note.style.cssText = 'font-size:13px;margin:6px 0 0;';
  boite.append(widget, note);
  const envoi = form.querySelector('button[type="submit"], button:not([type])');
  // Grand formulaire : juste avant le bouton. Formulaire sur une ligne : au-dessus.
  if (form.querySelector('textarea') && envoi) envoi.before(boite);
  else form.before(boite);
  const etat: Etat = { boite, note, jeton: '', enAttente: false, bouton: null, echec: false };
  etats.set(form, etat);
  const rate = () => { etat.jeton = ''; etat.echec = true; note.textContent = TXT.echec; };
  charger().then((t) => t.render(widget, {
    sitekey: CLE,
    language: EN ? 'en' : 'fr',
    callback: (jeton: string) => {
      etat.jeton = jeton; etat.echec = false; note.textContent = '';
      if (etat.enAttente) { etat.enAttente = false; form.requestSubmit(etat.bouton); }
    },
    'expired-callback': () => { etat.jeton = ''; },
    'error-callback': rate,
  })).catch(rate);
  return etat;
}

// Appele par chaque formulaire juste avant l'envoi : ajoute le jeton, qui ne sert qu'une fois.
w.edgJeton = (params: URLSearchParams) => {
  const etat = dernier && etats.get(dernier);
  if (!etat) return;
  params.append('cf-turnstile-response', etat.jeton);
  etat.boite.remove();
  etats.delete(dernier!);
};

if (CLE) {
  document.addEventListener('focusin', (e) => {
    const form = (e.target as HTMLElement).closest?.(FORMULAIRES) as HTMLFormElement | null;
    if (form) preparer(form);
  });
  document.addEventListener('submit', (e) => {
    const form = e.target as HTMLFormElement;
    // Champs incomplets : le formulaire affiche lui-meme ses erreurs.
    if (!form.matches(FORMULAIRES) || !form.checkValidity()) return;
    const etat = preparer(form);
    dernier = form;
    if (etat.jeton) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    etat.enAttente = true;
    etat.bouton = (e as SubmitEvent).submitter;
    if (!etat.echec) etat.note.textContent = TXT.attente;
  }, true);
}
