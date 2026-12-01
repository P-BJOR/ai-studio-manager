import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Color, MeshStandardMaterial, ShapeGeometry, Vector3, Vector4, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityModel } from '../model.ts';
import { livePings, MAX_PINGS, nowSeconds, PING_LIFETIME } from '../pings.ts';
import { CAMPUS } from './palette.ts';
import { pavedAreas, roundedRect, type Island } from './studio.ts';

const MAX_RECTS = 32;
const MAX_CITIES = 16;

/**
 * Island grounds (one draw call, lit, receives shadows): mown grass and paved walkways on every island,
 * with open water around them (one more draw call).
 * Activity stays a restrained signal (ADR-027): busy studios light up their forecourt softly in the
 * studio colour, and each tool call sends one faint ring across the paving.
 */
export function Grounds({ cities, islands }: { cities: CityModel[]; islands: Island[] }) {
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uRectCount: { value: 0 },
      uRects: { value: Array.from({ length: MAX_RECTS }, () => new Vector4()) },
      uCityCount: { value: 0 },
      uCities: { value: Array.from({ length: MAX_CITIES }, () => new Vector4()) },
      uCityColors: { value: Array.from({ length: MAX_CITIES }, () => new Vector3()) },
      uPingCount: { value: 0 },
      uPings: { value: Array.from({ length: MAX_PINGS }, () => new Vector4()) },
      uPingColors: { value: Array.from({ length: MAX_PINGS }, () => new Vector3()) },
      uGrass: { value: new Color(CAMPUS.grass) },
      uGrassDark: { value: new Color(CAMPUS.grassDark) },
      uPaving: { value: new Color(CAMPUS.paving) },
      uPavingLine: { value: new Color(CAMPUS.pavingLine) },
    }),
    [],
  );

  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec2 vGround;
          uniform float uTime;
          uniform int uRectCount;
          uniform vec4 uRects[${MAX_RECTS}];
          uniform int uCityCount;
          uniform vec4 uCities[${MAX_CITIES}];
          uniform vec3 uCityColors[${MAX_CITIES}];
          uniform int uPingCount;
          uniform vec4 uPings[${MAX_PINGS}];
          uniform vec3 uPingColors[${MAX_PINGS}];
          uniform vec3 uGrass;
          uniform vec3 uGrassDark;
          uniform vec3 uPaving;
          uniform vec3 uPavingLine;
          float pavedMask(vec2 p) {
            float m = 0.0;
            for (int i = 0; i < ${MAX_RECTS}; i++) {
              if (i >= uRectCount) break;
              vec4 r = uRects[i];
              vec2 d = max(vec2(r.x - p.x, r.z - p.y), vec2(p.x - r.y, p.y - r.w));
              float outside = max(d.x, d.y);
              m = max(m, 1.0 - smoothstep(-0.04, 0.04, outside));
            }
            return m;
          }
          float gridLine(vec2 p, float size) {
            vec2 g = abs(fract(p / size - 0.5) - 0.5) / fwidth(p / size);
            return 1.0 - min(min(g.x, g.y), 1.0);
          }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec2 gp = vGround;
          float stripe = step(0.5, fract(gp.x / 2.4 + 0.15 * sin(gp.y * 0.05)));
          vec3 grass = mix(uGrass, uGrassDark, stripe * 0.55);
          float pm = pavedMask(gp);
          vec3 pave = mix(uPaving, uPavingLine, gridLine(gp, 1.0) * 0.55);
          diffuseColor.rgb = mix(grass, pave, pm);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          for (int i = 0; i < ${MAX_CITIES}; i++) {
            if (i >= uCityCount) break;
            vec4 c = uCities[i];
            float d = length(gp - c.xy);
            float pool = 1.0 - smoothstep(c.w * 0.55, c.w + 3.0, d);
            totalEmissiveRadiance += uCityColors[i] * pool * pm * c.z * 0.07;
          }
          for (int i = 0; i < ${MAX_PINGS}; i++) {
            if (i >= uPingCount) break;
            vec4 q = uPings[i];
            float age = uTime - q.z;
            if (age < 0.0 || age > ${PING_LIFETIME.toFixed(1)}) continue;
            float r = age * 4.0;
            float band = exp(-pow((length(gp - q.xy) - r) * 3.0, 2.0));
            float fade = 1.0 - age / ${PING_LIFETIME.toFixed(1)};
            totalEmissiveRadiance += uPingColors[i] * band * fade * fade * q.w * 0.22 * pm;
          }`,
        );
    };
    return m;
  }, [uniforms]);
  useEffect(() => () => material.dispose(), [material]);

  // Paved areas depend only on the campus layout.
  useEffect(() => {
    const rects = pavedAreas(cities).slice(0, MAX_RECTS);
    rects.forEach((r, i) => uniforms.uRects.value[i]!.set(r.minX, r.maxX, r.minZ, r.maxZ));
    uniforms.uRectCount.value = rects.length;
  }, [cities, uniforms]);

  const smoothed = useMemo(() => new Map<string, number>(), []);
  const tmp = useMemo(() => new Color(), []);
  useFrame((_, dt) => {
    const now = nowSeconds();
    uniforms.uTime.value = now;
    const n = Math.min(cities.length, MAX_CITIES);
    uniforms.uCityCount.value = n;
    for (let i = 0; i < n; i++) {
      const c = cities[i]!;
      const prev = smoothed.get(c.key) ?? c.activity;
      const next = prev + (c.activity - prev) * Math.min(1, dt * 0.6);
      smoothed.set(c.key, next);
      uniforms.uCities.value[i]!.set(c.layout.centerX, c.layout.centerZ, next, c.layout.radius);
      tmp.set(c.color);
      uniforms.uCityColors.value[i]!.set(tmp.r, tmp.g, tmp.b);
    }
    const pings = livePings(now);
    uniforms.uPingCount.value = pings.length;
    pings.forEach((p, i) => {
      uniforms.uPings.value[i]!.set(p.x, p.z, p.start, p.strength);
      tmp.set(p.color);
      uniforms.uPingColors.value[i]!.set(tmp.r, tmp.g, tmp.b);
    });
  });

  const tops = useMemo(() => {
    const parts: BufferGeometry[] = islands.map((i) => {
      const g = new ShapeGeometry(roundedRect(i.hw, i.hd, 2.5), 6);
      g.rotateX(-Math.PI / 2);
      g.translate(i.x, 0, i.z);
      return g;
    });
    const merged = parts.length > 0 ? mergeGeometries(parts) : null;
    for (const g of parts) g.dispose();
    return merged;
  }, [islands]);
  useEffect(() => () => tops?.dispose(), [tops]);

  return (
    <group>
      {tops && <mesh geometry={tops} material={material} receiveShadow />}
      <Water />
    </group>
  );
}

/** Open water between the islands: calm, lit, with slow soft swells (no glow). */
function Water() {
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ color: CAMPUS.sea, roughness: 0.22, metalness: 0.05, transparent: true, opacity: 0.88 });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSea;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSea = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSea;\nuniform float uTime;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float sw = sin(vSea.x * 0.7 + uTime * 0.6) * sin(vSea.y * 0.55 - uTime * 0.45) + 0.6 * sin((vSea.x + vSea.y) * 1.3 + uTime * 0.9);
          totalEmissiveRadiance += vec3(0.05, 0.08, 0.1) * smoothstep(0.9, 1.5, sw);`,
        );
    };
    return m;
  }, [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }) => {
    uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.2, 0]} material={material} receiveShadow frustumCulled={false} renderOrder={1}>
      <planeGeometry args={[900, 900, 1, 1]} />
    </mesh>
  );
}
