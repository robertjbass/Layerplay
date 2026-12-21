# Layerplay

A multitrack guitar looper for iPhone, Android and the web. The first version uses React Native, TypeScript and Expo SDK 58. [The earlier plan](LOOPER-PLAN.md) outlines future development, including a dedicated native engine.

## Install the Android beta

Open [Layerplay Android releases](https://github.com/robertjbass/Layerplay-Releases/releases) on your Android phone. No sign-in is required. Open the newest beta and download **Layerplay-Beta.apk** under **Assets**. Install over your existing beta to keep your projects. Allow microphone access when you record. The installed app works offline.

**Upgrading from Beta 1 or 2?** Install the latest beta manually once. The earlier versions cannot discover the public feed.

Starting with Beta 3, stop playback and open **Audio settings → Check for updates**. Tap **Download & install** when a newer release appears. If Android asks you to allow this source, grant permission and return to Layerplay to retry. Android asks for confirmation before it updates the app. The installer checks the checksum, Android package, version and signing certificate. The update check uses GitHub’s public releases API without credentials. From Beta 4 onward, reopen **Audio settings** after installation to confirm the installed beta number and full version.

## Play a loop

Layerplay opens in **Freeform**. [See the performance screen](docs/performance-preview.png). Tap **Record**, wait for four clicks, play a phrase, then tap **Finish**. Your phrase repeats. Tap **Layer** to play another part and **Finish** to keep it. Use the speaker button beside each track to mute it. The main button stays in place when the track list scrolls.

Tap the sliders in the upper right, then choose a **Performance layout** in **Audio settings**. [Studio](docs/performance-preview.png) opens by default with the large dial first. [Mixer](docs/mixer-preview.png) puts the waveforms and beat ruler first, with a smaller dial. Choose **Dark** or **Light** beneath the layout. Studio starts dark and Mixer starts light. Each remembers its own color mode on this device across projects. You can switch while playing or paused. Both layouts use the same tracks, controls and timing.

The active track displays a [rolling waveform](docs/layering-preview.png) from the microphone during recording. Layerplay requests that the display stay awake through count-in, recording, layering, trim preview and playback. Pause or stop to release the request. Keep the app in the foreground. Locking the phone manually or switching apps can still interrupt a take.

**Pause** holds the playhead while you change levels or mutes. **Resume** continues at that position. **Stop** resets playback to the start.

### Customize the session

1. Open Layerplay Beta on your phone or use the browser preview on localhost. For development previews, see [Local development](#local-development).
2. Connect an interface before recording, or try the built-in microphone. Tap the sliders in the top right for **Audio settings**, then **Find audio devices** where available. Allow microphone access. Expo Go on Android uses the system recording route.
3. Tap the mode or tempo to open [Loop setup](docs/setup-preview.png). The separate metronome button cycles **Off → Visual → Audio → Off** before a take or during playback. During recording it locks until you finish or cancel. For **Preset**, pick a tempo and one, two or four bars. For **Freeform**, see the live controls below. The default two bars at 96 BPM last five seconds. The tempo and length lock when you have a take.
4. New loops start in **Visual** mode. After the count-in, the beat pulses silently. **Audio** keeps that pulse and adds your chosen sound during rehearsal and recording. Tap **Play** to rehearse before recording. Stop playback to change tempo or length. **Off** removes the ongoing pulse and click. Once you have a take, playback shows loop progress without a metronome. Trim preview and WAV export also omit the live click. A click captured by the microphone will still be audible.
5. **4-beat count-in** starts on in both Freeform and Preset. Tap **Record** and play after four audible and visual beats, even with the metronome set to Off. Tap the **Count-in** control above the dial to toggle it before the first take or a later layer. With count-in on, tapping **Layer** stops the current playback, counts four beats and restarts the loop from the beginning. Switch it off to join mid-loop. **Layer immediately** goes straight into the next track without counting twice. The app remembers each mode’s count-in setting separately.
6. Preset starts with one track. Tap **Add track** to create and arm a new one, then tap **Record**. Use the cross to remove an empty track. Clear all returns the session to one empty track.
7. Tap a recorded waveform or track number to open trim, volume, replace and clear. Tap an empty track to arm it. **Undo** restores the last take or clear. Adjust the recording offset in settings if new takes consistently land late.
8. Tap **Export** to share or download one cycle of the audible mix as a mono 48 kHz, 16-bit WAV. Wait for **Saved** before closing the app. Export creates a separate mix for sharing.

### My Loops

Finish a take to save it automatically. [The folder button](docs/library-preview.png) opens **My Loops** and stops playback. The first launch with saved sessions offers [Resume last loop](docs/resume-preview.png), **Start new** or **Browse all loops**. Reopening a loop starts with playback stopped. Tap a title to open it, or use the three dots to rename, duplicate or delete. Delete requires confirmation. Start new and Clear all leave the last saved loop in the library.

- Track order, original audio, any bleed-reduced version, non-destructive trim, volume, mute, tempo, metronome, count-in, recording mode and layer transition are saved. Undo history, the running playhead, in-progress takes, device routing, calibration offsets and voice permission state are temporary.
- Wait for **Saved** before closing. If saving fails, free space and tap **Retry**. Export an important mix while you still have the performance available. A WAV contains the audible mix and cannot restore individual tracks.
- Storage is local to this app installation or browser origin. An Expo Go preview, a standalone phone app and a browser each have separate libraries. Uninstalling the app, clearing site data or browser storage eviction can remove sessions. No Layerplay account or cloud sync is involved.

#### Local format

Each loop has a version 1 JSON manifest that points to immutable 48 kHz mono Float32 PCM files. The phone uses the app's documents directory. The web version stores equivalent records in IndexedDB. A save writes new audio first, publishes a new manifest, then retires the previous manifest and unused audio. The library loads only metadata until a loop opens. Trim and mixer edits reuse existing recordings. Duplicates have their own audio. One minute uses about 11.5 MB per track before any additional cleaned copy.

### Find the beat

Before recording, tap the BPM in the top row. In **Loop setup**, tap the tempo number to type a value from 60 to 180 BPM, or press **Tap tempo** on several beats to average the last four intervals. Pause for more than a second to start a new pattern. Use **−** and **+** for single-BPM adjustments. **Preview** plays four beats. Changing BPM during the preview restarts it at the new tempo. Closing setup stops the preview. Your recording metronome setting stays unchanged.

In **Loop setup → Audio**, choose **Click** or [**Bass**](docs/bass-preview.png). Bass plays a low quarter note on each beat, with a stronger first beat. Select any of the twelve pitches, starting with A. The selected note also plays during the count-in and tempo preview in Audio mode. Click remains the default. Adjust **Metronome volume** from 0% to 300% in 25% steps. Use **Preview** to hear the level. This controls the count-in, rehearsal and recording guide. Calibration uses its own reference level. The loop stores your sound and volume. Normal playback and export use the recorded tracks alone.

During count-in and your first Freeform take the pointer covers one bar per turn. After the first take a turn represents the entire loop. During rehearsal and recording with **Visual** or **Audio** on, an inner ring pulses every beat, with a stronger accent on beat one. [The numbers](docs/beat-preview.png) cycle around the button every bar, starting with 1 at the top, 2 on the right, 3 at the bottom and 4 on the left. The count restarts when the loop wraps, even for partial bars. Reduced motion keeps the active number steady.

### Freeform performance

Before recording, use **Loop setup** to change the transition, metronome and optional four-beat count-in. The first phrase runs until **Finish**, even if the metronome goes around many times. The elapsed time sets the loop without rounding to beats. Use **Clear all** after exporting to change modes.

| After the first loop | First press of Finish | Following presses |
| --- | --- | --- |
| **Play first** (default) | Play the phrase repeatedly. | Tap **Layer** at any point to start adding a part. Tap **Finish** to keep it and return to playback. |
| **Layer immediately** | Play the phrase and start capturing the second track automatically. | Tap **Finish** to keep that track. Use **Layer** to add more. |

### Choose what happens at the loop boundary

Once you have a phrase, tap the [green button above the dial](docs/layering-preview.png) to cycle through the following options. You can switch during a layer. The choice takes effect at the next loop boundary. It is independent of the transition from the very first Freeform phrase.

| Button | What happens when the backing repeats |
| --- | --- |
| **Play only** | Keep the completed layer and continue playback with recording off. This is the Preset default. |
| **Overdub** | Keep adding performances to the same track. This is the Freeform default. |
| **New track** | Record the next pass on a separate track. Empty tracks are reused before another is added. |

A manually triggered count-in runs once. **Finish** keeps the partial pass and goes back to playback. **Cancel** drops the current partial pass. Completed passes save as you go. **Undo** after an overdub removes the grouped overdub. A new-track pass can be muted or undone separately. In Preset, use **Add track** to arm a new layer. Explicitly replacing an existing take still records once.

With a count-in on the first Freeform take, a positive recording offset now moves the start while keeping Finish at the tap. Without a manual offset, Layerplay looks for a distinct first note after a short quiet lead (30–350 ms, less than a beat). It only adjusts automatically if the first note and Finish agree within 35 ms on a whole number of beats. This can mistake a deliberate short rest for latency. **Trim → Full loop** restores the original. For an existing take with a clear short gap, try **Trim → Start at first note → Hear join** before applying. If the guitar keeps landing late, calibrate with the same headphones.

Use wired headphones or interface monitoring. Freeform skips the extra speaker-bleed listening pass. Trim opens from track details and starts in Fine mode.

Freeform is limited by available memory and recording storage. It is intended for short musical phrases. When the platform makes live PCM available, Layer immediately keeps the microphone running through the handoff. If a device requires a finalized WAV, the capture restarts for the new layer, which may introduce a gap. The browser tests verify both transitions with synthetic input. Check timing on the intended phone before using it live.

### Trim a take

Tap the recorded track and choose **Trim loop**. Tap the waveform or drag the time slider to place the cursor silently. Press **Play** to listen from there. **Pause** holds the position, and the square **Stop** button returns to the selection start. Scrubbing never changes the selection. Dragging the waveform while zoomed pans the view. [Play](docs/trim-preview.png) repeats your selection. **Hear join** begins near the end so you can hear it wrap around. If the entire mix is muted or turned down, preview temporarily solos this track. **Apply trim** commits the selection. Closing without applying discards the draft.

- If a Freeform selection runs slightly past a full 4/4 bar, [**Smooth to bar**](docs/smooth-preview.png) offers to fade the extra audio over the opening. The suggested length uses the selected tempo and start point. The overage must be at most one beat and no more than half a second. At 96 BPM, a 30.21-second take can repeat every 30 seconds with a 210 ms overlap. Use **Hear join** to compare before applying. Moving a trim point clears the overlap.
- Tap **Start** or **End**, then use **+** and **−** to [zoom up to 32×](docs/trim-zoom.png). Drag the waveform to pan or tap **Fit** to see the whole recording. Zoom does not change the trim points.
- Drag the upper start handle or lower end handle. **Fine** leaves the handles off-grid. Its arrows move 10 ms at 1× and 2×, 5 ms at 4× and 1 ms at 8× or higher. **Beat** moves to the tempo grid. **Note** follows detected attacks on the displayed track, indicated by dashed lines. Sustained notes, background noise and soft attacks can confuse detection. Use Fine to override it.

The shared loop range affects playback, WAV export and the next recording. This keeps every layer aligned. **Full loop** restores the original range. A layer recorded after trimming has silence outside its recorded section. **Undo** reverses the latest edit. The bar selector describes the original maximum length. Trimming between beats can leave a partial beat before the loop restarts.

### Stop early

In Preset, the selected bar count sets the cutoff for the first take. **Finish** keeps what you played. **Cancel** discards the current take. Finishing the first track early sets the loop length. Finishing another track early leaves silence through the end of the existing loop.

In supported browsers, **Audio settings → Hands-free stop** lets you opt into “stop loop” during recording. This needs an installed US English [local speech recognizer](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally). No cloud fallback or language download is used. The chosen mic must hear the command, so a direct guitar-only input may not work. Speech can end up in the take. Trim the track to remove it.

The native app exposes the **Finish** button for [iPhone Voice Control](https://support.apple.com/guide/iphone/use-voice-control-iph2c21a3c88/27/ios/27) and [Android Voice Access](https://support.google.com/accessibility/android/answer/6151854/). Try “Tap Finish” if enabled. Concurrent microphone use can prevent the system from recognizing the command. The native app has no built-in keyword listener yet.

### Without headphones

**Beta 5 on Android** — Disconnect headphones and USB audio, use the phone mic and speaker, and set the media volume to a moderate level. In **Audio settings** or **Loop setup**, enable **Acoustic Mode**. Leave count-in on. Keep the phone still and stay quiet through a brief soft noise and four beats, then play. The sound check lasts 600 ms and runs once per manually counted take. It is excluded from your loop. Playback is reduced while recording and returns to normal afterward.

Try a first rhythm and then a second layer. Mute the rhythm and listen to the second layer alone. Toggle Acoustic Mode off to compare with the original, then turn it back on before layering or exporting. The setting is saved with the loop. Existing recordings without a cleaned copy cannot be repaired by toggling it.

This experimental filter models the speaker path at the start of each take, including the metronome and continuous overdubs. Immediate handoffs and uncounted starts skip the test sound and rely on matching the backing, so the first notes may have more spill. Moving the phone, changing volume, distortion, or strong room reflections can defeat cancellation. Use headphones with the mode off for maximum isolation. The paired recordings use additional local storage.

On other platforms in Preset, open **Loop setup** and turn on **Reduce speaker bleed** before adding a layer. Stay quiet during the listening pass. The optional four-beat count follows, then the display says **Play now**. The phone records the sound of its own speaker through the mic, then compares that with the next pass. Keep the phone still and leave the volume alone. Switch the setting off to hear the untreated takes. It cannot retroactively clean a take that lacks a reference.

This experimental approach estimates a small time shift and gain and subtracts a matching reference. It skips weak matches. Changes in the room, automatic gain, clipping and playing during the listening pass can all affect the result. Use headphones or an interface with direct monitoring when possible.

### Choose a route and calibrate timing

Open **Audio settings → Find audio devices** after connecting your equipment. Scanning or changing a route stops playback. Pick **Record from** and **Play through** separately. The check marks show preferences. Check **Last detected** for the devices the app could verify. A mismatch produces a warning and stops calibration. Live takes continue so you can keep the performance. Some systems expose only the default route.

- **Expo Go** supports calibration and manual offset. iPhone offers a microphone picker. Android uses the system input. Both use system playback. The phone can switch to a headset microphone when recording starts.
- **Installed iOS build** — choose the built-in mic and **Bluetooth stereo**, then choose your earbuds in the system picker. This requests [stereo Bluetooth output](https://developer.apple.com/documentation/avfaudio/avaudiosession/categoryoptions-swift.struct/allowbluetootha2dp) without the hands-free profile. To use the headset mic instead, choose System default playback first. Phone speaker can force the built-in mic.
- **Installed Android build** — choose a phone or interface input and the desired output. [Android routes](https://developer.android.com/reference/android/media/AudioRouting) are preferences. The app checks active streams. Some phones may decline a Bluetooth or USB combination.
- **Web** — output selection needs [AudioContext.setSinkId](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId) support, a secure context and browser permission. Otherwise use the system playback selector.

[Start calibration](docs/calibration-preview.png) plays four listening clicks and eight playing clicks at 75 BPM. Stay quiet for the first four. Play a short muted note with each of the next eight clicks, following sound over the visual count. The app checks for repeated click leakage, then looks for at least five consistent note attacks. It reports a median suggestion in 5 ms steps. Tap **Apply** or **Try again**. Cancel or close settings to stop. Calibration audio is discarded and existing tracks stay intact.

A positive offset advances late takes. A negative one delays early takes. The estimate includes playing habits and device delay. It cannot make Bluetooth playback arrive sooner. A Freeform first phrase without a click keeps its original attack. Adjustments are remembered for each selected pair until reload. System default and Bluetooth stereo are route choices that can each represent multiple physical devices. Recalibrate after reconnecting or changing accessories.

### Device limits

- Pair wireless accessories first. The OS decides which inputs and combinations are available. Headset microphones may reduce playback quality.
- For a pickup, use a USB audio interface with an instrument input. The app takes a single mono source. No software monitoring or amplifier effects are applied.
- All takes share a single frame length. A prepared WAV supplies the mobile count-in and backing. Playback is rendered as a single loop. There can be a pause when committing a take or changing the mix. Each track holds one take. The MVP cannot guarantee gapless live performance on every device.
- Web capture uses an AudioWorklet. Native capture uses Expo’s iOS PCM recorder and Android PCM stream in Expo Go. The installed Android build uses AudioRecord and AudioTrack for device selection. Recording, mixing and export run locally. No account, cloud storage or upload service is part of the app.

## Local development

Use Node 24 (see `.nvmrc`) and npm. The lockfile pins dependencies. No account keys or environment file are required to run the looper locally.

```sh
npm ci
npm start -- --go --lan
```

Scan the terminal QR with the iPhone Camera or the Android Expo Go scanner. Use only a trusted network. The QR depends on the computer's address and the running server. If Expo Go reports an SDK mismatch, use an SDK 58 compatible client or a development build. See [Expo's guidance](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/).

For desktop web, run `npm run web` and open the localhost address. A phone browser on a plain HTTP LAN address generally [cannot request a microphone](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). Use the native client on the phone.

For native routing, use a [custom Expo build](https://docs.expo.dev/develop/development-builds/introduction/) with the local module under `modules/layerplay-routing`. Use `npx expo run:ios --device` with Xcode and signing, or `npx expo run:android --device` with Android SDK and JDK installed. Rebuild the app when changing native code. JavaScript bundles alone cannot install the module. The Android beta workflow compiles the local module. Test input selection, playback and latency on real phones. The iOS routing path still needs native build and device validation.

## Checks

- `npm run typecheck` and `npm test` check types, frame math, speaker subtraction, capture bounds, mix controls, rate conversion and WAV encoding.
- `npm run bundle` generates iOS and Android JavaScript bundles and the static web build. Phone binaries and signing are separate.
- Serve the exported site with `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist`. In another terminal run `npm run test:browser` with Chrome installed. The tests exercise both loop modes, calibrate against synthetic plucks with a known 175 ms delay, and compare WAV exports before and after a full browser reload. They use synthetic microphone audio, a simulated local speech recognizer for the voice command, and muted output.
- Physical acceptance checks remain open. Record a loop, wait for Saved, force-quit, reopen and compare the restored tracks and WAV export. Record attacks against a downbeat with the mic, USB and any available Bluetooth mic. Listen for drift and latency. Compare the raw and reduced tracks with a stationary phone speaker. Try disconnecting the device and confirm recovery before relying on it live.

## Name

As of December 20, 2026, US [Apple](https://itunes.apple.com/search?term=Layerplay&entity=software&country=us&limit=100) and [Google Play](https://play.google.com/store/search?q=Layerplay&c=apps&hl=en_US&gl=US) searches showed no exact Layerplay app title. [LayerPlay](https://www.layerplay.com/) is used by an existing décor business. The name and package IDs are provisional. No name has been reserved or legally cleared.

## Android beta distribution

The source repository stays private. [Layerplay-Releases](https://github.com/robertjbass/Layerplay-Releases) has its own history, public guide and verification workflow. Anyone can download the published binary. Keep secrets and private data out of the app bundle.

Open a pull request to `main` for each change. GitHub Actions type-checks the project, runs the unit tests, builds the web app and runs six browser suites with simulated audio. **Android beta** also supports a manual build for testing. A manual build only uploads a private Actions artifact. Neither workflow submits to an app store.

### Publish a new beta

1. Set the next version in `src/updates.ts` using the format `0.1.0-beta.N`. Each version is published once. The Android workflow sets a monotonically increasing version code, package ID `app.layerplay.looper.beta` and the beta-only installation permission. Keep the same signing identity for in-place updates.
2. Run the checks above and validate a manual native build before merging. Merging into `main` triggers the signed build. If the version has no public tag or pending upload, a separate runner checks out only the public repository and sends the APK and checksum to an incoming branch. The Git transport requires each APK to be smaller than 100 MB.
3. The public workflow verifies the package name, certificate, version and checksum. It tags the public guide, creates a prerelease with the signed APK and removes its temporary branch after verifying the uploaded checksum. Check both workflows and confirm the public download works while signed out.
4. If publication fails, inspect the public workflow. Retry the failed job only after confirming whether the tag or release already exists. Never overwrite a published version. For a corrected build, bump the version.

The private Actions secrets are `ANDROID_BETA_KEYSTORE` for signing and `LAYERPLAY_RELEASES_DEPLOY_KEY` for pushing to the public distribution repository only. To rotate the latter, register a new write-enabled deploy key on the public repository, replace the private Actions secret, then revoke the old key. No personal GitHub token is used in the app or stored for publishing.

Keep the beta keystore backed up securely outside the working tree. Never commit credentials, generated binaries or recordings. Native project folders at the repository root are regenerated by Expo. The Kotlin and Swift source under `modules/layerplay-routing` belongs in Git.
