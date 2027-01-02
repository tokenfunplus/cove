# Configuration reference

For a first run, follow the [quick start](../README.md#quick-start). Manage everyday settings in the Chat Surface's Settings dialog. This reference groups supported settings, their storage, and developer options; it does not require editing the local database.

## Provider Profiles

New Provider setup defaults to OpenAI-compatible with an empty Display name and Endpoint. The Connection type menu also offers NearAI, OpenRouter, OpenAI, MiniMax, TrustedRouter, Ollama, LM Studio and llama.cpp. Choosing a preset fills its name, endpoint, and authentication. Switching presets clears the draft API key, model catalog, selection, and test result. The blank OpenAI-compatible choice also clears the name and endpoint. Explicitly selected saved Provider Profiles retain their settings.

Open **Settings → Provider settings** to configure a connection. Enter a key, click **Test connection** to load the model catalog, choose a model target for initial setup, then click **Save Provider**. Testing alone does not save the key or profile. Enter a Key again when changing a custom connection's endpoint or authentication method. A custom Provider's saved Key is only used with its saved destination and authentication method. The NearAI preset uses a fixed production endpoint; custom Providers use OpenAI-compatible APIs.

| Field | Meaning |
| --- | --- |
| Display name (`name`) | Local label for the Provider Profile. |
| Connection type (`kind`) | `nearai` for the supplied preset or `openai_compatible` for a custom Provider. |
| Endpoint (`endpoint`) | Custom Provider URL. HTTPS is required except for loopback HTTP destinations. The preset's service endpoint is managed by Cove. |
| Authentication (`auth_method`) | `bearer` sends `Authorization: Bearer <key>`; `x_api_key` sends the key in `X-API-Key`; `none` sends no authentication and is restricted to compatible loopback connections. |
| API key (`secret` on writes) | Entered through Settings and stored in macOS Keychain by default. Profile read responses exclude the key. Key rotation preserves the previous usable key if replacement validation fails. |

The NearAI preset uses `https://cloud-api.near.ai`. Cove appends `/v1` API routes. Existing NearAI presets using the former staging origin resolve to production with their existing credential reference and selected model; saving writes the production origin. Custom staging connections and historical snapshots retain their original destinations. Test the connection explicitly to check whether the saved Key and selected model are available in production. See [ADR 0070](adr/0070-use-nearai-production-preset-endpoint.md) and the [privacy model](privacy.md) for compatibility and the distinction between transport, execution, and verification claims.

Before downgrading to a build predating these presets, remove saved None-authentication connections and any NearAI preset saved with the production origin using the current build. Older readers reject either record and can fail to list all Providers, including unchanged connections. If already downgraded, reopen the current build to remove those profiles, then downgrade and configure supported connections again. Removing a Provider also removes its Key; retain access to the Key through the Provider's own account before removal. A newly saved connection never restores a discarded credential automatically. Conversation history and its snapshots remain local and unchanged by Provider removal.

OpenRouter defaults to `https://openrouter.ai/api/v1`; OpenAI to `https://api.openai.com/v1`; MiniMax to `https://api.minimax.cn/v1`; TrustedRouter to `https://api.trustedrouter.com/v1`. They use ordinary cloud inference and editable connection settings. OpenRouter authenticates its key through `GET /api/v1/key` and TrustedRouter through `GET /v1/key` before catalog discovery. TrustedRouter filters non-chat catalog entries and selects `trustedrouter/zdr` (falling back to `trustedrouter/auto`) when testing without a chosen model; Cove connects over ordinary HTTPS/TLS and does not independently verify TrustedRouter's Confidential Space attestation (`https://api.trustedrouter.com/attestation` / `https://trust.trustedrouter.com/gcp-release.json`) or inference receipts. MiniMax displays publisher-listed models and tests access with a short chat request; it requires a platform API key for the chosen endpoint. OpenAI chat output limits use `max_completion_tokens`.

If a saved TrustedRouter model becomes unavailable, click **Refresh model list** in Provider settings. The refresh uses the key currently entered, or the saved key if the field is empty. Choose a replacement, then click **Test connection** and **Save Provider**. For routing pools such as `trustedrouter/zdr`, the model picker and suggested Debate rates use the published upper input and output prices. An unknown rate is left blank.

![Saved TrustedRouter profile after refreshing the model list, with Test connection and Save Provider available](images/trustedrouter-refresh.png)

| Local server | Default API base |
| --- | --- |
| Ollama | `http://127.0.0.1:11434/v1` |
| LM Studio | `http://127.0.0.1:1234/v1` |
| llama.cpp | `http://127.0.0.1:8080/v1` |

Start your server and load a model. In Provider settings, choose the matching preset, select **Test connection**, choose the model ID returned by the server and save. None authentication requires no placeholder key and does not access Keychain. For a protected local server, select Bearer and enter its API token. These user-managed services are outside **Only on this Mac**. See [ADR 0071](adr/0071-add-cloud-and-local-provider-setup-presets.md).

Use **Refresh model list** on saved local servers after loading a different model. Under **On this Mac**, eligible Explore-only GGUF cards offer **Connect a local server**. The shortcut guides setup without installing weights or contacting a server. See [ADR 0120](adr/0120-discover-models-on-local-chat-servers.md).

Provider settings initially open the first Provider in the current Active Model Set, falling back to the first saved Provider when none is selected. Testing or saving another Provider does not switch the Active Model Set. Profiles with similar names retain separate destinations and keys; a successful test of a production connection does not validate a staging connection.

If the active Provider becomes available or changes while settings are open, the editor follows it after any pending command finishes. A profile refresh preserves a manually selected Provider and its draft.

NearAI connection tests and new-key saves first use its authenticated `POST /v1/check_api_key` endpoint. Its public model catalog can return successfully even for a rejected key, so catalog discovery alone does not verify a connection. Selecting a model also retains the existing ordinary chat preflight. These checks do not establish TEE verification; the browser separately verifies the Gateway, model evidence, and response. Saving settings without a replacement key preserves the previous connection-test status.

### Active Model Set

Provider Profiles describe connections; model selection belongs to the Active Model Set. The setup form's model choice initializes one Provider/model target only when no targets are selected. Saving Provider edits does not replace an existing set. After setup, use the workspace's model controls to change targets.

An established Active Model Set contains one to four distinct Provider/model targets. The saved value `active_model_set: []` represents an unconfigured workspace with no selected targets; it cannot be used to send a message. One target produces an ordinary answer, and several produce a Model Comparison. A connection test can refresh a catalog after a denied or failed credential read.

## Workspace settings

Set generation parameters and appearance in **Settings → General**. The Local Service persists these settings in SQLite.

| Setting / contract field | Default | Accepted values and behavior |
| --- | --- | --- |
| Appearance / `theme` | `system` | `system`, `light`, or `dark`. |
| System Prompt / `system_prompt` | Empty | Up to 8,192 Unicode characters. Included in the saved generation configuration. |
| Temperature / `temperature` | Blank (`null`) | Finite number from `0` to `2`, inclusive. Blank omits the parameter and keeps the Provider default. |
| Top P / `top_p` | Blank (`null`) | Finite number from `0` to `1`, inclusive. Blank keeps the Provider default. |
| Max Tokens / `max_tokens` | Blank (`null`) | Positive integer, at least `1`. Blank keeps the Provider default; supported limits remain model-specific. |
| Active Model Set / `active_model_set` | `[]` (unconfigured) | One to four distinct `{provider_id, model_id}` targets once configured. The contract also accepts `[]` to represent no configured selection; sending requires at least one usable target. |
| Interface language / `locale` | `system` | In **Settings → General → Language**, follow the system or select English (`en`), Simplified Chinese (`zh`) or Japanese (`ja`). |

Provider/model support may be narrower than Cove's accepted parameter ranges. Configuration changes apply to new submissions. Retries retain their saved configuration and Context Snapshot; changing current settings does not rewrite earlier Generations.

The Local Service returns a `revision` with `GET /api/settings`. Send that revision and the changed fields in `PATCH /api/settings`. An omitted field keeps its saved value. Sending `null` for a sampling parameter restores its Provider default. Missing revisions return 400. On a 409 `settings_changed` response, read the current settings and review overlapping changes before saving. See [shared preference updates](adr/0141-compare-workspace-settings-on-write.md).

See the [settings schema](../packages/api-contract/schemas/settings.schema.json), [shared types](../packages/api-contract/src/index.ts), and [settings validation](../services/local-service/internal/persistence/store.go) for implementation details.

## Web search

Open **Settings → Web search** to configure Tavily, Linkup, or Exa. Search keys are independent of model Provider Keys and use macOS Keychain. Multiple search keys can be saved; the selected service is the default for new research attempts. New or replacement keys are tested with one standard search before saving. Failed validation preserves the prior usable key.

| Setting / contract field | Default | Accepted values and behavior |
| --- | --- | --- |
| Search provider / `provider` | `tavily` | `tavily`, `linkup`, or `exa`; requires a saved key before enabling search. |
| Search requests / `max_searches` | `3` | `1`–`20` admitted search requests per model attempt. |
| Page reads / `max_pages` | `5` | `1`–`20` public page reads per model attempt. |
| Results per search / `max_results` | `5` | `1`–`10` saved search excerpts per request. |
| Total tool calls / `max_rounds` | `8` | `1`–`32` search and page-read calls per model attempt. |
| Web phase timeout / `timeout_seconds` | `90` | `15`–`180` seconds from the first tool call; the overall Generation deadline still applies. |
| Search depth / `depth` | `standard` | `standard` or `deep`, mapped to the selected service's API. |
| Domain filters / `include_domains`, `exclude_domains` | Empty | Up to twenty plain domain names per filter; search discovery only. |

The globe toggles search for each conversation; new conversations start off. Ordinary chat and Model Comparison use native model tool calling. Four models can make twelve search requests with default limits. Failed requests consume admission counts; successful duplicate requests can reuse saved results. Request limits do not represent a Provider billing-credit cap. Retries have independent budgets under the original Batch policy, and active attempts keep their saved settings.

Search queries go to the search service, page reads contact source websites, and extracted text enters the selected model transport. These requests occur outside NearAI encrypted inference. Search and source accuracy are separate from model receipt verification. Continuous Debate and side conversations do not inherit the main chat toggle. See the [research guide](user-guide.md#let-a-model-search-the-web) and [privacy model](privacy.md#automatic-web-search).

## Appearance, Focus, and Launcher preferences

| Preference | Where to change it | Persistence |
| --- | --- | --- |
| Workspace skin | Settings → General → Workspace skin | Browser local storage for the Local Service address. Continuum is the default; Blueprint, Studio, and Grove are also available. |
| Focus | Four-corner button beside Model comparison | In-memory page state. Exit Focus or Escape restores the prior sidebar layout. |
| Timeline bookmarks | Bookmark button in a turn preview | Conversation/message identifiers in this browser profile and Local Service origin. Message bodies and excerpts are not copied into bookmark storage. |
| Favorite and recent models | Star beside Model; choosing a model records recent use | Browser-local Provider/model identifiers, bounded to 100 favorites and 12 recent selections. |
| Saved model combinations | Model comparison → Combination name → Save combination | Up to 12 browser-local named sets, each containing one to four Provider/model identifiers. Restoring a set updates the persisted Active Model Set after availability validation. |
| Catalog filters | Filter models beside Model | In-memory selection by capability, minimum context, and maximum input/output USD price per million tokens. Clear filters restores the full catalog. |
| Estimated-cost rates | Response details → Model pricing | Optional browser-local USD input/output rates per million tokens, keyed by Provider/model. Advertised catalog prices do not overwrite them. |
| Working Draft and undo history | Edit in workbench | Window memory only; up to 120,000 UTF-16 code units and 20 undo steps. Copy or download before reloading. |
| Launch at Login | Native Launcher menu | Managed through macOS login-item registration; enabling it may require system approval. |
| Quick Panel shortcut | Launcher Settings → Quick Panel Shortcut | Control-Option-C opens the Quick Panel when enabled. The shortcut is off by default. Conflicts are reported by the Launcher. |

Browser preferences, manual rates, combinations, and bookmarks are not part of a database backup or conversation export. Clearing browser data removes them; using another browser profile or port uses separate storage. If storage is unavailable, changes use session memory, and the bookmark preview reports that status. Provider Keys and message content are excluded from these preferences. See the [user guide](user-guide.md#focus-and-timeline-bookmarks) for reading and navigation behavior.

## Local storage

| Data | Default location |
| --- | --- |
| History, structured reasoning, Generation Metrics, conversation branches, settings, original attachments, and extracted source snapshots | `~/Library/Application Support/cove/cove.sqlite` |
| Model and search API keys | macOS Keychain, service `io.github.tokenfunplus.cove.provider` |
| Source-build process state and logs | `.artifacts/` in the checkout; treat these files as sensitive. |
| Skins, timeline bookmarks, favorite/recent models, saved model combinations, and manual cost rates | Browser storage for the Local Service address. |

The Mac menu bar offers **Backups → Back Up Now…** and **Restore Backup…**. Save drafts and finish active work first. Cove stops its service during the operation. It also backs up existing data before the first startup with this feature and on a release or schema change. Restoring replaces saved work, project privacy settings and Mini App permissions. Cove keeps the previous data as a separate backup. See [scope and recovery](adr/0118-back-up-and-restore-local-work.md).

Local copies stay under **Cove Backups** beside the database and survive history deletion. Keychain credentials, model downloads and browser bookmarks are excluded. The default database, local backups and exported conversations are unencrypted. Optional [macOS data protection](development.md#encrypted-data-volume) covers the databases and local copies. Keep an independent copy on another device. Quit Cove and confirm all Local Services have exited before [copying or restoring entire data directories](user-guide.md#install-and-upgrade).

The current source build uses schema 42 for [shared Context Snapshot prefixes](adr/0139-share-immutable-context-prefixes.md). It retains existing selections, including snapshots that differ from the current Conversation. SQLite reuses freed pages, so a migrated database may keep its original file size.

Beta 32 uses schema 41 with [Studio search](adr/0134-index-studio-search.md), [saved audio](adr/0135-save-searchable-audio.md) and [optional vector graphs](adr/0136-add-approximate-vector-search.md). Beta 31 retains schema 38 from Betas 29 and 30. Upgrading from Beta 27 or 28 migrates schema 37 to 38 for local tasks and shared memories. [Back up each data directory before first launch](releases/0.1.0-beta.32.md#before-upgrading). Existing history is retained. Missing historical metrics stay unavailable, and unmarked historical reasoning is not inferred. An older build rejects a newer schema. To return to an older build, restore a compatible backup. See [storage compatibility](development.md#chat-storage-and-rendering-compatibility).

## Development environment variables

These variables configure development commands or process startup, rather than the Provider's generation parameters. Stop a running source service with `make stop-local` before changing its data directory or Secret Store mode.

| Variable | Scope and default |
| --- | --- |
| `COVE_DATA_DIR` | Launcher/Local Service data directory override. Otherwise uses `~/Library/Application Support/cove/`. Changes the database and test file-store location; Keychain remains an operating-system store. |
| `COVE_REPORT_UPGRADE` | Set to `1` to allow a `preparing_backup` status record on stdout before readiness during an upgrade. The Launcher and `make start-local` enable this automatically. |
| `COVE_INSECURE_FILE_SECRET_STORE` | `make start-local` and package fixtures accept `0` (default, Keychain) or `1` (explicit plaintext test store). With `1`, disposable Provider Keys are written to `insecure-test-provider-secrets.json` with owner-only permissions. Distributable release mode rejects it. |
| `COVE_SIGNING_IDENTITY` | Local service signing and macOS packaging. Without an explicit value, the local-service build selects a single valid Developer ID identity, then a single Apple Development identity, or falls back to ad-hoc signing when no certificate is available. `-` explicitly requests ad-hoc fixture signing. Multiple candidates require an explicit identity. |
| `COVE_GO_VERSION` | Used only by the `goenv` fallback in `scripts/go`; defaults to `1.26.5`. A working Go on `PATH`, then Homebrew Go, takes precedence. |
| `MACOSX_DEPLOYMENT_TARGET` | Go wrapper's macOS deployment target; defaults to `13.0`. Packaging aligns the target with the app's advertised minimum OS. |

For an isolated development database, stop any source service first, then run:

```sh
make stop-local
COVE_DATA_DIR="$(mktemp -d)" make start-local
```

Run `make stop-local` separately when the development session ends.

For integration checks, also explicitly opt into the test file store with disposable credentials when needed. Do not point tests at personal history. Runtime launch/control tokens are managed by the Launcher and development scripts; keep their URLs and state files out of documentation and shared diagnostics.

### Local Service command-line options

The Launcher and `make start-local` manage authenticated startup. These flags are intended for maintainers and isolated fixtures; changing a port does not expose a public network service.

| Flag | Default and meaning |
| --- | --- |
| `--data-dir` | Uses `COVE_DATA_DIR` when set, otherwise the application data directory. |
| `--port` | Preferred loopback port `19421`. |
| `--port-range-start` / `--port-range-end` | Inclusive recovery range `19421` through `19521`, tried after a preferred-port conflict. |
| `--insecure-file-secret-store` | Off by default. Explicitly enables the plaintext fixture store when invoking the service directly. |

The service binds to IPv4 loopback (`127.0.0.1`). Use the actual URL opened by the Launcher; port conflicts can change it. The direct executable also requires a Launcher-managed control token. Source: [entry point](../services/local-service/cmd/cove-local-service/main.go) and [listener defaults](../services/local-service/internal/runtime/listener.go).

## Packaging and release options

| Variable | Purpose |
| --- | --- |
| `COVE_PACKAGE_DIR` | Package output directory; defaults to `.artifacts/`. |
| `COVE_SIGNING_IDENTITY` | Certificate name or fingerprint used to sign a package. |
| `COVE_RELEASE=1` | Enables distributable-package checks in `scripts/package-macos.sh`; requires certificate signing, notarization, and Keychain mode. Defaults to `0`. |
| `COVE_NOTARIZE=1` | Requests notarization during the local packaging flow. Requires a signing identity and a configured Notary profile. Defaults to `0`. |
| `COVE_NOTARY_PROFILE` | Name of credentials already saved in the local Keychain. Enter credentials through the secure tool prompt, rather than a tracked file. |
| `COVE_REQUIRE_NOTARIZATION` | GitHub repository Actions variable, default `0`, controlling CI signing/notarization. This is separate from local runtime settings. |

Follow [releasing](releasing.md) for the complete app/DMG signing, notarization, signature verification, and publication flow, including finishing a CI-built app locally without full Xcode.

## Local HTTP contracts

The Chat Surface keeps its Browser Session in per-tab, origin-scoped storage and uses a request header for Local Service APIs. Mutations also require the CSRF token and matching origin. Reopen Chat from the Launcher after an upgrade or service restart. Treat these as version-coupled application interfaces when developing integrations.

- [Shared TypeScript contract](../packages/api-contract/src/index.ts): Provider Profiles, workspace settings, Generations, and conversations.
- [Settings schema](../packages/api-contract/schemas/settings.schema.json) and [Provider Profile schema](../packages/api-contract/schemas/provider-profile.schema.json): machine-readable read models.
- [API route registration](../services/local-service/internal/api/server.go): supported HTTP methods and paths.
- [Browser HTTP client](../apps/web/src/api/client.ts): session handling and request/error adaptation.
- [Architecture](architecture.md): ownership and lifecycle boundaries.

## Projects

Projects hold current instructions, one editable background text, and up to three fixed file/webpage sources with 60,000 extracted characters in total. Fixed sources and turn attachments together retain the four-source/120,000-character limit; every source retains the existing 4 MiB limit. Complete model input remains limited to 240,000 Unicode characters. See [project background reuse](adr/0045-add-projects-and-independent-context-snapshots.md).

Project input is saved separately from replayable user-turn text. Each accepted Batch freezes exact project text, source sections and original-byte references. Every target and retry uses those saved project inputs. Base System Prompt and generation parameters retain the existing per-attempt retry behavior. Editing live project settings affects new Batches. Original bytes are stored once per SHA-256 with references from fixed sources and historical Batches.

`Clear chat history` retains Projects and their current fixed sources. Dissolving a Project keeps its Conversations and historical snapshots; deleting a Project and its Conversations removes its current members. Historical copies in moved/branched Conversations outside the Project remain until those Conversations are deleted. The confirmation shows that scope.

## Model download connections

Open **Settings > Network** to select **System proxy**, **Manual proxy**, or **Direct connection** for local model downloads and HTTPS Wikipedia links under `/wiki/`. Use **Test connection** before saving to check Hugging Face and GitHub with the current draft. Tests do not install a model or change saved settings. After saving, retry a failed download or Wikipedia read. An active request keeps its captured configuration.

System mode follows macOS proxy configuration, including PAC and bypass rules. If no system proxy is configured, it falls back to proxy environment variables. Builds without native macOS proxy support use the environment fallback. Manual mode accepts `http://`, `https://`, `socks5://`, or `socks5h://` addresses with a host and explicit port. Proxy usernames and passwords are not supported. Local service and inference connections always bypass download proxies.

The owner-only file `download-network.json` in the application data directory stores this machine preference. Missing settings default to System. Unreadable or invalid settings block downloads and routed Wikipedia reads until a new configuration is saved in the UI. This file is separate from database backups and conversation exports.

System/PAC routes are tried in order after connection failures before a response arrives. A failed proxy can fall back to a direct connection only when the system explicitly lists DIRECT. Resolution errors stop the request; HTTP responses and interrupted response bodies are not silently replayed through another route.

![Download connection settings and successful source checks](images/download-network-settings.jpg)
