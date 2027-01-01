# Changelog

What changed for people who use or host OpenSEO. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Before 1.0, a minor version may need changes to your setup.

## [Unreleased]

Everything since the first public release on 16 October 2026. Recent highlights:

### Added

- Password reset by email (`SMTP_URL`, `EMAIL_FROM`) or from the server, and password change in Settings.
- `ALLOW_SIGN_UPS=false` closes sign-ups after the first account.
- Interrupted rank checks, AI runs and audits resume without paying again for data already bought.

### Changed

- YepAPI is now HybridAPI. Keys starting with `yep_sk_` keep working.
- New trackers run only when you ask, unless you choose a schedule.
- A link into a research tool asks before it buys data.

### Security

- The crawler limits hostile pages and runs in its own process.
- The crawler reads pages with a patched HTML parser, in place of one with known denial-of-service problems.
- Resetting a password also revokes the account's API keys.
- Secret links are kept out of analytics.
