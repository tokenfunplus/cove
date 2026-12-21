# Preview a camera look inside Cove

This extends [foreground capture](0109-capture-foreground-mini-app-photos.md)
and [paired phone review](0111-review-one-photo-on-a-paired-phone.md).
It revises their limits only for explicit requests on compatible hosts.
The existing copy grants, foreground checks, recipient disclosure and
115-second deadline still apply.

## Preview

A compatible host advertises `cameraLooks` in its document context.
On a paired phone, both ends must support the extension and the Mac
must have approved **Phone camera** for this copy on this channel.
Older pairings retain the single-photo flow.

An App can submit eight bounded numbers for a local preview. Only Cove
has access to live pixels. Cove applies its own renderer to a preview
at most 680 pixels on its longest side. The user can adjust simulated
exposure, color temperature and crop, hold to see the original, and
toggle the continuous light if the video track supports it. These
adjustments stay in the host until the user shares the photos.

On Mac, a look requires separate **Open camera** and **Start** gestures.
The sequence still returns automatically after **Start**. On the phone,
the user chooses **Take photo** or **Take 3 photos**, then reviews the
unfiltered JPEGs. A three-photo set requires live capture and offers a
thumbnail for each photo. **Share all 3** shares the group. Retaking,
cancelling or losing the session discards the entire set. Only single
photos can come from a system picker.

## Delivery

Stills are re-encoded from the full frame. The App receives JPEGs in
shutter order and the final numeric settings when it requested a look.
Optional high resolution raises the per-photo bounds to 4096 pixels on
the longest edge and 4 MiB before base64. The default remains 1600 pixels
and 1 MiB. The limits apply after encoding and depend on the available
video resolution. No microphone, original file, stream or device identity
is exposed.

Phone capture and local file export use the private document port. They
never start a desktop capture or transfer a photo to the Mac. Saving
photos to the Mac requires independent permissions. Phone file export
also requires the installed copy's `files.save` grant, a user gesture
and a fresh review naming the App and file. The host checks file type,
filename and size before offering download or system sharing.
