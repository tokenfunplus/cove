# Add user-mediated App host tools

Date: 2026-12-01

This extends ADR 0074's deferred capabilities with foreground confirmation,
notices, text file import/export and local device speech. It does not add native
macOS file access, arbitrary paths, attachments, network grants or background jobs.

The host provides `ui.confirm`, `ui.toast`, `files.open`, `files.save`,
`speech.speak` and `speech.stop` over the existing SDK RPC. File operations and
speech require declared, explicitly granted capabilities (`files.open`,
`files.save`, `speech.speak`). Basic host notices/confirmation need no additional
grant. All operations check the installed generation and enabled state in Go.
Saved inline views cannot use these methods. Availability remains distinct from
permission. Unknown parameters are rejected rather than forwarded.

File and speech requests open a host-owned, App-labelled dialog. A host button
opens the browser file picker or starts a download/speech; an App's message alone
is not treated as browser user activation. One host-tool dialog is admitted per
Chat Surface. Requests expire, cancel on frame replacement and are checked again
before delivering a selected file or starting a side effect. Text files are
UTF-8, limited to 1 MiB, with txt/md/csv/tsv/json extensions. Import preserves a
leading UTF-8 byte-order mark. File paths never enter the App. Export acknowledges
browser download initiation, not durable disk saving.

Speech uses the trusted host's Web Speech API and only voices the browser marks
as local. There is no automatic remote voice fallback, provider call or model
download. Missing language support is actionable. This is distinct from Cove's
existing managed speech-model pipeline, which remains unchanged. The user's host
button initiates device voice discovery, with a wait of up to three seconds for
asynchronous initialization before the final grant check and playback. Speech has an
explicit host stop control, is exclusive between App frames in one surface and
stops on frame disposal or navigation. It is not background playback. The speak
response resolves after the browser's playback start event. A native error before
that event rejects the request.

Navigating to a new App document or leaving the host cancels pending requests
and stops speech. Restoring a cached page admits new requests without replaying
cancelled operations. Execution state belongs to each request, and speech
callbacks belong to each playback. Late work cannot change a replacement request
or playback.

SDK 1.2 adds these optional methods. Public author guidance guards supports()
and keeps released-host documentation separate from the development preview.
The developer preview exposes the same request/approval semantics; its App
manifest acts as its grant list and the interface identifies preview mode.

## Playback controls, 2026-12-02

The foreground host can delegate the playback button to the requesting App after
the trusted Start reading confirmation. An App opts in for that utterance and
receives its own playback state through the existing UI context. The host still
owns grant checks, voice selection, playback and document-lifetime cleanup.
Earlier Apps receive a compact host Stop button. Both presentations leave the
App frame at its original size while reading.

Startup errors and playback timeouts report `failed`. Finishing playback,
explicitly stopping it, and resetting the host's speech state report `idle`.
A Stop request cancels the requesting frame's current utterance before awaiting
authorization for the SDK response, so slow or failed authorization cannot
leave that utterance playing or stop a newer one.

## Managed Japanese speech, 2026-12-03

Installed browser Apps may request Supertonic 3 with SDK 1.4's `speech.read`.
This uses the existing `speech.speak` grant and requires review of the text in
the trusted host. The older device-voice method keeps its contract.

Local Service checks the enabled copy, generation, revision and grant at
admission and before returning audio. Chat starts a session- and copy-owned
synthesis job through the managed speech runtime. The authenticated host
receives a WAV for playback. Aborting the request, changing the copy or
removing its model cancels synthesis. The request removes its temporary audio
after completion or cancellation. Inline views and standalone author preview
do not advertise this method.

The SDK returns approval immediately and reports `preparing` until audio plays.
With App controls, `speech.stop` works during synthesis and playback.

## Managed speech visualization

An App may opt in to measuring its own managed speech playback after gain.
The trusted host publishes only a quantized output level in the current App
document context. The level is scoped to the existing reviewed or approved
reading and clears with playback. Audio samples stay in the trusted host.
Device voices continue to report playback state.

## Managed narration queues

An App may submit an explicitly selected narration language and a bounded
sequence of passages as one foreground reading. Cove reviews the sequence
together or checks the existing automatic reading approval. Synthesis and
audio remain in the trusted pipeline. The host prepares the next passage
during playback and cancels the queue when the same reading would stop.
Explicit language requests use a compatible role first, then a compatible
manual model, then the automatic language preferences. Requests without a language retain
their existing selection rules. Calm tone applies the requested absolute
rate, gentle filtering, leveling and short gain fades.

## Optional bitcrusher for managed playback

Hosts advertising `speechBitcrusherAvailable` accept a per-reading
`bitcrusher` strength between 0 and 1. A missing or zero strength leaves
playback unchanged. The trusted web host processes each decoded passage
before the existing playback graph, including optional calm filtering and
output metering. Samples stay in the trusted host. This adds no stored
preference, permission, synthesis parameter or change to device voices.

## Foreground automatic reading, 2026-12-06

An installed App can request one host approval for automatic reading. Cove
stores the approval with that installed copy and reuses it across views and
restarts. This replaces the earlier view-scoped approval. Local Service checks
the saved approval and the copy's current `speech.speak` grant on automatic
device and managed speech requests. Calls without `autoplay: true` still use
per-request review.

Turning automatic reading off revokes the saved approval. Disabling the copy,
removing its speech grant, restoring its database, or recovering a previous
release also revokes approval. Closing or replacing a view stops its audio and
releases its audio context. Other open views refresh their permissions when the
inventory changes. The local registry keeps approval outside the App database.

## Foreground microphone recording

The `speech.record` grant enables the installed App's Record and Stop controls.
The trusted host acquires the microphone under browser permission and owns the
recording and transcription. The host converts browser microphone samples to
16 kHz mono PCM WAV for the existing local processing worker. The SDK receives
the transcription and brief recording states. Audio stays in the trusted host
and Local Service. Recording stops on view replacement, permission changes,
or the time limit; closing the view cancels pending capture and transcription.
An initial capture requires a visible page and a browser-verified user
gesture. A Stop request during microphone setup cancels the pending capture.

SDK 1.12 allows one user-activated foreground call per App view. The host
estimates background noise and detects sustained speech and trailing silence
from 20 ms PCM frames. It trims the capture to each turn and releases the
microphone before transcription. The copy's current recording grant is
checked on every turn. Continuation requires the same foreground view and
waits for the view's playback to finish. Ending the call, hiding the page,
or discarding the view removes the in-memory continuation and cancels
unfinished microphone work. PCM stays in the trusted host and Local Service.
Hiding the page also stops automatic reading and any playback for an active
call. A browser that suspends audio startup produces a bounded failure so
the App can retry after interaction.

## Public webpage reading

An installed App may request one known public URL through `web.readPage`.
The host checks its grant and shows the destination before making a request.
Chat reuses the bounded public reader from [ADR 0042](0042-add-public-webpage-source-snapshots.md).
The service rechecks the installed copy's grant and revision before returning the
title, final URL and readable text. This path creates no Chat source token or
conversation record. Cancellation and frame disposal abort pending retrieval.

## Original recording import and WAV export

SDK 1.24 extends foreground file review to original audio on installed Mac
pages and panels. A separate `audio.open` capability keeps existing text-only
grants scoped to text. The host selects one file, checks its size and container
and shares the original bytes only with the requesting App document.
`audio.save` reuses the reviewed `files.save` grant for PCM WAV downloads.
The host validates the requested name, header and complete frames before
offering the download. [Authoring limits](../browser-app-authoring.md#original-audio-import-and-wav-export-sdk-124-development)
bound the two operations separately to allow compressed input to expand.

The browser bridge uses structured-cloned ArrayBuffers. Go checks only
authorization, including the copy revision. The host rechecks after reading
a selection and before starting a download. Neither operation starts local
inference or changes the microphone, managed speech or denoising contracts.
