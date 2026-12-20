import React, { memo, useMemo, useState, useRef } from 'react'
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ViewStyle,
  type StyleProp,
} from 'react-native'
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts } from 'expo-font'
import { useKeepAwake } from 'expo-keep-awake'
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold'
import { SpaceGrotesk_500Medium } from '@expo-google-fonts/space-grotesk/500Medium'
import Svg, { Circle, G, Line, Path } from 'react-native-svg'
import {
  AudioLines,
  Check,
  ChevronRight,
  Download,
  Ellipsis,
  FolderOpen,
  ChevronDown,
  Metronome,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat2,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react-native'
import { canChooseOutput, canChooseInput, RoutePicker } from './src/device'
import { BetaUpdater } from './src/BetaUpdater'
import { TrimEditor } from './src/TrimEditor'
import { maxBpm, minBpm, tapTempo } from './src/tempo'
import { system, useLooper } from './src/useLooper'
import { bassNotes, type Input, type Track } from './src/audio'

const accent = '#ff7147',
  ink = '#111214',
  white = '#f7f5f0',
  dim = '#a4a5aa',
  line = '#323338'
const colors = [accent, '#6ed7b2', '#b49afa', '#edc062']
// Only local previews with an explicit label show a build marker.
const previewLabel = process.env.EXPO_PUBLIC_LAYERPLAY_PREVIEW
const nextMetronome = { Off: 'Visual', Visual: 'Audio', Audio: 'Off' } as const
const bold = 'SpaceGrotesk_700Bold',
  med = 'SpaceGrotesk_500Medium'
function KeepAudioAwake() {
  useKeepAwake(undefined, { suppressDeactivateWarnings: true })
  return null
}
type Looper = ReturnType<typeof useLooper>
type ButtonProps = {
  label: string
  disabled?: boolean
  action(): void
  style?: StyleProp<ViewStyle>
  children: React.ReactNode
}
function Btn({ label, disabled, action, style, children }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => [s.center, style, { opacity: disabled ? 0.4 : pressed ? 0.65 : 1 }]}
    >
      {children}
    </Pressable>
  )
}

const Dial = memo(function Dial({ beats }: { beats: number }) {
  return (
    <Svg viewBox="0 0 300 300" width="100%" height="100%">
      <Circle cx="150" cy="150" r="126" fill="#151619" stroke="#393b40" strokeWidth={1.4} />
      {Array.from({ length: 16 }, (_, i) => (
        <Circle
          key={i}
          cx="150"
          cy="150"
          r={122 - i * 2.7}
          fill="none"
          stroke={i % 2 ? '#242529' : '#2b2c30'}
          strokeWidth={1}
        />
      ))}
      <Circle cx="150" cy="150" r="78" fill="#222327" stroke="#0e0f10" strokeWidth={4} />
      {Array.from({ length: 96 }, (_, i) => {
        const strong = Math.abs((i * beats) / 96 - Math.round((i * beats) / 96)) < beats / 192
        return (
          <Line
            key={i}
            x1={150}
            x2={150}
            y1={strong ? 2 : 7}
            y2={16}
            stroke={strong ? '#cacac7' : '#505157'}
            strokeWidth={strong ? 2.7 : 1.5}
            rotation={i * 3.75}
            origin="150,150"
          />
        )
      })}
    </Svg>
  )
})

// The outer hand tracks the phrase. The inner pulse repeats every four beats
// on the same audio clock, even when a turn spans multiple bars.
function DialCount({
  position,
  bpm,
  size,
  color,
}: {
  position: number
  bpm: number
  size: number
  color: string
}) {
  const [reduced, setReduced] = useState(false)
  React.useEffect(() => {
    let live = true
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (live) setReduced(value)
      })
      .catch(() => {})
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => {
      live = false
      listener?.remove()
    }
  }, [])
  const index = Math.floor(position) % 4
  const elapsed = ((position % 1) * 60000) / bpm
  const duration = (0.91 * 60000) / bpm
  if (!reduced && elapsed >= duration) return null
  const downbeat = index === 0
  const opacity = reduced ? 1 : Math.min(1, (duration - elapsed) / (duration * 0.32))
  const diameter = size * 0.148
  const radius = size * 0.361
  const origin = (size - diameter) / 2
  return (
    <View
      pointerEvents="none"
      collapsable={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { zIndex: 1 }]}
    >
      {!reduced && (
        <View
          testID="beat-pulse"
          style={{
            position: 'absolute',
            top: size * 0.18,
            left: size * 0.18,
            width: size * 0.64,
            height: size * 0.64,
            borderRadius: size,
            borderColor: color,
            borderWidth: size * (downbeat ? 0.016 : 0.01),
            opacity: (downbeat ? 1 : 0.75) * (1 - elapsed / duration),
            transform: [{ scale: 1 + 0.23 * (1 - (1 - elapsed / duration) ** 2) }],
          }}
        />
      )}
      <View
        testID="dial-count"
        style={[
          s.center,
          {
            position: 'absolute',
            left: origin + [0, 1, 0, -1][index] * radius,
            top: origin + [-1, 0, 1, 0][index] * radius,
            width: diameter,
            height: diameter,
            borderRadius: diameter / 2,
            backgroundColor: downbeat ? color : reduced ? white : '#151619',
            opacity,
          },
        ]}
      >
        <Text
          allowFontScaling={false}
          style={{
            fontFamily: bold,
            color: downbeat || reduced ? ink : color,
            fontSize: size * 0.118,
            lineHeight: diameter,
            textAlign: 'center',
            includeFontPadding: false,
          }}
        >
          {index + 1}
        </Text>
      </View>
      {reduced && previewLabel ? (
        <Text
          style={{
            position: 'absolute',
            bottom: size * 0.24,
            alignSelf: 'center',
            color: ink,
            fontSize: Math.max(9, size * 0.04),
            fontFamily: bold,
          }}
        >
          Reduced motion
        </Text>
      ) : null}
    </View>
  )
}

function Turntable({ l, size, record }: { l: Looper; size: number; record(): void }) {
  const { phase, fraction, beat } = l.clock
  const dialBeats = phase === 'Count in' ? 4 : l.beats
  const color = colors[l.selected % colors.length]
  const recording = phase === 'Recording' || phase === 'Layering'
  const label = recording
    ? 'Finish'
    : l.busy
      ? 'Cancel'
      : l.freeform && l.filled
        ? 'Layer'
        : l.tracks[l.selected].take
          ? 'Retake'
          : 'Record'
  return (
    <View
      style={[
        s.row,
        { justifyContent: 'space-between', alignSelf: 'center', maxWidth: 510, width: '100%' },
      ]}
    >
      <Btn style={s.side} label="Undo last change" disabled={!l.history || l.busy} action={l.undo}>
        <Undo2 color={white} size={23} />
        <Text style={s.caption}>Undo</Text>
      </Btn>
      <View style={[s.center, { width: size, height: size }]}>
        <View style={StyleSheet.absoluteFill}>
          <Dial beats={dialBeats} />
        </View>
        <Svg viewBox="0 0 300 300" width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <G rotation={-90} origin="150,150">
            <Circle
              cx="150"
              cy="150"
              r="129"
              stroke={color}
              strokeWidth={4}
              fill="none"
              strokeDasharray={[810.53 * fraction, 811]}
            />
          </G>
          <Line
            x1="150"
            x2="150"
            y1="1"
            y2="25"
            strokeWidth={5}
            stroke={color}
            rotation={fraction * 360}
            origin="150,150"
          />
        </Svg>
        {beat > 0 && fraction < 1 && l.guiding && (
          <DialCount position={fraction * dialBeats} bpm={l.bpm} size={size} color={color} />
        )}
        <Btn
          action={recording ? l.finish : record}
          label={
            recording
              ? 'Finish'
              : l.busy
                ? 'Cancel take'
                : label === 'Layer'
                  ? 'Record new layer'
                  : label + ' track ' + (l.selected + 1)
          }
          style={{
            width: size * 0.605,
            height: size * 0.605,
            borderRadius: size,
            backgroundColor: color,
            gap: 6,
          }}
        >
          {recording ? (
            <Square size={size * 0.128} color={ink} fill={ink} />
          ) : l.busy ? (
            <Text style={{ fontFamily: bold, color: ink, fontSize: size * 0.12, lineHeight: size * 0.135 }}>
              {phase === 'Count in' ? beat : '···'}
            </Text>
          ) : label === 'Layer' ? (
            <Plus color={ink} size={size * 0.16} strokeWidth={3} />
          ) : (
            <View
              style={{
                width: size * 0.135,
                height: size * 0.135,
                borderRadius: size,
                backgroundColor: ink,
              }}
            />
          )}
          <Text style={{ color: ink, fontFamily: bold, fontSize: Math.max(size * 0.083, 13) }}>
            {label}
          </Text>
        </Btn>
      </View>
      {l.filled && (l.playing || l.paused) ? (
        <View style={{ gap: 8 }}>
          <Btn
            label={l.paused ? 'Resume loop' : 'Pause loop'}
            style={[s.side, { height: 55 }]}
            action={l.paused ? l.resume : l.pause}
          >
            {l.paused ? (
              <Play color={white} fill={white} size={21} />
            ) : (
              <Pause color={white} fill={white} size={21} />
            )}
            <Text style={[s.caption, { fontSize: 12 }]}>{l.paused ? 'Resume' : 'Pause'}</Text>
          </Btn>
          <Btn label="Stop loop" style={[s.side, { height: 55 }]} action={l.stop}>
            <Square color={white} fill={white} size={19} />
            <Text style={s.caption}>Stop</Text>
          </Btn>
        </View>
      ) : (
        <Btn
          label={recording ? 'Cancel take' : l.playing ? 'Stop loop' : 'Play loop'}
          style={s.side}
          disabled={!recording && ((!l.filled && l.mode === 'Off') || l.busy)}
          action={() => (recording || l.playing ? l.stop() : l.listen())}
        >
          {recording ? (
            <X size={22} color={white} />
          ) : l.playing ? (
            <Square color={white} fill={white} size={21} />
          ) : (
            <Play size={23} color={white} fill={white} />
          )}
          <Text style={s.caption}>{recording ? 'Cancel' : l.playing ? 'Stop' : 'Play'}</Text>
        </Btn>
      )}
    </View>
  )
}

// Read the same capture stream as the take. Keep a short rolling envelope
// local to this row so metering never redraws the whole performance screen.
const LiveWave = memo(function LiveWave({
  input,
  color,
}: {
  input: React.RefObject<Input | null>
  color: string
}) {
  const [peaks, setPeaks] = useState<number[]>([])
  React.useEffect(() => {
    const timer = setInterval(() => {
      const level = input.current?.level() ?? 0
      setPeaks((last) => [...last.slice(-59), level])
    }, 60)
    return () => clearInterval(timer)
  }, [input])
  const path = peaks
    .map((value, index) => {
      const h = Math.min(19, Math.sqrt(value) * 27)
      return h > 0 ? 'M' + ((60 - peaks.length + index) * 4.5 + 2) + ' ' + (20 - h) + 'v' + 2 * h : ''
    })
    .join('')
  return (
    <View testID="live-wave" accessibilityLabel="Live input">
      <Svg width="100%" height={40} viewBox="0 0 270 40" preserveAspectRatio="none">
        <Line x1="0" x2="270" y1="20" y2="20" stroke={color} strokeWidth={1} opacity={0.4} />
        {path ? <Path d={path} stroke={color} strokeWidth={2.8} /> : null}
      </Svg>
    </View>
  )
})

const Wave = memo(function Wave({
  track,
  color,
  reduce,
  beats,
}: {
  track: Track
  beats: number
  color: string
  reduce: boolean
}) {
  const path = useMemo(() => {
    const pcm = (reduce && track.take?.clean) || track.take?.raw
    if (!pcm) return ''
    let d = ''
    for (let i = 0; i < 90; i++) {
      let peak = 0
      for (let j = Math.floor((i * pcm.length) / 90); j < ((i + 1) * pcm.length) / 90; j += 3)
        peak = Math.max(peak, Math.abs(pcm[j]))
      const h = Math.min(19, 1 + Math.sqrt(peak) * 24)
      d += 'M' + (i * 3 + 1) + ' ' + (20 - h) + 'v' + 2 * h
    }
    return d
  }, [track.take, reduce])
  return (
    <Svg width="100%" height={40} viewBox="0 0 270 40" preserveAspectRatio="none">
      {Array.from({ length: Math.ceil(beats / Math.ceil(beats / 24)) - 1 }, (_, i) => (
        <Line
          key={i}
          x1={(270 * (i + 1) * Math.ceil(beats / 24)) / beats}
          x2={(270 * (i + 1) * Math.ceil(beats / 24)) / beats}
          y1="0"
          y2="40"
          stroke={(i + 1) % 4 === 0 ? '#939598' : '#56585d'}
          strokeWidth={1}
        />
      ))}
      {path ? (
        <Path d={path} stroke={color} strokeWidth={1.8} />
      ) : (
        <Line
          x1="0"
          x2="270"
          y1="20"
          y2="20"
          stroke={color}
          strokeDasharray="3 5"
          strokeWidth={2.4}
          opacity={0.5}
        />
      )}
    </Svg>
  )
})

function Step({
  value,
  action,
  min,
  max,
  step,
  unit,
  disabled,
  children,
}: {
  value: number
  action(n: number): void
  min: number
  max: number
  step: number
  unit: string
  disabled?: boolean
  children?: React.ReactNode
}) {
  return (
    <View style={[s.row, { gap: 4 }]}>
      <Btn
        style={s.hit}
        disabled={disabled || value <= min}
        label={'Decrease ' + unit}
        action={() => action(value - step)}
      >
        <Minus color={white} size={17} />
      </Btn>
      {children ?? (
        <Text style={s.main}>
          {value} <Text style={s.caption}>{unit}</Text>
        </Text>
      )}
      <Btn
        style={s.hit}
        disabled={disabled || value >= max}
        label={'Increase ' + unit}
        action={() => action(value + step)}
      >
        <Plus color={white} size={17} />
      </Btn>
    </View>
  )
}

function AudioSetup({ l }: { l: Looper }) {
  const measuring = !!l.progress
  const lock = measuring || l.searching
  return (
    <>
      {canChooseInput && (
        <Btn
          label="Find inputs"
          style={[s.settings, s.between, { paddingHorizontal: 14 }]}
          disabled={lock}
          action={l.scan}
        >
          <Text style={s.main}>{l.searching ? 'Checking…' : 'Find audio devices'}</Text>
          <AudioLines size={20} color={accent} />
        </Btn>
      )}
      {(['input', 'output'] as const).map((side) => {
        const mic = side === 'input'
        const choices = mic ? l.devices : l.sinks
        const selected = mic ? l.device : l.sink
        const active = mic ? l.route : l.outputName
        return (
          <View key={side} style={{ gap: 6 }}>
            <Text style={s.eyebrow}>{mic ? 'RECORD FROM' : 'PLAY THROUGH'}</Text>
            {[system, ...choices].map((d) => (
              <Btn
                key={d.uid}
                label={(mic ? 'Record from ' : 'Play through ') + d.name}
                action={() => (mic ? l.choose(d) : l.chooseSink(d))}
                disabled={lock || !(mic ? canChooseInput : canChooseOutput)}
                style={[
                  s.settings,
                  s.between,
                  { minHeight: 44, paddingHorizontal: 12 },
                  selected.uid === d.uid && { borderColor: '#a95036' },
                ]}
              >
                <Text style={[s.main, { flex: 1 }]}>{d.name}</Text>
                {selected.uid === d.uid && <Check size={18} color={accent} />}
              </Btn>
            ))}
            {!!active && <Text style={s.caption}>Last detected · {active}</Text>}
          </View>
        )
      })}
      {RoutePicker && !measuring && (
        <View style={s.between}>
          <Text style={[s.body, { flex: 1 }]}>
            For earbuds, select Bluetooth stereo and choose them here.
          </Text>
          <RoutePicker style={{ width: 48, height: 48 }} />
        </View>
      )}
      {!canChooseOutput && (
        <Text style={s.body}>
          {Platform.OS === 'web'
            ? 'Choose playback in your system settings. This browser uses the default output.'
            : 'Choose playback in your phone settings. Expo Go can’t separate Bluetooth playback from the headset mic reliably.'}
        </Text>
      )}
      {!!l.warning && (
        <Text accessibilityRole="alert" style={s.error}>
          {l.warning}
        </Text>
      )}
      <View style={s.between}>
        <Text style={s.eyebrow}>RECORDING OFFSET</Text>
        <Btn
          label="Reset offset"
          disabled={lock || !l.offset}
          action={() => l.setOffset(0)}
          style={{ minHeight: 36 }}
        >
          <Text style={s.caption}>Reset</Text>
        </Btn>
      </View>
      <View style={[s.settings, s.center]}>
        <Step
          value={l.offset}
          unit="ms"
          min={-100}
          max={500}
          step={5}
          action={l.setOffset}
          disabled={lock}
        />
      </View>
      <Text style={s.body}>
        Increase if new takes sound late. This adjusts future takes for this setup until you reload.
        Bluetooth playback can still lag.
      </Text>
      <View style={[s.settings, { padding: 14, paddingHorizontal: 14, gap: 12 }]}>
        <Text style={s.main}>Calibrate with your instrument</Text>
        <Text style={s.body}>
          Listen for 4 clicks. Play one short, muted note on each of the next 8 clicks. Follow the sound.
          Headphones work best.
        </Text>
        {measuring && (
          <Text style={[s.main, { fontSize: 24, textAlign: 'center', color: accent }]}>{l.progress}</Text>
        )}
        {l.suggestion && (
          <>
            <Text style={s.body}>
              {l.suggestion.count} of 8 notes matched. This estimate includes your playing timing.
            </Text>
            <Btn
              label="Apply suggested offset"
              style={[s.settings, { backgroundColor: accent }]}
              action={() => l.setOffset(l.suggestion!.ms)}
            >
              <Text style={[s.main, { color: ink }]}>Apply {l.suggestion.ms} ms</Text>
            </Btn>
          </>
        )}
        {!!l.message && (
          <Text accessibilityRole="alert" style={s.error}>
            {l.message}
          </Text>
        )}
        <Btn
          label={measuring ? 'Cancel calibration' : 'Start calibration'}
          style={[s.settings, !measuring && !l.suggestion && { backgroundColor: accent }]}
          action={measuring ? l.stop : l.calibrate}
          disabled={l.searching}
        >
          <Text style={[s.main, { color: measuring || l.suggestion ? white : ink }]}>
            {measuring ? 'Cancel calibration' : l.suggestion ? 'Try again' : 'Start calibration'}
          </Text>
        </Btn>
      </View>
    </>
  )
}

function LoopSetup({ l }: { l: Looper }) {
  const { width } = useWindowDimensions()
  const locked = l.filled || l.busy || l.playing
  const tempoLocked = locked && !l.previewingTempo
  const [draft, setDraft] = useState<string>()
  const taps = useRef<number[]>([])
  const input = useRef<React.ComponentRef<typeof TextInput>>(null)
  const [tapCount, setTapCount] = useState(0)
  const bass = useRef<(typeof bassNotes)[number]>(l.sound === 'Click' ? 'A' : l.sound)
  const resetTap = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  React.useEffect(() => () => clearTimeout(resetTap.current), [])
  function setTempo(value: number) {
    input.current?.blur()
    setDraft(undefined)
    taps.current = []
    setTapCount(0)
    l.changeTempo(value)
  }
  function tap() {
    input.current?.blur()
    const result = tapTempo(taps.current, performance.now())
    taps.current = result.taps
    if (result.bpm !== undefined) l.changeTempo(result.bpm)
    setTapCount(result.taps.length)
    clearTimeout(resetTap.current)
    resetTap.current = setTimeout(() => setTapCount(0), 1200)
  }
  return (
    <>
      <View style={[s.row, { backgroundColor: '#1c1d20', padding: 4, borderRadius: 13 }]}>
        {['Freeform', 'Preset'].map((title, i) => (
          <Btn
            key={title}
            label={title}
            style={{
              flex: 1,
              minHeight: 44,
              borderRadius: 10,
              backgroundColor: l.freeform === !i ? '#3c3d43' : 'transparent',
            }}
            disabled={locked && l.freeform !== !i}
            action={() => l.changeFlow(!i)}
          >
            <Text style={[s.main, { fontSize: 15, color: l.freeform === !i ? white : dim }]}>{title}</Text>
          </Btn>
        ))}
      </View>
      <View style={[s.settings, { gap: 6, paddingVertical: 5 }]}>
        <View style={s.between}>
          <Text style={[s.body, { marginLeft: 10 }]}>Tempo</Text>
          <Step
            value={l.bpm}
            min={minBpm}
            max={maxBpm}
            step={1}
            unit="BPM"
            action={setTempo}
            disabled={tempoLocked}
          >
            <View style={[s.row, { gap: 4 }]}>
              <TextInput
                ref={input}
                accessibilityLabel="Tempo in BPM"
                keyboardType="number-pad"
                inputMode="numeric"
                returnKeyType="done"
                editable={!tempoLocked}
                selectTextOnFocus
                maxLength={3}
                value={draft ?? String(l.bpm)}
                onChangeText={(text) => {
                  const digits = text.replace(/\D/g, '')
                  setDraft(digits)
                  const value = Number(digits)
                  if (value >= minBpm && value <= maxBpm) l.changeTempo(value)
                }}
                onFocus={() => {
                  taps.current = []
                  setTapCount(0)
                }}
                onBlur={() => setDraft(undefined)}
                onSubmitEditing={() => {
                  input.current?.blur()
                  setDraft(undefined)
                }}
                style={[
                  s.main,
                  {
                    height: 44,
                    width: 52,
                    padding: 0,
                    textAlign: 'center',
                    backgroundColor: tempoLocked ? 'transparent' : '#303135',
                    borderRadius: 10,
                  },
                ]}
              />
              <Text style={s.caption}>BPM</Text>
            </View>
          </Step>
        </View>
        {draft !== undefined && (Number(draft) < minBpm || Number(draft) > maxBpm) && (
          <Text style={[s.caption, { textAlign: 'center' }]}>
            Enter {minBpm}–{maxBpm} BPM
          </Text>
        )}
        {!l.filled && !l.playing && (
          <View style={[s.row, { gap: 6 }]}>
            <Btn
              label="Tap tempo"
              action={tap}
              style={{
                flex: 1,
                minHeight: 46,
                borderRadius: 11,
                backgroundColor: tapCount ? '#452b23' : '#303135',
              }}
            >
              <Text style={[s.main, { fontSize: 14, color: accent }]}>
                {tapCount === 1 ? 'Tap again' : 'Tap tempo'}
              </Text>
            </Btn>
            <Btn
              label={l.previewingTempo ? 'Stop tempo preview' : 'Preview tempo'}
              action={l.previewingTempo ? l.stop : l.previewTempo}
              style={[
                s.row,
                { flex: 1, gap: 6, minHeight: 46, borderRadius: 11, backgroundColor: '#303135' },
              ]}
            >
              {l.previewingTempo ? (
                <Square size={14} color={accent} fill={accent} />
              ) : (
                <Play size={15} color={accent} fill={accent} />
              )}
              <Text style={[s.main, { fontSize: 14 }]}>{l.previewingTempo ? 'Stop' : 'Preview'}</Text>
            </Btn>
          </View>
        )}
        {!l.freeform && (
          <View style={[s.row, { gap: 6, justifyContent: 'center' }]}>
            {[1, 2, 4].map((n) => (
              <Btn
                key={n}
                label={n + (n === 1 ? ' bar' : ' bars')}
                action={() => l.changeLength(n)}
                disabled={locked && l.bars !== n}
                style={{
                  width: 44,
                  height: 40,
                  borderRadius: 9,
                  backgroundColor: l.bars === n ? '#404146' : 'transparent',
                }}
              >
                <Text style={s.main}>{n}</Text>
              </Btn>
            ))}
            <Text style={[s.caption, { marginHorizontal: 6 }]}>bars</Text>
          </View>
        )}
      </View>
      <View style={[s.between, { flexWrap: 'wrap', gap: 4 }]}>
        <View style={[s.row, { gap: 6 }]}>
          <Metronome color={dim} size={17} />
          <Text style={s.body}>Metronome</Text>
        </View>
        <View style={[s.row, { gap: 2 }]}>
          {(['Off', 'Visual', 'Audio'] as const).map((mode) => (
            <Btn
              key={mode}
              label={'Metronome ' + mode}
              disabled={l.busy}
              action={() => l.changeMode(mode)}
              style={{
                minHeight: 44,
                paddingHorizontal: width < 400 ? 6 : 10,
                borderRadius: 10,
                backgroundColor: l.mode === mode ? '#383a3f' : 'transparent',
              }}
            >
              <Text style={[s.caption, { color: l.mode === mode ? white : dim }]}>{mode}</Text>
            </Btn>
          ))}
        </View>
      </View>
      {l.mode === 'Audio' && (
        <View style={{ gap: 6 }}>
          <View style={s.between}>
            <Text style={s.body}>Beat sound</Text>
            <View style={[s.row, { gap: 4 }]}>
              {(['Click', 'Bass'] as const).map((label) => {
                const active = (l.sound === 'Click') === (label === 'Click')
                return (
                  <Btn
                    key={label}
                    label={'Beat sound ' + label}
                    disabled={l.busy}
                    action={() => l.changeSound(label === 'Click' ? 'Click' : bass.current)}
                    style={{
                      minWidth: 62,
                      minHeight: 44,
                      borderRadius: 10,
                      backgroundColor: active ? '#383a3f' : 'transparent',
                    }}
                  >
                    <Text style={[s.body, { color: active ? white : dim }]}>{label}</Text>
                  </Btn>
                )
              })}
            </View>
          </View>
          {l.sound !== 'Click' &&
            [0, 6].map((first) => (
              <View key={first} style={[s.row, { gap: 4 }]}>
                {bassNotes.slice(first, first + 6).map((note) => (
                  <Btn
                    key={note}
                    label={'Bass note ' + note}
                    disabled={l.busy}
                    action={() => {
                      bass.current = note
                      l.changeSound(note)
                    }}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 10,
                      backgroundColor: l.sound === note ? accent : '#28292d',
                    }}
                  >
                    <Text style={[s.main, { fontSize: 14, color: l.sound === note ? ink : white }]}>
                      {note}
                    </Text>
                  </Btn>
                ))}
              </View>
            ))}
        </View>
      )}
      <View style={s.between}>
        <Text style={s.body}>Metronome volume</Text>
        <Step
          unit="%"
          value={Math.round(l.guideVolume * 100)}
          min={0}
          max={300}
          step={25}
          disabled={l.busy && !l.previewingTempo}
          action={(n) => l.changeGuideVolume(n / 100)}
        />
      </View>
      <View style={s.between}>
        <Btn
          label={l.countIn ? 'Disable count-in' : 'Enable count-in'}
          disabled={l.busy}
          action={() => l.setCountIn(!l.countIn)}
          style={[s.row, { gap: 8, minHeight: 44 }]}
        >
          <View
            style={[
              s.center,
              {
                width: 19,
                height: 19,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: l.countIn ? accent : dim,
                backgroundColor: l.countIn ? accent : 'transparent',
              },
            ]}
          >
            {l.countIn && <Check size={15} color={ink} strokeWidth={3} />}
          </View>
          <Text style={s.body}>4-beat count-in</Text>
          {l.countIn && <Volume2 color={dim} size={16} />}
        </Btn>
        <Text style={s.caption}>{l.countIn ? 'On' : 'Off'}</Text>
      </View>
      {locked && !l.previewingTempo && (
        <Text style={s.caption}>
          {l.filled
            ? 'Clear the loop to change mode, tempo or length.'
            : 'Stop playback to change mode, tempo or length.'}
        </Text>
      )}
      {l.freeform && !l.filled && (
        <View style={{ gap: 10 }}>
          <Text style={s.eyebrow}>AFTER THE FIRST LOOP</Text>
          <View style={[s.row, { gap: 8 }]}>
            {['Play first', 'Layer immediately'].map((title, i) => (
              <Btn
                key={title}
                label={title}
                action={() => l.setImmediate(!!i)}
                disabled={l.busy}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: l.immediate === !!i ? accent : line,
                  backgroundColor: l.immediate === !!i ? '#30221f' : '#1c1d20',
                }}
              >
                <Text style={[s.caption, { color: l.immediate === !!i ? accent : white }]}>{title}</Text>
              </Btn>
            ))}
          </View>
          <Text style={s.caption}>
            {l.immediate
              ? 'Finish starts recording a new layer right away.'
              : 'Finish starts playback. Tap Layer when ready.'}
          </Text>
        </View>
      )}
      {l.filled && (
        <View style={{ gap: 6 }}>
          <Text style={s.eyebrow}>AT THE END OF A LAYER</Text>
          <Btn label="Change layer behavior" style={s.settings} action={l.cyclePass}>
            <Text style={s.main}>{l.passMode}</Text>
          </Btn>
          <Text style={s.caption}>
            {l.passMode === 'Play only'
              ? 'Finish the layer at the loop end and keep playing.'
              : l.passMode === 'Overdub'
                ? 'Keep recording over the same track on each pass.'
                : 'Start a separate track every time the loop repeats.'}
          </Text>
        </View>
      )}
      {l.freeform ? (
        <Text style={s.caption}>Use headphones for live layering. No extra listening pass.</Text>
      ) : (
        <Btn
          label={l.reduce ? 'Disable bleed reduction' : 'Enable bleed reduction'}
          disabled={l.busy}
          action={l.toggle}
          style={[s.between, { paddingVertical: 10, gap: 10 }]}
        >
          <AudioLines size={20} color={l.reduce ? accent : dim} />
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { color: white }]}>Reduce speaker bleed</Text>
            <Text style={s.caption}>
              {l.reduce ? 'Stay quiet during the listening pass.' : 'For layering without headphones'}
            </Text>
          </View>
          <View
            style={{
              width: 43,
              height: 25,
              borderRadius: 20,
              backgroundColor: l.reduce ? accent : '#44454b',
              padding: 3,
              alignItems: l.reduce ? 'flex-end' : 'flex-start',
            }}
          >
            <View style={{ width: 19, height: 19, borderRadius: 12, backgroundColor: white }} />
          </View>
        </Btn>
      )}
    </>
  )
}

function Library({ library }: { library: Looper['library'] }) {
  const [options, choose] = useState('')
  const [action, change] = useState<'rename' | 'delete' | null>(null)
  const [name, edit] = useState('')
  const latest = library.items[0]
  const locked = library.pending || library.saving
  const welcome = library.panel === 'welcome' && latest
  const reset = () => {
    choose('')
    change(null)
  }
  return (
    <>
      {!!library.error && <Text style={s.error}>{library.error}</Text>}
      {!!library.failure && (
        <Btn label="Retry save" style={s.settings} action={library.retry}>
          <Text style={s.error}>{library.failure} Retry</Text>
        </Btn>
      )}
      {welcome ? (
        <>
          <Text style={s.eyebrow}>LAST SESSION</Text>
          <Text style={[s.main, { fontSize: 19 }]}>{latest.name}</Text>
          <Text style={s.body}>{description(latest)}</Text>
          <Btn
            label="Resume last loop"
            action={() => library.open(latest)}
            disabled={locked}
            style={[s.settings, { backgroundColor: accent }]}
          >
            <Text style={[s.main, { color: ink }]}>Resume last loop</Text>
          </Btn>
          <Btn label="Start new" action={library.startNew} disabled={locked} style={s.settings}>
            <Text style={s.main}>Start new</Text>
          </Btn>
          <Btn label="Browse my loops" action={library.show} disabled={locked} style={{ minHeight: 44 }}>
            <Text style={s.body}>Browse all loops</Text>
          </Btn>
        </>
      ) : (
        <>
          <Btn
            label="Start new"
            action={library.startNew}
            disabled={locked || !!library.failure}
            style={[s.settings, s.row, { gap: 8 }]}
          >
            <Plus color={accent} size={19} />
            <Text style={s.main}>Start new</Text>
          </Btn>
          {!latest && (
            <Text style={s.body}>Your first loop will appear here when you finish recording.</Text>
          )}
          {library.items.map((item) => {
            const selected = options === item.id
            const current = library.current === item.id
            return (
              <View
                key={item.id}
                style={[
                  s.settings,
                  {
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    gap: 10,
                    borderColor: current ? accent : line,
                  },
                ]}
              >
                <View style={s.between}>
                  <Btn
                    label={'Open ' + item.name}
                    action={() => (current ? library.close() : library.open(item))}
                    disabled={locked || !!library.failure}
                    style={{ alignItems: 'flex-start', gap: 6, flex: 1, minHeight: 52 }}
                  >
                    {current && <Text style={[s.eyebrow, { color: accent }]}>CURRENT</Text>}
                    <Text style={s.main}>{item.name}</Text>
                    <Text style={s.caption}>{description(item)}</Text>
                  </Btn>
                  <Btn
                    label={'Options for ' + item.name}
                    disabled={locked || (current && !!library.failure)}
                    style={{ width: 42, height: 46 }}
                    action={() => {
                      reset()
                      if (!selected) choose(item.id)
                    }}
                  >
                    <Ellipsis color={white} size={21} />
                  </Btn>
                </View>
                {selected &&
                  (action === 'rename' ? (
                    <>
                      <TextInput
                        accessibilityLabel="Loop name"
                        value={name}
                        onChangeText={edit}
                        selectTextOnFocus
                        autoFocus
                        maxLength={80}
                        style={[
                          s.main,
                          { borderWidth: 1, borderColor: accent, borderRadius: 9, padding: 12 },
                        ]}
                      />
                      <Btn
                        label="Save name"
                        disabled={locked || !name.trim()}
                        style={s.settings}
                        action={() => {
                          void library.rename(item, name)
                          reset()
                        }}
                      >
                        <Text style={[s.main, { color: accent }]}>Save name</Text>
                      </Btn>
                    </>
                  ) : action === 'delete' ? (
                    <>
                      <Text style={s.body}>
                        Delete this loop and all its tracks from this device? This cannot be undone.
                      </Text>
                      <Btn
                        label="Confirm delete"
                        disabled={locked}
                        style={s.settings}
                        action={() => {
                          void library.remove(item)
                          reset()
                        }}
                      >
                        <Text style={[s.main, { color: accent }]}>Delete loop</Text>
                      </Btn>
                    </>
                  ) : (
                    <View style={s.between}>
                      <Btn
                        label="Rename loop"
                        style={s.hit}
                        disabled={locked}
                        action={() => {
                          edit(item.name)
                          change('rename')
                        }}
                      >
                        <Text style={[s.body, { color: white }]}>Rename</Text>
                      </Btn>
                      <Btn
                        label="Duplicate loop"
                        style={s.hit}
                        disabled={locked}
                        action={() => {
                          void library.duplicate(item)
                          reset()
                        }}
                      >
                        <Text style={[s.body, { color: white }]}>Duplicate</Text>
                      </Btn>
                      <Btn
                        label="Delete loop"
                        style={s.hit}
                        disabled={locked}
                        action={() => change('delete')}
                      >
                        <Text style={[s.body, { color: accent }]}>Delete</Text>
                      </Btn>
                    </View>
                  ))}
                {selected && action && (
                  <Btn label="Cancel" style={s.hit} disabled={locked} action={reset}>
                    <Text style={s.caption}>Cancel</Text>
                  </Btn>
                )}
              </View>
            )
          })}
          <Text style={s.caption}>
            Saved {Platform.OS === 'web' ? 'in this browser' : 'on this device'}. Export a WAV to keep a
            copy of the mix elsewhere.
          </Text>
        </>
      )}
      {locked && <Text style={s.caption}>{library.saving ? 'Saving…' : 'Working…'}</Text>}
    </>
  )
}

function description(m: Looper['library']['items'][number]) {
  const count = m.tracks.filter((t) => t.raw).length
  return (
    count +
    (count === 1 ? ' track' : ' tracks') +
    ' · ' +
    ((m.region.to - m.region.from) / m.rate).toFixed(1) +
    's · ' +
    (m.freeform ? 'Freeform' : m.bpm + ' BPM')
  )
}

function Studio() {
  const l = useLooper()
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const availableHeight = height - insets.top - insets.bottom
  const desktop = width >= 870
  const small = availableHeight < 760 && !desktop
  const trackList = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const [overlay, open] = useState<'setup' | 'settings' | 'track' | 'trim' | 'clear' | 'retake' | null>(
    null,
  )
  const panel = overlay ?? l.library.panel
  const current = l.tracks[l.selected]
  const color = colors[l.selected % colors.length]
  const status = l.clock.phase
  const hint =
    status === 'Listening'
      ? 'Stay quiet for one pass'
      : status === 'Count in'
        ? 'Count in'
        : status === 'Layering'
          ? l.voiceActive
            ? 'Say “stop loop”'
            : 'Recording layer ' + (l.selected + 1)
          : status === 'Recording'
            ? l.voiceActive
              ? 'Say “stop loop”'
              : 'Play now'
            : status === 'Playing'
              ? l.filled
                ? 'Looping'
                : 'Metronome'
              : status === 'Ready'
                ? 'Ready'
                : status
  const size = desktop
    ? Math.min(368, width * 0.3, Math.max(136, availableHeight - 320))
    : Math.max(128, Math.min(availableHeight * 0.34, availableHeight - 375, width - 136, 326))
  const record = () =>
    l.busy ? l.stop() : l.freeform ? l.runFreeform() : current.take ? open('retake') : l.record()
  const dismiss = () => {
    if (panel === 'library' || panel === 'welcome') return l.library.close()
    if (panel === 'trim' || l.progress || l.previewingTempo) l.stop()
    open(null)
  }
  const trim = (index: number) => {
    l.stop()
    l.select(index)
    l.note('')
    open('trim')
  }
  return (
    <SafeAreaView style={s.page}>
      {(l.busy || l.playing) && <KeepAudioAwake />}
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, alignItems: 'center' }}>
        <View
          style={{
            width: '100%',
            maxWidth: desktop ? 1120 : 550,
            flex: 1,
            paddingHorizontal: desktop ? 36 : 18,
            paddingBottom: 4,
          }}
        >
          <View
            style={[
              s.between,
              { height: desktop ? 94 : 62, borderBottomWidth: desktop ? 1 : 0, borderColor: line },
            ]}
          >
            <View style={[s.row, { gap: 9 }]}>
              <Svg width={33} height={32} viewBox="0 0 32 32">
                {[13, 24, 30, 20, 10].map((h, i) => (
                  <Line
                    key={i}
                    x1={3 + i * 6.4}
                    x2={3 + i * 6.4}
                    y1={16 - h / 2}
                    y2={16 + h / 2}
                    stroke={accent}
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                ))}
              </Svg>
              <Text
                style={{
                  color: white,
                  fontSize: width < 360 ? 22 : 27,
                  letterSpacing: -1.45,
                  fontFamily: bold,
                }}
              >
                Layerplay
              </Text>
              {previewLabel ? <Text style={[s.caption, { color: accent }]}>{previewLabel}</Text> : null}
            </View>
            <View style={[s.row, { gap: width < 400 ? 3 : 9 }]}>
              <Btn
                label="My Loops"
                style={[s.row, { gap: 5, minWidth: 40, minHeight: 44 }]}
                disabled={l.busy || l.library.saving}
                action={() => {
                  l.stop()
                  l.library.show()
                }}
              >
                <FolderOpen color={white} size={21} />
                {((!l.filled && width >= 360) || width > 540) && <Text style={s.caption}>My Loops</Text>}
              </Btn>
              {l.filled && (
                <Btn
                  label="Export WAV"
                  action={l.download}
                  disabled={!l.tracks.some((t) => t.take && !t.muted) || l.busy || l.sharing}
                  style={[s.row, s.pill, width < 400 && { paddingHorizontal: 8 }]}
                >
                  <Download size={16} color={white} />
                  {width >= 400 && <Text style={[s.caption, { color: white }]}>Export</Text>}
                </Btn>
              )}
              <Btn
                label="Audio settings"
                disabled={l.busy}
                action={() => {
                  l.note('')
                  open('settings')
                }}
                style={s.hit}
              >
                <SlidersHorizontal size={21} color={white} />
              </Btn>
            </View>
          </View>
          <View style={{ flex: 1, paddingVertical: desktop ? 28 : 6 }}>
            <View style={[{ flex: 1 }, desktop && s.row, desktop && { gap: width > 1000 ? 58 : 24 }]}>
              <View style={[desktop && { flex: 1 }, { gap: desktop ? 14 : small ? 5 : 8 }]}>
                <View style={[s.row, { gap: 8 }]}>
                  <Btn
                    label="Loop setup"
                    disabled={l.busy}
                    action={() => open('setup')}
                    style={[s.between, s.settings, { flex: 1, paddingHorizontal: width < 360 ? 8 : 14 }]}
                  >
                    <Text style={[s.main, { fontSize: width < 360 ? 14 : 16 }]}>
                      {l.freeform ? 'Freeform' : 'Preset'}
                    </Text>
                    <View style={s.divider} />
                    <Text style={[s.body, { fontSize: width < 360 ? 13 : 15 }]}>{l.bpm} BPM</Text>
                    <ChevronDown color={dim} size={18} />
                  </Btn>
                  <Btn
                    label={'Metronome ' + l.mode + ', switch to ' + nextMetronome[l.mode]}
                    disabled={l.busy}
                    action={() => l.changeMode(nextMetronome[l.mode])}
                    style={[s.settings, s.row, { width: width < 360 ? 90 : 108, gap: 6 }]}
                  >
                    <Metronome size={17} color={l.mode === 'Off' ? dim : accent} />
                    <Text style={[s.body, { color: l.mode === 'Off' ? dim : white }]}>{l.mode}</Text>
                  </Btn>
                </View>
                <View style={[s.row, { justifyContent: 'center', height: 36, gap: width < 360 ? 5 : 10 }]}>
                  {l.guiding ? (
                    <View style={[s.row, { gap: 6 }]}>
                      {[1, 2, 3, 4].map((n) => {
                        const lit = l.clock.beat > 0 && ((l.clock.beat - 1) % 4) + 1 === n
                        return (
                          <View
                            key={n}
                            style={[
                              s.center,
                              {
                                width: 30,
                                height: 30,
                                borderRadius: 15,
                                backgroundColor: lit ? color : '#212226',
                              },
                            ]}
                          >
                            <Text style={[s.caption, { color: lit ? ink : dim, fontFamily: bold }]}>
                              {n}
                            </Text>
                          </View>
                        )
                      })}
                    </View>
                  ) : (
                    <View style={[s.row, { gap: 14 }]}>
                      <Btn
                        label={l.countIn ? 'Turn count-in off' : 'Turn count-in on'}
                        action={() => l.setCountIn(!l.countIn)}
                        disabled={l.busy}
                        style={[
                          s.row,
                          {
                            height: 36,
                            gap: 6,
                            paddingHorizontal: 10,
                            borderRadius: 18,
                            backgroundColor: l.countIn ? '#35241f' : '#222327',
                          },
                        ]}
                      >
                        {l.countIn ? <Check color={accent} size={15} /> : <Plus color={dim} size={15} />}
                        <Text style={[s.caption, { color: l.countIn ? accent : dim }]}>
                          Count-in · {l.countIn ? '4 beats' : 'Off'}
                        </Text>
                      </Btn>
                      {!l.filled && (
                        <Text style={s.caption}>
                          {l.freeform
                            ? l.immediate
                              ? 'Layer immediately'
                              : 'Play first'
                            : l.bars + (l.bars === 1 ? ' bar' : ' bars')}
                        </Text>
                      )}
                    </View>
                  )}
                  {l.filled && (
                    <Btn
                      label={'At loop end: ' + l.passMode}
                      action={l.cyclePass}
                      style={[
                        s.row,
                        {
                          height: 36,
                          borderRadius: 18,
                          paddingHorizontal: 10,
                          gap: 5,
                          backgroundColor: '#20352e',
                        },
                      ]}
                    >
                      <Repeat2 size={15} color="#6ed7b2" />
                      <Text style={[s.caption, { color: '#86e4c4' }]}>{l.passMode}</Text>
                    </Btn>
                  )}
                </View>
                <Turntable l={l} size={size} record={record} />
                <View style={[s.row, { justifyContent: 'center', gap: 8, height: 26 }]}>
                  <View style={{ backgroundColor: color, width: 7, height: 7, borderRadius: 4 }} />
                  <Text style={[s.body, { color: white }]}>{hint}</Text>
                  {!(l.freeform && !l.filled && status === 'Ready') && (
                    <>
                      <Text style={s.body}>·</Text>
                      <Text style={s.body}>
                        {(
                          l.clock.elapsed ??
                          (l.freeform && !l.filled
                            ? 0
                            : l.cycle *
                              (status === 'Layering' || l.playing || l.paused || status === 'Recording'
                                ? l.clock.fraction
                                : 1))
                        ).toFixed(1)}
                        s
                      </Text>
                    </>
                  )}
                </View>
              </View>
              <View
                style={{
                  flex: 1,
                  alignSelf: 'stretch',
                  gap: small ? 6 : 10,
                  marginTop: desktop ? 0 : small ? 8 : 18,
                }}
              >
                <View style={[s.between, { height: 40 }]}>
                  <View style={[s.row, { gap: 10 }]}>
                    <Text style={s.eyebrow}>TRACKS</Text>
                    {l.filled && !l.library.failure && (
                      <Text style={s.caption}>{l.library.saving ? 'Saving…' : 'Saved'}</Text>
                    )}
                  </View>
                  {(l.filled || l.tracks.length > 1) && (
                    <Btn
                      label="Clear all tracks"
                      disabled={
                        (!l.filled && l.tracks.length === 1) ||
                        l.busy ||
                        l.library.saving ||
                        !!l.library.failure
                      }
                      action={() => open('clear')}
                      style={[s.row, { height: 40, gap: 6 }]}
                    >
                      <Trash2 size={14} color={dim} />
                      <Text style={s.caption}>Clear all</Text>
                    </Btn>
                  )}
                </View>
                <ScrollView
                  ref={trackList}
                  style={{ flex: 1 }}
                  contentContainerStyle={{ gap: 10, paddingBottom: 14 }}
                  onContentSizeChange={() => {
                    if (l.tracks.length > 1 && l.selected === l.tracks.length - 1)
                      trackList.current?.scrollToEnd({ animated: true })
                  }}
                >
                  {l.tracks.map((track, i) => {
                    const active = l.selected === i,
                      c = colors[i % colors.length],
                      live = active && (status === 'Recording' || status === 'Layering'),
                      has = !!track.take
                    return (
                      <View
                        key={i}
                        style={[
                          s.row,
                          s.strip,
                          {
                            height: desktop ? 82 : small ? 52 : 61,
                            borderColor: active ? c : line,
                            backgroundColor: active ? c + '10' : '#1b1c1f',
                          },
                        ]}
                      >
                        <Btn
                          label={has ? 'Track ' + (i + 1) + ' options' : 'Select track ' + (i + 1)}
                          disabled={l.busy && !active}
                          action={() => {
                            if (!l.busy) {
                              l.select(i)
                              if (has) open('track')
                            }
                          }}
                          style={[
                            s.row,
                            { alignSelf: 'stretch', flex: 1, gap: 16, paddingLeft: 14, paddingRight: 7 },
                          ]}
                        >
                          <Text style={{ fontSize: 21, fontFamily: bold, color: c, letterSpacing: -0.9 }}>
                            {String(i + 1).padStart(2, '0')}
                          </Text>
                          <View style={{ flex: 1, opacity: !live && track.muted ? 0.3 : 1 }}>
                            {live ? (
                              <LiveWave input={l.input} color={c} />
                            ) : (
                              <Wave beats={l.beats} track={track} color={c} reduce={l.reduce} />
                            )}
                            {!live &&
                              has &&
                              (l.playing ||
                                l.paused ||
                                status === 'Recording' ||
                                status === 'Layering') && (
                                <View
                                  style={{
                                    position: 'absolute',
                                    left: l.clock.fraction * 100 + '%',
                                    height: '100%',
                                    width: 2,
                                    backgroundColor: white,
                                  }}
                                />
                              )}
                          </View>
                          {has && <ChevronRight color={dim} size={16} />}
                        </Btn>
                        {has ? (
                          <>
                            <Btn
                              label={(track.muted ? 'Unmute' : 'Mute') + ' track ' + (i + 1)}
                              style={{ width: 48, height: 48 }}
                              disabled={l.busy}
                              action={() => l.edit(i, { muted: !track.muted })}
                            >
                              {track.muted ? (
                                <VolumeX color={dim} size={19} />
                              ) : (
                                <Volume2 color={c} size={19} />
                              )}
                            </Btn>
                          </>
                        ) : (
                          <Btn
                            label={'Arm track ' + (i + 1)}
                            disabled={l.busy}
                            action={() => l.select(i)}
                            style={[s.row, { gap: 6, width: 75, height: 42 }]}
                          >
                            {active ? (
                              <View
                                style={{ width: 10, height: 10, borderRadius: 6, backgroundColor: c }}
                              />
                            ) : (
                              <Plus color={dim} size={15} />
                            )}
                            <Text style={[s.caption, { color: active ? c : dim }]}>
                              {active ? (l.busy ? 'Active' : 'Armed') : 'Arm'}
                            </Text>
                          </Btn>
                        )}
                        {!has && l.tracks.length > 1 && (
                          <Btn
                            label={'Remove track ' + (i + 1)}
                            style={s.hit}
                            disabled={l.busy}
                            action={() => l.removeTrack(i)}
                          >
                            <X size={16} color={dim} />
                          </Btn>
                        )}
                      </View>
                    )
                  })}
                  <Btn
                    label="Add track"
                    action={l.addTrack}
                    disabled={l.busy}
                    style={[
                      s.row,
                      {
                        gap: 7,
                        borderRadius: 15,
                        height: 52,
                        borderWidth: 1,
                        borderStyle: 'dashed',
                        borderColor: '#505157',
                      },
                    ]}
                  >
                    <Plus color={white} size={17} />
                    <Text style={[s.body, { color: white }]}>Add track</Text>
                  </Btn>
                </ScrollView>
              </View>
            </View>
            {!!l.library.failure && !panel && (
              <Btn label="Retry save" action={l.library.retry} disabled={l.library.saving} style={s.hit}>
                <Text style={s.error}>{l.library.failure} Retry</Text>
              </Btn>
            )}
            {!!l.warning && !panel && (
              <Text accessibilityRole="alert" style={s.error}>
                {l.warning}
              </Text>
            )}
            {!!l.message && !panel && (
              <Text accessibilityRole="alert" style={s.error}>
                {l.message}
              </Text>
            )}
          </View>
        </View>
      </View>
      <Modal visible={!!panel} transparent onRequestClose={dismiss} animationType="none">
        <View style={[s.center, { backgroundColor: '#050506ba', flex: 1, padding: 16 }]}>
          <Pressable accessibilityLabel="Dismiss" onPress={dismiss} style={StyleSheet.absoluteFill} />
          <View style={[s.modal, panel === 'trim' && { maxWidth: 590, maxHeight: '97%', padding: 14 }]}>
            <View style={s.between}>
              <Text style={[s.main, { fontSize: 22 }]}>
                {panel === 'welcome' || panel === 'library'
                  ? 'My Loops'
                  : panel === 'setup'
                    ? 'Loop setup'
                    : panel === 'settings'
                      ? 'Audio settings'
                      : panel === 'trim'
                        ? 'Trim loop · Track ' + (l.selected + 1)
                        : panel === 'clear'
                          ? 'Clear all tracks?'
                          : panel === 'retake'
                            ? 'Replace track ' + (l.selected + 1) + '?'
                            : 'Track ' + String(l.selected + 1).padStart(2, '0')}
              </Text>
              <Btn label="Close" style={s.hit} action={dismiss}>
                <X color={dim} size={22} />
              </Btn>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 16, paddingVertical: 12 }}
            >
              {panel === 'library' || panel === 'welcome' ? (
                <Library library={l.library} />
              ) : panel === 'setup' ? (
                <LoopSetup l={l} />
              ) : panel === 'trim' && current.take ? (
                <TrimEditor
                  take={current.take}
                  region={l.region}
                  bpm={l.bpm}
                  freeform={l.freeform}
                  bars={l.bars}
                  color={color}
                  playing={l.playing}
                  progress={l.clock.fraction}
                  reduce={l.reduce}
                  stop={l.stop}
                  message={l.message}
                  preview={l.previewTrim}
                  apply={(range) => {
                    open(null)
                    l.applyTrim(range)
                  }}
                />
              ) : panel === 'settings' ? (
                <>
                  <BetaUpdater disabled={l.busy || l.playing || l.library.saving} />
                  <AudioSetup l={l} />
                  <Text style={s.eyebrow}>HANDS-FREE STOP</Text>
                  {Platform.OS === 'web' ? (
                    <>
                      <Btn
                        label={l.voice ? 'Disable voice stop' : 'Enable voice stop'}
                        disabled={l.checkingVoice}
                        style={[s.settings, s.between]}
                        action={l.toggleVoice}
                      >
                        <Text style={s.body}>Say “stop loop”</Text>
                        <Text style={[s.main, { color: l.voice ? accent : dim }]}>
                          {l.checkingVoice ? 'Checking…' : l.voice ? 'On' : 'Off'}
                        </Text>
                      </Btn>
                      <Text style={s.body}>
                        Experimental. Uses installed US English recognition on this device during the take
                        only. Your voice may be recorded. Tap the track to trim it out.
                      </Text>
                    </>
                  ) : (
                    <Text style={s.body}>
                      With {Platform.OS === 'ios' ? 'Voice Control' : 'Voice Access'} enabled, try saying
                      “Tap Finish” during a take. Microphone sharing varies by device.
                    </Text>
                  )}
                  <Text style={s.body}>
                    Count-in gives you four clicks and flashes before recording. Visual keeps the pulse
                    going silently. Audio adds a click on each beat. With bleed reduction, stay quiet for
                    the listening pass before the count-in.
                  </Text>
                  <Text style={s.body}>
                    Completed loops save locally in My Loops. Export a WAV to share your mix.
                  </Text>
                </>
              ) : panel === 'track' ? (
                <>
                  <View style={s.between}>
                    <Text style={s.body}>Volume</Text>
                    <Step
                      value={Math.round(current.gain * 100)}
                      unit="%"
                      min={0}
                      max={150}
                      step={10}
                      action={(n) => l.edit(l.selected, { gain: n / 100 })}
                    />
                  </View>
                  <Btn label="Trim loop" style={s.settings} action={() => trim(l.selected)}>
                    <Text style={s.main}>Trim loop</Text>
                  </Btn>
                  <Btn label="Replace take" style={s.settings} action={() => open('retake')}>
                    <Text style={s.main}>Record again</Text>
                  </Btn>
                  <Btn
                    label="Remove take"
                    disabled={l.library.saving || !!l.library.failure}
                    style={s.settings}
                    action={() => {
                      l.clear(l.selected)
                      dismiss()
                    }}
                  >
                    <Text style={[s.main, { color: accent }]}>Clear track</Text>
                  </Btn>
                </>
              ) : (
                <>
                  <Text style={s.body}>
                    {panel === 'clear'
                      ? 'Start with an empty track. Your saved loop stays in My Loops.'
                      : 'The existing part will play as backing. The new take replaces it when recording finishes.'}
                  </Text>
                  <Btn
                    label="Confirm"
                    style={[s.settings, { backgroundColor: accent }]}
                    action={() => {
                      if (panel === 'clear') l.clear()
                      else void l.record()
                      dismiss()
                    }}
                  >
                    <Text style={[s.main, { color: ink }]}>
                      {panel === 'clear' ? 'Clear tracks' : l.countIn ? 'Start count-in' : 'Record'}
                    </Text>
                  </Btn>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  )
}

export default function App() {
  const [ready, error] = useFonts({ SpaceGrotesk_700Bold, SpaceGrotesk_500Medium })
  return <SafeAreaProvider style={s.page}>{(ready || error) && <Studio />}</SafeAreaProvider>
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: ink },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  caption: { fontFamily: med, fontSize: 13, color: dim },
  main: { fontFamily: bold, fontSize: 16, color: white },
  body: { fontFamily: med, fontSize: 15, color: dim, lineHeight: 21 },
  eyebrow: { fontFamily: bold, color: dim, fontSize: 12, letterSpacing: 1.6 },
  hit: { minWidth: 38, minHeight: 42 },
  side: { width: 50, height: 70, gap: 7 },
  divider: { height: 18, width: 1, backgroundColor: '#434448' },
  pill: {
    paddingHorizontal: 14,
    height: 38,
    borderWidth: 1,
    borderColor: '#4c4d52',
    gap: 7,
    borderRadius: 24,
  },
  settings: {
    borderWidth: 1,
    borderColor: line,
    borderRadius: 15,
    backgroundColor: '#1c1d20',
    minHeight: 50,
    paddingHorizontal: 5,
  },
  strip: { paddingRight: 5, borderWidth: 1, borderRadius: 15 },
  error: { color: '#ff9873', textAlign: 'center', padding: 8, fontFamily: med },
  modal: {
    backgroundColor: '#202124',
    width: '100%',
    maxWidth: 425,
    maxHeight: '88%',
    borderRadius: 22,
    padding: 22,
    borderColor: line,
    borderWidth: 1,
  },
})
