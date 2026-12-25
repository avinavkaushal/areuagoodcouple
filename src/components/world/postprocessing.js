import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function setupPostprocessing(ctx) {
  const { renderer, scene, camera, root } = ctx;
  const width = root.clientWidth || window.innerWidth;
  const height = root.clientHeight || window.innerHeight;

  const composer = new EffectComposer(renderer);
  composer.setSize(width, height);
  composer.setPixelRatio(renderer.getPixelRatio());
  ctx.composer = composer;

  const renderPass = new RenderPass(scene, camera);
  const originalRender = renderPass.render.bind(renderPass);
  renderPass.render = (r, writeBuffer, readBuffer, deltaTime, maskActive) => {
    const beforeCalls = r.info.render.calls;
    originalRender(r, writeBuffer, readBuffer, deltaTime, maskActive);
    const shadowCalls = ctx.lastShadowCalls || 0;
    const totalPassCalls = r.info.render.calls - beforeCalls;
    const sceneCalls = Math.max(0, totalPassCalls - shadowCalls);
    ctx.sceneInfo = {
      calls: sceneCalls,
      shadowCalls,
      triangles: r.info.render.triangles
    };
  };
  composer.addPass(renderPass);

  // 2. Unreal Bloom Pass (strength: dynamic or 0.28, radius: 0.48, threshold: 0.96)
  // Rendered at half resolution at all levels for thermal efficiency
  const initialStrength = ctx.bloom?.baseStrength ?? 0.28;
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2))),
    initialStrength,
    0.48,
    0.96
  );
  composer.addPass(bloomPass);
  ctx.bloomPass = bloomPass;

  // 3. Custom Vignette + Warm-Shadow / Teal-Highlight Color Grade Pass
  const colorGradeShader = {
    uniforms: {
      tDiffuse: { value: null }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        vec3 color = texel.rgb;

        // Light vignette (about 0.25)
        vec2 uv = (vUv - vec2(0.5)) * 1.0;
        float vig = clamp(1.0 - dot(uv, uv) * 0.25, 0.0, 1.0);
        color *= vig;

        float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));

        // Subtle filmic warm-shadow lift (keeps dusk/night crevices readable without muddiness)
        float shadowWeight = (1.0 - smoothstep(0.0, 0.34, lum)) * 0.045;
        vec3 warmShadow = vec3(1.045, 1.012, 0.968);
        color = mix(color, color * warmShadow, shadowWeight);

        // Subtle cool grey-blue midtone balance (neutral wet asphalt & dusky slate, never green)
        float midWeight = smoothstep(0.08, 0.26, lum) * (1.0 - smoothstep(0.36, 0.68, lum)) * 0.065;
        vec3 coolMid = vec3(0.968, 1.004, 1.044);
        color = mix(color, color * coolMid, midWeight);

        // Gentle highlight roll-off above 0.95 so backlit signs stay crisp without clipping flat white
        float hiPeak = max(color.r, max(color.g, color.b));
        if (hiPeak > 0.95) {
          float excess = hiPeak - 0.95;
          float rolled = 0.95 + excess / (1.0 + excess * 0.45);
          color *= rolled / hiPeak;
        }

        gl_FragColor = vec4(color, 1.0);
      }
    `
  };
  const colorGradePass = new ShaderPass(colorGradeShader);
  composer.addPass(colorGradePass);
  ctx.colorGradePass = colorGradePass;

  // 4. Output Pass (proper tone mapping & color space encoding)
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // 5. Bloom Pulse API
  let isPulsing = false;
  let pulseStart = 0;
  let pulseDuration = 0.8;
  let pulseIntensity = 1.2;

  ctx.bloom = ctx.bloom || {};
  ctx.bloom.baseStrength = ctx.bloom.baseStrength ?? 0.28;
  ctx.bloom.pulse = function(amount = 1.2, seconds = 0.8) {
    isPulsing = true;
    pulseStart = performance.now() / 1000;
    pulseDuration = Math.max(0.1, seconds);
    pulseIntensity = amount;
  };

  ctx.addUpdater(() => {
    if (isPulsing) {
      const now = performance.now() / 1000;
      const progress = (now - pulseStart) / pulseDuration;
      const currentBase = ctx.bloom?.baseStrength ?? 0.28;
      if (progress >= 1.0) {
        isPulsing = false;
        bloomPass.strength = currentBase;
      } else {
        const wave = Math.sin(progress * Math.PI);
        bloomPass.strength = currentBase + wave * pulseIntensity;
      }
    }
  });

  ctx.addDisposer(() => {
    renderPass.dispose?.();
    bloomPass.dispose?.();
    colorGradePass.dispose?.();
    outputPass.dispose?.();
    composer.dispose();
  });

  return composer;
}
