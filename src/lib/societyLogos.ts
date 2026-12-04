import { supabase } from '../supabaseClient';

let cache: Record<string, string> = {};
let loaded = false;

export async function loadSocietyLogos(): Promise<Record<string, string>> {
  if (loaded) return cache;
  const { data } = await supabase.from('ui_settings').select('key, value');
  const map: Record<string, string> = {};
  for (const row of data ?? []) {
    const m = row.key.match(/^society_logo_(.+)$/);
    if (m && row.value) map[m[1]] = row.value;
  }
  cache = map;
  loaded = true;
  return cache;
}

export async function getSocietyLogo(societyId: string): Promise<string | null> {
  const logos = await loadSocietyLogos();
  return logos[societyId] ?? null;
}

export async function getSocietyLogoDataUrl(societyId: string): Promise<string | null> {
  const source = await getSocietyLogo(societyId);
  if (!source) return null;
  if (source.startsWith('data:image/')) return source;
  try {
    const response = await fetch(source);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function clearSocietyLogosCache() {
  cache = {};
  loaded = false;
}
