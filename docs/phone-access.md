# Phone access preview

The Mac runs local models and stores each Mini App's data. The phone uses its camera and browser. Choose how the browser gets the pairing page before showing a QR code. Both modes require approval on the Mac. Some features, including paired Shortcut transfers, require Local HTTPS.

## Connect

1. Join Wi-Fi that permits direct communication. Keep the Mac awake and unlocked. Install a managed chat model for Chat. Some Mini Apps prepare their databases at installation. If a copy is missing or needs an upgrade, open it on the Mac and finish setup before creating the invitation.
2. Choose **Pair a Phone…** from the Mac menu. Select **Standard** for setup through the Cove website or **Local HTTPS** for a page served by this Mac. For Local HTTPS, [set up the certificate](#local-https) first. Choose **Show QR Code**. Keep the code private. It expires in two minutes. **Refresh QR Code** cancels the old invitation.
3. Scan with the phone camera. Verify the site, tap **Connect** and allow local network access if prompted. Reject any browser certificate warning.
4. Compare all six digits. Cancel if they differ or the request is unexpected. Choose a local chat model or **Off**. Check individual Mini Apps for read access, or choose **Allow All** for every listed copy and all its available permissions, including **Delete records**. Review the selection and choose **Allow Once**. At least one model or copy must be selected.
5. For Chat, send text up to 8 KiB per turn. Responses display Markdown as they arrive. Links open separately when tapped. **Stop** cancels your current reply. **Mini Apps** opens the approved copies. A single copy opens directly. With multiple copies, use **All Mini Apps** to switch. Use **Full screen** and rotate the phone to play in landscape. **Exit** returns to the same view. On touchscreens, scrollable pages fill the browser viewport to keep taps aligned after scrolling. The address bar may remain visible. Fixed layouts use native full screen when available. Save before switching apps or returning to Chat. For apps with permission to add text to Chat, confirm the draft and review it before sending.
6. Minimize the pairing window to keep using the phone. Closing it ends access. **Stop and Continue on Mac** ends phone access, stops any running answer and opens this chat. A completed chat stays in Mac History.

## What Mini Apps can do

Checking an individual copy grants **read-only** access to its records and saved photos. Select **Add photos and edit records** to allow changes. This reveals **Delete records**. Clearing editing also clears deletion. Editing can overwrite values. Statements or schemas containing REPLACE require deletion permission. The phone cannot delete photos from the copy's photo storage. Disconnect to stop new requests on the Mac, then pair again for a different selection. A phone can still complete a local photo review or start an export until it detects the change. Close the phone page as well if you have the phone. Only approve a phone you trust. Each session starts with no checked copies. **Allow All** has no effect on future installations. When **Mini Apps** is empty, disconnect and scan a fresh code to change the selection.

The phone runs the installed interface in an isolated frame. Changes saved there go directly to the selected Mac database. Reopen a desktop view to see the latest data. Avoid concurrent edits to the same record. If the connection drops during a save, reopen the copy and inspect the record before trying again. Saves are never retried automatically.

The phone supports ordinary database reads, edits and transactions, notices and confirmations. The Mac performs installations, schema changes and recovery. Some desktop features remain unavailable, including general file dialogs, web access and image generation. Apps relying on advanced SQLite features or desktop-only layouts may have limited functionality. Packaged music transfers on demand, so a track may take a few seconds to begin.

### Text generation and voice

Select a copy to see its optional permissions. **Allow All** checks every available tool, even under collapsed copies. Clear individual permissions to narrow access, or click the fully checked box again to clear all Mini Apps. The Chat model stays unchanged.

- **Generate text on this Mac** uses the installed local model shown in the pairing window. The model comes from the copy’s settings or the first active Chat model on the Mac. If this option is missing, grant text generation to the copy and choose a ready local model. Mini App roles that inherit or select the same model can use it. Roles assigned to another model are unavailable on the phone. Phone Mini Apps cannot call cloud providers.
- **Use this Mac’s voice to read aloud on your phone** requires permission to speak and an installed managed speech model. Choose a voice compatible with the app’s language. On the phone, tap **Enable voice** in the app toolbar to allow playback for this view. Use **Mute voice** to stop. This leaves the Mac’s automatic reading preference unchanged.

For Tide, enable both permissions, tap **Enable voice**, then **Start**. Text generation supplies the guidance and the speech model reads each sentence. Breathing and packaged background music also work without either permission. If model settings change, reconnect to review them again.

### Photos, audio and Shortcut transfers

With Beta 28 or later and a compatible phone page, **Phone camera** lets an installed Mini App ask for a photo or a set of three. It works without a model.

1. On your Mac, grant camera access to the installed copy in its Mini App settings. Start a fresh pairing, select the copy and check **Phone camera**. Saving photos on the Mac requires **Add photos and edit records**. **Allow All** selects both permissions when available.
2. Tap the App's photo control on your phone. Check the App name in the review. Choose **Open camera** and allow camera access if prompted. For a single photo, you can also use **Choose photo**.
3. Switch cameras if needed. When the App requests a look, adjust exposure, warmth and zoom in the preview. Press and hold **Hold original** to compare. If supported, **Light** toggles the camera light. Tap **Take photo** or **Take 3 photos**.
4. Check the unfiltered photos. Tap each thumbnail to see it larger. **Retake** starts over and **Cancel** discards the set. **Share photo** or **Share all 3** gives the JPEGs and any preview settings to the named App. It can then use them under its other permissions, including saving them when editing is allowed.

To save a print on your phone, use a compatible App's export control. Check the filename and App in Cove, then choose **Download** or **Share** where available. This requires file saving permission in the installed copy's settings. Once the system share sheet opens, closing Cove's review cannot cancel that transfer. If the review times out or the connection drops, check the destination before retrying.

With a compatible Mini App and browser, both **Standard** and **Local HTTPS** let you review and export a single MP4 or WebM up to 32 MiB. Older pairing pages may offer only still images, PDF or ZIP. If you connected before an update, start a new pairing to load the current page.

[See the phone review screen with a sample image](images/paired-phone-photo-review.png).

If the camera option is missing, check the copy's permissions and pair again. Standard requires a compatible hosted page. Local HTTPS uses the page bundled with this Mac build. If the connection drops during review, reopen the photo control after reconnection.

When a compatible local model is ready, you can enable **Recognize photos**, **Read image text** or **Transcribe audio** for a selected copy. Review the model beside each switch. For transcription, the phone page can record a short clip or accept a recording. It sends audio to the Mac and returns the transcript to the Mini App. Microphone capture requires browser permission. A Mini App can save photos it submits and text it receives.

With **Local HTTPS**, an eligible copy can also offer **Allow five-minute Wi-Fi transfers from Shortcuts**. Pairing alone gives no access to Apple Health. Install and authorize a compatible shortcut on your iPhone separately. Open the transfer dialog in the App, start the transfer and review the receipt before sharing. Cancel if you do not recognize the request. A new arrival requires a fresh review.

## Local HTTPS

The Mac contains the phone page and creates an encrypted connection on demand. No website account, public pairing service, additional software or terminal is required. The Mac and phone must be on the same reachable private IPv4 Wi-Fi network. The internet connection may be offline.

1. Select **Local HTTPS** and allow Keychain access if prompted. The panel shows the Mac's address and the SHA-256 fingerprint of the public trust certificate. This step does not start a listener.
2. On the first use of this certificate, choose **Share…** to send it to your own phone using AirDrop, or **Save Certificate…** to transfer the public `Cove-Local-HTTPS.cer` over a trusted channel. Compare the fingerprint on the phone with the Mac. Only trust a certificate from your own Mac. If you cannot verify it, use Standard.
3. On an iPhone, open the file and install the profile in Settings. Then go to **Settings → General → About → Certificate Trust Settings** and enable trust for the matching Cove certificate. See [Apple's certificate trust guidance](https://support.apple.com/en-us/102390). On Android, search Settings for **Install a certificate**, select **CA certificate** and choose the file. The steps depend on the device. See [Google's certificate guide](https://support.google.com/pixelphone/answer/2844832).
4. Choose **Show QR Code**. Scan the code and check the address before connecting. The Mac selects an available port. If prompted, allow local network access. Do not proceed past a browser certificate warning.

Use the same certificate while its fingerprint remains unchanged. A changed Mac IP address, an expired or nearly expired certificate, or a lost Keychain item requires a new certificate. Choose **Prepare Again** to check the current identity. Remove obsolete certificates from your phone and verify the replacement. Disconnecting ends the session and closes the listener. Remove the trust profile on the phone when you no longer need it.

## Standard

The default site is `https://www.hicove.io`. It requires the corresponding `coveweb` deployment and its mailbox migration. The site loads the web client and exchanges encrypted connection descriptions during setup. Once connected, chat, app resources and app data use the direct data channel. The desktop HTTP listener stays bound to loopback.

### Optional external pairing server

Standard also honors the existing `COVE_PHONE_ORIGIN` override. Local HTTPS ignores this variable and never falls back to a remote origin.

To operate a separate site with an existing certificate, use the optional `scripts/phone-local.mjs` in the matching Cove Web checkout. Both devices must resolve the same HTTPS hostname to the Mac's private Wi-Fi address and trust the certificate for it. Set `COVE_PHONE_ORIGIN` on the Launcher process before starting Cove. Example values below assume an existing certificate and private DNS configuration.

```sh
export COVE_PHONE_ORIGIN=https://cove.home.example:8443
COVE_PHONE_BIND=192.168.1.42 COVE_PHONE_CERT=/path/to/fullchain.pem \
  COVE_PHONE_KEY=/path/to/private-key.pem node scripts/phone-local.mjs
```

In a second terminal, after quitting any existing instance, start the Launcher executable with the same origin.

```sh
COVE_PHONE_ORIGIN=https://cove.home.example:8443 /Applications/Cove.app/Contents/MacOS/Cove
```

Keep the certificate key outside the checkout. The optional local HTTPS server is a separate foreground process. Stop it after use. The Mac's HTTP control port is never the target of this HTTPS origin. A new self-signed certificate is not automatically trusted by phone browsers.

## Recovery

For Standard, check the pairing site and its database migration. For Local HTTPS, check the Wi-Fi address, Keychain access and phone certificate trust. Allow incoming connections for Cove when macOS asks. A scanned code can fail if a guest network isolates clients, the browser denies local network access or the network blocks direct UDP.

After approval, keep the same tab open during a brief interruption. The original channel can recover for up to five minutes. The 15-minute idle limit and two-hour session limit still apply. Check the saved record before retrying an interrupted operation. Locking the Mac, putting it to sleep, changing networks or changing a shared copy's permissions ends access.

For Local HTTPS, reopen pairing on the Mac and show a fresh QR code. The previous tab may offer **Reconnect to Mac** for up to four hours if the address, port and certificate still match. Compare the six digits and approve again. Scan the new code if reconnecting is unavailable, you closed the tab or you restarted Cove.

The preview supports one phone and one optional chat with up to 128 sends. This website can also display the older single-copy, read-only Reading Inbox grant. Install the updated Mac build to grant interactive access. See [phone grants](adr/0095-scope-phone-access-to-one-channel.md) and [local hosting](adr/0096-host-phone-pairing-on-the-mac.md).
