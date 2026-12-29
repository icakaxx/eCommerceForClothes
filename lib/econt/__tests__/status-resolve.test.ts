import { describe, expect, it } from 'vitest';
import { normalizeEcontStatus } from '@/lib/econt/status-mapper';
import { resolveNormalizedDeliveryStatus } from '@/lib/econt/status-resolve';
import { inferOfficeDwellStart } from '@/lib/econt/forward-dwell';

describe('status normalization — pickup vs destination office', () => {
  it('maps Приета в офис to accepted without destination evidence', () => {
    expect(normalizeEcontStatus('Приета в офис')).toBe('accepted');
    expect(
      resolveNormalizedDeliveryStatus({
        rawStatus: 'Приета в офис',
        trackingEvents: [
          {
            time: '2026-12-22T15:36:59.000Z',
            destinationType: 'in_pickup_office',
            destinationDetails: 'Ловеч Пазара',
            officeName: 'Ловеч Пазара',
          },
        ],
        orderEcontOffice: 'Хасково Веспрем',
      })
    ).toBe('accepted');
  });

  it('maps Пристигнала в офис to in_office', () => {
    expect(normalizeEcontStatus('Пристигнала в офис')).toBe('in_office');
  });

  it('upgrades to in_office when in_delivery_office matches receiver office', () => {
    const events = [
      {
        time: '2026-12-24T06:49:57.000Z',
        destinationType: 'in_delivery_office',
        destinationDetails: 'Сливен Дружба',
        officeName: 'Сливен Дружба',
        officeCode: '8804',
      },
    ];
    expect(
      resolveNormalizedDeliveryStatus({
        rawStatus: 'Пристигнала в офис',
        trackingEvents: events,
        orderEcontOffice: 'Сливен Дружба',
      })
    ).toBe('in_office');
    const dwell = inferOfficeDwellStart(
      events.map((ev) => ({
        event_time: ev.time,
        event_type: ev.destinationType,
        description: ev.destinationDetails,
        office: ev.officeName,
        original_payload: ev,
      })),
      {},
      'Сливен Дружба'
    );
    expect(dwell.startedAt?.toISOString()).toBe('2026-12-24T06:49:57.000Z');
  });

  it('fuzzy-matches Econt office punctuation vs order econtoffice', () => {
    const events = [
      {
        time: '2026-12-29T08:00:00.000Z',
        destinationType: 'in_delivery_office',
        destinationDetails: 'София - Добринова скала',
        officeName: 'София - Добринова скала',
      },
    ];
    const dwell = inferOfficeDwellStart(
      events.map((ev) => ({
        event_time: ev.time,
        event_type: ev.destinationType,
        description: ev.destinationDetails,
        office: ev.officeName,
        original_payload: ev,
      })),
      {},
      'София Добринова скала'
    );
    expect(dwell.startedAt?.toISOString()).toBe('2026-12-29T08:00:00.000Z');
  });

  it('does not treat hub events as receiver office dwell', () => {
    const dwell = inferOfficeDwellStart(
      [
        {
          event_time: '2026-12-24T03:10:37+00:00',
          event_type: 'arrival_departure_from_hub',
          description: 'Сливен Светлина ЛЛЦ',
          office: 'Сливен Светлина ЛЛЦ',
          original_payload: { destinationType: 'arrival_departure_from_hub' },
        },
      ],
      {},
      'Сливен Дружба'
    );
    expect(dwell.startedAt).toBeNull();
  });
});