# Store Mini App photos with the installed copy

This extends [App-owned interfaces](0074-run-app-owned-mini-app-interfaces.md)
and [reviewed file tools](0079-add-user-mediated-app-host-tools.md).
It supersedes the absence of a file RPC in
[phone camera review](0111-review-one-photo-on-a-paired-phone.md).
Capture, saving to the Mac and exporting a file remain separate choices.

## Photo library

The 16 MiB SQLite database holds captions, edits and opaque photo IDs.
Persistence stores original JPEG and PNG bytes in a private directory
under the copy. It checks the declared format against the image header,
dimensions up to 50 megapixels and a 24 MiB file limit. Identical bytes
use a single entry in the copy's 512 MiB, 4096-photo quota.
The App never supplies a path or receives a local URL. Reads, writes
and removal are scoped to a current generation. The developer preview
has a separate library.

The SDK sends up to 168 KiB per request before base64 encoding. A copy
can stage one Mac upload and one phone upload at a time. Each subsequent
chunk must match the generation, session, upload ID, format and next
index. Staging files expire after 90 seconds of inactivity. A completed
file becomes visible by atomic rename. The host discards incomplete
uploads on close, generation changes and restart.

Media and SQL changes are independent. The App owns its reference counts,
retry decisions and cleanup. Database backup, restore and release rollback
operate on SQLite records only. Photos remain in the copy across upgrades
and restores, so Apps must handle missing references and export photos
separately. Storage settings report photo bytes. Deleting the installed
copy removes its entire library.

## Phone access and export

The approved phone channel exposes read access to the chosen copy's
records and photos. Protocol 2 advertises `photoStore` where supported.
The Mac requires the verified view, the current copy and editing permission
for every upload chunk. Phones cannot delete photos. Apps should explain
and confirm any save to the Mac separately from the camera review.
The SDK abandons an interrupted upload without retrying it.

`media.export` uses the installed copy's `files.save` capability.
The trusted foreground host checks the filename, MIME type, file signature
and size. Batch export accepts flat, uncompressed ZIPs of 1 to 36 photos
with matching local and central entries. The host shows the file and App
name for review and offers download or phone sharing. Export never grants
filesystem access. The host can confirm initiating the download, while the
browser or operating system controls the destination and completion.
