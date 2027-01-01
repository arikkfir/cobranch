# Cobranch

Cobranch is an open-source development platform with AI at its core. It hosts your repositories, runs your jobs, delivers every branch and holds the conversation around each change, so a developer or a team needs nothing else to ship software. Anyone runs it on their own Kubernetes cluster, with one Helm chart.

Cobranch is a [Kfirs](https://kfirs.com) project, created by [Arik Kfir](https://arikkfir.dev), under the [GNU Affero General Public License, version 3](LICENSE).

[![Today, the Console's first page, as designed: what needs you, what is in flight and what landed](docs/cobranch/designs/design-system/today.png)](docs/cobranch/designs/design-system/today.png)

| | |
| --- | --- |
| **See it** | [cobranch.dev](https://cobranch.dev) presents it, and [this repository's own page](https://cobranch.app/kfirs/cobranch) shows it at work |
| **Try it** | Sign up at [cobranch.app](https://cobranch.app), our hosted installation, in early access |
| **Run it** | [Install it](#installing) on your own cluster |
| **Support it** | [GitHub Sponsors](https://github.com/sponsors/arikkfir), [Ko-fi](https://ko-fi.com/arikkfir) or [PayPal](https://paypal.me/arikkfir) |

## Status

Early access, and in daily use. Cobranch is developed on Cobranch: [cobranch.app](https://cobranch.app/kfirs/cobranch) hosts this repository, tests and reviews its branches, merges them through its queue and installs the result on itself. It has no stable release yet, so expect changes between commits. The one released version, `0.0.1`, is a skeleton from October 2026: to run what this page describes, [follow `main`](#installing).

## What it does

| Part | What you get |
| --- | --- |
| [Git hosting](docs/cobranch/designs/git-hosting.mdx) | Clone, fetch and push over HTTPS and SSH, with [code browsing](docs/cobranch/designs/code-browsing.mdx) and exact [mirrors](docs/cobranch/designs/remote-mirrors.mdx) on GitHub or any Git host |
| [Branches](docs/cobranch/designs/branch-status.mdx) | A branch is the request to merge: there are no pull requests. It has a description, a computed status, checks, [reviews](docs/cobranch/designs/reviews.mdx) and a chat |
| [Merge queue](docs/cobranch/designs/merge-queue.mdx) | Every merge is tested on top of `main` before `main` moves, and [auto-merge](docs/cobranch/designs/auto-merge.mdx) queues a branch once it is ready |
| [Jobs](docs/cobranch/designs/jobs.mdx) | CI from `/cobranch.yaml`, in pods of your cluster, each job with only the permissions and secrets it was given |
| [Delivery](docs/cobranch/designs/delivery.mdx) | GitOps for every branch: Helm, Kustomize, plain manifests, Terraform, images and buckets, to this cluster or others, with drift put right |
| [Agents](docs/cobranch/designs/agents.mdx) | AI agents that [review the pushes you set them to](docs/cobranch/designs/review-agents.mdx), take issues as tasks and answer in the chat, on the model you choose |
| [Issues](docs/cobranch/designs/issue-management.mdx) | Issues and [epics](docs/cobranch/designs/epics.mdx) that the branches working on them move along, from Backlog to Delivered |
| [Organizations](docs/cobranch/designs/sign-in-and-organizations.mdx) | Sign-in with any OpenID Connect provider, and one set of roles and permissions for people, agents, keys and jobs |
| [APIs](docs/cobranch/designs/architecture.mdx) | REST and GraphQL for what the Console does, webhooks, and an [MCP server](docs/cobranch/guides/mcp-server.md) for AI clients |
| [Claude Code](docs/cobranch/guides/claude-code.md) | A plugin, from this repository, that teaches Claude to work in Cobranch |

The [product design](docs/cobranch/designs/product.mdx) links the design of every part, and says what is agreed, proposed or being built. The work is tracked in [Cobranch's issues](https://cobranch.app/kfirs/issues).

## Layout

One repository holds every part of Cobranch, laid out as the [technical architecture](docs/cobranch/designs/architecture.mdx) agreed. Paths marked _planned_ arrive with the slices that need them.

| Path | What it holds |
| --- | --- |
| `cmd/cobranch/` | The one binary: a subcommand per workload (the API servers `auth-server`, `rest-server`, `graphql-server` and `admin-server`, the `migrate` and `seed` Jobs, Git server, push worker, mirror worker, controller, `maintenance`, agent), so every workload runs the same build at one version; today `auth-server`, `rest-server`, `graphql-server`, `admin-server`, `migrate`, `seed` (which adds the demo data that fills the Console's screens to a demo installation), `git-server`, `push-worker` (with `git-hook`, the Git server's pre-receive hook), `mirror-worker` (which pushes repositories to the remotes they mirror to, with `tunnel`, which connects its SSH client through its proxy), `controller` (which runs jobs' pods and scripts and delivers, with `checkout`, which fetches a run's commit, and delivers webhook jobs' runs and webhooks' events), `maintenance`, `backup` (which writes a backup of the installation to an object store), `render` (what a delivery renders, which a delivery's pod and a developer's checkout run), `release` (which installs, upgrades and uninstalls a delivery's Helm release in its root's pod), `terraform` (which runs a delivery's Terraform roots in its pod, with `install`, which copies the binary into the roots' image), `image` (which copies a delivery's image root's image to its environment's registry, in the root's pod), `agent` (the harness that works an agent's task, in the pod its controller starts), `model-proxy` (beside it in that pod, the one container that holds the model provider's key), `mcp-server` (Cobranch's tools for Model Context Protocol clients such as Claude, a client of the REST API and the Admin API) and `version` |
| `internal/` | The Go packages: `services/` (the domain: `auth`, sign-in, sessions, personal tokens, SSH keys and the authorizer; `orgs`, organizations, members, invitations, join requests, roles, grants and API keys; `repos`, repositories and the grants on them; `issues`, an organization's issues, their labels and their activity; `chats`, the branches' and the issues' chats, each person's own conversations, and their live updates; `agents`, an organization's agents, their tasks and the tasks' transcripts; `harness`, which works a task in its pod: it has a coding program take the task's turns, serves it the task's tools and records its steps; `runner`, which runs queued job runs as pods and follows them to their end; `taskrunner`, which runs queued agents' tasks in pods of their own and follows them to their end; `deliverer`, which renders queued deliveries in pods, applies their renders and follows their environments' health; `git`, what a fetch serves and the record of pushes; `artifacts`, an organization's artifacts, attached to its repositories or to none, their versions and the grants on them and on their owners; `code`, a repository's branches, history, commits, directories and files as people browse them, the annotations principals set on its commits, and each branch's status with the merge requirements behind it, and its environments and their deliveries; `delivery`, the targets a branch delivers to and what a delivery renders for each, from `/cobranch.yaml`'s `delivery` key, which `code` parses; `webhooks`, an organization's and its repositories' webhooks, the events they post and their deliveries; `reviewers`, the agents that review pushes, an organization's and those each repository's `main` declares; `admin`, the installation's administration), `adapters/` (transports, storage, outside systems: `authserver`, `oidc`, `postgres`, `rest`, `graphql`, `adminapi`, `server`, `blob`, `gitserver`, `gitinternal`, `markdown`, `pushworker`, `render`, which renders a delivery's kustomizations and manifests and loads its charts, `helmrelease`, which installs, upgrades and uninstalls a Helm root's release with Helm's own library, `terraform`, which plans, applies and destroys a delivery's Terraform roots with the repository's own command, `images`, which copies an image root's image between registries, `podreport`, which posts what a delivery's pod reports of a root, `cluster`, which applies a render to its target cluster, prunes what it dropped and reads its objects' health, `jobcluster`, which makes job namespaces and runs jobs' pods, agents' task pods and deliveries' render pods in them, `incluster`, which makes each listed repository's environment's namespace in the installation's own cluster, or takes one an operator hands over, makes its ServiceAccount there, bound to `admin` in that namespace alone, and applies as it, `controller`, which drives the runner, the task runner and the deliverer, `checkout`, which fetches a run's commit, `webhook`, which posts webhook jobs' runs and webhooks' events to their receivers, `models`, the model providers agents run on, `restclient`, the REST API's calls the harness makes as its task's token, `mcpserver`, the tools Model Context Protocol clients call, each performed through the REST API, or the Admin API for the Back-office's, as its caller, `workspace`, the task's workspace with its clone, `opencode`, which starts OpenCode in a task's pod, serves it the task's tools and reads its steps, `backup`, which writes the database's dump and the object store's objects to the backup store, `demo`, which tells the demo installation's story through the services) and `system/` (configuration, telemetry, build information) |
| `web/console/` | The Console, which Caddy serves as static files (image `cobranch-console`): sign-in, the welcome page (create, join, invitations), an organization's home, issues with their comments, members, roles, API keys, agents, tasks and settings under its slug, its repositories' pages under theirs, with their files at any branch, tag or commit, Markdown and READMEs rendered, branches with their status, a Merge button, a Delete button and their chats, live, with threads on lines a file's page picks, history through every parent with its graph, and commits with their annotations, and the viewer's settings with their personal tokens and SSH keys, routed in the browser. Its own code has no build step: `public/index.html` is its shell, and `public/assets/` its native ES modules and stylesheets, a page of an organization or a repository a module of its own (`pages/org/<route>.js`, `pages/repo/<route>.js`), which the Console finds by its file's name, with its styles beside it, so a new page is new files, and an organization's page a line of the repository slugs it reserves too ([the design](docs/cobranch/designs/console.mdx)). The image's build adds only the outside packages it uses, from the versions `package-lock.json` pins: Mermaid's modules, and MDX, React and DOMPurify, which esbuild bundles ([MDX pages](docs/cobranch/designs/mdx-pages.mdx)) |
| `web/back-office/` | The Back-office, which Caddy serves as static files (image `cobranch-back-office`): an installation's organizations (search, create one for a user, enter one) and its users, routed in the browser |
| `web/ui/` | _Planned_: the components the web apps share |
| `api/` | The API contracts, from which `go generate ./...` writes the servers' stubs: REST (`rest/`, a document for each domain, such as `issues.yaml`, and `common.yaml` for what they share), GraphQL (`graphql/`) and the Admin API (`admin.yaml`), which the Back-office calls. Package `cobranch.dev/api` embeds the REST and Admin documents, joins REST's into one contract, and is where the servers read their operations from |
| `db/migrations/` | PostgreSQL's migrations, SQL and Go, embedded in the binary; `cobranch migrate` applies them before the servers roll out. Trigger `audit()` on the audited tables writes `audit_log` with the principal each transaction acts for |
| `db/queries/` | The stores' SQL, from which `go generate ./...` writes `internal/adapters/postgres/queries` with [sqlc](https://sqlc.dev) (`sqlc.yaml`), checked against the schema; no Go file writes a query but the schema version's read of goose's table |
| `db/seeds/` | The demo data the tests assert, in Go over queries sqlc writes from its `queries.sql`, in every build; `cobranch migrate` adds it after the schema only with `COBRANCH_SEED` (the chart's `seed.enabled`), as a demo installation does. What fills the Console's screens is `cobranch seed`'s, in `internal/adapters/demo` ([the design](docs/cobranch/designs/helm-chart.mdx#demo-data)) |
| `sdk/` | _Planned_: the Go, Python and TypeScript SDKs |
| `chart/cobranch/` | The Helm chart that installs Cobranch |
| `Dockerfile` | Image `cobranch`: the binary, with `git` |
| `opencode/` | Image `cobranch-opencode`: OpenCode at the one version Cobranch drives, for both C libraries, fetched and checked by `fetch.sh`, with its licence and the policy that allows it Cobranch's model provider alone |
| `docs/cobranch/` | The designs, as MDX pages, the walk-throughs of the codebase and the root-cause write-ups |
| `.claude-plugin/`, `claude/plugin/` | Claude Code's plugin: the marketplace file, and the plugin with its connection to cobranch.app's MCP server and its skills ([the guide](docs/cobranch/guides/claude-code.md)) |
| `cobranch.yaml`, `ci/` | The jobs and delivery cobranch.app runs, and their scripts |
| `dev/` | The local stack: one command runs a checkout on the demo data ([below](#the-local-stack)) |

## Development

Go 1.27, [golangci-lint](https://golangci-lint.run) 2.15 and a PostgreSQL 18 server for the tests that need one (each
makes its own database there; without `COBRANCH_TEST_DATABASE_URL` they are skipped). The cluster adapter's tests also start a throwaway API server, from the `kube-apiserver` and `etcd` binaries in the directory `COBRANCH_TEST_KUBE_ASSETS` names, which `ci/kube-assets.sh` downloads into `.ci/kube` on Linux, at the versions CI pins; without it they are skipped. The OpenCode adapter's tests run OpenCode itself against a scripted model, from the build `COBRANCH_TEST_OPENCODE` names, which `sh opencode/fetch.sh glibc .ci/opencode/opencode` fetches on Linux; without it they are skipped too:

```bash
docker run -d --name cobranch-postgres -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18.6-alpine
export COBRANCH_TEST_DATABASE_URL='postgres://postgres@localhost:5432/postgres?sslmode=disable'

go generate ./...                      # the REST and GraphQL stubs from api/, the queries from db/; CI fails if they differ
go vet ./... && go test -race ./...    # every test
sh ci/kube-assets.sh && COBRANCH_TEST_KUBE_ASSETS=$PWD/.ci/kube go test ./internal/adapters/cluster/    # also against an API server
golangci-lint run ./...                # the house rules' linters (.golangci.yml)
go build -o bin/ ./cmd/...             # bin/cobranch
bin/cobranch version
```

### The local stack

One command builds the checkout and runs it on the [demo data](docs/cobranch/designs/helm-chart.mdx#demo-data), organization Orchard included: PostgreSQL, the REST, GraphQL, Auth and Git servers, the push worker and the Console. It takes Go, Node 22 or later and Docker with Compose, and answers once every part serves:

```bash
dev/stack.sh up      # https://localhost:8443, with a certificate it signs itself; sign in as a demo user, such as Rosa, who owns Orchard
dev/stack.sh down    # stops it and deletes its data
dev/stack.sh logs rest-server    # a part's log; every part's without a name
```

An edit under `web/console/public/` shows when the page loads again. For any other change run `dev/stack.sh up` again, which keeps the data. `STACK_PORT` picks another port. A stack takes its checkout's directory's name, so a branch and `main`, each in a worktree of its own, run side by side on two ports. Two directories of the same name would share one stack and its data: give one of them another with `COMPOSE_PROJECT_NAME`, for `up` and `down` alike. A browser profile is signed in to one stack at a time, since cookies don't tell ports apart. Nothing in the stack runs jobs, delivers or works agents' tasks ([the design](docs/cobranch/designs/repository.mdx#the-local-stack)). `web/console/tools/shots/` takes pictures of its pages ([how](web/console/tools/README.md#pictures-of-the-pages)) and checks every one of them ([how](web/console/tools/README.md#the-check-of-every-page)).

### Each workload by hand

The workloads read `COBRANCH_` variables. `migrate` brings a database's schema to the build's version and exits; each
server needs the database, and turns ready once the schema is at that version. The Git server and maintenance keep
Git's packs in it too, unless `COBRANCH_BLOB_URL` names a bucket or a directory, and, while packs move from another
store, read that one too, which `COBRANCH_BLOB_MOVE_FROM_URL` names:

```bash
export COBRANCH_DATABASE_URL="$COBRANCH_TEST_DATABASE_URL"
export COBRANCH_SECRETS_KEY="$(openssl rand -hex 24)"    # keep it: it seals the Admin server's providers' secrets and every organization's and repository's secrets
bin/cobranch migrate
bin/cobranch rest-server                                 # :8080: /healthz, /readyz, /v1/version, /v1/me, /v1/orgs/…
COBRANCH_HTTP_ADDR=:8081 bin/cobranch graphql-server     # :8081: /healthz, /readyz, GraphQL at /
COBRANCH_HTTP_ADDR=:8083 COBRANCH_BACK_OFFICE_URL=http://localhost:3001 \
  bin/cobranch admin-server                              # :8083: /healthz, /readyz, /v1/orgs, /v1/users, …
```

`auth-server` signs people in. It needs the Console's URL and its own, and an identity provider or the demo data
(`COBRANCH_SEED=true` with `migrate`, then with `auth-server`, lets the sign-in page sign in as a demo user; `seed`, with the same variables, `COBRANCH_SECRETS_KEY` and the Git server's store, adds demo data that fills the Console's screens);
`maintenance` deletes expired sign-in flows, sessions, invitations and join requests once and exits; given `COBRANCH_GIT_COMPACT_MIN_PACKS`, it also deletes the packs nobody lists any more and compacts the repositories that have that many packs or more, working in `COBRANCH_GIT_DATA_DIR`:

```bash
export COBRANCH_CONSOLE_URL=http://localhost:3000 COBRANCH_AUTH_URL=http://localhost:8082
export COBRANCH_AUTH_PROVIDERS='[{"id":"google","name":"Google","preset":"google","clientID":"…"}]'
export COBRANCH_AUTH_CLIENT_SECRET_GOOGLE='…'          # the redirect URI is $COBRANCH_AUTH_URL/callback
COBRANCH_HTTP_ADDR=:8082 bin/cobranch auth-server        # :8082: /providers, /sign-in, /callback, /sign-out
COBRANCH_GIT_COMPACT_MIN_PACKS=8 COBRANCH_GIT_DATA_DIR=/tmp/cobranch-git bin/cobranch maintenance
```

They log text here and JSON in a pod (`COBRANCH_LOG_FORMAT` picks one, `COBRANCH_LOG_LEVEL` the level), and send traces
and metrics wherever OpenTelemetry's own variables point, such as `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318`, or nowhere
([Observability](https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/architecture.mdx#observability)); `OTEL_METRICS_EXPORTER=prometheus` serves the metrics at `http://localhost:9464/metrics` instead
([Monitoring](docs/cobranch/designs/monitoring.mdx)).

`render` needs no database: from a checkout's `/cobranch.yaml`, it prints, as one YAML stream, what a delivery of a commit of a branch to one of the branch's targets would apply ([the design](docs/cobranch/designs/delivery.mdx#roots-and-rendering)); a delivery's pod, whose `COBRANCH_UPLOAD_URL` and `COBRANCH_TOKEN` name its delivery and its token, uploads it instead, since it may hold Secrets. It takes the target from the checkout's own file, or, as a delivery's pod does, with `--namespace`, the environment's namespace, which `main`'s targets grant:

```bash
bin/cobranch render --target preview --branch feature/login --commit "$(git rev-parse HEAD)"
```

It leaves charts out: a Helm root installs as a release, which `release` makes in the root's pod, through the cluster route that `COBRANCH_CLUSTER_URL` names, and reports to `COBRANCH_RELEASE_REPORT_URL` ([Helm releases](docs/cobranch/designs/delivery.mdx#helm-releases)).

`agent` works one task of an agent and exits once it ends: the controller runs it in the task's pod, beside `model-proxy`, which holds the provider's key, adds it to OpenCode's model calls and reports what each one spent as the task, which stops it at its cap ([the design](docs/cobranch/designs/agents.mdx#the-agents-pod), [spend and caps](docs/cobranch/designs/agents.mdx#spend-and-caps)). Run by hand, it takes a running task's token in a file, the agent's provider and model, the address of a model proxy, a directory to work in and a build of OpenCode, which `opencode/fetch.sh` fetches; `COBRANCH_MAX_TURNS` and `COBRANCH_MODEL_MAX_TOKENS` bound it:

```bash
COBRANCH_MODEL_PROVIDER=anthropic COBRANCH_MODEL=… COBRANCH_MODEL_KEY_FILE=/tmp/model-key \
COBRANCH_REST_URL=http://localhost:8080 COBRANCH_TOKEN_FILE=/tmp/task-token bin/cobranch model-proxy &   # on 127.0.0.1:8090
sh opencode/fetch.sh glibc .ci/opencode/opencode
COBRANCH_REST_URL=http://localhost:8080 COBRANCH_TOKEN_FILE=/tmp/task-token \
COBRANCH_MODEL_PROVIDER=anthropic COBRANCH_MODEL=… COBRANCH_MODEL_URL=http://127.0.0.1:8090 \
COBRANCH_OPENCODE_BINARIES=$PWD/.ci/opencode/opencode COBRANCH_WORKSPACE=/tmp/workspace bin/cobranch agent
```

The repository lives on [cobranch.app](https://cobranch.app/kfirs/cobranch), and GitHub's is a read-only mirror. `cobranch.yaml`'s jobs run the same on every branch and merge queue candidate, beside the organization's review agent, and every merge into `main` publishes its images and its chart. How the repository and its CI fit together: [the Cobranch repository](docs/cobranch/designs/repository.mdx).

## Installing

You need a Kubernetes cluster, a domain and an OpenID Connect provider. The chart's guide, [`chart/cobranch/README.md`](chart/cobranch/README.md), covers the values and upgrades.

Every merge into `main` publishes its images and its chart, as version `0.0.0-main.<n>.g<short SHA>`, to `me-west1-docker.pkg.dev/arikkfir/cobranch`. Install the newest:

```bash
helm install cobranch oci://me-west1-docker.pkg.dev/arikkfir/cobranch/charts/cobranch --version '>=0.0.0-main.0, <0.0.0' \
  --namespace cobranch --create-namespace
helm test cobranch --namespace cobranch
```

`0.0.1` is the one version released, and nothing releases another for now ([Releases](docs/cobranch/designs/repository.mdx#releases)).

For a commit of your own, build the images, push them where your cluster pulls from, and install with those
repositories and tag `dev`:

```bash
docker build --build-arg VERSION=dev -t registry.example.com/cobranch:dev .
docker build -t registry.example.com/cobranch-console:dev -f web/console/Dockerfile .
docker build -t registry.example.com/cobranch-back-office:dev -f web/back-office/Dockerfile .
docker push registry.example.com/cobranch:dev && docker push registry.example.com/cobranch-console:dev
docker push registry.example.com/cobranch-back-office:dev
```

Image `cobranch-opencode` is needed by an installation with agents, whose every task runs on it:

```bash
docker build -t registry.example.com/cobranch-opencode:dev -f opencode/Dockerfile .
docker push registry.example.com/cobranch-opencode:dev
```

Every workload serves as if it were alone, so you choose where each one lives: a host each, or paths on one host
(`https://cobranch.example.com/api`), the prefix stripped. Route them from your Gateway, or set `urls.console`,
`urls.rest`, `urls.graphql`, `urls.auth`, `urls.admin`, `urls.backOffice`, `urls.git` and `urls.mcp` with `httpRoute.enabled` for an
HTTPRoute each. Git over SSH, with `urls.gitSSH`, takes no route: expose the Git server's SSH Service yourself. Logs go to stdout as JSON; to see
traces, set `telemetry.traces.endpoint` to your OpenTelemetry Collector's or a vendor's OTLP endpoint, which receives the metrics too, or set
`telemetry.metrics.exporter: prometheus` for your Prometheus to scrape each server's port `metrics`.

## Contributing

Cobranch follows the organization's house rules (<https://docs.dev.kfirs.com/CONTRIBUTING.md>) and its own [`AGENTS.md`](AGENTS.md): an issue of `kfirs` on cobranch.app for every change, branches through the merge queue, and a design document for every meaningful unit of work.

## License

Cobranch is copyright © 2026 [Arik Kfir](https://arikkfir.dev) ([KFIRS](https://kfirs.com)), and licensed under the [GNU Affero General Public License, version 3](LICENSE). Whoever passes on Cobranch, or a work based on it, keeps the author's attribution in [`NOTICE`](NOTICE), and whoever lets others use a modified Cobranch over a network offers them its source.
