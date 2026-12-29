# Deploy AR Studio (Vercel + your GitHub)

The workspace is already a git repo with one commit and a `vercel.json`. The only
thing missing is **your** credentials — Vercel and GitHub both need an account
token, and this sandbox has none.

Two secrets are needed for the flow you asked for (repo in *your* GitHub → deployed
on Vercel → public link):

| Secret | Where to create it | Scope |
| --- | --- | --- |
| GitHub Personal Access Token (classic) | GitHub → Settings → Developer settings → **Personal access tokens (classic)** → Generate new token | check **`repo`** (that is create-repo + push). Add `workflow` only if you later want CI. |
| Vercel token | Vercel → Account Settings → **Tokens** → Create | default (full access to your own account) |

Paste both in chat (plus your GitHub username). Revoke them the moment the deploy
finishes — nothing needs them afterwards.

## What will be run once the tokens arrive

```bash
cd /home/user/ar-studio

# 1. create the repo in YOUR account and push
curl -sS -X POST https://api.github.com/user/repos \
  -H "Authorization: Bearer $GH_TOKEN" \
  -H "Accept: application/vnd.github+json" \
  -d '{"name":"irvora-ar-studio","private":true,"description":"AR Studio — WebAR / WebXR model viewer"}'

git remote add origin https://$GH_USER:$GH_TOKEN@github.com/$GH_USER/irvora-ar-studio.git
git push -u origin main

# 2. deploy that exact source to Vercel (production)
npx --yes vercel@latest deploy --prod --yes --token $VERCEL_TOKEN
```

Result link (Vercel prints it): typically **https://irvora-ar-studio.vercel.app**
(or `irvora-ar-studio-<team>.vercel.app` if the name is taken — Vercel reports the
final URL). HTTPS is automatic, which is what WebXR/`getUserMedia` requires; no
extra config, the build is a static Vite bundle.

## If you would rather not share tokens

Manual, same result, ~2 minutes:

1. Create an empty repo `irvora-ar-studio` on github.com (no README).
2. Download the workspace folder `ar-studio` and run:
   ```bash
   git remote add origin https://github.com/<you>/irvora-ar-studio.git
   git push -u origin main
   ```
3. vercel.com → **Add New… → Project → Import Git Repository** → pick the repo →
   Framework is auto-detected as **Vite** (build `npm run build`, output `dist`,
   Node 22 from `.nvmrc`) → **Deploy**.

## Important notes

- `dist/` is git-ignored on purpose: Vercel builds from source, so the deployed app
  matches `src/` exactly instead of a possibly stale bundle.
- Sample models under `public/models/` total ~12 MB and are committed — they ship
  inside the build. `public/basis/` (KTX2) and `public/draco/` (Draco) must stay, or
  the compressed sample models fail to decode.
- WebXR AR requires **HTTPS + Android Chrome with ARCore**. iOS Safari gets the
  Quick Look (USDZ) hand-off instead — that is a platform limit, not a bug.
- The two tunnel links from earlier keep working only while this sandbox is alive;
  the Vercel URL is the permanent one.
