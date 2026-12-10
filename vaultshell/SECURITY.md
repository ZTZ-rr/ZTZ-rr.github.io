# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |
| Older | No |

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private reporting flow:
[Report a vulnerability](https://github.com/ZTZ-rr/ZTZ-rr.github.io/security/advisories/new)
(Security tab → Advisories → Report a vulnerability).

Include:

- A description of the issue and its impact.
- Steps to reproduce, or a proof-of-concept.
- Affected version/commit and configuration.
- Any suggested fix or mitigation.

## What to expect

- Acknowledgement within 3 business days.
- A triage decision within 10 business days.
- Coordinated disclosure: we will credit you in the advisory unless you prefer
  to stay anonymous. Please give us a reasonable window to ship a fix before
  publishing details.

## Scope

In scope: authentication/session handling, authorization between users,
file upload/download handling, share links, the sandbox boundary, and the
deployment configuration in this repository.

Out of scope: denial of service through sheer traffic volume, social
engineering, physical access, and vulnerabilities requiring a compromised
host or Docker daemon (see `docs/THREAT_MODEL.md`).

## Safe harbor

Good-faith research that follows this policy, avoids privacy violations,
data destruction, and service disruption, will not be pursued legally.
