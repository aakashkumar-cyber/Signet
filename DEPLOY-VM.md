# Run on an always-on company PC / VM (Windows)

Needs: Node.js 18+ (https://nodejs.org), Git, the service-account key file, a PC that stays on.

1. Install the app
   ```
   git clone https://github.com/aakashkumar-cyber/Signet.git C:\IDCUBE-Signet
   cd C:\IDCUBE-Signet
   ```
2. Copy the service-account key (`reflected-flux-518607-a3-882ccd0983b4.json`) into `C:\IDCUBE-Signet`.
3. `copy .env.example .env`, then edit `.env`:
   ```
   ADMIN_PASSWORD=<strong password>
   GOOGLE_SERVICE_ACCOUNT_FILE=./reflected-flux-518607-a3-882ccd0983b4.json
   ```
4. Test once: `node server.js`, open http://localhost:8080, then press Ctrl+C.
5. Make it permanent (PowerShell **as Administrator**):
   ```
   powershell -ExecutionPolicy Bypass -File .\install-service.ps1
   ```
   It starts at boot, restarts if it crashes, and opens port 8080 in the firewall.
6. HR opens `http://<PC-name-or-IP>:8080` on the office network and logs in with the password.

Updating later: `git pull`, then `Restart-ScheduledTask -TaskName "IDCUBE Signature Manager"` (or reboot).
Security: the link is HTTP on the internal network. Restrict the key file to Administrators/SYSTEM, keep `.env` private,
and ask IT for an HTTPS reverse proxy if it must be reachable from outside the office.
Data (employees, saved standard) is in `data.json` in that folder; back it up.
