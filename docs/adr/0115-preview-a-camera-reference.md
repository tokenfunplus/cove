# Preview an App reference in the trusted camera

This extends [Mac camera capture](0109-capture-foreground-mini-app-photos.md),
[paired phone review](0111-review-one-photo-on-a-paired-phone.md) and
[live preview options](0112-preview-and-review-camera-looks.md).

An animator can use a previously approved exposure to align the next
shot before pressing the shutter. A compatible camera context advertises
`cameraReference`. The installed App supplies a complete local RGBA byte
array, a width and height of 1 to 640 pixels each, and an opacity of 1 to
90 percent. The host validates the bounds. The preview accepts no URLs,
file paths, HTML or scripts. The static guide stays inside the picture.
The user can hide it. All interactive controls remain outside the guide.

The existing foreground checks and camera grants still apply. As with
looks, Mac users must open the camera and then start the sequence.
Paired phones require support at both ends and the camera grant for that
copy and channel. The reference travels through the local document port.
Phone users still review the original photos before sharing, and saving
to the Mac remains a separate action. Older hosts omit the new flag.

Only the trusted host renders the live preview. The encoder samples
the camera directly. No reference pixels enter any captured image,
review thumbnail, model prompt, network request or Local Service
authorization check. The host retains no guide after the session ends.
