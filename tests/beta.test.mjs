import test from 'node:test'
import assert from 'node:assert/strict'
import { frames, guide, monitor, withCleanCapture } from '../src/audio.ts'
import { addPass, readPass } from '../src/layers.ts'
import { installedBetaLabel, latestBeta, isNewer, releaseApi, releases } from '../src/updates.ts'

test('installed label reflects the device version even when a newer beta exists', () => {
  assert.equal(installedBetaLabel('0.1.0-beta.4'), 'Beta 4 installed')
  assert.equal(installedBetaLabel('0.2.0-beta.12'), 'Beta 12 installed')
  assert.equal(installedBetaLabel('unknown'), 'Installed version')
})

test('only newer published betas with verifiable assets qualify, including prereleases', () => {
  const asset = { name: 'Layerplay-Beta.apk', state: 'uploaded', digest: 'sha256:' + 'b'.repeat(64) }
  const releases = ['v0.1.0-beta.9', 'v0.1.0-beta.10', 'v0.1.0-beta.3', 'v999', 'v0.1.1-beta.2/x'].map(
    (tag_name) => ({ tag_name, assets: [asset] }),
  )
  releases.push(
    { tag_name: 'v0.3.0-beta.1', draft: true, assets: [asset] },
    { tag_name: 'v0.5.0-beta.1', assets: [{ ...asset, digest: 'invalid' }] },
  )
  const next = latestBeta(releases, '0.1.0-beta.2')
  assert.equal(next.version, '0.1.0-beta.10')
  assert.equal(
    next.url,
    'https://github.com/robertjbass/Layerplay-Releases/releases/download/v0.1.0-beta.10/Layerplay-Beta.apk',
  )
  assert.equal(latestBeta(releases, next.version), undefined)
  assert.ok(isNewer('1.0.0-beta.1', '0.9.0-beta.12'))
})
test('updater uses the public feed and ignores asset URLs from release metadata', () => {
  const repo = 'robertjbass/Layerplay-Releases'
  assert.equal(releaseApi, 'https://api.github.com/repos/' + repo + '/releases?per_page=100')
  assert.equal(releases, 'https://github.com/' + repo + '/releases')
  const asset = {
    name: 'Layerplay-Beta.apk',
    state: 'uploaded',
    digest: 'sha256:' + 'a'.repeat(64),
    browser_download_url: 'https://example.com/other.apk',
  }
  const feed = [{ tag_name: 'v0.1.0-beta.3', prerelease: true, assets: [asset] }]
  assert.equal(
    latestBeta(feed, '0.1.0-beta.2').url,
    releases + '/download/v0.1.0-beta.3/Layerplay-Beta.apk',
  )
  assert.equal(latestBeta(feed, '0.1.0-beta.3'), undefined)
  feed[0].tag_name = 'v0.1.0-beta.4'
  assert.equal(latestBeta(feed, '0.1.0-beta.3').version, '0.1.0-beta.4')
})

test('overdub combines the same time slots without erasing prior passes or changing loop length', () => {
  const region = { from: 500, to: 5500 }
  const one = addPass(undefined, new Float32Array(3000).fill(0.2), 2000, region, 6500)
  const two = addPass(one, new Float32Array(5000).fill(0.3), 0, region, 6500)
  assert.equal(two.take.raw.length, 5000)
  assert.equal(two.take.source.raw[300], 0)
  assert.equal(two.take.raw[3000], 0.5)
  assert.equal(one.take.raw[3000], Math.fround(0.2))
  assert.equal(two.take.raw[1000], Math.fround(0.3))
  assert.throws(() => addPass(one, new Float32Array(4000), 2000, region, 6500))
})
test('reading a pass observes exact offsets and requested frame counts', async () => {
  const mic = { readFrames: async (from, n) => Float32Array.from({ length: n }, (_, i) => from + i) }
  assert.deepEqual([...(await readPass(mic, -2, 5))], [0, 0, 0, 1, 2])
  assert.deepEqual([...(await readPass(mic, 48000, 3))], [48000, 48001, 48002])
})
test('guide level controls the count and the beat, leaving backing untouched', () => {
  for (const sound of ['A', 'Click']) {
    const backing = new Float32Array(frames(96, 1)).fill(0.05)
    const silent = guide(96, 1, backing, false, 'Audio', true, sound, 0)
    assert.equal(silent.samples.slice(0, silent.start).some(Boolean), false)
    assert.deepEqual(silent.samples.slice(silent.start, silent.start + backing.length), backing)
    const loud = guide(96, 1, backing, false, 'Audio', true, sound, 2)
    const base = monitor(new Float32Array(), 96, 1, 'Audio', sound)
    assert.equal(loud.samples[360], base[360] * 2)
    assert.ok(Math.abs(loud.samples[loud.start + 360] - 0.05 - base[360] * 2) < 1e-6)
  }
})

test('acoustic cleanup keeps the untrimmed original and matches the selected frames', () => {
  const raw = new Float32Array(4000).fill(0.5)
  const filtered = new Float32Array(4500)
  filtered[1800] = 0.25
  const take = withCleanCapture({ raw: raw.slice(1000, 3000), source: { raw }, from: 1000 }, filtered, 300)
  assert.equal(take.source.raw, raw)
  assert.equal(take.source.clean[1500], 0.25)
  assert.equal(take.clean[500], 0.25)
  assert.equal(take.raw[500], 0.5)
})

test('clean silence stays silent through subsequent acoustic overdubs', () => {
  const pass = new Float32Array(4000).fill(0.25)
  const region = { from: 0, to: pass.length }
  const first = addPass(undefined, pass, 0, region, 4000, undefined, new Float32Array(4000))
  assert.equal(first.take.clean[2000], 0)
  const next = addPass(first, pass, 0, region, 4000, undefined, pass)
  assert.equal(next.take.clean[2000], 0.25)
  assert.equal(next.take.raw[2000], 0.5)
})
