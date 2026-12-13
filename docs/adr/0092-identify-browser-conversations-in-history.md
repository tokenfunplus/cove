# Identify Browser conversations in History

This supersedes the two-type classification in [ADR-0039](0039-filter-history-and-show-debate-activity.md).
Chat, Browser and Debate describe how a conversation began. Pairing the
Ask Cove extension and starting a new thread there both create Browser
conversations through Chat. A regular Chat opened in a browser remains Chat.
The type grants no permissions and leaves model selection and extension
access unchanged.

## Persistence and compatibility

Schema 34 stores `conversations.kind` as `chat`, `browser` or `debate`.
It classifies existing Debate sessions by ID and recognizes earlier extension
turns by the local-only batch flag and the conversation ID followed by a
slash and a UUID in the client request ID. This also covers renamed and
archived conversations. Matching on the editable title could misclassify
ordinary chats. An older empty thread stays Chat until the extension submits
its first accepted turn. New threads are classified when created.

The list, detail and search responses include the type. Clients reading
older responses fall back to the Debate ID or Chat. Search applies the
type before limiting results to 50, including message matches and archived
history. Returning to schema 33 requires restoring a pre-upgrade backup.

## Sidebar behavior

Each type shows its count for the current activity window and archive scope.
During text search only the result count is shown because results are
bounded and already scoped to the selected type. Changing the query or
filters expands matching groups. Neither action changes the open draft.

The visible main list checks the Local Service every 15 seconds so the
first extension thread can appear without a reload. Running or pausing
Debates retain their three-second interval. Browser and Debate activity
changes refresh active searches. Hidden tabs do not poll.
