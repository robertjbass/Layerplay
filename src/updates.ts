// This public distribution repository contains no application source. Only
// accept the expected asset name at the canonical URL, never a URL from JSON.
const distribution = 'robertjbass/Layerplay-Releases'
export const releases = 'https://github.com/' + distribution + '/releases'
export const releaseApi = 'https://api.github.com/repos/' + distribution + '/releases?per_page=100'
export const betaVersion = '0.1.0-beta.5'

export function installedBetaLabel(version: string) {
  const parts = versionParts(version)
  return parts ? 'Beta ' + parts[3] + ' installed' : 'Installed version'
}

function versionParts(version: string) {
  const match = /^(\d+)\.(\d+)\.(\d+)-beta\.(\d+)$/.exec(version)
  const parts = match?.slice(1).map(Number)
  return parts?.every(Number.isSafeInteger) ? parts : undefined
}
export function isNewer(version: string, current: string) {
  const a = versionParts(version),
    b = versionParts(current)
  if (!a || !b) return false
  const i = a.findIndex((v, i) => v !== b[i])
  return i >= 0 && a[i] > b[i]
}

type Release = {
  draft?: boolean
  tag_name?: string
  assets?: { name: string; digest?: string; state?: string }[]
}
export function latestBeta(items: Release[], current: string) {
  let best: { version: string; digest: string; url: string } | undefined
  for (const item of items) {
    if (item.draft || !item.tag_name?.startsWith('v')) continue
    const version = item.tag_name.slice(1)
    if (!isNewer(version, best?.version ?? current)) continue
    const asset = item.assets?.find((a) => a.name === 'Layerplay-Beta.apk' && a.state === 'uploaded')
    if (!asset?.digest || !/^sha256:[0-9a-f]{64}$/.test(asset.digest)) continue
    best = {
      version,
      digest: asset.digest.slice(7),
      url: releases + '/download/v' + version + '/Layerplay-Beta.apk',
    }
  }
  return best
}
