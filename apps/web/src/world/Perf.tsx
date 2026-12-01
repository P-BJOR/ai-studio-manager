import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';

/** Text sink for the HUD; written directly to avoid React re-renders every frame. */
export const perfSink: { el: HTMLElement | null } = { el: null };

/**
 * Measures fps and per-frame renderer load (draw calls, triangles) including post-processing passes.
 * gl.info is reset manually at the start of each frame, so the numbers cover the previous full frame.
 */
export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const last = useRef(performance.now());
  const sample = useRef({ calls: 0, triangles: 0 });
  const gpu = useRef('');

  useEffect(() => {
    gl.info.autoReset = false;
    try {
      const ctx = gl.getContext();
      const ext = ctx.getExtension('WEBGL_debug_renderer_info');
      gpu.current = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown GPU';
    } catch {
      gpu.current = 'unknown GPU';
    }
    return () => {
      gl.info.autoReset = true;
    };
  }, [gl]);

  useFrame(() => {
    sample.current = { calls: gl.info.render.calls, triangles: gl.info.render.triangles };
    gl.info.reset();
    frames.current += 1;
    const now = performance.now();
    if (now - last.current >= 500) {
      const fps = (frames.current * 1000) / (now - last.current);
      frames.current = 0;
      last.current = now;
      (window as unknown as { __asmPerf?: unknown }).__asmPerf = { fps, ...sample.current, gpu: gpu.current };
      if (perfSink.el) {
        perfSink.el.textContent = `${fps.toFixed(0)} fps · ${sample.current.calls} draw calls · ${(sample.current.triangles / 1000).toFixed(1)}k tris · ${gl.getPixelRatio().toFixed(2)}x · ${gpu.current}`;
      }
    }
  }, -100);

  return null;
}
