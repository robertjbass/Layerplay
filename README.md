# Layerplay

A multitrack guitar looper for iPhone, Android and the web. The first version uses React Native, TypeScript and Expo SDK 58. [The earlier plan](LOOPER-PLAN.md) outlines future development, including a dedicated native engine.

## Play a loop

Layerplay opens in **Freeform**. [See the performance screen](docs/performance-preview.png). Tap **Record**, wait for four clicks, play a phrase, then tap **Finish**. Your phrase repeats. Tap **Layer** to play another part and **Finish** to keep it. Use the speaker button beside each track to mute it. The main button stays in place when the track list scrolls.

The active track displays a [rolling waveform](docs/layering-preview.png) from the microphone during recording. Layerplay requests that the display stay awake through count-in, recording and layering. Finishing or canceling releases that request. Keep the app in the foreground. Locking the phone manually or switching apps can still interrupt a take.

**Pause** holds the playhead while you change levels or mutes. **Resume** continues at that position. **Stop** resets playback to the start.

### Customize the session

1. Open the project in a compatible Expo Go client on the same Wi-Fi as the development computer. For a desktop mic, use the browser preview on localhost.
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

In **Loop setup → Audio**, choose **Click** or [**Bass**](docs/bass-preview.png). Bass plays a low quarter note on each beat, with a stronger first beat. Select any of the twelve pitches, starting with A. The selected note also plays during the count-in and tempo preview in Audio mode. Click remains the default. The loop stores your sound choice. Normal playback and export use the recorded tracks alone.

During count-in and your first Freeform take the pointer covers one bar per turn. After the first take a turn represents the entire loop. During rehearsal and recording with **Visual** or **Audio** on, an inner ring pulses every beat, with a stronger accent on beat one. [The numbers](docs/beat-preview.png) cycle around the button every bar, starting with 1 at the top, 2 on the right, 3 at the bottom and 4 on the left. The count restarts when the loop wraps, even for partial bars. Reduced motion keeps the active number steady.

### Freeform performance

Before recording, use **Loop setup** to change the transition, metronome and optional four-beat count-in. The first phrase runs until **Finish**, even if the metronome goes around many times. The elapsed time sets the loop without rounding to beats. Use **Clear all** after exporting to change modes.

| After the first loop | First press of Finish | Following presses |
| --- | --- | --- |
| **Play first** (default) | Play the phrase repeatedly. | Tap **Layer** at any point to start adding a part. Tap **Finish** to keep it and return to playback. |
| **Layer immediately** | Play the phrase and start capturing the second track automatically. | Tap **Finish** to keep that track. Use **Layer** to add more. |

The first loop sets the timing for every layer. If you play across the end, recording wraps to the beginning. Several passes recorded before the next **Finish** combine into one new track, audible after committing it. You can mute it or undo it independently. The next available empty track is reused before creating another. Use wired headphones or interface monitoring. Freeform skips the extra speaker-bleed listening pass. Trim opens from track details and starts in Fine mode.

Freeform is limited by available memory and recording storage. It is intended for short musical phrases. When the platform makes live PCM available, Layer immediately keeps the microphone running through the handoff. If a device requires a finalized WAV, the capture restarts for the new layer, which may introduce a gap. The browser tests verify both transitions with synthetic input. Check timing on the intended phone before using it live.

### Trim a take

Tap the recorded track and choose **Trim loop**. [Play](docs/trim-preview.png) repeats your selection. **Hear join** begins near the end so you can hear it wrap around. If the entire mix is muted or turned down, preview temporarily solos this track. **Apply trim** commits the selection. Closing without applying discards the draft.

- If a Freeform selection runs slightly past a full 4/4 bar, [**Smooth to bar**](docs/smooth-preview.png) offers to fade the extra audio over the opening. The suggested length uses the selected tempo and start point. The overage must be at most one beat and no more than half a second. At 96 BPM, a 30.21-second take can repeat every 30 seconds with a 210 ms overlap. Use **Hear join** to compare before applying. Moving a trim point clears the overlap.
- Tap **Start** or **End**, then use **+** and **−** to [zoom up to 32×](docs/trim-zoom.png). Drag the waveform to pan or tap **Fit** to see the whole recording. Zoom does not change the trim points.
- Drag the upper start handle or lower end handle. **Fine** leaves the handles off-grid. Its arrows move 10 ms at 1× and 2×, 5 ms at 4× and 1 ms at 8× or higher. **Beat** moves to the tempo grid. **Note** follows detected attacks on the displayed track, indicated by dashed lines. Sustained notes, background noise and soft attacks can confuse detection. Use Fine to override it.

The shared loop range affects playback, WAV export and the next recording. This keeps every layer aligned. **Full loop** restores the original range. A layer recorded after trimming has silence outside its recorded section. **Undo** reverses the latest edit. The bar selector describes the original maximum length. Trimming between beats can leave a partial beat before the loop restarts.

### Stop early

In Preset, the selected bar count is the automatic cutoff. **Finish** keeps what you played. **Cancel** discards the current take. Finishing the first track early sets the loop length. Finishing another track early leaves silence through the end of the existing loop.

In supported browsers, **Audio settings → Hands-free stop** lets you opt into “stop loop” during recording. This needs an installed US English [local speech recognizer](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally). No cloud fallback or language download is used. The chosen mic must hear the command, so a direct guitar-only input may not work. Speech can end up in the take. Trim the track to remove it.

The native app exposes the **Finish** button for [iPhone Voice Control](https://support.apple.com/guide/iphone/use-voice-control-iph2c21a3c88/27/ios/27) and [Android Voice Access](https://support.google.com/accessibility/android/answer/6151854/). Try “Tap Finish” if enabled. Concurrent microphone use can prevent the system from recognizing the command. The native app has no built-in keyword listener yet.

### Without headphones

In Preset, open **Loop setup** and turn on **Reduce speaker bleed** before adding a layer. Stay quiet during the listening pass. The optional four-beat count follows, then the display says **Play now**. The phone records the sound of its own speaker through the mic, then compares that with the next pass. Keep the phone still and leave the volume alone. Switch the setting off to hear the untreated takes. It cannot retroactively clean a take that lacks a reference.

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

## Run again

Use a current Node version with TypeScript stripping support (tested with Node 25). From this folder run `npm ci` on a fresh checkout, then `npm start -- --go --lan`. Scan the terminal QR with the iPhone Camera or the Android Expo Go scanner. Use only a trusted network. The QR depends on the computer's address and the running server. If Expo Go reports an SDK mismatch, use an SDK 58 compatible client or a development build. See [Expo's guidance](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/).

For desktop web, run `npm run web` and open the localhost address. A phone browser on a plain HTTP LAN address generally [cannot request a microphone](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). Use the native client on the phone.

For native routing, use a [custom Expo build](https://docs.expo.dev/develop/development-builds/introduction/) with the local module under `modules/layerplay-routing`. Use `npx expo run:ios --device` with Xcode and signing, or `npx expo run:android --device` with Android SDK and JDK installed. Rebuild the app when changing native code. JavaScript bundles alone cannot install the module. Both native routing paths still need compilation and testing with real devices.

## Checks

- `npm run typecheck` and `npm test` check types, frame math, speaker subtraction, capture bounds, mix controls, rate conversion and WAV encoding.
- `npm run bundle` generates iOS and Android JavaScript bundles and the static web build. Phone binaries and signing are separate.
- Serve the exported site with `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist`. In another terminal run `npm run test:browser` with Chrome installed. The tests exercise both loop modes, calibrate against synthetic plucks with a known 175 ms delay, and compare WAV exports before and after a full browser reload. They use synthetic microphone audio, a simulated local speech recognizer for the voice command, and muted output.
- Physical acceptance checks remain open. Record a loop, wait for Saved, force-quit, reopen and compare the restored tracks and WAV export. Record attacks against a downbeat with the mic, USB and any available Bluetooth mic. Listen for drift and latency. Compare the raw and reduced tracks with a stationary phone speaker. Try disconnecting the device and confirm recovery before relying on it live.

## Name

As of December 20, 2026, US [Apple](https://itunes.apple.com/search?term=Layerplay&entity=software&country=us&limit=100) and [Google Play](https://play.google.com/store/search?q=Layerplay&c=apps&hl=en_US&gl=US) searches showed no exact Layerplay app title. [LayerPlay](https://www.layerplay.com/) is used by an existing décor business. The name and package IDs are provisional. No name has been reserved or legally cleared.

## Private Android beta

Open a pull request to `main` for each change. GitHub Actions type-checks the project, runs the unit tests, builds the web app and runs the six browser suites with simulated audio. These checks do not exercise a physical phone.

Every push to `main` builds a signed APK for ARM Android phones. You can also run **Android beta** manually from Actions. Download the **Layerplay-Android-Beta** artifact from a successful run, unzip it and open **Layerplay-Beta.apk** on your phone. For a tagged private prerelease, download the APK directly from its GitHub release page while signed in. The beta does not require Expo Go or a development server.

The beta uses `app.layerplay.looper.beta` and separate storage. Export important mixes in Expo Go before switching. Install updates over the existing beta to keep local sessions. Uninstalling deletes local data. The test signing key is stored as the repository secret `ANDROID_BETA_KEYSTORE`. Keep the original key for updates and use a separate signing identity for production. Neither workflow submits to a public store.
