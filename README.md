# Layerplay

A four-track guitar looper for iPhone, Android and the web. The first version uses React Native, TypeScript and Expo SDK 58. [The earlier plan](LOOPER-PLAN.md) outlines future development, including a dedicated native engine.

## Play a loop

1. Open the project in a compatible Expo Go client on the same Wi-Fi as the development computer. For a desktop mic, use the browser preview on localhost.
2. Connect an interface before recording, or try the built-in microphone. On iOS and web, tap the input name at the bottom, then **Find connected inputs**. Allow microphone access. Android uses the system recording route.
3. Pick a tempo and one, two or four bars. The default two bars at 96 BPM last five seconds. The tempo and length lock when you have a take.
4. Tap **Record**. Wait for four clicks and play on the next beat. The app closes the loop and plays the mix. The next empty track is automatically armed. Tap **Record** again to add a second part with a fresh count-in.
5. Tap a track number to select it. The speaker icon mutes that track and the three dots open volume, replace and clear. **Undo** restores the last take or clear. Adjust the recording offset in settings if new takes consistently land late.
6. Tap **Export** to share or download one cycle of the audible mix as a mono 48 kHz, 16-bit WAV. **Export before leaving.** The session lives in memory and is lost on reload or app termination.

### Without headphones

Turn on **Reduce speaker bleed** before adding a layer. After four clicks, stay quiet for one pass of the existing mix and start playing when the display says **Play now**. The phone records the sound of its own speaker through the mic, then compares that with the next pass. Keep the phone still and leave the volume alone. Switch the setting off to hear the untreated takes. It cannot retroactively clean a take that lacks a reference.

This experimental approach estimates a small time shift and gain and subtracts a matching reference. It skips weak matches. Changes in the room, automatic gain, clipping and playing during the listening pass can all affect the result. Use headphones or an interface with direct monitoring when possible.

### Device limits

- A Bluetooth device needs a recording input exposed to the app. Pair it in system settings first. iOS can expose [hands-free microphones](https://developer.apple.com/documentation/avfaudio/avaudiosession/categoryoptions-swift.struct/allowbluetoothhfp). Browser choices depend on the OS and browser. Android currently uses Expo's default mic path. Explicit [Android Bluetooth input routing](https://developer.android.com/develop/connectivity/bluetooth/ble-audio/audio-recording) remains future work. Wireless timing and sound quality vary.
- For a pickup, use a USB audio interface with an instrument input. The app takes a single mono source. No software monitoring or amplifier effects are applied.
- All takes share a single frame length. A prepared WAV supplies the mobile count-in and backing. Playback is rendered as a single loop. There can be a pause when committing a take or changing the mix. Each track holds one take. The MVP does not support continuously punching in, stacking overdubs on the same track, or guaranteed gapless live performance.
- Web capture uses an AudioWorklet. Native capture uses Expo's iOS PCM recorder and Android PCM stream. Recording, mixing and export run locally. No account, cloud storage or upload service is part of the app.

## Run again

Use a current Node version with TypeScript stripping support (tested with Node 25). From this folder run `npm ci` on a fresh checkout, then `npm start -- --go --lan`. Scan the terminal QR with the iPhone Camera or the Android Expo Go scanner. Use only a trusted network. The QR depends on the computer's address and the running server. If Expo Go reports an SDK mismatch, use an SDK 58 compatible client or a development build. See [Expo's guidance](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/).

For desktop web, run `npm run web` and open the localhost address. A phone browser on a plain HTTP LAN address generally [cannot request a microphone](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). Use the native client on the phone.

## Checks

- `npm run typecheck` and `npm test` check types, frame math, speaker subtraction, capture bounds, mix controls, rate conversion and WAV encoding.
- `npm run bundle` generates iOS and Android JavaScript bundles and the static web build. Phone binaries and signing are separate.
- Serve the exported site with `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist`. In another terminal run `npm run test:browser` with Chrome installed. The test uses simulated microphone audio and muted output.
- Physical acceptance checks remain open. Record attacks against a downbeat with the mic, USB and any available Bluetooth mic. Listen for drift and latency. Compare the raw and reduced tracks with a stationary phone speaker. Try disconnecting the device and confirm recovery before relying on it live.

## Name

As of December 20, 2026, US [Apple](https://itunes.apple.com/search?term=Layerplay&entity=software&country=us&limit=100) and [Google Play](https://play.google.com/store/search?q=Layerplay&c=apps&hl=en_US&gl=US) searches showed no exact Layerplay app title. [LayerPlay](https://www.layerplay.com/) is used by an existing décor business. The name and package IDs are provisional. No name has been reserved or legally cleared.
