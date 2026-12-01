import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, InstancedMesh, Object3D, SphereGeometry, MeshBasicMaterial } from 'three';
import type { AgentModel } from '../model.ts';
import { agentPositions } from '../positions.ts';
import { AGENT_COLOR } from '../theme.ts';
import { CREATURE_HEIGHT } from './procedural.ts';

const MAX = 256;

/**
 * Small status dot above every worker, in the state colour (working cyan, thinking violet, waiting
 * amber, error red, idle grey). Workers wear their identity colour, so the dot keeps the state
 * readable. All dots share one instanced draw call.
 */
export function AgentLamps({ agents, heights }: { agents: AgentModel[]; heights?: { big: number; small: number } }) {
  const ref = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => new SphereGeometry(1, 12, 8), []);
  const material = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  const o = useMemo(() => new Object3D(), []);
  const colors = useMemo(() => agents.map((a) => new Color(AGENT_COLOR[a.state])), [agents]);

  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const t = clock.elapsedTime;
    let n = 0;
    for (const [i, a] of agents.entries()) {
      const p = agentPositions.get(a.agentId);
      if (!p || n >= MAX) continue;
      const big = !a.followAgentId;
      const h = (heights?.big ?? CREATURE_HEIGHT.big) * a.scale; // assistants 0.8, HQ lead 1.25
      const blink = a.state === 'waiting_for_director' ? (Math.sin(t * 6) > 0 ? 1 : 0.35) : 1;
      const size = (big ? 0.04 : 0.03) * blink;
      o.position.set(p.x, p.y + h + 0.09 + Math.sin(t * 2 + n) * 0.01, p.z);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(size);
      o.updateMatrix();
      mesh.setMatrixAt(n, o.matrix);
      mesh.setColorAt(n, colors[i]!);
      n += 1;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[geometry, material, MAX]} frustumCulled={false} />;
}
