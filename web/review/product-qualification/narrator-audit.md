# Windows Narrator audit evidence

The browser ran Chrome 158.0.8127.108 in an Incognito window with Windows Narrator 10.0.26100.10075. The browser opened the built app through a loopback HTTP relay to a disposable Caddy and FastAPI integration stack. The relay validated the upstream TLS certificate against the stack's temporary CA. The guest audit used the controlled `https://phase2d.test/pages/noindex` fixture and rendered live application results. Browser zoom was unmeasured.

## Speech Recap excerpts

Each excerpt was transcribed from Narrator's visible Speech Recap. Browser chrome and capture messages are omitted.

| Action | Narrator excerpt |
| --- | --- |
| Focused the address field | “Check a web page for SEO problems. region, Page address, edit, One public HTTP or HTTPS page, has popup” |
| Typed the fixture address, then used Tab and Enter | “Check page, button” followed by “Checking page... disabled.” |
| Used Tab on the resulting Summary | “Score 88 out of 100 group, How the score works, disclosure triangle, collapsed, 1 of 1” |
| Opened Fix list using its navigation control | “Fix list heading level 1” |
| Activated the first finding with the pointer | “Do first region, Review the noindex directive Blocking Quick, button, expanded” |

## Separate browser observations

Chrome's accessibility tree showed the Summary for the requested fixture and the expanded finding's evidence, including “Google web directives: noindex, follow” and its HTML meta source. Speech Recap did not capture that evidence being read or an immediate successful-completion announcement. The local Chromium regression test independently checks that keyboard submission moves DOM focus to the Summary heading and that opening the Fix list moves focus to its heading.

Page X-ray, error recovery, operator journeys, enlarged zoom with Narrator, and additional screen readers remain outside this sample. [Microsoft Narrator Speech Recap](https://support.microsoft.com/en-us/accessibility/windows/narrator/complete-guide-to-narrator)
