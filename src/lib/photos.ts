/** Photos FLEG : un document Firestore par article (photos/{code}), image compressée. */
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';

const reference = (code: string) => doc(db, 'photos', encodeURIComponent(code.trim()));

/** Photo liée à l'article, ou '' s'il n'en a pas. */
export async function chargerPhoto(code: string): Promise<string> {
  const d = await getDoc(reference(code));
  return d.exists() ? String(d.data().d ?? '') : '';
}

/** Réduit à 800 px (fond blanc, JPEG) pour rester loin de la limite de 1 Mo par document. */
export async function compresserPhoto(fichier: File): Promise<string> {
  const img = await createImageBitmap(fichier);
  const k = Math.min(1, 800 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * k);
  cv.height = Math.round(img.height * k);
  const c = cv.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, cv.width, cv.height);
  c.drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.85);
}

export async function enregistrerPhoto(code: string, image: string): Promise<void> {
  await setDoc(reference(code), { d: image });
}
