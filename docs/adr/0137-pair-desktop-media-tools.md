# Pair local media tools with native desktop apps

Extend [desktop pairing](0132-pair-native-desktop-apps.md) with three independent, default-off grants. A previously issued code retains its original permissions. The same one-operation slot, expiration, cancellation, input ownership and no-store rules apply. None of these tools loads a conversation, contacts a cloud provider or selects a model implicitly.

- `speech` exposes installed, ready Cove speech models. POST a model_id, text of at most 480 Unicode scalars and a language (en, zh or ja). Return wav_base64, limited to 12 MiB before encoding. Chat owns the temporary job, isolates it from other readings and stops it after reading or cancellation. The client owns any narration it chooses to keep.
- `vision` accepts model_id, a prompt of at most 1,000 characters and png_base64 (up to 4 MiB decoded). Return text from the selected local model with an installed projector. Screen recording permission does not confer access to this tool.
- `timing` exposes the preinstalled languages of the local word timing companion only to an approved desktop caller. This extends foreground-only discovery for this permission. POST model_id, name and data_base64 under the transcription limits. Return words containing start, end (seconds) and text. The companion requires macOS 26 and installed speech assets. It may combine tokens or return a character interval. No language download or cloud fallback runs on discovery or processing.

Clients must distinguish real timing results from estimates based on plain transcription. The API keeps ordinary transcription unchanged. No persistent schema change is required.
