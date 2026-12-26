export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details: unknown | null;
    request_id: string;
  };
}

export interface HealthResponse {
  status: "ok";
  schema_version: "v1";
}

export interface SessionResponse {
  csrf_token: string;
  has_mini_apps?: boolean;
}

export type ThemePreference = "system" | "light" | "dark";
export type LocalePreference = "system" | "en" | "zh" | "ja";

export interface WorkspaceSettings {
  theme: ThemePreference;
  locale: LocalePreference;
  system_prompt: string;
  /** Omit a sampling parameter by setting it to null, which retains the Provider default. */
  temperature: number | null;
  top_p: number | null;
  max_tokens: number | null;
  active_model_set: ActiveModelTarget[];
}

export interface ActiveModelTarget {
  provider_id: string;
  model_id: string;
}

export type ConversationKind = "chat" | "browser" | "debate";

export interface Conversation {
  /** Assigned by Cove at creation. Older responses identify only Debates. */
  kind?: ConversationKind;
  project_id?: string;
  membership_revision?: number;
  project_revision?: number;
	/** A separate continuous Debate Session, outside ordinary comparison context. */
	debate_id?: string;
  debate_status?: DebateSession["status"];
  debate_round?: number;
  id: string;
  title: string;
  /** Present on every current Local Service response; optional for v1 compatibility. */
  pinned?: boolean;
  /** Archived conversations are kept locally but hidden from the active list. */
  archived?: boolean;
  created_at: string;
  updated_at: string;
}

export type DebateRole = "Advocate" | "Challenger" | "Evidence analyst" | "Synthesizer" | "First principles" | "Risk analyst";
export interface DebateRules {
  version: number;
  text: string;
  max_tokens: 512 | 1024 | 2048;
  checkpoint_every: number;
  rotate: boolean;
}
export interface DebateSeat extends ActiveModelTarget { role: DebateRole }
export interface DebateRate { input_per_million?: number; output_per_million?: number }
export interface DebateControls {
  version: number;
  summary_every: number;
  summary_seat: number;
  turn_delay_ms?: number;
  token_budget?: number;
  cost_budget_usd?: number;
  auto_pause: boolean;
  rates?: DebateRate[];
}
export interface DebateSummaryReference { turn_id: string; sequence: number; seat: number }
export interface DebateSummaryPoint { text: string; sources: DebateSummaryReference[] }
export interface DebateStageSummary {
  turn_id: string;
  from_round: number;
  through_round: number;
  seat: number;
  new_ideas: DebateSummaryPoint[];
  position_changes: DebateSummaryPoint[];
  open_questions: DebateSummaryPoint[];
  created_at: string;
}
export interface DebateUsage {
  calls: number;
  summary_calls: number;
  active_calls: number;
  input_tokens: number;
  output_tokens: number;
  missing_usage_calls: number;
  unpriced_calls: number;
  estimated_cost_usd: number;
  cost_complete: boolean;
  budget_status?: "token_budget" | "cost_budget" | "usage_missing" | "rates_missing";
}
export interface DebatePosition { turn_id: string; sequence: number; seat: number; body: string }
export interface DebateSession {
  id: string;
  client_request_id: string;
  topic: string;
  seats: DebateSeat[];
  rules: DebateRules;
  pending_rules?: DebateRules;
  status: "running" | "pausing" | "paused" | "stopped";
  round: number;
  position: number;
  opening_done: boolean[];
  total_turns: number;
  browser_required?: boolean;
  checkpoint?: { round: number; positions: DebatePosition[]; created_at: string };
  controls?: DebateControls;
  last_summary_round?: number;
  summary?: DebateStageSummary;
  next_turn_at?: string;
  notice?: string;
  created_at: string;
  updated_at: string;
}
export interface DebateTurn {
  id: string;
  debate_id: string;
  sequence: number;
  round: number;
  seat: number;
  role: DebateRole;
  rule_version: number;
  state: "streaming" | "completed" | "failed" | "stopped";
  kind?: "summary";
  usage_expected?: boolean;
  summary?: DebateStageSummary;
  summary_from_round?: number;
  execution?: "browser";
  phase?: "verifying_environment" | "streaming" | "verifying_response";
  verification?: GenerationVerification;
  body: string;
  reasoning?: string;
  snapshot: ProviderSnapshot;
  configuration: GenerationConfigurationSnapshot;
  context_ids: string[];
  metrics?: GenerationMetrics;
  error_code?: string;
  error_message?: string;
  created_at: string;
  updated_at: string;
}
export interface DebateBrowserContext {
  turn: DebateTurn;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
}
export interface DebateBrowserProgress {
  claim_id: string;
  phase: NonNullable<DebateTurn["phase"]>;
  body: string;
  reasoning?: string;
}
export interface DebateBrowserResult {
  claim_id: string;
  body: string;
  reasoning?: string;
  metrics?: GenerationMetrics;
  verification: GenerationVerification;
}
export interface DebateIntervention {
  id: string;
  client_request_id: string;
  body: string;
  applied_round: number;
  created_at: string;
}
export interface DebateView {
  session: DebateSession;
  turns: DebateTurn[];
  interventions: DebateIntervention[];
  has_more: boolean;
  usage?: DebateUsage;
}
export interface StartDebateInput {
  client_request_id: string;
  topic: string;
  seats: DebateSeat[];
  rules: DebateRules;
  controls?: DebateControls;
}
export type DebateAction = "pause" | "resume" | "step" | "stop";

export interface ConversationUpdateInput {
  title?: string;
  pinned?: boolean;
  archived?: boolean;
}

/** A bounded excerpt from locally retained history; no Provider request is made. */
export interface ConversationSearchResult extends Conversation {
  message_id?: string;
  turn_message_id?: string;
  role?: string;
  excerpt?: string;
}

export interface ConversationSearchFilter {
  projectId?: string;
  kind?: ConversationKind;
  updatedAfter?: string;
}

export interface Message {
  web_sources?: AttachmentSnapshot[];
  /** Provider-labelled reasoning, separate from the answer used for future context. */
  reasoning?: string;
  id: string;
  /** Read-only origin for every saved assistant attempt, including older retries. */
  generation_batch_id?: string;
  conversation_id: string;
  role: string;
  body: string;
  provider_snapshot?: ProviderSnapshot;
  created_at: string;
}

/** Compact pages carry their own timeline segment. Only prompt titles are indexed. */
export interface HistoryIndexEntry {
  /** Zero-based prompt ordinal within a segmented history. */
  position?: number;
  id: string;
  title: string;
  /** At least an hour since the preceding question. */
  gap?: boolean;
}

export interface ConversationView extends Conversation {
  /** Present when the workspace has not loaded the whole conversation. */
  history_total?: number;
  history_index?: HistoryIndexEntry[];
  history_batch_count?: number;
  /** Populated by local export loading, rather than the bounded workspace query. */
  debate_export?: DebateView;
  branch?: { source_conversation_id: string; source_batch_id: string; source_title: string };
  messages: Message[];
  active_generation_batch?: GenerationBatch;
  /** New submissions only; legacy Conversation History is intentionally not backfilled. */
  generation_batches?: GenerationBatch[];
}

export type ProviderKind = "nearai" | "openai_compatible" | "local";
export type ProviderAuthMethod = "bearer" | "x_api_key" | "none";

export interface LocalModelArtifact {
  revision: string;
  sha256: string;
  projector_sha256?: string;
  runtime_version: string;
}

export interface ProviderProfile {
  local_model?: LocalModelArtifact;
  id: string;
  kind: ProviderKind;
  name: string;
  endpoint: string;
  model_id: string;
  auth_method: ProviderAuthMethod;
  runtime_location: string;
  destination: string;
  transport_security: "tls" | "plaintext" | "unknown";
  privacy_notice: string;
  configured: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProviderProfileInput {
  id?: string;
  kind: ProviderKind;
  name: string;
  endpoint: string;
  model_id: string;
  auth_method: ProviderAuthMethod;
  secret?: string;
}

export interface ProviderValidationResponse {
  models: string[];
  /** Normalized catalog details and Cove transport classification for each model. */
  model_metadata?: ProviderModelMetadata[];
}

export type ProviderModelPrivacyMode = "private_tee" | "incognito" | "chutes";

export type ModelCapability = "text_input" | "image_input" | "audio_input" | "video_input" | "image_output" | "audio_output" | "video_output" | "tools" | "json_mode" | "structured_outputs" | "reasoning";

export interface ProviderModelMetadata {
  name?: string;
  owner?: string;
  description?: string;
  context_length?: number;
  max_output_tokens?: number;
  input_price_per_million?: number;
  output_price_per_million?: number;
  capabilities?: ModelCapability[];
  id: string;
  privacy_mode: ProviderModelPrivacyMode;
  /** True only when the current SDK can verify this model's attestation format. */
  verifiable: boolean;
}

export type GenerationState = "pending" | "verifying_environment" | "streaming" | "verifying_response" | "completed" | "stopped" | "failed";

export type GenerationVerificationStatus = "pending" | "verified_model" | "verified_gateway" | "failed" | "unsupported";
export type VerificationLaneKind = "gateway" | "model" | "response";
export type VerificationLaneStatus = "pending" | "verified" | "failed";

export interface VerificationLanes {
  gateway: VerificationLaneStatus;
  model?: VerificationLaneStatus;
  response: VerificationLaneStatus;
}

export interface GenerationVerification {
  completion_id?: string;
  /** Legacy responses may omit or carry an untyped status; the API schema validates new responses. */
  status: GenerationVerificationStatus | string;
  verified_at?: string;
  signature_kind?: "provider_tee" | "gateway" | string;
  signing_address?: string;
  signing_algorithm?: string;
  signed_message?: string;
  signature?: string;
  signature_digest?: string;
  evidence_summary?: string;
  failure_code?: string;
  evidence?: VerificationEvidence;
  /** Independent Gateway, model, and response-signature outcomes for this attempt. */
  lanes?: VerificationLanes;
}

export interface VerificationEvidence {
  kind: "model" | "gateway";
  signer_address?: string;
  signing_algorithm?: string;
  tcb_status?: string;
  advisory_ids?: string[];
  gpu_evidence?: "not_provided" | "verified";
  tls_binding?: "none" | "attested";
  deployment?: {
    app_compose?: string;
    os_image_hash?: string;
    compose_hash?: string;
  };
  raw?: Record<string, unknown>;
  /** Related environment evidence captured alongside the signed response. */
  model?: VerificationEvidence;
  gateway?: VerificationEvidence;
}

export interface ProviderSnapshot {
  local_model?: LocalModelArtifact;
  provider_id: string;
  provider_kind?: ProviderKind;
  provider_name: string;
  model_id: string;
  runtime_location: string;
  destination: string;
  transport_security: "tls" | "plaintext" | "unknown";
  privacy_notice: string;
  /** Immutable catalog classification captured with this Generation. */
  privacy_mode?: ProviderModelPrivacyMode;
}

/** The immutable workspace configuration actually used for one Generation attempt. */
export interface MiniAppTurnScope {
  instance: string;
  release: string;
  revision: number;
  actions: string[];
}

export interface GenerationConfigurationSnapshot {
  mini_app?: MiniAppTurnScope;
  web_search?: WebSearchPolicy;
  system_prompt: string;
  /** Null keeps the Provider default; zero is an explicitly configured value. */
  temperature: number | null;
  top_p: number | null;
  max_tokens: number | null;
}

export interface GenerationMetrics {
  source: "service" | "browser";
  duration_ms: number;
  time_to_first_token_ms?: number;
  output_duration_ms?: number;
  input_tokens?: number;
  output_tokens?: number;
}

export interface Generation {
  web_search?: WebSearchInfo;
  metrics?: GenerationMetrics;
  id: string;
  conversation_id: string;
  client_request_id: string;
  state: GenerationState;
  snapshot: ProviderSnapshot;
  configuration_snapshot: GenerationConfigurationSnapshot;
  verification?: GenerationVerification;
  user_message_id?: string;
  assistant_message_id?: string;
  error_code?: string;
  error_message?: string;
  events_url: string;
  created_at: string;
  updated_at: string;
}

export interface ExpectedGenerationTarget {
  provider_id: string;
  model_id: string;
  require_private_tee?: boolean;
}

export interface GenerationInput {
  /** Bind a queued follow-up or redirect to the exact turn and provider revision. */
  steering?: { generation_id: string; provider_updated_at: string };
  mini_app?: MiniAppTurnScope;
  interactive?: boolean;
  visual_replies?: boolean;
  interaction?: import("./interactive").CardSubmission;
  local_only?: boolean;
  expected_project?: ProjectExpectation;
  web_search_enabled?: boolean;
  expected_web_search?: Pick<WebSearchPolicy, "provider" | "max_searches">;
  edit_of_batch_id?: string;
  client_request_id: string;
  body: string;
  attachments?: AttachmentInput[];
  web_source_tokens?: string[];
  expected_targets?: ExpectedGenerationTarget[];
}

export interface AttachmentInput {
  name: string;
  /** Base64-encoded original file bytes, retained locally when the turn is saved. */
  data: string;
}

export interface SourceSection {
  /** L<number> for text lines, P<number> for PDF pages. */
  id: string;
  text: string;
}

export interface AppReferenceItem {
  label: string;
  detail?: string;
  content: string;
  thumbnail?: string;
  previews?: Array<{ label: string; image: string; selected?: boolean }>;
}

export interface AppReference {
 format: "cove.app-context/1";
 instance: string; release: string; name: string;
 publisher: string; app: string; version: string;
 description?: string; guide?: string;
 fields?: { name: string; description: string }[];
 result: { text?: string; items?: AppReferenceItem[] };
 capturedAt: string;
}
export interface AttachmentSnapshot {
  /** The complete sections are available from the batch snapshot endpoint. */
  deferred?: boolean;
  section_ranges?: [string, string][];
 memory?: { id: string; scope: MemoryScope; revision: number };
 app_context?: AppReference;
  retrieval?: { project_id?: string; model_id: string; model_sha256: string; index_version: string };
  /** File content hash, or the identity of an immutable webpage capture. */
  id: string;
  name: string;
  media_type: "text/plain" | "application/pdf" | "text/html" | "image/png";
  /** Raster dimensions for PNG attachments. Original pixels are sent as an image input. */
  image?: { width: number; height: number };
  size: number;
  characters: number;
  extraction_version: string;
  sections: SourceSection[];
  web?: {
    kind?: "search_result";
    published_at?: string;
    original_url: string;
    final_url: string;
    fetched_at: string;
    content_sha256: string;
  };
}

export interface PreparedWebSource {
  source_token: string;
  expires_at?: string;
  snapshot: AttachmentSnapshot;
}

export interface IntentModelStatus {
  revision: number;
  installed: boolean;
}

export type IntentKind = "skill" | "app" | "memory";
export type MemoryScope = "global" | "project" | "conversation";
export interface LocalMemory {
  id: string;
  revision: number;
  scope: MemoryScope;
  text: string;
}
export interface LocalSuggestions {
  matches: { kind: IntentKind; id: string; name: string; description: string }[];
  memories: LocalMemory[];
  correction_count: number;
  semantic_available: boolean;
  semantic_used: boolean;
}

export interface InlineSuggestions {
  suppressed?: boolean;
  matches: { kind: "app" | "skill"; id: string; name: string }[];
  memory_count: number;
  proposals: string[];
}

export const taskSteps = ["ocr", "transcribe", "translate", "summarize", "todos",
  "flashcard", "recall", "custom", "receipt", "reading", "calendar", "japanese",
  "calculate", "memory", "draft", "cutout", "illustrate"] as const;
export type TaskStep = typeof taskSteps[number];
export interface PersonalSkill {
  id: string;
  revision: number;
  name: string;
  trigger: string;
  instruction: string;
  steps: TaskStep[];
}
export interface LocalRecall {
  chats: ConversationSearchResult[];
  memories: LocalMemory[];
}

export interface LocalModelStatus {
  suggested_writer?: boolean;
  id: string; name: string; role: "embedding" | "chat" | "tts" | "text_to_image" | "transcription" | "ocr" | "background_removal" | "tool" | "rerank";
  sprite_size?: number;
  projector?: { filename: string; sha256: string; bytes: number };
  revision: string; sha256: string;
  bytes: number; filename: string; source_url: string; state: "not_installed" | "downloading" | "installed" | "failed";
  word_timing?: string[];
  downloaded_bytes: number; error?: string; runtime_ready: boolean; runtime_version: string;
}
export interface LocalImageResult { png_base64: string }
export interface LocalProcessingResult { text?: string; pages?: string[]; png_base64?: string }
export interface SpeechProfile { voice_id: string; speed: number; noise_scale: number; temperature: number }
export interface SpeechSettings {
  mode: "auto" | "manual"; model_id: string; english_model_id: string; chinese_model_id: string;
  profiles: Record<string, SpeechProfile>; include_code: boolean; volume: number; threads: number;
}
export interface SpeechModel {
  id: string; name: string; engine: "kokoro" | "kitten" | "melo" | "pocket" | "supertonic"; languages: string[];
  voices: {id: string; name: string; language: string; speaker: number}[]; default_voice: string;
  installed: boolean; runtime_ready: boolean;
}
export interface SpeechConfiguration { settings: SpeechSettings; models: SpeechModel[] }
export interface SpeechJob {
  id: string; state: "preparing" | "generating" | "completed" | "failed" | "stopped";
  model_id: string; model_name: string; voice_name: string; language: string; ready_chunks: number;
  total_chunks: number; characters: number; playback_rate: number; volume: number; error?: string;
}
export interface SpeechPreview {text: string; model_id: string; profile: SpeechProfile; volume?: number; threads?: number}
export interface DebateSpeechInput {debate_id: string; turn_id: string}
export interface LocalDocument {
  id: string; name: string; characters: number; chunks: number; model_sha256: string; index_version: string; indexed_at: string;
  needs_reindex?: boolean;
}
export interface LocalSearchSelection { document_id: string; ordinal: number; extraction_version?: string }
export interface LocalSearchHit extends LocalSearchSelection { score: number; text: string; source: AttachmentSnapshot }
export interface LocalSearchResults { reranked?: boolean; rerank_unavailable?: boolean; hits: LocalSearchHit[]; elapsed_ms: number; model_sha256: string; index_version: string }

export type GenerationEventType = "started" | "delta" | "activity" | "web_activity" | "completed" | "stopped" | "failed";

export interface GenerationEvent {
  activity?: string;
  web_activity?: string;
  reset?: boolean;
  event_id: string;
  generation_id: string;
  type: GenerationEventType;
  delta?: string;
  reasoning_delta?: string;
  error_code?: string;
  error_message?: string;
  snapshot?: ProviderSnapshot;
}

export type GenerationBatchState = "pending" | "streaming" | "completed" | "completed_with_errors" | "stopped" | "failed";

export interface GenerationTargetAttempt {
  web_search?: WebSearchInfo;
  metrics?: GenerationMetrics;
  created_at?: string;
  updated_at?: string;
  id: string;
  state: GenerationState;
  snapshot: ProviderSnapshot;
  configuration_snapshot: GenerationConfigurationSnapshot;
  verification?: GenerationVerification;
  assistant_message_id?: string;
  error_code?: string;
  error_message?: string;
}

export interface GenerationTarget {
  id: string;
  provider_id: string;
  model_id: string;
  position: number;
  generation: GenerationTargetAttempt;
}

/** Frozen selected history; excludes the current prompt and System Prompt. */
export interface GenerationContextMessage {
  role: "user" | "assistant";
  content: string;
}

/** A Provider input item, including the System Prompt in a draft preview. */
export interface GenerationPromptMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GenerationBatch {
  interactive?: boolean;
  local_only?: boolean;
  project_context_id?: string;
  project_context?: ProjectContext;
  web_search?: WebSearchPolicy;
  id: string;
  conversation_id: string;
  client_request_id: string;
  user_message_id?: string;
  /** Original user message for this batch, before attachment or card formatting. */
  submitted_prompt?: string;
  /** Text portion of the current user input. PNG attachments supply additional image parts. */
  input_content?: string;
  attachments?: AttachmentSnapshot[];
  state: GenerationBatchState;
  targets: GenerationTarget[];
  events_url: string;
  selected_generation_id?: string;
  /** The saved selection, including when its Target now has a newer retry. */
  selected_answer?: {
    generation_id: string;
    assistant_message_id: string;
    provider_name: string;
    model_id: string;
  };
  context_skipped?: boolean;
  context_frozen?: boolean;
  created_at: string;
  updated_at: string;
}

export interface GenerationBatchEvent extends GenerationEvent {
  batch_id: string;
  target_id: string;
}

export interface WebSearchPolicy {
  provider: "tavily" | "linkup" | "exa";
  max_searches: number;
  max_pages: number;
  max_rounds: number;
  max_results: number;
  timeout_seconds: number;
  depth: "standard" | "deep";
  include_domains?: string[];
  exclude_domains?: string[];
}
export interface WebSearchSettings {
  policy: WebSearchPolicy;
  providers: { provider: WebSearchPolicy["provider"]; configured: boolean }[];
}
export interface WebSearchInfo {
  provider: string;
  searches: number;
  pages: number;
  steps: { id: string; name: string; query?: string; url?: string; status: string; cached?: boolean; error?: string; usage?: unknown; started_at: string; finished_at?: string }[];
  sources: AttachmentSnapshot[];
}
export interface ModelToolCall { id: string; type: "function"; function: { name: string; arguments: string } }
export interface ModelToolDelta { index: number; id?: string; type?: "function"; function?: { name?: string; arguments?: string } }
export interface ModelTool { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }
export interface ModelToolMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ModelToolCall[];
  tool_call_id?: string;
  reasoning_content?: string;
}
export interface WebToolResult { status: string; content: string; info: WebSearchInfo }

export interface ProjectExpectation {
  project_id: string;
  project_revision: number;
  membership_revision: number;
}
export interface ProjectSource {
  usage?: "always" | "search";
  id: string;
  snapshot: AttachmentSnapshot;
  blob_hash: string;
}
export interface Project {
  id: string;
  local_only?: boolean;
  name: string;
  description: string;
  instructions: string;
  background: string;
  revision: number;
  sources: ProjectSource[];
  conversation_count: number;
  membership_token: string;
  library_token?: string;
  historical_copies: number;
  created_at: string;
  updated_at: string;
}
export interface ProjectContext extends ProjectExpectation {
  background_characters?: number;
  project_name: string;
  rendering_version: number;
  instructions: string;
  background: string;
  reference_prefix: string;
  sources: ProjectSource[];
}
export interface ContextUsage {
  instructions: number;
  background: number;
  sources: number;
  history: number;
  question: number;
  total: number;
  limit: number;
}
export interface ProjectContextPreview {
  /** Selected generations in the same order as the preview's history pairs. */
  selected_generation_ids?: string[];
  messages: GenerationPromptMessage[];
  project_context: ProjectContext | null;
  expected_project: ProjectExpectation;
  usage: ContextUsage;
}
export interface ProjectContextEnvelope {
  history: GenerationContextMessage[];
  project_context: ProjectContext | null;
}

/** Conversation responses intern immutable project payloads by their content hash. */
export type ConversationWireView = ConversationView & { project_contexts?: Record<string, ProjectContext> };

/** Machine-local routing for verified model and speech downloads. */
export interface DownloadNetworkSettings {
  mode: "system" | "manual" | "direct";
  proxy_url: string;
}
export interface DownloadNetworkView {
  configuration: DownloadNetworkSettings;
  system_proxy_supported: boolean;
}
export interface DownloadNetworkTest {
  ok: boolean;
  checks: { source: string; ok: boolean; message: string }[];
}

export * from "./interactive";
export * from "./interactive-source";
export * from "./visual";
export * from "./visual-storage";

export type * from "./mini-apps";

/** Canvas text is omitted from library listings. Load a version to read it. */
export interface LibraryItem {
  id: string;
  project_id: string;
  kind: "canvas" | "memory";
  title: string;
  body: string;
  paused: boolean;
  revision: number;
  updated_at: number;
}

export type CanvasVersion = Pick<LibraryItem, "body" | "revision" | "updated_at">;

export type BranchLink = { id: string; parent: string; batch: string };
export type RelatedMemories = { model: string; ids: string[] };
export type ModelUsage = {
  provider: string;
  model: string;
  replies: number;
  metered: number;
  input: number;
  output: number;
  first_ms: number;
  timed: number;
  streamed_tokens: number;
  output_ms: number;
};
export type UsageReport = { today: string; days: number[]; models: ModelUsage[] };

export interface LocalToolPoint { x: number; y: number; exclude?: boolean }
export interface LocalToolInput {
  file?: AttachmentInput;
  page?: number;
  previewPage?: boolean;
  points?: LocalToolPoint[];
  query?: string;
  passages?: string[];
  readText?: boolean;
  transcriber?: string;
}
export interface LocalToolCell {
  row: number; column: number; rowSpan: number; columnSpan: number;
  box: [number, number, number, number]; text: string;
}
export interface LocalToolResult {
  dataUrl?: string;
  width?: number;
  height?: number;
  angle?: number;
  cells?: LocalToolCell[];
  regions?: { label: string; score: number; box: [number, number, number, number]; text?: string }[];
  segments?: { start: number; end: number; text?: string }[];
  vector?: number[];
  ranking?: { index: number; score: number }[];
}
