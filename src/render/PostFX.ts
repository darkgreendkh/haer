import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { currentStyle } from './style';

const BLOOM_THRESHOLD = 0.85;
const BLOOM_RADIUS = 0.4;
const MSAA_SAMPLES = 4;

const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSaturation: { value: 1 },
    uVignette: { value: 0 },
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
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D( tDiffuse, vUv );
      float l = dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
      c.rgb = max( mix( vec3( l ), c.rgb, uSaturation ), 0.0 );
      c.rgb *= 1.0 - uVignette * smoothstep( 0.3, 0.8, distance( vUv, vec2( 0.5 ) ) );
      gl_FragColor = c;
    }
  `,
};

/** RenderPass -> UnrealBloom -> saturation/vignette -> OutputPass (ACES tone map + sRGB). */
export class PostFX {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;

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
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  get sceneTarget(): THREE.WebGLRenderTarget {
    return this.composer.renderTarget1;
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
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  render(): void {
    const s = currentStyle();
    this.bloom.strength = s.bloomStrength;
    this.grade.uniforms.uSaturation.value = s.saturation;
    this.grade.uniforms.uVignette.value = s.vignette;
    this.composer.render();
  }
}
