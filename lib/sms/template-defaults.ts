import type { SmsEventType } from '@/lib/sms/config';

export const DEFAULT_TEMPLATE_BODIES: Record<string, string> = {
  accepted: `MODABOX

Вашата пратка е изпратена с Еконт.

Продукти:
{{products}}

{{total_due_line}}`,

  arrived_office: `MODABOX

Вашата пратка успешно пристигна в офис на Еконт – {{office_name}}.

{{payment_block}}

Моля, вземете пратката си.`,

  dwell_day_1: `MODABOX

Здравейте! Вашата пратка Ви очаква от 1 ден в Еконт – {{office_name}}.

Моля, получете я до 3 работни дни от пристигането ѝ.

Ако вече сте се уговорили с наш служител, моля, игнорирайте съобщението.`,

  dwell_day_2: `MODABOX

Вашата пратка Ви очаква от 2 дни в Еконт – {{office_name}}.

Моля, получете я в рамките на определения срок.

Ако вече сте се уговорили с наш служител, моля, игнорирайте съобщението.`,

  dwell_day_3: `MODABOX

Вашата пратка Ви очаква от 3 дни в Еконт – {{office_name}}.

Моля, получете я днес, за да избегнете връщането ѝ.

Ако вече сте се уговорили с наш служител, моля, игнорирайте съобщението.`,

  report: `MODABOX – ДНЕВЕН ОТЧЕТ
{{report_date}} | {{report_time}}

Изпратени днес: {{sent_today}}
Получени днес: {{received_today}}

НП от получени днес: {{cod_delivered_today}}
НП по неполучени: {{cod_pending}}
Събрани, но неизплатени НП: {{cod_collected_unpaid_today}}

Пратки в офис:
1 ден: {{dwell_day_1}}
2 дни: {{dwell_day_2}}
3 дни: {{dwell_day_3}}`,
};

export function eventToTemplateType(event: SmsEventType): string {
  if (event === 'test') return 'accepted';
  return event;
}