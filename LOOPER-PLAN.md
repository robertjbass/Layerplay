# A four-track guitar looper for iPhone and Android

Research and proposed build plan · December 20, 2026 · US storefronts

**Recommendation** — Use React Native and TypeScript for the screens, with one native audio engine shared across platforms. Prove two synchronized tracks on real phones before spending time on four-track controls, effects or branding. The biggest unknown is how well each phone and audio connection can keep a new take aligned with what the player heard.

## The first minute of playing

1. Open straight to four tracks. The top strip shows the actual input, headphone output, a level meter and a clipping indicator. Select the phone mic or an available USB input. Strum to check the signal.
2. Choose four bars at 100 BPM in 4/4. Tap the large first track and put both hands on the guitar. A one-bar count-in gives you 2.4 seconds to get ready.
3. Play the rhythm part. After 9.6 seconds, the app closes the loop automatically and plays it back. The click can drop out while a bar indicator keeps moving.
4. Tap track two at any point to arm it for the next cycle. Play a lead line over the rhythm. Track two closes automatically. Mute it to practice the solo or undo it and try again.
5. Save locally. Export one cycle as a WAV mix or export each track starting at the same downbeat for a desktop recording session.

**Scope assumption** — One musician records one mono input at a time. Four tracks can play together. A new track is independently adjustable. An overdub adds a layer to the selected track and shares its controls. Recording two inputs simultaneously would need additional channel mapping, controls and hardware tests.

## Plugging in

| Setup | What the player needs | App behavior |
| --- | --- | --- |
| Acoustic guitar or an amp in the room | Phone mic and preferably wired headphones | Play the loop in the headphones. Leave live mic monitoring off. Show the active mic because plugging in a headset can change it. Speaker playback can leak into each new recording. |
| Electric guitar or an acoustic with a pickup | Standard ¼-inch instrument cable, compatible USB audio interface with a high-impedance instrument input, USB-C data cable and wired headphones plugged into the interface | Use the interface for both capture and playback. Let the user pick input 1 or 2. Center the selected mono signal. Prefer direct monitoring and disable the duplicate software monitor. |
| Guitar cable with a USB-C end | A built-in analog-to-digital converter, suitable instrument input and phone support | A passive adapter cannot digitize a pickup. An active input-only cable is a secondary test case because headphone routing and separate device clocks complicate playback. |

For a compact test unit, the [Fender Link I/O](https://www.fender.com/products/fender-link-i-o) has a direct blend control. The [iRig Pro Duo I/O](https://ikmultimedia.com/en-us/products/irigproduoio) explicitly lists iPhone and Android USB audio support, two instrument inputs, headphone direct monitoring and MIDI. A second input is optional. Test borrowed gear before buying. Check power and routing on each actual phone. [Android USB audio support](https://source.android.com/docs/core/audio/usb) depends on the device and peripheral.

Direct monitoring lets you hear the clean guitar through the interface while the phone plays earlier takes. It won't give you an amp sound or effects from the phone. A player who wants distortion in the recording can use a compatible pedal or modeler before the input. Avoid listening to both the direct and delayed software paths together. [Ableton explains direct monitoring](https://help.ableton.com/hc/en-us/articles/360011924559-How-to-reduce-latency-while-monitoring).

## Why build this one?

[Loopify on Android](https://play.google.com/store/apps/details?id=com.zuidsoft.looper) already offers overdubbing, USB audio and timing calibration. [AudioKit L7 on iOS](https://apps.apple.com/us/app/audiokit-l7-auv3-live-looper/id1485507635) lists 16 tracks, USB interfaces and MIDI control. [Loopy Pro](https://loopypro.com/manual/) is a useful reference for flexible routing and foot controls.

Test a narrower promise with guitarists. Can a new player record chords, add a second part and undo a mistake without opening settings or tapping the screen mid-phrase? Compare the same task on an existing app. Track time to a usable second layer, missed downbeats and requests for help. If setup is the bottleneck, improve the input check before adding features.

## Engineering decision

| Approach | Decision |
| --- | --- |
| React Native plus an existing audio library | A credible short experiment. [React Native Audio API](https://docs.swmansion.com/react-native-audio-api/docs/inputs/audio-recorder/) supports connecting recording to a graph and [audio worklets](https://docs.swmansion.com/react-native-audio-api/docs/worklets/introduction/) can process audio off the main JS thread. Retain it if real-device tests demonstrate stable overdubs, usable timing information, input selection and recovery. |
| React Native plus a shared native engine | Preferred architecture for control over capture timing, memory, undo and calibration. [React Native supports shared C++ modules](https://reactnative.dev/docs/the-new-architecture/pure-cxx-modules). Budget for native build tooling and debugging on both systems. If using Expo, use a [development build](https://docs.expo.dev/develop/development-builds/introduction/). |
| Separate Swift and Kotlin apps | Reasonable if only one platform matters at launch or the team already maintains two apps. Two interfaces would duplicate work and still require the audio tests below. |

### Where each piece runs

- **React Native** owns track controls, setup, accessibility, saving and sharing screens. It requests actions such as “arm track two next cycle” and draws meters from snapshots around 30 times per second. A slow screen redraw must never move a loop boundary.
- **Shared audio core** owns one output frame counter, the click, track buffers, recording offsets, mixing, short fades at joins and undo. Use preallocated buffers and a bounded command queue. Split processing at boundaries inside each callback. Keep file writes, logging, allocation, locks and calls into the UI out of the audio callback.
- **iOS** uses [AVAudioSession playAndRecord](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/playandrecord) and [AVAudioEngine](https://developer.apple.com/documentation/avfaudio/avaudioengine) for input and output. Test [measurement mode](https://developer.apple.com/documentation/avfaudio/avaudiosession/mode-swift.struct/measurement) for cleaner capture. Verify the [active route](https://developer.apple.com/documentation/avfaudio/avaudiosessionportdescription) and [actual buffer size and rate](https://developer.apple.com/library/archive/qa/qa1631/_index.html) after activation.
- **Android** uses [Oboe](https://developer.android.com/games/sdk/oboe) with a low-latency output callback and nonblocking capture. Prefer the negotiated hardware rate. Check for [unprocessed input](https://developer.android.com/media/platform/mediarecorder) and test the fallback on the phone. Handle [disconnects](https://developer.android.com/ndk/guides/audio/aaudio/aaudio) off the audio thread.
- **Storage worker** writes mono WAV files and a versioned session manifest with sample rate, cycle length in frames, tempo, track gain and mute state. Save completed takes atomically. Reopen at another rate by converting off the audio thread while keeping duration and alignment. Keep recordings local by default.

### Two different timing problems

**Hearing yourself.** Measure the delay from playing a note to hearing it through the app. Hardware direct monitoring can bypass this delay. For software monitoring, aim for under 15 ms round trip on reference wired setups. Treat that as a design target to test with players. Keep software monitoring optional, default it off, and exclude Bluetooth audio from the first latency promise.

**Hearing the recorded take on beat.** Even with hardware monitoring, playback and capture introduce delay. Measure each route with a known output pulse returned to the input and compare frame positions. Use timestamps plus a measured residual correction, avoiding double compensation. Keep enough capture history and collect the delayed tail after the boundary so the first and last notes survive. Store a correction per route, rate and buffer configuration. Allow a manual nudge if automatic calibration isn't practical. [Android's latency guide](https://developer.android.com/ndk/guides/audio/audio-latency) explains loopback testing and independent input and output clocks.

At 48 kHz, four bars at 100 BPM in 4/4 are exactly 460,800 frames. Compute and round the full cycle once and wrap every track at that same frame count. For other tempos derive beat positions from the cycle, avoiding accumulated per-beat rounding. Watch input buffer occupancy for clock drift. If mixed devices drift, constrain supported routes or add asynchronous resampling.

## Build order and decision points

These are rough engineering estimates for one full-time developer comfortable with native mobile audio, with test devices available. They exclude store review, visual branding and extensive hardware certification.

| Stage | Effort | Deliverable and decision |
| --- | --- | --- |
| 1. Device experiment | 1–2 weeks | Build a bare two-track screen with a click, count-in, auto-close, input meter and timing diagnostics. Try the existing library first if it exposes the required controls. Switch to native callbacks if timing or routing is opaque. Test one iPhone and one Android with mic and USB before continuing. |
| 2. Playable looper | 2–4 weeks | Four synced mono tracks, 1/2/4/8-bar presets, tap tempo, optional click, one-pass overdub, undo last take, mute, volume, stop and confirmed clear. Lock tempo once audio exists. Verify click-free joins and that undo never affects another track. |
| 3. Private beta | 2–4 weeks | Session recovery, save and reopen, WAV mix and stems, permission handling, calibration, accessible controls, more devices and player tests. Ship a tested device list with known limitations. |

**First prototype test sheet** — Run on a USB-C iPhone, a recent Android phone and, before beta, a midrange Android from another manufacturer. Use release builds. Record model, OS, interface, input/output route, actual rate, buffer size, delay, corrected error and glitches. The thresholds below are proposed targets, with no device measurements yet.

| Test | Pass condition |
| --- | --- |
| Offline engine test | Render 1,000 cycles with different callback sizes, including odd lengths and a non-integer frames-per-beat tempo. All tracks wrap on the same frame. |
| Timing test on each wired reference route | Return a test pulse through an appropriate loopback connection with monitoring disabled. After calibration, at least 95 of 100 pulses land within 5 ms of the intended position. Repeat after reconnecting. |
| Playing test | Record rhythm, add muted-string attacks on the downbeat, then overdub and undo. No clipped first note, chopped tail, audible seam or doubled live guitar. Verify the first replay as well as later cycles. |
| Stability test | Run four tracks for 10 minutes while interacting with the UI. No audible dropouts, reported buffer underruns or growing timing error. Repeat while saving. |
| Interruption test | Deny the mic, unplug USB, unplug headphones, take a call and resume. Pause on route loss, preserve completed takes and require confirmation before restarting monitoring. Follow [Apple’s route-change guidance](https://developer.apple.com/documentation/avfaudio/responding-to-audio-route-changes). |
| Export test | Reopen a session and import the stems into a desktop editor. They start together, have equal frame counts, and contain no click track or accidentally mixed-in playback. |

If software monitoring is slow but recorded layers align, keep direct monitoring as the recommended electric setup. If recorded layers shift unpredictably, fix the capture clock or narrow support before adding tracks. If only one platform passes, run the first private beta there while retaining the shared engine.

**After beta** — Prioritize free-length first loops and MIDI footswitch control for live players. Consider amp simulation, effects, different track lengths, simultaneous inputs, background operation and cloud sync separately. A Bluetooth MIDI footswitch can be evaluated independently of Bluetooth audio.

## Name check

Apple's [US listing for LoopStation](https://apps.apple.com/us/app/loopstation/id995780206) and [catalog lookup](https://itunes.apple.com/lookup?id=995780206&country=us) identify an existing looper by Rene Zuidhof. [Apple's app record guidance](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/) covers names already in use. [Google Play US](https://play.google.com/store/search?q=LoopStation&c=apps&hl=en_US&gl=US) returned several similar titles, without an exact standalone match in the results reviewed. [BOSS](https://www.boss.info/uk/promos/loop_station/) also uses Loop Station for its pedals.

Keep the folder name for now. **RiffSpool** is a working candidate. No exact match surfaced in the [US Apple software search](https://itunes.apple.com/search?term=RiffSpool&entity=software&country=us&limit=20) or [Google Play US search](https://play.google.com/store/search?q=RiffSpool&c=apps&hl=en_US&gl=US). Store searches do not reserve a name or establish trademark clearance. Before branding, verify the intended storefronts in the developer consoles and check similar names using the [USPTO clearance guidance](https://www.uspto.gov/trademarks/search/comprehensive-clearance-search-similar-trademarks).
