# Security

This document describes the security controls on the DPR Portal login and the operational steps needed to keep them effective.

## What is protected

- **Login** — `POST /api/auth/login` accepts an email (or, for legacy accounts with no email set, the old employee ID) and a password, looks the account up by email (case-insensitive) or legacy employee ID when no email exists, and verifies the password against an Argon2id hash (legacy bcrypt hashes still verify and are transparently rehashed to Argon2id after a successful login). Every credential failure (unknown account, inactive account, wrong password) returns the same generic message: `Invalid email or password`.
- **Password hashing** — new and upgraded passwords use Argon2id through `server/src/passwords.js` (memory 19456 KiB, time cost 2, parallelism 1). Passwords are never stored or logged in plaintext.
- **Input checks** — email and password must be strings; email is limited to 254 characters and password to 72 characters. Sign-up checks full name (2-80 characters), email format, password rules, and an optional `ALLOWED_EMAIL_DOMAINS` allowlist. Duplicate accounts return only `Could not create account`.
- **Failed-login limits** — in memory, per account identifier and per IP:
  - 5 failed attempts in 15 minutes locks that account identifier for 15 minutes (same generic error).
  - 20 failed attempts in 15 minutes from one IP returns `429` with a `Retry-After` header.
  - A successful login clears that account's counter; old entries are pruned on a timer.
- **Session** — an 8-hour JWT signed with `HS256` only, stored in an `httpOnly`, `SameSite=Strict` cookie that is `Secure` when `NODE_ENV=production`. Logout clears the cookie with the same options. The user's active flag and current role are re-read from the database on every request.
- **Audit trail** — successful logins and sign-ups are recorded in the `audits` table. Passwords and tokens are never logged or stored in plaintext.
- **Login page** — real HTML form with `autocomplete="username"` / `autocomplete="current-password"`, Enter-key submit, the submit button disabled while the request is in flight, and the password field cleared after a failure. The page shows only the generic failure message (or `Too many attempts, please try again later` on 429) and no demo credentials.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `JWT_SECRET` | Secret used to sign and verify session tokens. Must be at least 32 characters. In production a shorter or missing secret stops the server at startup; otherwise a warning is printed. |
| `ALLOWED_EMAIL_DOMAINS` | Optional comma-separated email domains permitted for self sign-up (for example `example.test`). When unset, any valid email domain is allowed. |
| `NODE_ENV` | Set to `production` on deployed servers. Enables the `Secure` cookie flag and makes the weak-secret startup check fatal. |

## Checklist

### Before sharing or deploying
- [ ] Set a strong `JWT_SECRET` (32+ random characters).
- [ ] Set `NODE_ENV=production`.
- [ ] Delete or change the demo users and their shared demo password.

### Monthly
- [ ] Run `npm audit` in `server` and in `client`.
- [ ] Disable the accounts of people who have left.

### After any suspected leak
- [ ] Change `JWT_SECRET` (this logs everyone out).
- [ ] Change the database password.

## Known limits

- Lockout counters are kept in memory and reset when the server restarts; they are also per server process, so multiple instances do not share counts.
- No two-factor login.
- No password reset.
