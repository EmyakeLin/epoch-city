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
    zenith: 0x0c1730,
    horizon: 0x1e3159,
    fog: 0x172542,
    sunColor: 0xff7540,
    sunInt: 0.0,
    moonInt: 0.92,
    hemiSky: 0x4b70b0,
    hemiGround: 0x262d3d,
    hemiInt: 0.62,
    fogDensity: 0.0028,
  },
  {
    t: 0.2,
    zenith: 0x182b54,
    horizon: 0x455682,
    fog: 0x35446b,
    sunColor: 0xff8a55,
    sunInt: 0.22,
    moonInt: 0.48,
    hemiSky: 0x6e85ba,
    hemiGround: 0x353b4a,
    hemiInt: 0.68,
    fogDensity: 0.0026,
  },
  {
    t: 0.25, // Sunrise
    zenith: 0x3d73b8,
    horizon: 0xffb685,
    fog: 0xe6bca6,
    sunColor: 0xffbc7d,
    sunInt: 1.65,
    moonInt: 0.06,
    hemiSky: 0xffe0c2,
    hemiGround: 0x6b6059,
    hemiInt: 0.96,
    fogDensity: 0.0020,
  },
  {
    t: 0.35, // Morning
    zenith: 0x4a94e0,
    horizon: 0xcce9fa,
    fog: 0xdcebf2,
    sunColor: 0xfff7e6,
    sunInt: 2.65,
    moonInt: 0.0,
    hemiSky: 0xd8eeff,
    hemiGround: 0x8f887d,
    hemiInt: 1.18,
    fogDensity: 0.0012,
  },
  {
    t: 0.5, // Noon
    zenith: 0x3b86d9,
    horizon: 0xd9f0fc,
    fog: 0xe4eff5,
    sunColor: 0xfffcf5,
    sunInt: 3.10,
    moonInt: 0.0,
    hemiSky: 0xebf6ff,
    hemiGround: 0x9c9589,
    hemiInt: 1.32,
    fogDensity: 0.0009,
  },
  {
    t: 0.66, // Late afternoon
    zenith: 0x4282cc,
    horizon: 0xbce0f5,
    fog: 0xd4e4ed,
    sunColor: 0xffedd0,
    sunInt: 2.55,
    moonInt: 0.0,
    hemiSky: 0xd6eaff,
    hemiGround: 0x8a8278,
    hemiInt: 1.14,
    fogDensity: 0.0013,
  },
  {
    t: 0.75, // Sunset
    zenith: 0x364482,
    horizon: 0xff9166,
    fog: 0xd98f82,
    sunColor: 0xff985e,
    sunInt: 1.55,
    moonInt: 0.08,
    hemiSky: 0xffb899,
    hemiGround: 0x5c4b52,
    hemiInt: 0.92,
    fogDensity: 0.0022,
  },
  {
    t: 0.83, // Cyberpunk dusk twilight
    zenith: 0x162147,
    horizon: 0x523f7a,
    fog: 0x2f2e54,
    sunColor: 0xff6b45,
    sunInt: 0.14,
    moonInt: 0.60,
    hemiSky: 0x625da1,
    hemiGround: 0x2d2c40,
    hemiInt: 0.68,
    fogDensity: 0.0026,
  },
  {
    t: 1.0, // Wrap back to Midnight
    zenith: 0x0c1730,
    horizon: 0x1e3159,
    fog: 0x172542,
    sunColor: 0xff7540,
    sunInt: 0.0,
    moonInt: 0.92,
    hemiSky: 0x4b70b0,
    hemiGround: 0x262d3d,
    hemiInt: 0.62,
    fogDensity: 0.0028,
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
    this.orbitRadius = options.orbitRadius ?? 220;
    this._shadowCenter = new THREE.Vector3(0, 0, 0);
    this._elapsed = 0;

    this.group = new THREE.Group();
    this.group.name = 'day_night_system';

    // Orbital Sun DirectionalLight (camera-following 1024x1024 shadow frustum for sharp 60 FPS shadows across 440m city)
    this.sunLight = new THREE.DirectionalLight(0xfffcf5, 2.9);
    this.sunLight.name = 'sun_directional_light';
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 480;
    const d = 82;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Orbital Moon DirectionalLight
    this.moonLight = new THREE.DirectionalLight(0x9bc0ff, 0.0);
    this.moonLight.name = 'moon_directional_light';
    this.moonLight.castShadow = false;
    this.group.add(this.moonLight);
    this.group.add(this.moonLight.target);

    // Architectural Bounce / Fill DirectionalLight so shadowed building faces read cleanly
    this.fillLight = new THREE.DirectionalLight(0xd8ecff, 0.72);
    this.fillLight.name = 'architectural_fill_light';
    this.fillLight.castShadow = false;
    this.fillLight.position.set(-70, 55, -80);
    this.group.add(this.fillLight);
    this.group.add(this.fillLight.target);

    // Dynamic Hemisphere + Ambient Fill Lights
    this.hemiLight = new THREE.HemisphereLight(0xebf6ff, 0x9c9589, 1.25);
    this.hemiLight.name = 'sky_hemisphere_light';
    this.group.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xfffdf8, 0.34);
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
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(680, 32, 20), skyMat);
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
    this.sunLight.target.position.copy(this._shadowCenter);
    this.sunLight.position.copy(sunDir).multiplyScalar(this.orbitRadius).add(this._shadowCenter);

    // Moon sits opposite the sun with slightly shifted azimuth
    const moonDir = this.skyUniforms.uMoonDir.value;
    moonDir.set(-sunHoriz, -sunElev, -tiltZ * 0.85).normalize();
    this.moonLight.target.position.copy(this._shadowCenter);
    this.moonLight.position.copy(moonDir).multiplyScalar(this.orbitRadius).add(this._shadowCenter);

    // Smooth nightFactor: 0.0 during bright daytime (sunElev >= 0.26), 1.0 during full night (sunElev <= -0.14)
    const nightFactor = 1.0 - THREE.MathUtils.smoothstep(sunElev, -0.16, 0.28);
    this.skyUniforms.uNightFactor.value = nightFactor;
    this.ambientLight.intensity = THREE.MathUtils.lerp(0.36, 0.22, nightFactor);
    if (this.fillLight) {
      this.fillLight.position.set(-sunDir.x * 80, 58, -sunDir.z * 80 - 35);
      this.fillLight.intensity = THREE.MathUtils.lerp(0.78, 0.28, nightFactor);
      this.fillLight.color.setHex(nightFactor > 0.55 ? 0x6280c4 : 0xdbeeff);
    }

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

  setShadowFocus(x = 0, z = 0) {
    // Snap shadow center to 2m grid to prevent shadow edge swimming while panning across the 440m city
    const sx = Math.round((Number(x) || 0) * 0.5) * 2;
    const sz = Math.round((Number(z) || 0) * 0.5) * 2;
    if (this._shadowCenter.x === sx && this._shadowCenter.z === sz) return;
    this._shadowCenter.set(sx, 0, sz);
    const sunDir = this.skyUniforms.uSunDir.value;
    this.sunLight.target.position.copy(this._shadowCenter);
    this.sunLight.position.copy(sunDir).multiplyScalar(this.orbitRadius).add(this._shadowCenter);
    this.sunLight.target.updateMatrixWorld();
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
