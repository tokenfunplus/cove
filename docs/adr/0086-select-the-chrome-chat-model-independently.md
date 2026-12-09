# Select the Chrome chat model independently

Date: 2026-12-08

Ask Cove offers the installed managed chat models in its Chrome side panel.
The initial choice follows Cove's selected single local target when available.
Chrome remembers a manual choice in extension-local storage.

The Chrome generation command can select one installed managed model for its
turn. Chat validates the on-device-only target and still uses Cove's workspace
prompt, generation settings, and shared admission. Choosing a model in the
extension leaves the workspace Active Model Set intact. Earlier extension
clients can continue sending with the workspace target. Mini Apps retain their
own configured model roles and grants.

Retrying a previously accepted Chrome request returns its saved turn even
when the model inventory changes. A new Chrome turn continues past earlier
stopped or failed Chrome turns that have no selected answer. Selected
answers remain in the next turn's context.
