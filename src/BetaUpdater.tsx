import React, { useEffect, useRef, useState } from 'react'
import { Linking, Platform, Pressable, Text, View } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { File, Paths } from 'expo-file-system'
import { installedBetaLabel, latestBeta, releaseApi, releases } from './updates'

type Installer = {
  betaVersion?(): string | null
  requestInstallSource(): boolean
  installBeta(digest: string, version: string): Promise<void>
}
const installer =
  Platform.OS === 'android' ? requireOptionalNativeModule<Installer>('LayerplayRouting') : null
const current = installer?.betaVersion?.()
let downloading = false

export function BetaUpdater({ disabled }: { disabled: boolean }) {
  const [message, tell] = useState('')
  const [pending, setPending] = useState(false)
  const [update, setUpdate] = useState<ReturnType<typeof latestBeta>>()
  const [manual, setManual] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  if (!current || !installer) return null

  async function action() {
    if (pending || disabled || !installer || !current) return
    setPending(true)
    try {
      if (manual) {
        await Linking.openURL(releases)
        setManual(false)
        return
      }
      if (!update) {
        tell('Checking for a newer beta…')
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 15000)
        try {
          const response = await fetch(releaseApi, {
            signal: controller.signal,
            headers: { Accept: 'application/vnd.github+json' },
          })
          if (!response.ok) {
            setManual(true)
            tell('Could not check for updates. Try the public releases page.')
            return
          }
          const items = await response.json()
          if (!Array.isArray(items)) throw new Error('Invalid release list')
          const next = latestBeta(items, current)
          setUpdate(next)
          tell(next ? 'Available · ' + next.version : 'You have the latest published beta.')
        } finally {
          clearTimeout(timeout)
        }
        return
      }
      if (downloading) {
        tell('An update is already downloading.')
        return
      }
      if (!installer.requestInstallSource()) {
        tell('Allow installs from Layerplay Beta, then return and tap Download again.')
        return
      }
      downloading = true
      try {
        tell('Downloading and verifying…')
        const apk = new File(Paths.cache, 'layerplay-update.apk')
        if (apk.exists) apk.delete()
        await File.downloadFileAsync(update.url, apk)
        if (!mounted.current) return
        await installer.installBeta(update.digest, update.version)
        tell('Confirm the update in Android.')
      } finally {
        downloading = false
      }
    } catch {
      tell('Update unavailable. Check your connection or the public releases page.')
      setManual(true)
      setUpdate(undefined)
    } finally {
      setPending(false)
    }
  }

  return (
    <View style={{ gap: 7 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ color: '#78ddbd', fontWeight: '600', fontSize: 15 }}>
            {installedBetaLabel(current)}
          </Text>
          <Text style={{ color: '#c4c4cb', fontSize: 13 }}>{current}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={disabled || pending}
          onPress={action}
          style={{
            paddingHorizontal: 12,
            minHeight: 44,
            justifyContent: 'center',
            backgroundColor: '#35241f',
            borderRadius: 12,
            opacity: disabled || pending ? 0.55 : 1,
          }}
        >
          <Text style={{ color: '#ff926d', fontWeight: '600' }}>
            {manual ? 'Open releases' : update ? 'Download & install' : 'Check for updates'}
          </Text>
        </Pressable>
      </View>
      {(!!message || disabled) && (
        <Text style={{ color: '#bebec4' }}>
          {disabled ? 'Stop playback and wait for Saved to update.' : message}
        </Text>
      )}
    </View>
  )
}
