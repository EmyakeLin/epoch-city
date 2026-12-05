/**
 * Epoch City — Continuous 24-Hour Day/Night Lighting & Atmosphere System (`client/models/dayNightSystem.js`).
 *
 * `timeOfDay` in [0, 1):
 *   0.00 = Midnight  |  0.25 = Sunrise  |  0.50 = Noon  |  0.75 = Sunset
 *
 * Provides:
 *   - Orbital Sun & Moon DirectionalLights with realistic color temperatures & shadow frustums
 *   - Dynamic Hemisphere + Ambient fill lighting
 *   - Procedural GLSL Gradient Sky Dome with Sun halo, Moon disc, and night starfield
 *   - Smoothly adapting atmospheric FogExp2
 *   - `nightFactor` in [0, 1] (0 at bright midday, 1 at full night) driving streetlamps & building windows
 */

import * as THREE from 'three';
import { SIM_CONFIG } from '../../shared/spec.js';

const KEYFRAMES = [
  // time, zenith, horizon, fog, sunColor, sunInt, moonInt, hemiSky, hemiGround, hemiInt, fogDensity
  {
    t: 0.0,
    zenith: 0x050918,
    horizon: 0x101c3a,
    fog: 0x0c152c,
    sunColor: 0xff6b35,
    sunInt: 0.0,
    moonInt: 0.72,
    hemiSky: 0x2a457a,
    hemiGround: 0x0e1320,
    hemiInt: 0.42,
    fogDensity: 0.0042,
  },
  {
    t: 0.2,
    zenith: 0x0b1633,
    horizon: 0x2b365e,
    fog: 0x222c4d,
    sunColor: 0xff7b47,
    sunInt: 0.12,
    moonInt: 0.42,
    hemiSky: 0x4b5c8c,
    hemiGround: 0x1a1e2e,
    hemiInt: 0.5,
    fogDensity: 0.0038,
  },
  {
    t: 0.25, // Sunrise
    zenith: 0x284e87,
    horizon: 0xff9b6a,
    fog: 0xd99b82,
    sunColor: 0xffa663,
    sunInt: 1.15,
    moonInt: 0.06,
    hemiSky: 0xffcfa8,
    hemiGround: 0x3b3536,
    hemiInt: 0.72,
    fogDensity: 0.0032,
  },
  {
    t: 0.35, // Morning
    zenith: 0x2a76d2,
    horizon: 0x9cd4f5,
    fog: 0xb6dcf2,
    sunColor: 0xfff1d6,
    sunInt: 1.95,
    moonInt: 0.0,
    hemiSky: 0xbadfff,
    hemiGround: 0x4b5563,
    hemiInt: 0.85,
    fogDensity: 0.0022,
  },
  {
    t: 0.5, // Noon
    zenith: 0x1d68c7,
    horizon: 0xb5e2fa,
    fog: 0xcbe8f8,
    sunColor: 0xfffaf0,
    sunInt: 2.35,
    moonInt: 0.0,
    hemiSky: 0xdcf0ff,
    hemiGround: 0x57616e,
    hemiInt: 0.95,
    fogDensity: 0.0017,
  },
  {
    t: 0.66, // Late afternoon
    zenith: 0x2462b0,
    horizon: 0x8cc2e8,
    fog: 0xa8cbe0,
    sunColor: 0xffe4b8,
    sunInt: 1.85,
    moonInt: 0.0,
    hemiSky: 0xc4ddf5,
    hemiGround: 0x4c525e,
    hemiInt: 0.82,
    fogDensity: 0.0024,
  },
  {
    t: 0.75, // Sunset
    zenith: 0x22295c,
    horizon: 0xff6e4a,
    fog: 0xc46d68,
    sunColor: 0xff7b3d,
    sunInt: 1.1,
    moonInt: 0.08,
    hemiSky: 0xff9f7a,
    hemiGround: 0x362833,
    hemiInt: 0.68,
    fogDensity: 0.0034,
  },
  {
    t: 0.83, // Cyberpunk dusk twilight
    zenith: 0x0b122b,
    horizon: 0x38285c,
    fog: 0x1e1d3d,
    sunColor: 0xff5a36,
    sunInt: 0.08,
    moonInt: 0.48,
    hemiSky: 0x413c75,
    hemiGround: 0x171626,
    hemiInt: 0.48,
    fogDensity: 0.004,
  },
  {
    t: 1.0, // Wrap back to Midnight
    zenith: 0x050918,
    horizon: 0x101c3a,
    fog: 0x0c152c,
    sunColor: 0xff6b35,
    sunInt: 0.0,
    moonInt: 0.72,
    hemiSky: 0x2a457a,
    hemiGround: 0x0e1320,
    hemiInt: 0.42,
    fogDensity: 0.0042,
  },
];

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uSunColor;
  uniform float uNightFactor;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;

    // Sky vertical gradient
    float upperT = clamp(pow(max(y, 0.0), 0.55), 0.0, 1.0);
    vec3 col = mix(uHorizonColor, uZenithColor, upperT);
    if (y < 0.0) {
      col = mix(uHorizonColor, uGroundColor, clamp(-y * 3.0, 0.0, 1.0));
    }

    // Sun disc + warm atmospheric scattering halo
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunVisibility = smoothstep(-0.08, 0.12, uSunDir.y);
    float sunHalo = pow(sunDot, 10.0) * 0.42 * sunVisibility;
    float sunDisc = smoothstep(0.9965, 0.9988, sunDot) * 2.2 * sunVisibility;
    col += uSunColor * (sunHalo + sunDisc);

    // Cool Moon disc + subtle lunar halo at night
    float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
    float moonVis = smoothstep(-0.06, 0.15, uMoonDir.y) * uNightFactor;
    float moonHalo = pow(moonDot, 18.0) * 0.22 * moonVis;
    float moonDisc = smoothstep(0.9982, 0.9993, moonDot) * 1.15 * moonVis;
    col += vec3(0.76, 0.86, 1.0) * (moonHalo + moonDisc);

    // Crisp twinkling night starfield above horizon
    if (uNightFactor > 0.05 && y > 0.04) {
      vec3 cell = floor(dir * 220.0);
      float h = hash31(cell);
      if (h > 0.9945) {
        float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + h * 180.0);
        float horizonFade = smoothstep(0.04, 0.25, y);
        col += vec3(0.85, 0.92, 1.0) * uNightFactor * horizonFade * twinkle * 0.9;
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

function wrap01(v) {
  const n = Number.isFinite(v) ? v : 0;
  return ((n % 1) + 1) % 1;
}

function getPhaseLabel(timeOfDay) {
  if (timeOfDay < 0.2 || timeOfDay >= 0.84) return '深夜';
  if (timeOfDay < 0.31) return '黎明';
  if (timeOfDay < 0.68) return '白昼';
  return '黄昏';
}

export class DayNightSystem {
  constructor(scene = null, options = {}) {
    this.scene = scene;
    this.cycleDuration = options.cycleDuration ?? SIM_CONFIG.DAY_CYCLE_SECONDS;
    this.timeOfDay = wrap01(options.initialTimeOfDay ?? 0.42);
    this.autoAdvance = options.autoAdvance !== false;
    this.orbitRadius = options.orbitRadius ?? 140;
    this._elapsed = 0;

    this.group = new THREE.Group();
    this.group.name = 'day_night_system';

    // Orbital Sun DirectionalLight
    this.sunLight = new THREE.DirectionalLight(0xfffaf0, 2.2);
    this.sunLight.name = 'sun_directional_light';
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 340;
    const d = 105;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Orbital Moon DirectionalLight
    this.moonLight = new THREE.DirectionalLight(0x93b8ff, 0.0);
    this.moonLight.name = 'moon_directional_light';
    this.moonLight.castShadow = false;
    this.group.add(this.moonLight);
    this.group.add(this.moonLight.target);

    // Dynamic Hemisphere + Ambient Fill Lights
    this.hemiLight = new THREE.HemisphereLight(0xdcf0ff, 0x57616e, 0.9);
    this.hemiLight.name = 'sky_hemisphere_light';
    this.group.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.16);
    this.ambientLight.name = 'ambient_fill_light';
    this.group.add(this.ambientLight);

    // Procedural Gradient Sky Dome
    this.skyUniforms = {
      uZenithColor: { value: new THREE.Color(0x1d68c7) },
      uHorizonColor: { value: new THREE.Color(0xb5e2fa) },
      uGroundColor: { value: new THREE.Color(0x3a4350) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uSunColor: { value: new THREE.Color(0xfffaf0) },
      uNightFactor: { value: 0.0 },
      uTime: { value: 0.0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), skyMat);
    this.skyDome.name = 'procedural_sky_dome';
    this.skyDome.frustumCulled = false;
    this.group.add(this.skyDome);

    // Atmospheric Fog
    this.fog = new THREE.FogExp2(0xcbe8f8, 0.0018);

    // Reusable scratch colors to avoid per-frame allocations
    this._cA = new THREE.Color();
    this._cB = new THREE.Color();
    this.lastState = null;

    if (this.scene) {
      this.scene.add(this.group);
      this.scene.fog = this.fog;
      this.scene.background = this.fog.color;
    }

    this.setTimeOfDay(this.timeOfDay);
  }

  /**
   * Immediately apply lighting, orbital sun/moon, sky dome, and fog for `timeOfDay` in [0, 1).
   */
  setTimeOfDay(timeOfDay) {
    const t = wrap01(timeOfDay);
    this.timeOfDay = t;

    // Locate surrounding keyframes
    let k0 = KEYFRAMES[0];
    let k1 = KEYFRAMES[KEYFRAMES.length - 1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (t >= KEYFRAMES[i].t && t <= KEYFRAMES[i + 1].t) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(1e-6, k1.t - k0.t);
    const alpha = THREE.MathUtils.clamp((t - k0.t) / span, 0, 1);
    const smooth = alpha * alpha * (3 - 2 * alpha);

    // Interpolate sky, fog, and light colors
    const lerpColor = (hexA, hexB, out) => {
      this._cA.setHex(hexA);
      this._cB.setHex(hexB);
      out.copy(this._cA).lerp(this._cB, smooth);
      return out;
    };

    lerpColor(k0.zenith, k1.zenith, this.skyUniforms.uZenithColor.value);
    lerpColor(k0.horizon, k1.horizon, this.skyUniforms.uHorizonColor.value);
    lerpColor(k0.fog, k1.fog, this.fog.color);
    this.skyUniforms.uGroundColor.value.copy(this.fog.color).multiplyScalar(0.62);
    lerpColor(k0.sunColor, k1.sunColor, this.sunLight.color);
    this.skyUniforms.uSunColor.value.copy(this.sunLight.color);

    lerpColor(k0.hemiSky, k1.hemiSky, this.hemiLight.color);
    lerpColor(k0.hemiGround, k1.hemiGround, this.hemiLight.groundColor);

    this.sunLight.intensity = THREE.MathUtils.lerp(k0.sunInt, k1.sunInt, smooth);
    this.moonLight.intensity = THREE.MathUtils.lerp(k0.moonInt, k1.moonInt, smooth);
    this.hemiLight.intensity = THREE.MathUtils.lerp(k0.hemiInt, k1.hemiInt, smooth);
    this.fog.density = THREE.MathUtils.lerp(k0.fogDensity, k1.fogDensity, smooth);

    // Sun & Moon orbital trajectory:
    //   t=0.25 -> angle=0 (rising east), t=0.50 -> angle=PI/2 (zenith noon),
    //   t=0.75 -> angle=PI (setting west), t=0.00 -> angle=-PI/2 (nadir midnight)
    const sunAngle = (t - 0.25) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const sunHoriz = Math.cos(sunAngle);
    const tiltZ = 0.34; // Slight southern seasonal tilt for dramatic architectural shadows

    const sunDir = this.skyUniforms.uSunDir.value;
    sunDir.set(sunHoriz, sunElev, tiltZ).normalize();
    this.sunLight.position.copy(sunDir).multiplyScalar(this.orbitRadius);

    // Moon sits opposite the sun with slightly shifted azimuth
    const moonDir = this.skyUniforms.uMoonDir.value;
    moonDir.set(-sunHoriz, -sunElev, -tiltZ * 0.85).normalize();
    this.moonLight.position.copy(moonDir).multiplyScalar(this.orbitRadius);

    // Smooth nightFactor: 0.0 during bright daytime (sunElev >= 0.26), 1.0 during full night (sunElev <= -0.14)
    const nightFactor = 1.0 - THREE.MathUtils.smoothstep(sunElev, -0.16, 0.28);
    this.skyUniforms.uNightFactor.value = nightFactor;
    this.ambientLight.intensity = THREE.MathUtils.lerp(0.22, 0.14, nightFactor);

    // Enable shadows only on the active primary celestial light
    this.sunLight.visible = this.sunLight.intensity > 0.01;
    this.moonLight.visible = this.moonLight.intensity > 0.01;

    if (this.scene) {
      this.scene.fog = this.fog;
      this.scene.background = this.fog.color;
    }

    const hours = t * 24;
    const hh = String(Math.floor(hours)).padStart(2, '0');
    const mm = String(Math.floor((hours % 1) * 60)).padStart(2, '0');

    this.lastState = {
      timeOfDay: t,
      clockText: `${hh}:${mm}`,
      phaseLabel: getPhaseLabel(t),
      nightFactor,
      sunElevation: sunElev,
      sunIntensity: this.sunLight.intensity,
      moonIntensity: this.moonLight.intensity,
      hemiIntensity: this.hemiLight.intensity,
      fogDensity: this.fog.density,
      sunColorHex: this.sunLight.color.getHex(),
      skyZenithHex: this.skyUniforms.uZenithColor.value.getHex(),
      skyHorizonHex: this.skyUniforms.uHorizonColor.value.getHex(),
      fogColorHex: this.fog.color.getHex(),
    };
    return this.lastState;
  }

  /**
   * Advance the 24-hour cycle by `dt` seconds (or sync cleanly to a server-authoritative `overrideTimeOfDay`).
   */
  update(dt = 0.016, overrideTimeOfDay = null) {
    this._elapsed += dt;
    this.skyUniforms.uTime.value = this._elapsed;

    if (typeof overrideTimeOfDay === 'number' && Number.isFinite(overrideTimeOfDay)) {
      return this.setTimeOfDay(overrideTimeOfDay);
    }
    if (this.autoAdvance && this.cycleDuration > 0) {
      const next = wrap01(this.timeOfDay + dt / this.cycleDuration);
      return this.setTimeOfDay(next);
    }
    return this.lastState || this.setTimeOfDay(this.timeOfDay);
  }
}

export function createDayNightSystem(scene = null, options = {}) {
  return new DayNightSystem(scene, options);
}
