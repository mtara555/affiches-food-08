import { useEffect, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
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
  code?: string;
  nom: string; nomAr: string; origine: string; origineAr: string;
  prix: string; unite: string; fil: boolean; taux: string; photo: string;
}
type Format = 'A4' | 'V5';
const VIDE: Art = { nom: '', nomAr: '', origine: '', origineAr: '', prix: '', unite: 'Au kg', fil: false, taux: '10', photo: '' };
const CHAMPS = [
  ['nom', 'Désignation'], ['nomAr', 'Désignation arabe'], ['origine', 'Origine'],
  ['origineAr', 'Origine arabe'], ['prix', 'Prix (dh)'], ['unite', 'Unité'],
] as const;
const CLE = 'fleg-articles';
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
function image(c: Ctx, img: HTMLImageElement | null, x: number, y: number, l: number, h: number) {
  if (!img) return;
  const k = Math.min(l / img.width, h / img.height);
  c.drawImage(img, x + (l - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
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
function prix(c: Ctx, a: Art, img: HTMLImageElement | null, x: number, y: number, l: number, h: number) {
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
  image(c, img, xr + lr / 2 - 60, y - 45, 120, 75);
  texte(c, 'رْبح', xr + lr / 2, y + 68, 38, '#ffe600', lr - 10);
  montant(c, p * (versNombre(a.taux) || 0) / 100, xr + lr / 2, y + h - 65, h * 0.33, lr - 16, '+');
  texte(c, 'على بطاقتكم', xr + lr / 2, y + h - 18, 30, '#ffe600', lr - 10);
}

async function dessiner(cv: HTMLCanvasElement, lot: Art[], format: Format, k: number) {
  await chargerPolices();
  const [v, f, cf] = await Promise.all([vergers, filiere, carte].map(chargerImage));
  const photos = await Promise.all(lot.map((a) => chargerImage(a.photo)));
  cv.width = 794 * k; cv.height = 1123 * k;
  const c = cv.getContext('2d')!;
  c.scale(k, k); bloc(c, 0, 0, 794, 1123, '#fff');
  lot.forEach((a, i) => {
    const ph = photos[i] ?? null;
    if (format === 'A4') {
      c.strokeStyle = a.fil ? VERT : '#ecd5a8'; c.lineWidth = 26; c.strokeRect(13, 13, 768, 1097);
      image(c, ph, 40, 40, 714, 340);
      if (a.fil) image(c, f ?? null, 297, 60, 200, 200);
      texte(c, a.nom.toUpperCase(), 397, 450, 72, '#6cab2f', 700);
      texte(c, a.nomAr, 397, 520, 54, VERT, 700);
      origine(c, a, 257, 555);
      prix(c, a, cf ?? null, 50, 720, 690, 300);
    } else {
      c.save(); c.translate(0, i * 561);
      c.strokeStyle = '#5b7f3a'; c.lineWidth = 16; c.strokeRect(18, 18, 758, 525);
      image(c, v ?? null, 40, 40, 170, 100);
      if (a.fil) image(c, f ?? null, 225, 40, 100, 100);
      texte(c, a.nom, 570, 85, 34, VERT, 360);
      texte(c, a.nomAr, 570, 140, 34, VERT, 360);
      image(c, ph, 40, 150, 320, 220);
      if (a.fil) { origine(c, a, 440, 160); prix(c, a, cf ?? null, 120, 290, 620, 225); }
      else { origine(c, a, 45, 420); prix(c, a, null, 370, 270, 380, 245); }
      c.restore();
    }
  });
}

function lireStock(): Art[] {
  try { return JSON.parse(localStorage.getItem(CLE) ?? '[]') as Art[]; } catch { return []; }
}

export function Fleg() {
  const [liste, setListe] = useState<Art[]>(lireStock);
  const [art, setArt] = useState<Art>(VIDE);
  const [index, setIndex] = useState<number | null>(null);
  const [format, setFormat] = useState<Format>('A4');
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

  useEffect(() => {
    try { localStorage.setItem(CLE, JSON.stringify(liste)); }
    catch { setMessage('Mémoire pleine : la liste ne sera pas conservée après fermeture.'); }
  }, [liste]);

  useEffect(() => {
    // Dessin hors écran puis copie : évite qu'un ancien rendu écrase le plus récent.
    let actif = true;
    const tampon = document.createElement('canvas');
    void dessiner(tampon, [art], format, 1).then(() => {
      const cv = apercu.current;
      if (!actif || !cv) return;
      cv.width = tampon.width; cv.height = tampon.height;
      cv.getContext('2d')!.drawImage(tampon, 0, 0);
    });
    return () => { actif = false; };
  }, [art, format]);

  const maj = (p: Partial<Art>) => setArt((a) => ({ ...a, ...p }));
  const enregistrer = () => {
    if (!art.nom.trim() || !(versNombre(art.prix) > 0)) { setMessage('Saisissez la désignation et un prix valide.'); return; }
    setListe((l) => (index === null ? [...l, art] : l.map((x, i) => (i === index ? art : x))));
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
    }).filter((a) => a.nom && versNombre(a.prix) > 0);
    setListe((l) => [...l, ...nouveaux]);
    setMessage(`${nouveaux.length} article(s) importé(s) sur ${lignes.length} ligne(s).`);
  };
  const pdf = async () => {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pas = format === 'A4' ? 1 : 2;
    const cv = document.createElement('canvas');
    const complets = await Promise.all(liste.map(async (a) =>
      a.photo || !a.code ? a : { ...a, photo: await chargerPhoto(a.code).catch(() => '') }));
    for (let i = 0; i < complets.length; i += pas) {
      await dessiner(cv, complets.slice(i, i + pas), format, 3);
      if (i) doc.addPage();
      doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297);
    }
    doc.save(`affiches_fleg_${format}.pdf`);
  };

  return (
    <AppShell titre="Affiches fruits et légumes" sousTitre="A4 et V5, filière et non filière" large>
      <div className="fleg">
        <div className="fleg__saisie">
          <label>Format
            <select value={format} onChange={(e) => setFormat(e.target.value as Format)}>
              <option value="A4">A4 (1 par page)</option>
              <option value="V5">V5 (2 par page)</option>
            </select>
          </label>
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
          <label>Photo du produit<input type="file" accept="image/*" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <label>Envoyer des photos en lot (nom du fichier = code article)
            <input type="file" accept="image/*" multiple onChange={(e) => { void envoyerPhotos([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
          <button type="button" onClick={enregistrer}>{index === null ? 'Ajouter à la liste' : 'Enregistrer'}</button>
          <label>Importer un fichier Excel
            <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { void importer(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button type="button" onClick={modele}>Télécharger le modèle Excel</button>
          <p role="status">{message}</p>
        </div>
        <canvas ref={apercu} className="fleg__apercu" />
        <div className="fleg__liste">
          <button type="button" disabled={!liste.length} onClick={() => void pdf()}>Générer le PDF ({liste.length})</button>
          {liste.map((a, i) => (
            <div key={i}>
              <span>{a.nom} : {a.prix} dh{a.fil ? ' (filière)' : ''}</span>
              <button type="button" onClick={() => { setArt(a); setIndex(i); }}>Modifier</button>
              <button type="button" onClick={() => { setListe(liste.filter((_, j) => j !== i)); setIndex(null); setArt(VIDE); }}>Supprimer</button>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
