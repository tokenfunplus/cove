# Discover models on local chat servers

This extends [Provider presets](0071-add-cloud-and-local-provider-setup-presets.md).
The llama.cpp template uses the editable OpenAI-compatible base
`http://127.0.0.1:8080/v1` also used in the [Mini App guide](../mini-apps.md).
Keyless authentication is limited to loopback. Choose Bearer for a server
that requires a token. As with Ollama and LM Studio, the user manages
the server process, model files, licenses and chat templates.

Explore-only llama.cpp chat entries with GGUF files offer **Connect a local
server**. This opens Provider settings with the model name as a temporary
hint. An unopened form with no external profiles defaults to llama.cpp.
Returning to an open form preserves its draft. The link neither installs
weights nor contacts the server. Cove keeps managed downloads restricted
to the existing verified catalog. A loopback server remains a **User local
service** and cannot satisfy **Only on this Mac**.

Load a model first, then use **Test connection** to discover the IDs the
server actually reports. Saved local profiles also offer **Refresh model
list** so the server can replace an unloaded model without probing its
stale ID. Check the matching ID in the picker before saving. Discovery
uses the server catalog and never infers an ID from a GGUF filename.
Selecting a replacement with an existing token requires a chat preflight.
The existing service validation handles keyless saves and new credentials.
Tests exercise the HTTP routes, model selection and streaming with local
fixtures. They make no claim about the quality of individual GGUF files.
