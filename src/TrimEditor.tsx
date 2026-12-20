import React, { useMemo, useRef, useState } from 'react'
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Line, Path } from 'react-native-svg'
import { ChevronLeft, ChevronRight, Play, Square } from 'lucide-react-native'
import { RATE, type Region, type Take } from './audio'

type Edge = keyof Region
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
  preview(region: Region): void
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
  const latest = useRef(move)
  latest.current = move
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => latest.current(0, true),
        onPanResponderMove: (_, state) => latest.current(state.dx, false),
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
  stop,
  apply,
}: Props) {
  const [draft, setDraft] = useState(region)
  const [snap, setSnap] = useState(!freeform)
  const [width, setWidth] = useState(1)
  const dragStart = useRef(0)
  const source = take.source ?? take
  const pcm = (reduce && source.clean) || source.raw
  const total = pcm.length
  const beats = freeform ? (total * bpm) / (RATE * 60) : bars * 4
  const spacing = beats > 16 ? Math.ceil(beats / 16 / 4) * 4 : 1
  const step = total / beats
  const span = draft.to - draft.from
  const wave = useMemo(() => {
    const bins = 300,
      peaks = new Float32Array(bins)
    let max = 0.001
    for (let i = 0; i < pcm.length; i++) {
      const at = Math.floor((i * bins) / pcm.length)
      peaks[at] = Math.max(peaks[at], Math.abs(pcm[i]))
      max = Math.max(max, peaks[at])
    }
    return Array.from(peaks, (v, i) => {
      const h = Math.max(0.5, 43 * Math.sqrt(v / max))
      return 'M' + (i + 0.5) + ' ' + (50 - h) + 'v' + 2 * h
    }).join(' ')
  }, [pcm])
  function change(edge: Edge, frame: number) {
    if (playing) stop()
    const min = Math.min(total, snap ? Math.floor(step) : Math.round(RATE * 0.1))
    const next = Math.round(snap ? Math.round(frame / step) * step : frame)
    setDraft((d) => ({
      ...d,
      [edge]:
        edge === 'from'
          ? Math.max(0, Math.min(next, d.to - min))
          : Math.min(total, Math.max(next, d.from + min)),
    }))
  }
  function adjust(edge: Edge, dir: number) {
    change(edge, draft[edge] + dir * (snap ? step : RATE / 100))
  }
  const start = draft.from / total,
    end = draft.to / total
  return (
    <View style={{ gap: 14 }}>
      <Text style={t.info}>
        Drag the handles to set the loop for all tracks. The original takes are kept.
      </Text>
      <View style={{ marginHorizontal: 8 }}>
        <View style={{ flexDirection: 'row', height: 20, marginBottom: 6 }}>
          {Array.from({ length: Math.ceil(beats / spacing) }, (_, i) => (
            <Text
              key={i}
              style={[
                t.mark,
                {
                  position: 'absolute',
                  left: (100 * i * spacing) / beats + '%',
                  color: (i * spacing) % 4 === 0 ? color : '#aeafb5',
                },
              ]}
            >
              {spacing > 1 ? (i * spacing) / 4 + 1 : (i % 4) + 1}
            </Text>
          ))}
        </View>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: 138, backgroundColor: '#121316' }}
        >
          <Svg width="100%" height="100%" viewBox="0 0 300 100" preserveAspectRatio="none">
            {Array.from({ length: Math.ceil((beats * 2) / spacing) }, (_, i) => (
              <Line
                key={i}
                x1={(300 * i * spacing) / (beats * 2)}
                x2={(300 * i * spacing) / (beats * 2)}
                y1={0}
                y2={100}
                stroke={i % 8 === 0 ? '#85868a' : i % 2 === 0 ? '#54565b' : '#292b30'}
                strokeWidth={i % 8 === 0 ? 1.4 : 0.8}
              />
            ))}
            <Path d={wave} stroke={color} strokeWidth={0.9} />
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
              width: (100 * span) / total + '%',
              borderWidth: 2,
              borderColor: color,
            }}
          />
          {playing && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 100 * (start + progress * (end - start)) + '%',
                width: 2,
                backgroundColor: 'white',
              }}
            />
          )}
          {(['from', 'to'] as const).map((edge) => (
            <Handle
              key={edge}
              edge={edge}
              color={color}
              ratio={draft[edge] / total}
              move={(delta, begin) => {
                if (begin) {
                  dragStart.current = draft[edge]
                  return
                }
                change(edge, dragStart.current + (delta * total) / width)
              }}
            />
          ))}
        </View>
      </View>
      <View style={t.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle beat snap"
          onPress={() => {
            if (playing) stop()
            setSnap(!snap)
          }}
          style={t.button}
        >
          <Text style={[t.text, { color: snap ? color : '#fcfcfc' }]}>
            {snap ? 'Snap to beat' : 'Fine · 10 ms'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Restore full loop"
          onPress={() => {
            stop()
            setDraft({ from: 0, to: total })
          }}
          style={t.button}
        >
          <Text style={t.text}>Full loop</Text>
        </Pressable>
      </View>
      {(['from', 'to'] as const).map((edge) => {
        const label = edge === 'from' ? 'Start' : 'End'
        return (
          <View style={t.row} key={edge}>
            <Text style={[t.text, { flex: 1 }]}>{label}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label + ' earlier'}
              style={t.button}
              onPress={() => adjust(edge, -1)}
            >
              <ChevronLeft color="white" size={18} />
            </Pressable>
            <Text style={[t.text, { minWidth: 64, textAlign: 'center' }]}>
              {(draft[edge] / RATE).toFixed(2)}s
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label + ' later'}
              style={t.button}
              onPress={() => adjust(edge, 1)}
            >
              <ChevronRight color="white" size={18} />
            </Pressable>
          </View>
        )
      })}
      <View style={t.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Stop preview' : 'Preview trim'}
          onPress={() => (playing ? stop() : preview(draft))}
          style={[t.button, { flex: 1, flexDirection: 'row', gap: 6 }]}
        >
          {playing ? (
            <Square size={14} fill="white" color="white" />
          ) : (
            <Play size={14} fill="white" color="white" />
          )}
          <Text style={t.text}>{(span / RATE).toFixed(2)}s</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Apply trim"
          onPress={() => apply(draft)}
          style={[t.button, { flex: 1, backgroundColor: color }]}
        >
          <Text style={[t.text, { color: '#141517' }]}>Apply trim</Text>
        </Pressable>
      </View>
    </View>
  )
}
const t = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'space-between' },
  mask: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#090a0dd6' },
  text: { fontFamily: 'SpaceGrotesk_700Bold', fontSize: 14, color: '#f7f5f0' },
  info: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 14, lineHeight: 20, color: '#b5b7be' },
  mark: { flex: 1, fontFamily: 'SpaceGrotesk_700Bold', fontSize: 12 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 42,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#333439',
  },
})
