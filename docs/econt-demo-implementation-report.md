# Econt Demo — отчет за имплементация

## 1. Модули

- **Товарителници** — `/admin/shipments` (поръчки, чернови, валидация, създаване, податели)
- **Проследи пратки** — `/admin/shipment-tracking` (статуси, COD, избор, CSV, sync)

## 2. SQL

Ръчно изпълнете [`database/migrations/migration-add-econt-demo-shipping.sql`](../database/migrations/migration-add-econt-demo-shipping.sql) в Supabase SQL Editor.

## 3. Environment variables (сървър)

```env
ECONT_ENV=demo
ECONT_API_URL=https://demo.econt.com/ee/services
ECONT_USERNAME=...
ECONT_PASSWORD=...
CRON_SECRET=...   # за POST /api/admin/econt/shipments/sync с header x-cron-secret
```

Официални Demo credentials: виж [Econt developers](https://www.econt.com/developers/soap-json-api.html). **Не commit-вайте пароли.**

## 4. API endpoints

| Endpoint | Описание |
|----------|----------|
| `GET/POST /api/admin/econt/senders` | Профили податели |
| `PATCH/DELETE /api/admin/econt/senders/[id]` | Редакция / деактивиране |
| `GET /api/admin/econt/cities` | Градове (Demo) |
| `GET /api/admin/econt/offices?cityId=` | Офиси |
| `POST /api/admin/econt/address/validate` | Валидация адрес |
| `GET/POST /api/admin/econt/shipments` | Списък поръчки + чернова |
| `POST /api/admin/econt/shipments/validate` | Econt `mode: validate` |
| `POST /api/admin/econt/shipments/create` | Econt `mode: create` |
| `GET/PATCH/POST /api/admin/econt/shipments/[id]` | Детайли / sync единична |
| `POST /api/admin/econt/shipments/sync` | Batch tracking sync |
| `GET /api/admin/econt/tracking` | Списък пратки |
| `GET/POST /api/admin/econt/payments/sync` | PaymentReport |
| `POST /api/admin/econt/reports/selected` | Финансови суми / CSV |

Всички изискват `Authorization: Bearer` + `profiles.role = admin`.

## 5. Econt mappings

- `LabelService.createLabel` — `mode: validate|create`, `shipmentType: pack`, `sizeUnder60cm`, `payAfterAccept`, `payAfterTest`, return instructions, `services.cdAmount/cdType/cdCurrency`, `services.cdPayOptions` (bank IBAN) или `cdPayOptionsTemplate`
- `ShipmentService.getShipmentStatuses` — batch по `shipmentNumbers`
- `PaymentReportService.PaymentReport` — `dateFrom` / `dateTo`
- Nomenclatures — `getCities`, `getOffices`, `AddressService.validateAddress`

## 6. Ръчна конфигурация

1. Run SQL migration  
2. Добавете env vars на Vercel  
3. В **Данни за подател** създайте профил (Lovech office lookup)  
4. **Validate → Create** от модала на поръчка (create не се пуска автоматично от агента)

## 7. Cron (проследяване на пратки)

Автоматично обновяване на статуси от Econt за до **100** пратки с номер (без избрани ids).

### Vercel

1. Генерирайте секрет (напр. `openssl rand -hex 32`).
2. В **Vercel → Settings → Environment Variables** добавете **`CRON_SECRET`** (Production; по желание Preview) — без кавички и нови редове.
3. В репото има **`vercel.json`**: cron **на всеки час** (`0 * * * *`) → **`GET /api/admin/econt/shipments/sync`**.
4. Vercel изпраща **`Authorization: Bearer <CRON_SECRET>`** (официален начин).
5. **Redeploy** след промяна на env или `vercel.json`.

Локално тест:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" https://your-domain.com/api/admin/econt/shipments/sync
```

Алтернатива: **`POST`** с header **`x-cron-secret: YOUR_CRON_SECRET`** или като **админ** (Bearer session) от **Проследи пратки → Обнови статусите**.

Плановете на Vercel ограничават броя/честотата на cron — при нужда променете `schedule` в `vercel.json`.

## 8. Тестове

`npm test` — Vitest в `lib/econt/__tests__/econt-core.test.ts` (COD, статуси, selected totals).

## 9. Demo vs mocks

- **Реално Demo (read-only / validate):** nomenclatures, validate label — след конфигурирани credentials  
- **Create / payout:** изисква ваш ръчен тест след подател; PaymentReport Demo често връща `PaymentReportRows: null` — UI показва „Няма налични тестови данни“

## 10. Наложен платеж — изплащане по банка

По [документацията на Еконт](https://www.econt.com/developers/39-nalozhen-platezh.html), при `cdType: get` сумата се изплаща към търговеца според `cdPayOptions` или запазен шаблон.

По подразбиране в `lib/econt/cod-payout.ts` е конфигурирано **изплащане по банка** към IBAN `BG29ECFE40141036021600` (BIC `ECFEBG22`, валута EUR, `payDays: 1`). Опционално в env:

- `ECONT_CD_PAY_OPTIONS_TEMPLATE` — ако имате шаблон в акаунта Еконт, само името му (презаписва IBAN)
- `ECONT_CD_IBAN`, `ECONT_CD_BIC`, `ECONT_CD_BANK_CURRENCY`, `ECONT_CD_PAY_DAYS` (напр. `1` или `2,3`)

При **validate/create** на товарителница полетата отиват в `label.services`.

## 11. Ограничения

- Demo vs production — `ECONT_ENV` в `lib/econt/config.ts`
- Bank COD изисква одобрена сметка/договор в акаунта Еконт; при отказ — грешка от `validate`
- Checkout/office free-text — изисква ръчен избор на офис при неоднозначност

## 12. Security

- Credentials само server-side  
- Admin Bearer на всички `/api/admin/econt/*`  
- Cron secret за автоматичен sync
