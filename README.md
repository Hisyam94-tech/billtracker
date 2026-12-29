# Paid — commitment tracker

Track monthly bills and tick them off as you pay. Works on phone, tablet and laptop.

## Run locally

    node serve.js

Then open http://127.0.0.1:8765.

## Sync (optional)

Sync uses Supabase. Create the tables with `supabase-schema.sql`, then set `SUPABASE_URL` and
`SUPABASE_KEY` (the publishable key, never the secret key) in `sync.js`.
