#!/usr/bin/env bash
# One-time backend setup for the linked Supabase project. Run from the repo root (Git Bash):
#   bash scripts/setup-backend.sh
# Reads local secrets from creds/ and supabase/functions/.env (both gitignored).
set -euo pipefail

REF="$(sed -n 's/^PROJECT_REFRENCE_ID=//p' creds/supabase.txt)"
export SUPABASE_DB_PASSWORD="$(sed -n 's/^DATABASE_PASSWORD=//p' creds/supabase.txt)"
HOOK_SECRET="$(sed -n 's/^INTERNAL_HOOK_SECRET=//p' creds/internal_hook_secret.txt)"

echo "1/3  Vault secrets used by the push-notification trigger"
SQL="$(mktemp)"
cat > "$SQL" <<EOF
select vault.create_secret('https://${REF}.supabase.co', 'project_url')
  where not exists (select 1 from vault.secrets where name = 'project_url');
select vault.create_secret('${HOOK_SECRET}', 'internal_hook_secret')
  where not exists (select 1 from vault.secrets where name = 'internal_hook_secret');
EOF
supabase db query --remote --yes -f "$SQL" > /dev/null
rm -f "$SQL"

echo "2/3  Edge Function secrets"
FN_ENV=supabase/functions/.env
if [ ! -f "$FN_ENV" ]; then
  printf 'STRIPE_SECRET_KEY=\nSTRIPE_WEBHOOK_SECRET=\nINTERNAL_HOOK_SECRET=%s\n' "$HOOK_SECRET" > "$FN_ENV"
  echo "     created $FN_ENV - add your Stripe keys there and run this script again for them to apply"
fi
grep -v '^[A-Z_]*=$' "$FN_ENV" > "$FN_ENV.set"   # skip empty values
supabase secrets set --yes --env-file "$FN_ENV.set" > /dev/null
rm -f "$FN_ENV.set"

echo "3/3  Deploy Edge Functions"
supabase functions deploy --use-api --yes

echo "Done."
