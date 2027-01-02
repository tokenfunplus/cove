import type {
  ActiveModelTarget,
  AttachmentSnapshot,
  GenerationBatch,
  GenerationBatchEvent,
  GenerationConfigurationSnapshot,
  GenerationMetrics,
  GenerationVerification,
  MemoryScope,
  MiniAppTurnScope,
  ProjectContext,
  ProviderAuthMethod,
  ProviderKind,
  ProviderModelPrivacyMode,
  ProviderSnapshot,
  SpeechSettings,
  SpeechProfile,
  SpeechProviderId,
  CloudSpeechProfile,
  WebSearchInfo,
  WebSearchPolicy,
  WorkspaceSettingsSnapshot,
} from "./generated";

export * from "./generated";

/** A local draft can exist before the first settings read. */
export type WorkspaceSettings = Omit<WorkspaceSettingsSnapshot, "revision"> & { revision?: string };
export type WorkspaceSettingsPatch = Partial<WorkspaceSettingsSnapshot> & Pick<WorkspaceSettingsSnapshot, "revision">;

export type GenerationEvent = Omit<GenerationBatchEvent, "batch_id" | "target_id">;

export interface HealthResponse {
  status: "ok";
  schema_version: "v1";
}

export interface SessionResponse {
  csrf_token: string;
  has_mini_apps?: boolean;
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

export type VerificationLaneKind = "gateway" | "model" | "response";

export interface ExpectedGenerationTarget {
  provider_id: string;
  model_id: string;
  require_private_tee?: boolean;
}

export interface FollowUpPrediction {
  text?: string;
  browser?: {
    snapshot: ProviderSnapshot;
    messages: GenerationPromptMessage[];
    max_tokens: number;
  };
}

export interface GenerationInput {
  /** Authorize at most one separate prediction after this request completes. */
  predict_follow_up?: boolean;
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
export interface CloudSpeechProvider {
  id: SpeechProviderId;
  name: string;
  models: string[];
  min_speed: number;
  max_speed: number;
  voice_required: boolean;
  configured: boolean;
}
export interface SpeechModel {
  id: string; name: string; engine: "kokoro" | "kitten" | "melo" | "mili" | "pocket" | "supertonic"; languages: string[];
  voices: {id: string; name: string; language: string; speaker: number}[]; default_voice: string;
  installed: boolean; runtime_ready: boolean;
}
export interface SpeechUsage { characters: number; requests: number; cache_hits: number }
export interface SpeechDiagnostic { latency_ms: number; route: string; access: string; error?: string }
export interface SpeechConfiguration {
  settings: SpeechSettings; models: SpeechModel[]; providers?: CloudSpeechProvider[];
  usage?: Record<string, SpeechUsage>;
}
export type SpeechFormat = "wav" | "mp3" | "m4a";
export interface AnswerSpeechOptions {
  approval_revision?: string;
  read_start?: number;
  read_end?: number;
  preset_id?: string;
  automatic?: boolean;
  streaming?: boolean;
  start_sentence?: number;
  generation_id?: string;
}
export interface SpeechJob {
  cached?: boolean;
  sentences?: string[];
  start_sentence?: number;
  chunk_sentences?: number[];
  chunk_end_sentences?: number[];
  chunk_durations_ms?: number[];
  provider?: SpeechProviderId;
  id: string; state: "preparing" | "generating" | "completed" | "failed" | "stopped";
  model_id: string; model_name: string; voice_name: string; language: string; ready_chunks: number;
  total_chunks: number; characters: number; playback_rate: number; volume: number; error?: string;
}
export type SpeechPreview =
  | { text: string; model_id: string; profile: SpeechProfile; volume?: number; threads?: number }
  | { text: string; provider: SpeechProviderId; approval_revision?: string; cloud_profile: CloudSpeechProfile; volume?: number };
export interface DebateSpeechInput {provider?: SpeechProviderId; approval_revision?: string; debate_id: string; turn_id: string; preset_id?: string}
export interface LocalDocument {
  id: string; name: string; characters: number; chunks: number; model_sha256: string; index_version: string; indexed_at: string;
  needs_reindex?: boolean;
}
export type LocalSearchMode = "semantic" | "hybrid" | "approximate";
export interface LocalSearchRequest {
  document_ids: string[];
  query: string;
  minimum_similarity: number;
  mode?: LocalSearchMode;
  rerank?: boolean;
}
export interface LocalSearchSelection { document_id: string; ordinal: number; extraction_version?: string }
export interface LocalSearchHit extends LocalSearchSelection {
  /** Original embedding similarity, independent of hybrid ranking or reranking. */
  score: number;
  text: string;
  source: AttachmentSnapshot;
  matched_by?: ("semantic" | "keyword" | "exact")[];
}
export interface LocalSearchResults {
  applied_mode?: LocalSearchMode;
  hybrid_unavailable?: boolean;
  /** At least one document needed an exact scan because the graph was unavailable. */
  approximate_unavailable?: boolean;
  reranked?: boolean;
  rerank_unavailable?: boolean;
  hits: LocalSearchHit[];
  elapsed_ms: number;
  model_sha256: string;
  index_version: string;
}

/** A Provider input item, including the System Prompt in a draft preview. */
export interface GenerationPromptMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface WebSearchSettings {
  policy: WebSearchPolicy;
  providers: { provider: WebSearchPolicy["provider"]; configured: boolean }[];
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

export interface StudioAudioSummary {
  id: string;
  title: string;
  segment_count: number;
  /** Creation time in Unix milliseconds. */
  created_at?: number;
}
export interface StudioAudioSegment {
  /** Offsets from the start of the recording in seconds. */
  start: number;
  end: number;
  text: string;
}
export interface StudioAudioInput {
  file: AttachmentInput;
  segments: StudioAudioSegment[];
}
export type StudioAudioRecording = StudioAudioSummary & StudioAudioInput;

export type StudioSearchKind = "chat" | "audio" | LibraryItem["kind"];
export interface StudioSearchRequest {
  query: string;
  /** Chats span projects. Library items are personal or belong to this project. Audio is personal. */
  project_id: string;
  archived: boolean;
  source?: "all" | StudioSearchKind;
}
export interface StudioSearchHit {
  kind: StudioSearchKind;
  id: string;
  title: string;
  project_id?: string;
  excerpt?: string;
  message_id?: string;
  revision?: number;
  /** Audio hits address a zero-based segment of recording id, with offsets in seconds. */
  segment_index?: number;
  start?: number;
  end?: number;
  matched_by: "exact" | "keyword" | "literal";
}
export interface StudioSearchResults {
  hits: StudioSearchHit[];
  ranking_unavailable?: boolean;
}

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
