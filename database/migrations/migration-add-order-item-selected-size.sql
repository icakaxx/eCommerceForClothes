-- Snapshot of the customer-selected size / variant label at checkout (for admin shipping labels).
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS selected_size text;