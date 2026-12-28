const GSM7_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1BÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM7_EXT = '^{}\\[~]|€';

function isGsm7Char(ch: string): boolean {
  return GSM7_BASIC.includes(ch) || GSM7_EXT.includes(ch);
}

/** Rough SMS segment estimate (GSM-7 vs UCS-2). */
export function estimateSmsSegments(text: string): number {
  if (!text) return 0;
  let gsm = true;
  for (const ch of text) {
    if (!isGsm7Char(ch)) {
      gsm = false;
      break;
    }
  }
  if (gsm) {
    let len = 0;
    for (const ch of text) {
      len += GSM7_EXT.includes(ch) ? 2 : 1;
    }
    if (len <= 160) return 1;
    return Math.ceil(len / 153);
  }
  const ucsLen = [...text].length;
  if (ucsLen <= 70) return 1;
  return Math.ceil(ucsLen / 67);
}