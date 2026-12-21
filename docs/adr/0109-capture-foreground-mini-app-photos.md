# Capture foreground Mini App photos

This extends the sandbox in [ADR 0074](0074-run-app-owned-mini-app-interfaces.md)
and the host tools in [ADR 0079](0079-add-user-mediated-app-host-tools.md).
The host can now take a bounded series of stills for one installed App.
The existing restrictions on direct device access, inline documents, and
paired phones remain in effect for Mac capture sequences.
[ADR 0111](0111-review-one-photo-on-a-paired-phone.md) supersedes the
phone exclusion below for one reviewed still on the phone.

## Consent for a sequence

A photo booth needs a short hands-free interval between shots. The installed
copy must declare and hold `camera.capture`. A user gesture in its visible
page or panel can request an App-labelled host dialog. Cove shows the timer,
mirror setting, photo count, and automatic delivery before the user selects
Start. Cancel has initial focus. A grant alone cannot start a session.
Platform camera approval still applies.

The host requests video only. A visible preview, countdown, optional
App-labelled cues and a progress indicator accompany capture. The host
releases the stream at the final exposure. A cancellation or failure drops
the whole batch, including shots already taken. Losing the active workspace,
leaving the page, losing focus while opening or using the camera, or
replacing the document cancels the operation. If permission arrives late,
the host releases the tracks without attaching them. Cove never retries
an unavailable camera automatically.

## Data boundary

The Local Service checks the enabled instance, revision, generation and grant
before review and again before delivery. Each check carries an empty argument
object. JPEG bytes stay in the foreground web view. Only managed speech
uses the Local Service for cues. The dispatcher, trusted container and
SDK bind delivery to the requesting document. The
camera tool stores no photos, sends no media to a provider and exposes no
device IDs, tracks or stream handles to App code. Once delivered, the App
can process the stills under its existing storage and sharing rules.

At most four JPEGs of 1 MiB each with a longest side of 1600 pixels may be
returned. The host fails the batch if it cannot meet the bounds. The SDK
does not advertise this method in author preview, inline views or phone
views. Older installers reject the new capability. The development host and
matching SDK must ship together before authors target a published release.

## Optional camera guidance in SDK 1.20

This extends the per-utterance review in ADR 0079 for a single camera
sequence. A declared and granted `speech.speak` capability and the user's
Start action in the camera dialog cover just the bounded cues and countdown
for that session. Cove checks speech separately and offers a silent path.
The host uses a matching local voice and the existing exclusive playback
mechanism. Unavailable speech must never block the shutter or initiate
a download. Cancelling the sequence stops its speech. Camera sounds can
be disabled independently of guidance.

Optional effects animate on a separate preview canvas and respect reduced
motion. The host still returns clean stills, which lets the App change or
remove an effect before printing. These fields add no media to service RPCs.

## On-device face effects and managed voices in SDK 1.21

The camera dialog discloses requested face effects before Start. Only
active effects load the bundled YuNet detector. Its short-lived positions
drive preview art for up to two people. There is no identity matching,
stored profile, tracking RPC or extension to the still photo result.

In addition to the device voice, the user may choose an installed local
speech model or an assigned voice role. The requesting App can express
a preference but cannot enumerate models through camera capture. With
both grants and explicit camera review, the host may submit a bounded
cue or countdown to the Local Service's managed speech path. Model
selection is checked against the local registry, role and language.
This extends the device-only guidance decision above. If synthesis fails
or runs late, the device voice can take over only after Cove rechecks both
grants and the App revision and reads the saved speech volume. A refusal
or muted volume silences guidance. Queued numbers expire at their countdown
boundary. Speech cannot delay capture. Cancellation or loss of camera
permission ends the session.

## Local portrait preview in SDK 1.22

An App may offer two sets of four portrait strengths and a fixed-size
background pixel array. The host accepts no background URLs. It computes
the person mask and face adjustments in the active web view. The review
discloses that the App still receives the original background. The host
returns neither facial coordinates nor person masks.

This extends the Start-only flow. **Adjust first** optionally opens a live
preview with local sliders, without capture or speech, for up to 40 seconds
within the existing overall deadline. The user must still select **Start**
to capture. Only this path returns the manually chosen strength arrays
alongside the original JPEGs. The single-action Start path is unchanged.
Cancelling or losing focus during adjustment releases the camera and
delivers no photos or settings.
