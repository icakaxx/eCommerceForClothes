# Database migrations (Supabase SQL Editor)

Run **`../schema.txt`** first for a fresh database, then apply migrations below as needed for your environment.

| File | Purpose |
|------|---------|
| `migration-add-subtitle.sql` | Product subtitle field |
| `migration-add-related-products.sql` | Configurable related products |
| `migration-add-category-hierarchy.sql` | Category hierarchy |
| `migration-add-delivery-preferences.sql` | User delivery preferences |
| `migration-add-hero-image-focus-point.sql` | Hero image focus coordinates |
| `migration-add-product-awaitingrestock.sql` | Awaiting restock flag |
| `migration-add-product-isdisabled.sql` | Disable products |
| `migration-add-product-promodiscount.sql` | Product-level promo discount |
| `migration-add-super-promo.sql` | SUPER PROMO items table |
| `migration-add-testimonials.sql` | Testimonials |
| `migration-add-variant-promotional-price.sql` | Variant promotional price |
| `migration-admin-inventory-order-workflow.sql` | Admin inventory / order tracking views |
| `migration-add-econt-demo-shipping.sql` | Econt Demo shipments, senders, tracking, payments |
| `migration-create-favorite-products.sql` | Favorites |
| `migration-create-users-table.sql` | Storefront users |
| `migration-update-store-contact-email.sql` | Store contact email |
| `migration-add-live-shopping.sql` | Modabox LIVE sessions, credentials, featured products, chat, moderation, analytics, notifications & order attribution |
| `migration-add-live-chat-flags.sql` | Auto-moderation flag columns (`is_flagged`, `flag_reason`) on `live_chat_messages` |

Copy each file’s contents into the Supabase SQL Editor and run once.
