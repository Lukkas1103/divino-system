-- Migração: liberar pagamento em 'dinheiro' na tabela public.pagamentos (uso exclusivo para retirada na loja).
-- Execute no SQL Editor do projeto frangueira no Supabase.
DO $$
DECLARE
  c_name text;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.pagamentos'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%forma%'
  LOOP
    EXECUTE format('ALTER TABLE public.pagamentos DROP CONSTRAINT %I', c_name);
  END LOOP;

  ALTER TABLE public.pagamentos
    ADD CONSTRAINT pagamentos_forma_check CHECK (forma IN ('pix', 'cartao', 'dinheiro'));
END $$;
