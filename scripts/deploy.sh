#!/usr/bin/env bash
# One-shot: create the repo in YOUR GitHub, push, deploy to Vercel, print the link.
#
# Usage:
#   GH_TOKEN=ghp_xxx GH_USER=yourname VERCEL_TOKEN=xxx ./scripts/deploy.sh
#
# Optional: REPO=irvora-ar-studio (default), VISIBILITY=public|private (default public)
set -euo pipefail

: "${GH_TOKEN:?set GH_TOKEN (GitHub PAT with repo scope)}"
: "${GH_USER:?set GH_USER (your GitHub username)}"
: "${VERCEL_TOKEN:?set VERCEL_TOKEN (vercel.com → Account Settings → Tokens)}"
REPO="${REPO:-irvora-ar-studio}"
VISIBILITY="${VISIBILITY:-public}"

cd "$(dirname "$0")/.."
echo "→ workspace: $(pwd)"

PRIVATE=false
[ "$VISIBILITY" = "private" ] && PRIVATE=true

echo "→ creating/verifying GitHub repo $GH_USER/$REPO ($VISIBILITY)"
HTTP=$(curl -sS -o /tmp/gh_repo.json -w '%{http_code}' -X POST https://api.github.com/user/repos \
  -H "Authorization: Bearer $GH_TOKEN" \
  -H "Accept: application/vnd.github+json" \
  -d "{\"name\":\"$REPO\",\"private\":$PRIVATE,\"description\":\"AR Studio — WebAR / WebXR model viewer + 3D viewer\"}")
case "$HTTP" in
  201) echo "   created";;
  422) echo "   repo already exists — reusing it";;
  *) echo "   GitHub error $HTTP:"; cat /tmp/gh_repo.json; exit 1;;
esac

echo "→ pushing main"
git remote remove origin 2>/dev/null || true
git remote add origin "https://$GH_USER:$GH_TOKEN@github.com/$GH_USER/$REPO.git"
git push -u origin main
git remote set-url origin "https://github.com/$GH_USER/$REPO.git"   # drop the token from .git/config
echo "   https://github.com/$GH_USER/$REPO"

echo "→ deploying to Vercel (production)"
OUT=$(npx --yes vercel@latest deploy --prod --yes --token "$VERCEL_TOKEN" 2>&1)
echo "$OUT" | tail -8
URL=$(echo "$OUT" | grep -Eo 'https://[a-z0-9.-]+\.vercel\.app' | tail -1)
echo
echo "PUBLIC LINK: ${URL:-<see Vercel output above>}"
