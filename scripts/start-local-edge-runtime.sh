#!/usr/bin/env bash
set -euo pipefail

# Serve all gateways through the project's local Supabase stack. The CLI
# supplies local credentials and reads supabase/functions/.env server-side.
cd "$(dirname "${BASH_SOURCE[0]}")/.."
exec npx --no-install supabase functions serve
