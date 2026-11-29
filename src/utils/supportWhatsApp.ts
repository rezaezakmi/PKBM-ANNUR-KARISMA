export const SUPPORT_WHATSAPP_NUMBER = '087714976718';
export const SUPPORT_WHATSAPP_DISPLAY = '0877-1497-6718';
export const SUPPORT_WHATSAPP_E164 = '6287714976718';

export interface SupportWhatsAppOptions {
  institutionName?: string;
  userName?: string;
  roleLabel?: string;
  context?: string;
  customMessage?: string;
}

export function buildSupportWhatsAppUrl(options: SupportWhatsAppOptions = {}): string {
  const {
    institutionName,
    userName,
    roleLabel,
    context,
    customMessage,
  } = options;

  let text = customMessage?.trim();

  if (!text) {
    const parts: string[] = [
      `Halo Admin Support${institutionName ? ` ${institutionName}` : ''}, saya mengalami kendala/gangguan pada aplikasi SIAKAD.`,
    ];
    if (userName) {
      parts.push(`Nama: ${userName}${roleLabel ? ` (${roleLabel})` : ''}`);
    }
    if (context) {
      parts.push(`Bagian/Menu: ${context}`);
    }
    parts.push('Mohon bantuannya. Terima kasih.');
    text = parts.join('\n');
  }

  return `https://wa.me/${SUPPORT_WHATSAPP_E164}?text=${encodeURIComponent(text)}`;
}
