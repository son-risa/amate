# Local sandbox

`SANDBOX_BACKEND=local` runs each agent's computer as a container on the
machine hosting qm. It is the default when `SANDBOX_BACKEND` is unset, and it
needs a container runtime: the name is about where the container runs, not
about running the agent directly on the host.

Without one, conversation still works — the model is reached over the network —
but every tool that executes a command or touches a file fails, and the agent
reports that its machine is unavailable.

## Requirements

A Docker-compatible CLI on `PATH`, and a running daemon or VM. qm drives it
through six subcommands (`create`, `inspect`, `rm`, `run`, `start`, `stop`),
so Podman works as well as Docker.

## Building the sandbox image

```
npm run sandbox:local:build
```

This produces two images: a base from `fly/Dockerfile` carrying the CLIs the
agent is expected to have, and a thin layer from `local/Dockerfile` adding the
agent process. The second is tagged with a fingerprint of the sources it was
built from; qm warns when the running image no longer matches, and refuses to
start a sandbox only when the image is missing entirely.

The deployed base carries a browser engine — Chromium and browser-use — and
`INSTALL_BROWSER_ENGINE=1` builds it here too, so an agent's browser tools
behave the same in both places:

```
INSTALL_BROWSER_ENGINE=1 LOCAL_SANDBOX_PLATFORM=linux/arm64 npm run sandbox:local:build
```

It is off by default for two reasons. The fingerprint covers the sources an
image was built from, not the build arguments, so an image with the engine and
one without are indistinguishable to the staleness check — turning it on by
default would leave every image built before then reported as current. And the
default platform is amd64, where Chromium cannot run under emulation on an
Apple Silicon Mac: the base image's own `chromium --version` check aborts the
build with an SSE3 error. Pair the flag with a native platform there.

## Apple Silicon

The default build platform is `linux/amd64` because Fly and AWS run amd64 and
reject anything else on push. On an Apple Silicon Mac that image only runs
under emulation, which is slow enough that `apt` steps in the build time out.

Build a native image instead:

```
LOCAL_SANDBOX_PLATFORM=linux/arm64 npm run sandbox:local:build
```

`fly/Dockerfile` already selects arm64 downloads and checksums for the CLIs it
installs, and both pinned base digests are multi-arch, so nothing else changes.

The build passes `TARGETARCH` explicitly. BuildKit and Buildah supply it on
their own, but a daemon without the buildx plugin runs the classic builder,
which leaves it empty and fails the first CLI install.

The resulting image is for this machine only. Deployment targets are amd64, so
do not push it to a registry they pull from. The build prints this as a warning
each time a non-amd64 platform is selected.

If `FLY_SANDBOX_APP_NAME` is set and `flyctl` is installed, the amd64 build is
delegated to Fly's remote builder. That builder produces amd64 only, so asking
for another platform skips it and builds locally.

### Podman

Podman needs no Docker Desktop licence and runs the same commands:

```
brew install podman
podman machine init --cpus 2 --memory 2048
podman machine start
```

Then point both the build and the core at it:

```
LOCAL_SANDBOX_DOCKER_BIN=podman
```

### Colima

Colima provides a Docker-compatible daemon in a small VM:

```
brew install colima docker
colima start --cpu 2 --memory 2 --disk 20
```

Colima ships the daemon, not the client, so install `docker` alongside it.
`LOCAL_SANDBOX_DOCKER_BIN` can stay unset; the `docker` CLI talks to Colima.

### OrbStack

OrbStack provides a Docker-compatible daemon and the `docker` CLI, so it needs
no qm settings either. It is commercial software with a free tier for personal
use.

Any of these holds memory for as long as it runs — on an 8 GB machine that is
the constraint worth measuring before committing to one.

## Settings

| Variable                   | Default                   | Meaning                                      |
| -------------------------- | ------------------------- | -------------------------------------------- |
| `SANDBOX_BACKEND`          | `local`                   | `local`, `aws`, `sprites`, or `smolmachines` |
| `LOCAL_SANDBOX_DOCKER_BIN` | `docker`                  | CLI used to build and run sandboxes          |
| `LOCAL_SANDBOX_IMAGE`      | `qm-sandbox-local:latest` | Image qm starts                              |
| `LOCAL_SANDBOX_PLATFORM`   | `linux/amd64`             | Build platform; local-only when changed      |
