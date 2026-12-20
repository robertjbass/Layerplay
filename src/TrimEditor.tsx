import React, { useMemo, useRef, useState } from 'react'
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Line, Path } from 'react-native-svg'
import { ChevronLeft, ChevronRight, Pause, Play, Square, Plus, Minus } from 'lucide-react-native'
import { RATE, type Region, type Take } from './audio'

import {
  clamp,
  firstNoteStart,
  moveEdge,
  noteStarts,
  smoothBar,
  windowAt,
  type Edge,
  type Snap,
} from './trim'
type Props = {
  take: Take
  region: Region
  bars: number
  bpm: number
  freeform: boolean
  reduce: boolean
  color: string
  playing: boolean
  progress: number
  message: string
  preview(region: Region, join?: boolean, seekSeconds?: number): void
  stop(): void
  apply(region: Region): void
}

function Handle({
  edge,
  ratio,
  color,
  move,
}: {
  edge: Edge
  ratio: number
  color: string
  move(delta: number, begin: boolean): void
}) {
  const last = useRef(0)
  const latest = useRef(move)
  latest.current = move
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          last.current = 0
          latest.current(0, true)
        },
        // Use a fixed origin and commit only intentional moves. Ignore release
        // coordinates and small changes in touch area when the finger lifts.
        onPanResponderMove: (_, state) => {
          if (state.numberActiveTouches !== 1 || Math.abs(state.dx - last.current) < 3) return
          last.current = state.dx
          latest.current(state.dx, false)
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  )
  return (
    <View
      {...pan.panHandlers}
      accessibilityLabel={edge === 'from' ? 'Start handle' : 'End handle'}
      style={{
        position: 'absolute',
        left: ratio * 100 + '%',
        top: edge === 'from' ? 0 : '50%',
        bottom: edge === 'from' ? '50%' : 0,
        width: 36,
        marginLeft: -18,
        alignItems: 'center',
        justifyContent: 'center',
        ...{ touchAction: 'none' },
      }}
    >
      <View
        pointerEvents="none"
        style={{
          width: 18,
          height: 38,
          borderRadius: 6,
          backgroundColor: color,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View style={{ height: 17, width: 3, borderRadius: 2, backgroundColor: '#161719' }} />
      </View>
    </View>
  )
}

export function TrimEditor({
  take,
  region,
  bars,
  bpm,
  freeform,
  reduce,
  color,
  playing,
  progress,
  preview,
  message,
  stop,
  apply,
}: Props) {
  const [draft, setDraft] = useState(region)
  const [snap, setSnap] = useState<Snap>(freeform ? 'Fine' : 'Beat')
  const [width, setWidth] = useState(1)
  const [focus, setFocus] = useState<Edge>('to')
  const source = take.source ?? take
  const pcm = (reduce && source.clean) || source.raw
  const total = pcm.length
  const step = freeform ? (RATE * 60) / bpm : total / (bars * 4)
  const [view, setView] = useState<Region>({ from: 0, to: total })
  const size = view.to - view.from
  const zoom = Math.round(total / size)
  const span = draft.to - draft.from
  const smooth = draft.overlap ? draft : freeform ? smoothBar(draft, bpm) : undefined
  const ratio = (frame: number) => (frame - view.from) / size
  const start = clamp(ratio(draft.from), 0, 1)
  const end = clamp(ratio(draft.to), 0, 1)
  // Keep a source-frame position so resizing a selection doesn't move a paused note.
  const [parked, park] = useState<number>()
  const inside = parked !== undefined && parked >= draft.from && parked < draft.to
  const cursor = playing ? progress : inside ? (parked - draft.from) / span : 0
  const head = ratio(draft.from + cursor * span)
  const anchor = useRef(0)
  const dragged = useRef(false)
  const latest = useRef({ playing, stop })
  latest.current = { playing, stop }
  function moveCursor(fraction: number) {
    park(draft.from + clamp(Math.round(fraction * span), 0, span - 1))
  }
  function togglePreview() {
    if (playing) {
      moveCursor(progress)
      stop()
    } else preview(draft, false, (cursor * span) / RATE)
  }
  const [railWidth, setRailWidth] = useState(1)
  const rail = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          if (latest.current.playing) latest.current.stop()
          anchor.current = e.nativeEvent.locationX
          moveCursor(anchor.current / railWidth)
        },
        onPanResponderMove: (_, g) => moveCursor((anchor.current + g.dx) / railWidth),
        onPanResponderTerminationRequest: () => false,
      }),
    [railWidth, span, draft.from],
  )
  const fineMs = zoom >= 8 ? 1 : zoom >= 4 ? 5 : 10
  const dragStart = useRef(0)
  const visible = useRef(view)
  visible.current = view
  const dragView = useRef(view)
  const hits = useMemo(() => noteStarts(pcm), [pcm])
  const firstNote = useMemo(() => (freeform ? firstNoteStart(pcm, bpm) : undefined), [pcm, bpm, freeform])
  const marks = useMemo(() => {
    const stride = size / step > 16 ? Math.ceil(size / step / 16) * 4 : 1
    const grid = []
    for (let i = Math.ceil((view.from * 2) / (stride * step)); (i * stride * step) / 2 < view.to; i++) {
      const beat = (i * stride) / 2
      grid.push({ at: (beat * step - view.from) / size, beat, major: i % 2 === 0 })
    }
    return grid
  }, [step, size, view])
  const wave = useMemo(() => {
    const bins = 400
    const peaks = new Float32Array(bins)
    let max = 0.001
    for (let i = view.from; i < view.to; i++) {
      const at = Math.floor(((i - view.from) * bins) / size)
      peaks[at] = Math.max(peaks[at], Math.abs(pcm[i]))
      max = Math.max(max, peaks[at])
    }
    return Array.from(peaks, (v, i) => {
      const h = Math.max(0.45, 43 * Math.sqrt(v / max))
      return 'M' + (i + 0.5) + ' ' + (50 - h) + 'v' + 2 * h
    }).join(' ')
  }, [pcm, size, view])
  function zoomTo(next: number, edge = focus) {
    const z = clamp(next, 1, 32)
    setFocus(edge)
    const point = draft[edge]
    setView(windowAt(total, z, point, edge === 'from' ? 0.3 : 0.7))
  }
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          dragView.current = visible.current
          dragged.current = false
          anchor.current = e.nativeEvent.locationX
          if (size === total && latest.current.playing) latest.current.stop()
        },
        onPanResponderMove: (_, g) => {
          if (g.numberActiveTouches !== 1 || (Math.abs(g.dx) < 3 && !dragged.current)) return
          dragged.current = true
          if (size === total)
            moveCursor(((anchor.current + g.dx - (draft.from / size) * width) * size) / (span * width))
          else setView(windowAt(total, total / size, dragView.current.from - (g.dx * size) / width, 0))
        },
        onPanResponderRelease: () => {
          if (!dragged.current) {
            if (latest.current.playing) latest.current.stop()
            moveCursor((dragView.current.from + (size * anchor.current) / width - draft.from) / span)
          }
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [width, size, total, span, draft.from],
  )
  function adjust(edge: Edge, dir: number) {
    if (playing) stop()
    const next = moveEdge(
      draft,
      edge,
      draft[edge] + (dir * fineMs * RATE) / 1000,
      total,
      step,
      snap,
      hits,
      dir,
    )
    setFocus(edge)
    setDraft(next)
    if (ratio(next[edge]) < 0.04 || ratio(next[edge]) > 0.96)
      setView(windowAt(total, zoom, next[edge], edge === 'from' ? 0.3 : 0.7))
  }
  const btn = (
    label: string,
    content: React.ReactNode,
    action: () => void,
    active = false,
    disabled = false,
    flex = 0,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => [
        t.button,
        flex > 0 && { flex },
        active && { backgroundColor: color },
        { opacity: disabled ? 0.38 : pressed ? 0.7 : 1 },
      ]}
    >
      {typeof content === 'string' ? (
        <Text style={[t.text, active && { color: '#121316' }]}>{content}</Text>
      ) : (
        content
      )}
    </Pressable>
  )
  return (
    <View style={{ gap: 9 }}>
      <View style={t.row}>
        {btn(
          playing ? 'Pause preview' : 'Preview trim',
          <>
            {playing ? (
              <Pause size={17} color="#141517" fill="#141517" />
            ) : (
              <Play size={17} color="#141517" fill="#141517" />
            )}
            <Text style={[t.text, { color: '#141517' }]}>{playing ? 'Pause' : 'Play'}</Text>
          </>,
          togglePreview,
          true,
          false,
          1.3,
        )}
        {btn(
          'Stop preview',
          <Square size={15} color="white" fill="white" />,
          () => {
            stop()
            park(undefined)
          },
          false,
          !playing && !inside,
        )}
        {btn('Preview loop join', 'Hear join', () => preview(draft, true), false, false, 1)}
      </View>
      <View style={[t.row, { gap: 12 }]}>
        <Text style={[t.text, { color, width: 58 }]}>{((cursor * span) / RATE).toFixed(2)}s</Text>
        <View
          {...rail.panHandlers}
          accessibilityLabel="Scrub preview"
          testID="trim-scrub"
          onLayout={(e) => setRailWidth(e.nativeEvent.layout.width)}
          style={{ flex: 1, height: 40, justifyContent: 'center', ...{ touchAction: 'none' } }}
        >
          <View pointerEvents="none" style={{ height: 5, backgroundColor: '#45474d', borderRadius: 3 }}>
            <View
              style={{ width: cursor * 100 + '%', height: 5, backgroundColor: color, borderRadius: 3 }}
            />
            <View
              style={{
                position: 'absolute',
                left: cursor * 100 + '%',
                marginLeft: -8,
                top: -6,
                width: 17,
                height: 17,
                borderRadius: 9,
                backgroundColor: 'white',
              }}
            />
          </View>
        </View>
        <Text style={[t.info, { marginLeft: 2 }]}>/ {(span / RATE).toFixed(2)}s</Text>
      </View>
      {!!message && <Text style={[t.info, { color: '#ff9873' }]}>{message}</Text>}
      <View style={t.row}>
        <Text style={[t.text, { flex: 1 }]}>Zoom</Text>
        {btn('Zoom out', <Minus color="white" size={17} />, () => zoomTo(zoom / 2), false, zoom === 1)}
        <Text style={[t.text, { width: 40, textAlign: 'center' }]}>{zoom}×</Text>
        {btn('Zoom in', <Plus color="white" size={17} />, () => zoomTo(zoom * 2), false, zoom >= 32)}
        {btn('Fit waveform', 'Fit', () => zoomTo(1), false, zoom === 1)}
      </View>
      <View style={{ marginHorizontal: 10 }}>
        <View style={{ height: 18, overflow: 'hidden' }}>
          {marks
            .filter((m) => m.major && m.at < 0.96)
            .map((m) => (
              <Text
                key={m.beat}
                style={[t.mark, { left: 100 * m.at + '%', color: m.beat % 4 === 0 ? color : '#aeafb5' }]}
              >
                {m.beat + 1}
              </Text>
            ))}
        </View>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: 112, backgroundColor: '#121316' }}
        >
          <Svg width="100%" height="100%" viewBox="0 0 400 100" preserveAspectRatio="none">
            {marks.map((m) => (
              <Line
                key={m.beat}
                x1={400 * m.at}
                x2={400 * m.at}
                y1={0}
                y2={100}
                stroke={m.beat % 4 === 0 ? '#929397' : m.major ? '#63656a' : '#35363b'}
                strokeWidth={m.major ? 1.5 : 0.8}
              />
            ))}
            <Path d={wave} stroke={color} strokeWidth={0.9} />
            {snap === 'Note' &&
              hits
                .filter((frame) => frame >= view.from && frame <= view.to)
                .map((frame) => (
                  <Line
                    key={frame}
                    x1={400 * ratio(frame)}
                    x2={400 * ratio(frame)}
                    y1={0}
                    y2={100}
                    stroke="#fff"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                  />
                ))}
          </Svg>
          <View pointerEvents="none" style={[t.mask, { left: 0, width: 100 * start + '%' }]} />
          <View pointerEvents="none" style={[t.mask, { right: 0, width: 100 * (1 - end) + '%' }]} />
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 100 * start + '%',
              width: 100 * (end - start) + '%',
              borderColor: color,
              borderTopWidth: 2,
              borderBottomWidth: 2,
            }}
          />
          {(playing || inside) && head >= 0 && head <= 1 && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: head * 100 + '%',
                width: 2,
                backgroundColor: 'white',
              }}
            />
          )}
          <View
            accessibilityLabel="Waveform"
            {...pan.panHandlers}
            style={[StyleSheet.absoluteFill, { position: 'absolute', ...{ touchAction: 'none' } }]}
          />
          {(['from', 'to'] as const).map((edge) => {
            const at = ratio(draft[edge])
            if (at < 0 || at > 1) return null
            return (
              <React.Fragment key={edge}>
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: 100 * at + '%',
                    width: 2,
                    marginLeft: -1,
                    backgroundColor: color,
                  }}
                />
                <Handle
                  edge={edge}
                  color={color}
                  ratio={at}
                  move={(delta, begin) => {
                    if (begin) {
                      dragStart.current = draft[edge]
                      setFocus(edge)
                      return
                    }
                    if (playing) stop()
                    const frame = clamp(dragStart.current + (delta * size) / width, view.from, view.to)
                    setDraft((d) => {
                      const next = moveEdge(d, edge, frame, total, step, snap, hits)
                      return next[edge] < view.from || next[edge] > view.to ? d : next
                    })
                  }}
                />
              </React.Fragment>
            )
          })}
        </View>
        {zoom > 1 && (
          <View style={{ height: 5, marginTop: 6, borderRadius: 4, backgroundColor: '#101114' }}>
            <View
              style={{
                left: (100 * view.from) / total + '%',
                width: (100 * size) / total + '%',
                height: 5,
                borderRadius: 4,
                backgroundColor: color,
              }}
            />
          </View>
        )}
      </View>
      <View style={t.row}>
        <Text style={t.text}>Snap</Text>
        {(['Fine', 'Beat', 'Note'] as const).map((mode) => (
          <React.Fragment key={mode}>
            {btn(
              'Snap ' + mode,
              mode,
              () => setSnap(mode),
              snap === mode,
              mode === 'Note' && !hits.length,
              1,
            )}
          </React.Fragment>
        ))}
      </View>
      <Text style={t.info}>
        {snap === 'Fine'
          ? 'Fine · ' + fineMs + ' ms'
          : snap === 'Beat'
            ? 'Snap to beat · ' + bpm + ' BPM'
            : 'Snap to detected note starts'}
      </Text>
      {(['from', 'to'] as const).map((edge) => {
        const label = edge === 'from' ? 'Start' : 'End'
        return (
          <View key={edge} style={t.row}>
            {btn(
              'Focus ' + label,
              <Text style={[t.text, { color: focus === edge ? color : 'white' }]}>{label}</Text>,
              () => zoomTo(zoom, edge),
              false,
              false,
              1,
            )}
            {btn(label + ' earlier', <ChevronLeft color="white" size={19} />, () => adjust(edge, -1))}
            <Text style={[t.text, { minWidth: 66, textAlign: 'center' }]}>
              {(draft[edge] / RATE).toFixed(zoom >= 4 ? 3 : 2)}s
            </Text>
            {btn(label + ' later', <ChevronRight color="white" size={19} />, () => adjust(edge, 1))}
          </View>
        )
      })}
      {draft.from === 0 && firstNote !== undefined && draft.to - firstNote >= RATE * 0.1 && (
        <View style={t.row}>
          {btn('Start at first note', 'Start at first note', () => {
            stop()
            park(undefined)
            setDraft({ from: firstNote, to: draft.to })
            setView({ from: 0, to: total })
            setFocus('from')
          })}
          <Text style={[t.info, { flex: 1 }]}>
            Skip {Math.round((firstNote * 1000) / RATE)} ms at the start
          </Text>
        </View>
      )}
      {smooth?.overlap ? (
        <View style={t.row}>
          {btn(
            draft.overlap ? 'Disable smoothing' : 'Smooth to bar',
            draft.overlap ? 'Smooth ✓' : 'Smooth to bar',
            () => {
              stop()
              setDraft(draft.overlap ? { from: draft.from, to: draft.to + draft.overlap } : smooth)
              setView({ from: 0, to: total })
              setFocus('to')
            },
            !!draft.overlap,
          )}
          <Text style={[t.info, { flex: 1 }]}>
            {((smooth.to - smooth.from) / RATE).toFixed(2)}s loop · Fade the last{' '}
            {Math.round((smooth.overlap * 1000) / RATE)} ms over the start.
          </Text>
        </View>
      ) : null}
      <View style={t.row}>
        {btn(
          'Restore full loop',
          'Full loop',
          () => {
            stop()
            park(undefined)
            setDraft({ from: 0, to: total })
            zoomTo(1)
          },
          false,
          false,
          1,
        )}
        {btn('Apply trim', 'Apply trim', () => apply(draft), true, false, 1.25)}
      </View>
      <Text style={t.info}>
        Tap the waveform or drag Scrub to listen. When zoomed, drag the waveform to pan. Trimming keeps the
        originals.
      </Text>
    </View>
  )
}
const t = StyleSheet.create({
  row: { flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'space-between' },
  mask: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#090a0dd6' },
  text: { fontFamily: 'SpaceGrotesk_700Bold', fontSize: 14, color: '#f7f5f0' },
  info: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 13, lineHeight: 18, color: '#b5b7be' },
  mark: { position: 'absolute', fontFamily: 'SpaceGrotesk_700Bold', fontSize: 12 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 5,
    minHeight: 44,
    minWidth: 42,
    paddingHorizontal: 6,
    borderRadius: 12,
    backgroundColor: '#333439',
  },
})
