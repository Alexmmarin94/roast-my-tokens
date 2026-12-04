# Installing RoastMyTokens on a Mac

The universal disk image opens on Apple silicon and Intel Macs running macOS 13 or later. Open the DMG, drag the app onto **Applications**, eject the image, then launch RoastMyTokens from **Applications**. If Finder asks about an existing copy, quit RoastMyTokens before replacing it. The app stores your settings and usage history in your user Library. [Download the Mac disk image](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest/download/RoastMyTokens-mac-universal.dmg)

## What the first-open message means

| What your Mac says | What to do |
| --- | --- |
| The app was downloaded from the internet. | Confirm **Open** if the download came from the project release. |
| Apple cannot verify the developer or check the app for malicious software. | Check the signing status in the release notes. For an ad-hoc release you trust, attempt to open it once, choose **Done**, open **System Settings → Privacy & Security**, find the entry for RoastMyTokens, then choose **Open Anyway** and confirm. A managed Mac may require an administrator. |
| The app is damaged and should be moved to the Trash. | Discard the old v0.3.0 app and ZIP. Download the current DMG from the project, verify the file as described below, and copy it to Applications again. If a matching download still gives this message, stop and report the release version, your macOS version, and the exact message. |

An ad-hoc signature lets macOS verify that the packaged files are intact. A Developer ID signature identifies the publisher, and notarization lets Gatekeeper verify Apple's ticket. The release page lists the status for that specific build. [Apple’s first-open guide](https://support.apple.com/en-us/102445)

## Check a download

From the folder containing the DMG, run the following command and compare the entire hash with the DMG entry in **SHA256SUMS.txt** on the same release. If they differ, discard the download. [Release files and checksums](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest)

```sh
shasum -a 256 RoastMyTokens-mac-universal.dmg
```

## Build the app on your Mac

With Node.js 24.12 or later installed, download and unpack **Source code (zip)** from the release. In Terminal, open the unpacked project folder and run the following commands. Finder will reveal the locally built app. Drag it into **Applications** and open it there.

```sh
npm ci
npm run mac:app
```

## Publishing a notarized build

The **Desktop downloads** workflow accepts these repository Actions secrets. Enter them in **Settings → Secrets and variables → Actions**.

| Secret | Value |
| --- | --- |
| `CSC_LINK` | Base64-encoded password-protected PKCS#12 (.p12) containing a **Developer ID Application** certificate and its private key. |
| `CSC_KEY_PASSWORD` | Password for the .p12 file. |
| `APPLE_ID` | Apple account authorized to submit software for the developer team. |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for notarization. |
| `APPLE_TEAM_ID` | Developer team ID associated with the certificate. |

The workflow signs the app with hardened runtime, notarizes it, and staples its ticket before creating the DMG. It also signs, notarizes and staples the disk image. Separate Apple silicon and Intel jobs check the downloaded image, copy the app, verify its signatures, assess a quarantined copy, and open the installed dashboard. The notarized release path requires a Gatekeeper acceptance and a valid stapled ticket for both the app and the disk image.

With all five secrets absent, the workflow builds an ad-hoc release and labels it in the release notes. A partial configuration or a failed notarization stops publication. [Apple’s Developer ID guide](https://developer.apple.com/developer-id/)
