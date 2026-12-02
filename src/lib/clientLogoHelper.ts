import { supabase } from './supabase';

/**
 * Resizes an uploaded image file (PNG, JPG, WebP, SVG) into a crisp, compact
 * PNG data URL (max 256px) suitable for instant display across Dashboard,
 * Clients directory, Client Portal, and PDF exports.
 */
export async function resizeImageFileToLogoDataUrl(file: File, maxSize = 256): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Seleccione un archivo de imagen válido (PNG, JPG, WebP o SVG).');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('La imagen supera los 6 MB. Use un archivo más liviano.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no soportado por el navegador.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width || maxSize, img.height || maxSize));
        const w = Math.max(1, Math.round((img.width || maxSize) * scale));
        const h = Math.max(1, Math.round((img.height || maxSize) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar el lienzo de imagen.'));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function saveClientLogo(
  organizationId: string,
  logoDataUrl: string | null
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await (supabase.from('organizations') as any)
      .update({ logo_url: logoDataUrl })
      .eq('id', organizationId);

    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error guardando logo en base de datos.' };
  }
}
