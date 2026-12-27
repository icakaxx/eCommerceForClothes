export const FORWARD_INTERNAL_STATUSES = [
  'pending_contact',
  'no_answer',
  'will_collect',
  'refused',
  'ready_for_forwarding',
  'forwarding_in_progress',
  'forwarded',
  'forwarding_failed',
  'requires_manual_review',
] as const;

export type ForwardInternalStatus = (typeof FORWARD_INTERNAL_STATUSES)[number];

export const FORWARD_STATUS_LABELS_BG: Record<ForwardInternalStatus, string> = {
  pending_contact: 'За обаждане',
  no_answer: 'Не вдига',
  will_collect: 'Ще я вземе',
  refused: 'Отказана',
  ready_for_forwarding: 'Готова за препращане',
  forwarding_in_progress: 'Препраща се',
  forwarded: 'Препратена',
  forwarding_failed: 'Неуспешно препращане',
  requires_manual_review: 'За ръчна проверка',
};