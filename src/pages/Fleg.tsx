import { useEffect, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { Navigate, useParams } from 'react-router-dom';
import { ajouterElements, listerElements, modifierCampagne, modifierElement, obtenirCampagne, supprimerElement } from '../lib/campagnes';
import type { Element as ElementCampagne, SaisieElement } from '../lib/types';
import { sourcePicto } from '../rendu/detourage';
import { AppShell } from '../components/AppShell';
import { POLICE, chargerImage, chargerPolices, decouperMontant, versNombre } from '../rendu/commun';
import vergers from '../assets/img/fleg-vergers.jpg';
import filiere from '../assets/img/fleg-filiere.png';
import carte from '../assets/img/carte-fidelite.jpg';
import { rechercherArticles, trouverArticle } from '../lib/articles';
import type { Article } from '../lib/types';
import { chargerPhoto, compresserPhoto, enregistrerPhoto } from '../lib/photos';
import { messageErreur } from '../lib/firebase';
import './Fleg.css';

interface Art {
  id?: string;
  ordre?: number;
  code?: string;
  /** Choix d'affichage au moment de générer (non enregistré). */
  sansPrix?: boolean;
  ajust?: Record<string, Ajust>;
  nom: string; nomAr: string; origine: string; origineAr: string;
  prix: string; unite: string; fil: boolean; taux: string; photo: string;
}
type Format = 'A4' | 'V5' | 'A5' | 'A7' | 'PERSO';
type Element = 'photo' | 'filiere' | 'vergers' | 'carte';
interface Ajust { t: number; x: number; y: number; sansFond?: boolean }
interface Taille { l: number; h: number; etirer: boolean }
const DIMENSIONS = { A4: [210, 297], V5: [210, 148.5], A5: [148, 210], A7: [74, 105] } as const;
const ELEMENTS: Record<Element, string> = { photo: 'Photo du produit', filiere: 'Logo Filière', vergers: 'Logo Les Vergers', carte: 'Carte fidélité' };
const NEUTRE: Ajust = { t: 100, x: 0, y: 0 };
/** Réglages distincts pour la mise en page portrait (A4, A5, A7) et paysage (V5). */
const cleAjust = (paysage: boolean, e: Element) => `${paysage ? 'paysage' : 'portrait'}:${e}`;
const VIDE: Art = { nom: '', nomAr: '', origine: '', origineAr: '', prix: '', unite: 'Au kg', fil: false, taux: '10', photo: '' };
const CHAMPS = [
  ['nom', 'Désignation'], ['nomAr', 'Désignation arabe'], ['origine', 'Origine'],
  ['origineAr', 'Origine arabe'], ['prix', 'Prix (dh)'], ['unite', 'Unité'],
] as const;
const BLEU = '#004494', VERT = '#1d6b2c', ROSE = '#ff427f';

type Ctx = CanvasRenderingContext2D;
function texte(c: Ctx, t: string, x: number, y: number, taille: number, couleur: string, max: number) {
  c.font = `900 ${taille}px ${POLICE}`;
  c.fillStyle = couleur; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  c.fillText(t, x, y, max);
}
function montant(c: Ctx, v: number, x: number, y: number, grand: number, max: number, plus = '') {
  const [e, d] = decouperMontant(v);
  const gros = plus + e, petit = `,${d}dh`;
  c.font = `900 ${grand}px ${POLICE}`; const a = c.measureText(gros).width;
  c.font = `900 ${grand * 0.4}px ${POLICE}`; const b = c.measureText(petit).width;
  const k = Math.min(1, max / (a + b));
  c.save(); c.translate(x, y); c.scale(k, k); c.textAlign = 'left'; c.fillStyle = '#fff';
  c.fillText(petit, -(a + b) / 2 + a, 0);
  c.font = `900 ${grand}px ${POLICE}`; c.fillText(gros, -(a + b) / 2, 0);
  c.restore();
}
function image(c: Ctx, img: HTMLImageElement | HTMLCanvasElement | null, x: number, y: number, l: number, h: number, r: Ajust = NEUTRE) {
  if (!img) return;
  const k = Math.min(l / img.width, h / img.height) * (r.t / 100);
  c.drawImage(img, x + r.x + (l - img.width * k) / 2, y + r.y + (h - img.height * k) / 2, img.width * k, img.height * k);
}
function bloc(c: Ctx, x: number, y: number, l: number, h: number, couleur: string) {
  c.fillStyle = couleur; c.fillRect(x, y, l, h);
}
function origine(c: Ctx, a: Art, x: number, y: number) {
  if (!a.origine && !a.origineAr) return;
  c.strokeStyle = BLEU; c.lineWidth = 2; c.strokeRect(x, y, 280, 72);
  texte(c, 'ORIGINE  المصدر', x + 55, y + 42, 17, BLEU, 100);
  texte(c, a.origineAr, x + 195, y + 30, 22, BLEU, 160);
  texte(c, a.origine, x + 195, y + 60, 22, BLEU, 160);
}
/** Bloc prix + gain carte (filière). Occupe la largeur [x, x+l]. */
function prix(c: Ctx, a: Art, img: HTMLImageElement | HTMLCanvasElement | null, x: number, y: number, l: number, h: number, r: Ajust = NEUTRE) {
  const p = versNombre(a.prix) || 0;
  const lp = a.fil ? l * 0.62 : l;
  bloc(c, x, y, lp, h, BLEU);
  bloc(c, x, y, lp * 0.55, 45, '#fff');
  c.strokeStyle = BLEU; c.lineWidth = 2; c.strokeRect(x, y, lp * 0.55, 45);
  texte(c, a.unite, x + lp * 0.275, y + 32, 28, BLEU, lp * 0.5);
  montant(c, p, x + lp / 2, y + h - 35, h * 0.72, lp - 20);
  if (!a.fil) return;
  const xr = x + lp, lr = l - lp;
  bloc(c, xr, y, lr, h, ROSE);
  image(c, img, xr + lr / 2 - 60, y - 45, 120, 75, r);
  texte(c, 'رْبح', xr + lr / 2, y + 68, 38, '#ffe600', lr - 10);
  montant(c, p * (versNombre(a.taux) || 0) / 100, xr + lr / 2, y + h - 65, h * 0.33, lr - 16, '+');
  texte(c, 'على بطاقتكم', xr + lr / 2, y + h - 18, 30, '#ffe600', lr - 10);
}

/** Dessine un article sur le modèle portrait (794×1123) ou paysage (794×561). */
async function dessiner(cv: HTMLCanvasElement, a: Art, paysage: boolean, k: number) {
  await chargerPolices();
  const r = (e: Element) => a.ajust?.[cleAjust(paysage, e)] ?? NEUTRE;
  // Détourage appliqué à l'affichage seulement : l'image enregistrée reste intacte.
  const source = async (src: string, e: Element) => {
    if (!r(e).sansFond) return (await chargerImage(src)) ?? null;
    const p = { image: src, sansFond: true } as Parameters<typeof sourcePicto>[0];
    return (await sourcePicto(p)) as HTMLImageElement | HTMLCanvasElement | null;
  };
  const [v, f, cf, ph] = await Promise.all([
    source(vergers, 'vergers'), source(filiere, 'filiere'), source(carte, 'carte'), source(a.photo, 'photo'),
  ]);
  const hauteur = paysage ? 561 : 1123;
  cv.width = Math.round(794 * k); cv.height = Math.round(hauteur * k);
  const c = cv.getContext('2d')!;
  c.scale(k, k); bloc(c, 0, 0, 794, hauteur, '#fff');
  if (!paysage) {
    c.strokeStyle = a.fil ? VERT : '#ecd5a8'; c.lineWidth = 26; c.strokeRect(13, 13, 768, 1097);
    if (a.sansPrix) {
      // Sans prix : les éléments se répartissent sur toute la hauteur de la feuille.
      image(c, ph, 40, 45, 714, 540, r('photo'));
      if (a.fil) image(c, f ?? null, 277, 60, 240, 240, r('filiere'));
      texte(c, a.nom.toUpperCase(), 397, 690, 110, '#6cab2f', 710);
      texte(c, a.nomAr, 397, 785, 84, VERT, 710);
      texte(c, a.unite, 397, 855, 45, BLEU, 690); // 34 pt
      c.save(); c.translate(89, 895); c.scale(2.2, 2.2); origine(c, a, 0, 0); c.restore();
    } else {
      image(c, ph, 40, 40, 714, 340, r('photo'));
      if (a.fil) image(c, f ?? null, 297, 60, 200, 200, r('filiere'));
      texte(c, a.nom.toUpperCase(), 397, 450, 72, '#6cab2f', 700);
      texte(c, a.nomAr, 397, 520, 54, VERT, 700);
      origine(c, a, 257, 555);
      prix(c, a, cf ?? null, 50, 720, 690, 300, r('carte'));
    }
  } else {
    c.strokeStyle = '#5b7f3a'; c.lineWidth = 16; c.strokeRect(18, 18, 758, 525);
    image(c, v ?? null, 40, 40, 170, 100, r('vergers'));
    if (a.fil) image(c, f ?? null, 225, 40, 100, 100, r('filiere'));
    texte(c, a.nom, 570, 85, 34, VERT, 360);
    texte(c, a.nomAr, 570, 140, 34, VERT, 360);
    image(c, ph, 40, 150, 320, 220, r('photo'));
    if (a.fil) { origine(c, a, 440, 160); prix(c, a, cf ?? null, 120, 290, 620, 225, r('carte')); }
    else { origine(c, a, 45, 420); prix(c, a, null, 370, 270, 380, 245); }
  }
}

/** Affiche aux dimensions demandées (mm), ajustée sans déformation ou étirée. */
async function affiche(cv: HTMLCanvasElement, a: Art, t: Taille, pxParMm: number) {
  const W = Math.round(t.l * pxParMm), H = Math.round(t.h * pxParMm);
  const paysage = t.l > t.h, mh = paysage ? 561 : 1123;
  const modele = document.createElement('canvas');
  await dessiner(modele, a, paysage, Math.max(W / 794, H / mh));
  const k = Math.min(W / modele.width, H / modele.height);
  const l = t.etirer ? W : modele.width * k, h = t.etirer ? H : modele.height * k;
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  bloc(c, 0, 0, W, H, '#fff');
  c.drawImage(modele, (W - l) / 2, (H - h) / 2, l, h);
}

/** Copie d'un article pour Firestore : sans identifiant ni champ indéfini. */
const donnees = (a: Art, code = a.code ?? '') => {
  const { id: _id, ordre: _ordre, ...reste } = a;
  void _id; void _ordre;
  return JSON.parse(JSON.stringify({ ...reste, code })) as unknown as SaisieElement;
};

export function Fleg() {
  const [liste, setListe] = useState<Art[]>([]);
  const [art, setArt] = useState<Art>(VIDE);
  const [index, setIndex] = useState<number | null>(null);
  const [format, setFormat] = useState<Format>('A4');
  const [perso, setPerso] = useState({ l: '100', h: '150' });
  const [etirer, setEtirer] = useState(false);
  const [grouper, setGrouper] = useState(true);
  const [element, setElement] = useState<Element>('photo');
  const borne = (v: string) => Math.min(600, Math.max(30, versNombre(v) || 100));
  const [largeur, hauteur] = format === 'PERSO' ? [borne(perso.l), borne(perso.h)] : DIMENSIONS[format];
  const paysage = largeur > hauteur;
  const [choixSansPrix, setSansPrix] = useState(false);
  const sansPrix = choixSansPrix && !paysage;
  const reglage = art.ajust?.[cleAjust(paysage, element)] ?? NEUTRE;
  const regler = (r: Ajust) => setArt((a) => ({ ...a, ajust: { ...a.ajust, [cleAjust(paysage, element)]: r } }));
  const [message, setMessage] = useState('');
  const apercu = useRef<HTMLCanvasElement>(null);
  const [recherche, setRecherche] = useState('');
  const [propositions, setPropositions] = useState<Article[]>([]);

  useEffect(() => {
    let actif = true;
    setPropositions([]);
    if (recherche.trim().length < 2) return;
    const minuterie = window.setTimeout(() => {
      rechercherArticles(recherche)
        .then((r) => { if (actif) { setPropositions(r.slice(0, 8)); setMessage(r.length ? '' : 'Aucun article trouvé dans le catalogue.'); } })
        .catch(() => { if (actif) setMessage('Catalogue indisponible : saisissez l’article à la main.'); });
    }, 250);
    return () => { actif = false; window.clearTimeout(minuterie); };
  }, [recherche]);

  /** Remplit la fiche depuis le catalogue ; prix, photo et arabe de l'origine repartent à vide pour un autre article. */
  const choisir = (a: Article) => {
    setArt((avant) => ({
      ...(avant.code === a.code ? avant : { ...VIDE, unite: avant.unite }),
      code: a.code, nom: a.designationFr, nomAr: a.designationAr, origine: a.origine, ...(a.origineAr ? { origineAr: a.origineAr } : {}),
    }));
    setRecherche(''); setMessage('');
    chargerPhoto(a.code)
      .then((p) => { if (p) setArt((x) => (x.code === a.code ? { ...x, photo: p } : x)); })
      .catch((e) => setMessage(messageErreur(e)));
  };
  const validerCode = async () => {
    const code = art.code?.trim();
    if (!code) return;
    try {
      const a = await trouverArticle(code);
      if (a && a.designationFr !== art.nom) choisir(a);
      else if (!a) setMessage('Code absent du catalogue.');
    } catch { setMessage('Catalogue indisponible : saisissez l’article à la main.'); }
  };
  const liste_propositions = propositions.length > 0 && (
    <ul className="fleg__propositions">
      {propositions.map((a) => (
        <li key={a.code}><button type="button" onClick={() => choisir(a)}>{a.code} : {a.designationFr}</button></li>
      ))}
    </ul>
  );

  const { campagneId = '' } = useParams<{ campagneId: string }>();
  const [nomCampagne, setNomCampagne] = useState('');
  const erreur = (e: unknown) => setMessage(messageErreur(e));
  const recharger = async () => setListe((await listerElements<ElementCampagne>(campagneId)) as unknown as Art[]);

  useEffect(() => {
    if (!campagneId) return;
    obtenirCampagne(campagneId).then((c) => setNomCampagne(c?.nom ?? 'Campagne introuvable')).catch(erreur);
    recharger().catch(erreur);
  }, [campagneId]);
  const suivant = () => liste.reduce((m, a) => Math.max(m, (a.ordre ?? 0) + 1), 0);

  useEffect(() => {
    // Dessin hors écran puis copie : évite qu'un ancien rendu écrase le plus récent.
    let actif = true;
    const tampon = document.createElement('canvas');
    void affiche(tampon, { ...art, sansPrix }, { l: largeur, h: hauteur, etirer }, 1123 / Math.max(largeur, hauteur)).then(() => {
      const cv = apercu.current;
      if (!actif || !cv) return;
      cv.width = tampon.width; cv.height = tampon.height;
      cv.getContext('2d')!.drawImage(tampon, 0, 0);
    });
    return () => { actif = false; };
  }, [art, largeur, hauteur, etirer, sansPrix]);

  const maj = (p: Partial<Art>) => setArt((a) => ({ ...a, ...p }));
  const enregistrer = async () => {
    if (!art.nom.trim() || (!sansPrix && !(versNombre(art.prix) > 0))) { setMessage('Saisissez la désignation et un prix valide.'); return; }
    try {
      const ancien = index === null ? undefined : liste[index]?.id;
      if (ancien) await modifierElement(campagneId, ancien, donnees(art) as Parameters<typeof modifierElement>[2]);
      else await ajouterElements(campagneId, [donnees(art)], suivant());
      await recharger();
    } catch (e) { erreur(e); return; }
    setArt(VIDE); setIndex(null); setMessage(''); setRecherche('');
  };
  /** Photo de la fiche affichée : liée à son article si le code existe au catalogue. */
  const photo = async (fichier?: File) => {
    if (!fichier) return;
    try {
      const image = await compresserPhoto(fichier);
      maj({ photo: image });
      const code = art.code?.trim();
      if (code && (await trouverArticle(code))) {
        await enregistrerPhoto(code, image);
        setMessage(`Photo liée à l'article ${code}.`);
      } else setMessage('Photo utilisée pour cette affiche seulement (code absent du catalogue).');
    } catch (e) { setMessage(messageErreur(e)); }
  };
  /** Envoi en lot : le nom de chaque fichier est le code de l'article (ex. 2000123.jpg). */
  const envoyerPhotos = async (fichiers: File[]) => {
    let liees = 0;
    const rejets: string[] = [];
    for (const [i, f] of fichiers.entries()) {
      setMessage(`Envoi des photos : ${i + 1} / ${fichiers.length}…`);
      const code = f.name.replace(/\.[^.]+$/, '').trim();
      try {
        if (!(await trouverArticle(code))) { rejets.push(f.name); continue; }
        await enregistrerPhoto(code, await compresserPhoto(f));
        liees++;
      } catch { rejets.push(f.name); }
    }
    setMessage(`${liees} photo(s) liée(s).${rejets.length ? ` Non liées : ${rejets.join(', ')}` : ''}`);
  };
  const modele = () => {
    const wb = XLSX.utils.book_new();
    const entetes = [...CHAMPS.map((c) => c[1]), 'Filière', 'Taux %', 'Code'];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([entetes]), 'FLEG');
    XLSX.writeFile(wb, 'modele_fleg.xlsx');
  };
  const importer = async (fichier?: File) => {
    if (!fichier) return;
    const wb = XLSX.read(await fichier.arrayBuffer());
    const lignes = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]!]!, { defval: '' });
    const nouveaux = lignes.map((r) => {
      const a: Art = { ...VIDE };
      CHAMPS.forEach(([cle, titre]) => { const val = String(r[titre] ?? '').trim(); if (val) a[cle] = val; });
      a.fil = /^(fil|oui|1)/i.test(String(r['Filière'] ?? '').trim());
      if (r['Taux %'] !== '' && r['Taux %'] !== undefined) a.taux = String(r['Taux %']);
      a.code = String(r['Code'] ?? '').trim();
      return a;
    }).filter((a) => a.nom && (sansPrix || versNombre(a.prix) > 0));
    await ajouterElements(campagneId, nouveaux.map((a) => donnees(a)), suivant());
      await recharger();
    setMessage(`${nouveaux.length} article(s) importé(s) sur ${lignes.length} ligne(s).`);
  };
  const pdf = async () => {
    // Nombre d'affiches qui tiennent sur une feuille A4, dans le meilleur sens.
    const essais = [[210, 297], [297, 210]].map(([L, H]) => ({ L: L!, H: H!, col: Math.floor(L! / largeur), lig: Math.floor(H! / hauteur) }));
    const feuille = essais.sort((a, b) => b.col * b.lig - a.col * a.lig)[0]!;
    const planche = grouper && feuille.col * feuille.lig > 1;
    const page: [number, number] = planche ? [feuille.L, feuille.H] : [largeur, hauteur];
    const sens = page[0] > page[1] ? 'l' : 'p';
    const parPage = planche ? feuille.col * feuille.lig : 1;
    const manque = !sansPrix && liste.find((a) => !(versNombre(a.prix) > 0));
    if (manque) { setMessage(`Prix manquant pour « ${manque.nom} » : saisissez-le ou choisissez « Sans prix ».`); return; }
    const doc = new jsPDF({ unit: 'mm', format: page, orientation: sens });
    const cv = document.createElement('canvas');
    const complets = await Promise.all(liste.map(async (a) =>
      a.photo || !a.code ? a : { ...a, photo: await chargerPhoto(a.code).catch(() => '') }));
    const pxParMm = Math.min(11.8, 2480 / Math.max(largeur, hauteur));
    for (let i = 0; i < complets.length; i++) {
      if (i && i % parPage === 0) doc.addPage(page, sens);
      await affiche(cv, { ...complets[i]!, sansPrix }, { l: largeur, h: hauteur, etirer }, pxParMm);
      const n = i % parPage;
      const x = planche ? (n % feuille.col) * largeur : 0;
      const y = planche ? Math.floor(n / feuille.col) * hauteur : 0;
      doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', x, y, largeur, hauteur);
    }
    doc.save(`affiches_fleg_${format}.pdf`);
    await modifierCampagne(campagneId, { statut: 'imprimee' }).catch(erreur);
  };

  if (!campagneId) return <Navigate to="/campagnes" replace />;

  return (
    <AppShell titre={nomCampagne || 'Affiches fruits et légumes'} sousTitre="Saisie et génération des affiches" large>
      <div className="fleg">
        <div className="fleg__saisie">
          <section className="fleg__carte">
            <h2><span>1</span> Format</h2>
            <div className="fleg__formats" role="group" aria-label="Format">
              {([['A4', 'A4'], ['V5', 'V5'], ['A5', 'A5'], ['A7', 'A7'], ['PERSO', 'Libre']] as const).map(([v, t]) => (
                <button key={v} type="button" aria-pressed={format === v} onClick={() => setFormat(v)}>{t}</button>
              ))}
            </div>
            <small>{largeur} × {hauteur} mm</small>
            {!paysage && (
              <div className="fleg__formats fleg__prix" role="group" aria-label="Affichage du prix">
                <button type="button" aria-pressed={!sansPrix} onClick={() => setSansPrix(false)}>Avec prix</button>
                <button type="button" aria-pressed={sansPrix} onClick={() => setSansPrix(true)}>Sans prix</button>
              </div>
            )}
          {format === 'PERSO' && (
            <>
              <label>Largeur (mm, 30 à 600)<input inputMode="decimal" value={perso.l} onChange={(e) => setPerso({ ...perso, l: e.target.value })} /></label>
              <label>Hauteur (mm, 30 à 600)<input inputMode="decimal" value={perso.h} onChange={(e) => setPerso({ ...perso, h: e.target.value })} /></label>
              <label className="fleg__case"><input type="checkbox" checked={etirer} onChange={(e) => setEtirer(e.target.checked)} /> Étirer pour remplir (peut déformer)</label>
            </>
          )}
          <label className="fleg__case"><input type="checkbox" checked={grouper} onChange={(e) => setGrouper(e.target.checked)} /> Plusieurs affiches par feuille A4</label>
          </section>
          <section className="fleg__carte">
            <h2><span>2</span> Article</h2>
          <label>Code article
            <input
              value={art.code ?? ''}
              onChange={(e) => { maj({ code: e.target.value }); setRecherche(e.target.value); }}
              onBlur={() => void validerCode()}
              onKeyDown={(e) => { if (e.key === 'Enter') void validerCode(); }}
            />
          </label>
          {CHAMPS.map(([cle, titre]) => (
            <div key={cle}>
              <label>{cle === 'nom' ? 'Désignation (tapez pour chercher dans le catalogue)' : titre}
                <input
                  value={art[cle]}
                  dir={cle.endsWith('Ar') ? 'rtl' : 'ltr'}
                  autoComplete="off"
                  onChange={(e) => { maj({ [cle]: e.target.value }); if (cle === 'nom') setRecherche(e.target.value); }}
                />
              </label>
              {cle === 'nom' && liste_propositions}
            </div>
          ))}
          <label className="fleg__case">
            <input type="checkbox" checked={art.fil} onChange={(e) => maj({ fil: e.target.checked })} /> Produit filière
          </label>
          {art.fil && <label>Gain carte (%)<input value={art.taux} onChange={(e) => maj({ taux: e.target.value })} /></label>}
          </section>
          <details className="fleg__carte">
            <summary>Photos et ajustement</summary>
          <label>Photo du produit<input type="file" accept="image/*" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <label>Envoyer des photos en lot (nom du fichier = code article)
            <input type="file" accept="image/*" multiple onChange={(e) => { void envoyerPhotos([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
          <fieldset className="fleg__reglages">
            <legend>Ajuster les images</legend>
            <select aria-label="Image à ajuster" value={element} onChange={(e) => setElement(e.target.value as Element)}>
              {Object.entries(ELEMENTS).map(([cle, titre]) => <option key={cle} value={cle}>{titre}</option>)}
            </select>
            {([['t', 'Taille (%)', 30, 250], ['x', 'Gauche / droite', -500, 500], ['y', 'Haut / bas', -800, 800]] as const).map(([cle, titre, min, max]) => (
              <label key={cle}>{titre} : {reglage[cle]}
                <input type="range" min={min} max={max} value={reglage[cle]} onChange={(e) => regler({ ...reglage, [cle]: Number(e.target.value) })} />
              </label>
            ))}
            <label className="fleg__case">
              <input type="checkbox" checked={!!reglage.sansFond} onChange={(e) => regler({ ...reglage, sansFond: e.target.checked })} /> Retirer le fond blanc (transparence réelle)
            </label>
            <button type="button" onClick={() => regler(NEUTRE)}>Réinitialiser cette image</button>
          </fieldset>
          </details>
          <button type="button" className="fleg__principal" onClick={() => void enregistrer()}>{index === null ? 'Ajouter à la liste' : 'Enregistrer'}</button>
          <p role="status" className="fleg__message">{message}</p>
          <details className="fleg__carte">
            <summary>Import Excel</summary>
          <label>Importer un fichier Excel
            <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { void importer(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button type="button" onClick={modele}>Télécharger le modèle Excel</button>
          </details>
        </div>
        <div className="fleg__scene"><canvas ref={apercu} className="fleg__apercu" aria-label="Aperçu de l’affiche" /></div>
        <div className="fleg__carte fleg__liste">
          <h2>Campagne <em>{liste.length}</em></h2>
          <button type="button" className="fleg__principal" disabled={!liste.length} onClick={() => void pdf()}>Générer le PDF</button>
          {!liste.length && <small>Aucun article. Saisissez-en un ou importez un fichier Excel.</small>}
          {liste.map((a, i) => (
            <article key={a.id ?? i} className={index === i ? 'actif' : undefined}>
              {a.photo ? <img src={a.photo} alt="" /> : <i />}
              <div>
                <b>{a.nom}</b>
                <small>{a.prix ? `${a.prix} dh` : 'Sans prix'}{a.fil && <mark>Filière</mark>}</small>
              </div>
              <button type="button" onClick={() => { setArt(a); setIndex(i); }}>Modifier</button>
              <button type="button" className="danger" onClick={() => { if (a.id) supprimerElement(campagneId, a.id).then(recharger).catch(erreur); setIndex(null); setArt(VIDE); }}>Supprimer</button>
            </article>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
