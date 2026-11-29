import pkbmLoginBanner from './images/pkbm_login_banner_1794966815242.jpg';
import { getStoredInstitutionId, InstitutionId } from '../lib/institution';

export const DEFAULT_PKBM_LOGO = '/assets/aistudio/LOGO_PKBM_d17be539.png';
export const DEFAULT_ANNAILA_LOGO = '/assets/logo_pkbm_annaila.jpg';
export const DEFAULT_PKBM_LOGIN_BANNER = pkbmLoginBanner;

export function getDefaultInstitutionLogo(institutionId?: InstitutionId): string {
  const target = institutionId || getStoredInstitutionId();
  return target === 'an_naila' ? DEFAULT_ANNAILA_LOGO : DEFAULT_PKBM_LOGO;
}

const VANDALIZED_LOGO_SIGNATURE =
  'UklGRlSCAABXRUJQVlA4WAoAAAAgAAAABwIAJAEASUNDUMgBAAAAAAHI';

export function isLegacyDummyLogo(url?: string | null): boolean {
  if (!url || !url.trim()) return true;
  return (
    url.includes('pkbm_emblem_crest') ||
    url.includes('/src/assets/') ||
    url.includes(VANDALIZED_LOGO_SIGNATURE)
  );
}

export function resolveSchoolLogo(
  url?: string | null,
  institutionId?: InstitutionId
): string {
  const target = institutionId || getStoredInstitutionId();
  const fallbackLogo = getDefaultInstitutionLogo(target);
  if (isLegacyDummyLogo(url)) {
    return fallbackLogo;
  }
  if (target === 'an_naila' && url === DEFAULT_PKBM_LOGO) {
    return DEFAULT_ANNAILA_LOGO;
  }
  return url as string;
}
