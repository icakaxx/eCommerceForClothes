import type { NormalizedShipmentStatus } from '@/lib/econt/types';

export function normalizeEcontStatus(raw?: string | null): NormalizedShipmentStatus {
  if (!raw) return 'unknown';
  const s = raw.toLowerCase();

  if (s.includes('cancel') || s.includes('анулир')) return 'cancelled';
  if (s.includes('върнат') || (s.includes('returned') && !s.includes('returning'))) return 'returned';
  if (s.includes('връща') || s.includes('returning') || s.includes('return to')) return 'returning';
  if ((s.includes('deliver') || s.includes('доставен')) && !s.includes('out')) return 'delivered';
  if (s.includes('out for') || s.includes('куриер')) return 'out_for_delivery';
  if (/пристигнала\s+в\s+офис|arrived\s+in\s+office/.test(s)) return 'in_office';
  if (/приета\s+в\s+офис/.test(s)) return 'accepted';
  if (s.includes('office') || s.includes('офис')) return 'in_office';
  if (s.includes('transit') || s.includes('пътува') || s.includes('превоз') || s.includes('линия') || s.includes('отпътува') || s.includes('маршрут')) return 'in_transit';
  if (s.includes('accept') || s.includes('приета') || s.includes('registered')) return 'accepted';
  if (s.includes('prepar') || s.includes('подготвен') || s.includes('чака')) return 'prepared';

  return 'unknown';
}

export const STATUS_LABELS_BG: Record<NormalizedShipmentStatus, string> = {
  prepared: 'Подготвена',
  accepted: 'Приета от Еконт',
  in_transit: 'В движение',
  in_office: 'В офис',
  out_for_delivery: 'За доставка',
  delivered: 'Доставена',
  returning: 'Връща се',
  returned: 'Върната',
  cancelled: 'Отказана',
  unknown: 'Неразпознат статус от Еконт',
};
