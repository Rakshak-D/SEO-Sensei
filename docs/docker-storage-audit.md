# SEO Sensei Docker storage audit

## Before and after

Measurements were taken on Docker Desktop on December 11, 2026. Docker engine categories share layers and cannot be added to estimate host disk use.

| Measure | Before | After |
| --- | ---: | ---: |
| Images reported by Docker | 204, 29.38 GB | 25, 17.96 GB |
| Build cache reported by Docker | 313 records, 19.13 GB | 320 records, 17.71 GB |
| Container writable layers | 28 containers, 268 MB | 26 containers, 267.7 MB |
| Local volumes | 15 volumes, 763.9 MB | 13 volumes, 763.9 MB |
| Docker Desktop data VHDX file length | 46,596,620,288 bytes (43.4 GiB) | 46,596,620,288 bytes (43.4 GiB) |

Docker reported 11.42 GB less image storage and 1.42 GB less build-cache storage after cleanup and verification. The cache total includes new records from verification builds. The VHDX remained the same length, so the engine reductions do not represent the same amount reclaimed on the Windows drive.

## Causes

The loopback integration harness used a unique Compose project name for each run. Teardown removed test containers and volumes but left their project-named API and Caddy images. Historical extension verification also left two browser test images that shared roughly 3.75 GB of layers. Their advertised sizes cannot be added to estimate disk savings.

Both Python Dockerfiles installed dependencies into a virtual environment, then recursively changed its ownership in a later layer. Docker recorded another copy of those files in the ownership layer. This was most expensive for Streamlit and its numerical and Arrow dependencies. The Debian package update also followed the backend source copy, so a source edit could invalidate the package layer.

The existing `.dockerignore` excludes local environments, dependency directories, browser recordings, fixtures, reports, build outputs and credentials. BuildKit transferred about 1.21 MB for a sampled API context and 181 KB for a sampled web context. These are observed transfers from cached builds. The React build already uses a separate Node stage and copies only the static distribution into Caddy.

## Cleanup boundaries

Removed 176 previously accumulated disposable image tags and seven verification image tags created during this audit. Removed two exited accessibility harness containers, their empty test network and two Compose-labeled volumes used only for temporary Caddy certificates and configuration. The removal list excluded service and database resources from other projects and persistent SEO Sensei volumes. Cache selection required exact IDs, the project ownership layer description and a private reclaimable entry. No unfiltered prune or virtual-disk compaction was run.

BuildKit reported 4.309 GB reclaimed from 18 exact private cache records created by SEO Sensei's old ownership step. Eight further records from that step remained after subsequent exact-ID requests returned 0 B. The shared builder also contains generic records whose project ownership could not be established.

## Prevention

The Python images keep installed dependencies root-owned and readable by the existing non-root service user. The backend source receives its prior ownership at copy time. The Debian update and dependency install layers are before the source copy so routine source edits can reuse them. The PowerShell HTTPS harness removes its own locally built images during teardown, along with its disposable volumes and containers.

Use cached builds for ordinary development and test reruns. Reserve a cache-free build for an intentional release refresh that needs newly published OS packages. The extension suite's CI path installs Chromium on the runner. For a manually built browser test image, use an identifiable disposable tag and remove it after verification. [Compose teardown options](https://docs.docker.com/reference/cli/docker/compose/down/) · [BuildKit cache filters](https://docs.docker.com/reference/cli/docker/buildx/prune/)

## Verification

Docker reported these Linux AMD64 image sizes before and after removing the duplicate ownership layer.

| Image | Before | After |
| --- | ---: | ---: |
| API | 526 MB | 377 MB |
| Dashboard | 1.64 GB | 933 MB |
| Caddy | 103 MB | 103 MB |

The rebuilt API, dashboard and Caddy became healthy in a disposable production-mode stack. Authenticated HTTPS audits of Example Domain and W3C each returned 23 checks. Streamlit rendered ten metrics from the API, and both Python services launched as UID 10001. The six HTTPS integration tests passed. The harness reused its package-update and dependency-install layers and removed both project images, both containers and both volumes. The focused Windows suite passed all 73 tests. The Python 3.11 and 3.12 suites passed 485 and 486 tests respectively, with the POSIX-only case skipped on Windows. Volume comparison confirmed that the two temporary Caddy volumes were the only baseline volumes removed.