import { describe, expect, test } from 'vitest';
import { AMBIENCE_LOOPS, SCENE_AUDIO_MANIFEST, SFX_SAMPLES, STEP_SAMPLES, WILDLIFE_POOLS } from '../../src/audio/manifest';
import { SFX, type SfxName, type Surface } from '../../src/audio/sfxLibrary';

const AUDIO_FILES = import.meta.glob('../../public/audio/**/*.m4a', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const CREDITS_MAP = import.meta.glob('../../public/audio/CREDITS.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function allManifestUrls(): string[] {
  const urls = new Set<string>();
  for (const u of Object.values(AMBIENCE_LOOPS)) urls.add(u);
  for (const arr of Object.values(WILDLIFE_POOLS)) for (const u of arr) urls.add(u);
  for (const arr of Object.values(STEP_SAMPLES)) for (const u of arr) urls.add(u);
  for (const arr of Object.values(SFX_SAMPLES)) if (arr) for (const u of arr) urls.add(u);
  for (const arr of Object.values(SCENE_AUDIO_MANIFEST)) for (const u of arr) urls.add(u);
  return [...urls].sort();
}

describe('CC0 audio asset manifest', () => {
  test('every URL in manifest exists in public/audio/', () => {
    const urls = allManifestUrls();
    expect(urls.length).toBeGreaterThan(100);
    const existing = new Set(Object.keys(AUDIO_FILES).map((k) => k.replace('../../public', '')));
    for (const url of urls) {
      expect(existing.has(url), `Missing audio asset: ${url}`).toBe(true);
    }
  });

  test('all 7 footstep surfaces have 4 variations and every SFX (except synth stars) has CC0 samples', () => {
    for (const surface of ['grass', 'wood', 'stone', 'gravel', 'snow', 'earth', 'puddle'] as Surface[]) {
      expect(STEP_SAMPLES[surface]).toHaveLength(4);
    }
    for (const name of Object.keys(SFX) as SfxName[]) {
      if (name === 'stars') continue;
      expect(SFX_SAMPLES[name]?.length ?? 0, `Missing CC0 sample for SFX "${name}"`).toBeGreaterThan(0);
    }
  });

  test('every manifest asset is documented in public/audio/CREDITS.md', () => {
    const credits = Object.values(CREDITS_MAP)[0] ?? '';
    expect(credits.length).toBeGreaterThan(200);
    for (const url of allManifestUrls()) {
      const rel = url.replace(/^\/audio\//, '');
      expect(credits, `Missing credit entry for ${rel}`).toContain(`\`${rel}\``);
    }
  });
});
