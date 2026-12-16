import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { getColorScript, type ColorScript } from './colorScript';
import { currentStyle, styleUniforms } from './style';

const BLOOM_THRESHOLD = 0.85;
const BLOOM_RADIUS = 0.4;
const MSAA_SAMPLES = 4;

const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSaturation: { value: 1 },
    uVignette: { value: 0 },
    uShadowTint: { value: new THREE.Color(0x6b7eb0) },
    uHighlightTint: { value: new THREE.Color(0xfff0cc) },
    uSplitStrength: { value: 0.12 },
    uPaper: styleUniforms.uPaper,
    uPaperGrain: { value: 0.05 },
    uEdgePigment: { value: 0.05 },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSaturation;
    uniform float uVignette;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uSplitStrength;
    uniform sampler2D uPaper;
    uniform float uPaperGrain;
    uniform float uEdgePigment;
    uniform vec2 uTexel;
    varying vec2 vUv;

    float luma( vec3 c ) {
      return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    }

    void main() {
      vec4 c = texture2D( tDiffuse, vUv );
      float l = luma( c.rgb );

      // Watercolour split-toning: cool shadows, sunlit warm highlights (V6).
      float shadowW = 1.0 - smoothstep( 0.08, 0.55, l );
      float hiW = smoothstep( 0.42, 0.92, l );
      vec3 split = mix( vec3( 1.0 ), uShadowTint, shadowW * uSplitStrength );
      split *= mix( vec3( 1.0 ), uHighlightTint, hiW * uSplitStrength * 0.75 );
      c.rgb *= split;

      // Delicate dried-pigment edge pooling along wash boundaries (V6).
      if ( uEdgePigment > 0.001 ) {
        float lN = luma( texture2D( tDiffuse, vUv + vec2( 0.0, uTexel.y ) ).rgb );
        float lS = luma( texture2D( tDiffuse, vUv - vec2( 0.0, uTexel.y ) ).rgb );
        float lE = luma( texture2D( tDiffuse, vUv + vec2( uTexel.x, 0.0 ) ).rgb );
        float lW = luma( texture2D( tDiffuse, vUv - vec2( uTexel.x, 0.0 ) ).rgb );
        float edge = clamp( ( abs( lN - lS ) + abs( lE - lW ) ) * 2.2, 0.0, 1.0 );
        c.rgb *= 1.0 - edge * uEdgePigment;
      }

      // Luminance-modulated fine paper tooth & granulation (V6).
      if ( uPaperGrain > 0.001 ) {
        float p = texture2D( uPaper, gl_FragCoord.xy / 320.0 ).r - 0.5;
        float midMask = 0.45 + 0.55 * smoothstep( 0.12, 0.82, l );
        c.rgb *= 1.0 + p * 2.0 * uPaperGrain * midMask;
      }

      float lAfter = luma( c.rgb );
      c.rgb = max( mix( vec3( lAfter ), c.rgb, uSaturation ), 0.0 );
      c.rgb *= 1.0 - uVignette * smoothstep( 0.32, 0.85, distance( vUv, vec2( 0.5 ) ) );
      gl_FragColor = c;
    }
  `,
};

/** RenderPass -> UnrealBloom -> watercolour split-tone / pigment / vignette -> OutputPass (ACES tone map + sRGB). */
export class PostFX {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private targetScript: ColorScript = getColorScript('grassland');
  private readonly curShadowTint = new THREE.Color().copy(this.targetScript.shadowTint);
  private readonly curHighlightTint = new THREE.Color().copy(this.targetScript.highlightTint);
  private curSplit = this.targetScript.splitStrength;
  private curPaperGrain = this.targetScript.paperGrain;
  private curEdgePigment = this.targetScript.edgePigment;
  private curSatMul = this.targetScript.saturationMul;
  private curCloudShadow = this.targetScript.cloudShadow;

  constructor(private readonly renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    // Off-screen targets lose the canvas MSAA, so give the composer a multisampled target.
    const target = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, {
      type: THREE.HalfFloatType, samples: MSAA_SAMPLES,
    });
    this.composer = new EffectComposer(renderer, target);
    // A supplied target makes the composer treat its (already pr-scaled) size as CSS size, so addPass
    // would size passes at CSS x pr^2. Reset to CSS size before adding passes.
    this.composer.setSize(size.x, size.y);
    this.renderPass = new RenderPass(new THREE.Scene(), camera);
    this.bloom = new UnrealBloomPass(size, currentStyle().bloomStrength, BLOOM_RADIUS, BLOOM_THRESHOLD);
    this.grade = new ShaderPass(GradeShader);
    this.grade.uniforms.uTexel.value.set(1 / Math.max(1, size.x * pr), 1 / Math.max(1, size.y * pr));
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  get sceneTarget(): THREE.WebGLRenderTarget {
    return this.composer.renderTarget1;
  }

  /** Selects the active scene's watercolour colour script (snaps on first enter, blends smoothly on portal swap). */
  setColorScript(sceneId: string, immediate = false): void {
    this.targetScript = getColorScript(sceneId);
    const [mode, strength, scale, wetness] = this.targetScript.groundDetail;
    styleUniforms.uGroundDetail.value.set(mode, strength, scale, wetness);
    if (immediate) {
      this.curShadowTint.copy(this.targetScript.shadowTint);
      this.curHighlightTint.copy(this.targetScript.highlightTint);
      this.curSplit = this.targetScript.splitStrength;
      this.curPaperGrain = this.targetScript.paperGrain;
      this.curEdgePigment = this.targetScript.edgePigment;
      this.curSatMul = this.targetScript.saturationMul;
      this.curCloudShadow = this.targetScript.cloudShadow;
    }
  }

  /** Smoothly blends colour script parameters and advances drifting cloud-shadow time. */
  update(dt: number, elapsed: number): void {
    const k = 1 - Math.exp(-dt * 2.4);
    const t = this.targetScript;
    this.curShadowTint.lerp(t.shadowTint, k);
    this.curHighlightTint.lerp(t.highlightTint, k);
    this.curSplit += (t.splitStrength - this.curSplit) * k;
    this.curPaperGrain += (t.paperGrain - this.curPaperGrain) * k;
    this.curEdgePigment += (t.edgePigment - this.curEdgePigment) * k;
    this.curSatMul += (t.saturationMul - this.curSatMul) * k;
    this.curCloudShadow += (t.cloudShadow - this.curCloudShadow) * k;
    styleUniforms.uCloudShadow.value.set(this.curCloudShadow, elapsed, 1, 0.3);
  }

  /** Renders one frame of an empty scene so the bloom/grade/output programs compile behind the boot fade. */
  warmUp(): void {
    const prev = this.renderPass.scene;
    this.renderPass.scene = new THREE.Scene();
    this.render();
    this.renderPass.scene = prev;
  }

  setScene(scene: THREE.Scene): void {
    this.renderPass.scene = scene;
  }

  setSize(w: number, h: number): void {
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.grade.uniforms.uTexel.value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr));
  }

  render(): void {
    const s = currentStyle();
    this.bloom.strength = s.bloomStrength;
    this.grade.uniforms.uSaturation.value = s.saturation * this.curSatMul;
    this.grade.uniforms.uVignette.value = s.vignette;
    this.grade.uniforms.uShadowTint.value.copy(this.curShadowTint);
    this.grade.uniforms.uHighlightTint.value.copy(this.curHighlightTint);
    this.grade.uniforms.uSplitStrength.value = this.curSplit;
    this.grade.uniforms.uPaperGrain.value = this.curPaperGrain;
    this.grade.uniforms.uEdgePigment.value = this.curEdgePigment;
    this.composer.render();
  }
}
