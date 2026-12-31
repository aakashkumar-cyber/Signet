# Signet — IDCUBE Email Signature Manager

Designed & crafted by CA Aakash Kasotia.

HR sets one signature standard; it is pushed to every employee's Gmail signature (Google Workspace).

## Run
```
node server.js        # http://localhost:8080  (Node 18+, no npm install)
```
Copy `.env.example` to `.env` and set `ADMIN_PASSWORD`.

## One-time Google Workspace setup (needs a Super Admin)
1. Google Cloud Console → create a project → enable **Gmail API**.
2. IAM → Service Accounts → create one → Keys → add JSON key → save as `service-account.json` here.
3. Copy the service account's **Client ID** (unique ID).
4. Admin console → Security → API controls → **Domain-wide delegation** → Add new:
   Client ID = above, scope = `https://www.googleapis.com/auth/gmail.settings.basic`
5. Restart `node server.js`. The Signature Updates tab now shows **Push to Gmail**.

## Notes
- Overwrites each user's existing Gmail signature (primary address).
- Banner must be a public image URL (Gmail strips embedded images). Signature max 10,000 chars.
- Never commit `.env`, `service-account.json` or `data.json` (already in `.gitignore`).
