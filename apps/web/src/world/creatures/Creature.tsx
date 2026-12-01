import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import {
  AnimationMixer,
  Color,
  Mesh,
  MeshStandardMaterial,
  type AnimationAction,
  type Group,
  type Object3D,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CityLayout } from '@asm/world-kit';
import { useHover } from '../labels.tsx';
import type { AgentModel } from '../model.ts';
import type { CreatureTemplate } from './creatureKit.ts';
import { dropMotion, getMotion, poseForState, stepFollowerMotion, stepMainMotion, type Pose } from './motion.ts';
import { PLACEHOLDER_SCALE, placeholderCreature } from './procedural.ts';

interface Props {
  agent: AgentModel;
  layout: CityLayout;
  /** Point the agent faces when it stands still (its building). */
  faceX: number;
  faceZ: number;
  selected: boolean;
  template: CreatureTemplate | undefined;
  onSelect(agentId: string): void;
}

/** Shirt self-light: none at rest; a soft highlight when selected, a red blink on error. */
function shirtGlow(pose: Pose, t: number, selected: boolean): number {
  if (pose === 'alert') return Math.sin(t * 10) > 0 ? 0.45 : 0;
  return selected ? 0.35 : 0;
}

function CreatureImpl({ agent, layout, faceX, faceZ, selected, template, onSelect }: Props) {
  const kind = agent.followAgentId ? 'small' : 'big';
  const group = useRef<Group>(null);
  const inner = useRef<Group>(null);
  const seed = useMemo(() => (agent.agentId.charCodeAt(0) + agent.agentId.length) % 7, [agent.agentId]);
  // The shirt wears the identity colour (a shade of the studio colour); the body carries its own vertex colours.
  const neonMaterial = useMemo(() => new MeshStandardMaterial({ color: new Color(agent.color), emissive: new Color(agent.color), emissiveIntensity: 0, roughness: 0.6 }), [agent.color]);
  const bodyMaterial = useMemo(() => new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 }), []);
  const alertColor = useMemo(() => new Color('#f87171'), []);
  const identity = useMemo(() => new Color(agent.color), [agent.color]);

  // Rigged Blender worker (if loaded): a skinned clone per agent with its own mixer, wearing only its outfit.
  const rig = useMemo(() => {
    if (!template) return null;
    const root = cloneSkinned(template.root) as Object3D;
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.visible = o.name.startsWith(`worker_${agent.outfit}_`);
      o.frustumCulled = false; // skinned bounds do not follow the animation
      o.castShadow = true;
      o.material = o.name.includes('_neon') ? neonMaterial : bodyMaterial;
    });
    root.scale.setScalar(agent.scale);
    const mixer = new AnimationMixer(root);
    const actions: Partial<Record<Pose, AnimationAction>> = {};
    for (const [pose, clip] of Object.entries(template.clips)) actions[pose as Pose] = mixer.clipAction(clip!);
    return { root, mixer, actions };
  }, [template, neonMaterial, bodyMaterial, agent.outfit, agent.scale]);
  const currentPose = useRef<Pose | null>(null);

  useEffect(
    () => () => {
      rig?.mixer.stopAllAction();
    },
    [rig],
  );
  useEffect(
    () => () => {
      neonMaterial.dispose();
      bodyMaterial.dispose();
    },
    [neonMaterial, bodyMaterial],
  );
  useEffect(() => () => dropMotion(agent.agentId), [agent.agentId]);

  useFrame(({ clock }, dt) => {
    const g = group.current;
    if (!g) return;
    const parent = agent.followAgentId ? getMotion(agent.followAgentId) : undefined;
    const m = parent ? stepFollowerMotion(agent, parent, layout, dt) : stepMainMotion(agent, layout, faceX, faceZ, dt);
    g.position.copy(m.pos);
    g.rotation.y = m.yaw;
    const pose: Pose = m.moving ? 'walk' : poseForState(agent.state);
    const t = clock.elapsedTime;
    neonMaterial.emissive.copy(pose === 'alert' ? alertColor : identity);
    neonMaterial.emissiveIntensity = shirtGlow(pose, t, selected);

    if (rig) {
      if (pose !== currentPose.current) {
        const next = rig.actions[pose] ?? rig.actions.idle;
        const prev = currentPose.current ? (rig.actions[currentPose.current] ?? rig.actions.idle) : undefined;
        if (next && next !== prev) {
          next.reset().fadeIn(0.25).play();
          prev?.fadeOut(0.25);
        }
        currentPose.current = pose;
      }
      const walkRate = kind === 'big' ? 1.0 / agent.scale : 1.6;
      if (rig.actions.walk) rig.actions.walk.timeScale = walkRate;
      rig.mixer.update(dt);
      return;
    }

    // Placeholder motion: body language through the whole rig.
    const b = inner.current;
    if (!b) return;
    const s = m.stride * (kind === 'big' ? 14 : 18);
    b.position.set(0, 0, 0);
    b.rotation.set(0, 0, 0);
    const S = PLACEHOLDER_SCALE[kind] * (kind === 'big' ? agent.scale : 1);
    b.scale.set(S, S, S);
    if (pose === 'walk') {
      b.position.y = Math.abs(Math.sin(s)) * 0.012;
      b.rotation.z = Math.sin(s) * 0.04;
    } else if (pose === 'work') {
      // typing at the team table
      b.rotation.x = 0.1 + Math.sin(t * 12 + seed) * 0.02;
      b.position.y = Math.abs(Math.sin(t * 12 + seed)) * 0.004;
    } else if (pose === 'wait') {
      b.position.y = -0.05;
      b.scale.y = S * (0.94 + Math.sin(t * 1.5) * 0.02);
    } else if (pose === 'alert') {
      b.rotation.x = -0.12;
      b.position.x = Math.sin(t * 30) * 0.006;
    } else {
      b.scale.y = S * (1 + Math.sin(t * 2 + seed) * 0.01);
      b.rotation.y = Math.sin(t * 0.4 + seed) * 0.35;
    }
  });

  const placeholder = placeholderCreature(kind);
  const hoverId = `a:${agent.agentId}`;
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(agent.agentId);
  };

  return (
    <group
      ref={group}
      onClick={click}
      onPointerOver={(e) => {
        e.stopPropagation();
        useHover.getState().set(hoverId);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        if (useHover.getState().id === hoverId) useHover.getState().set(null);
        document.body.style.cursor = '';
      }}
    >
      {rig ? (
        <primitive object={rig.root} />
      ) : (
        <group ref={inner} scale={PLACEHOLDER_SCALE[kind] * (kind === 'big' ? agent.scale : 1)}>
          <mesh geometry={placeholder.body} material={bodyMaterial} castShadow />
          <mesh geometry={placeholder.neon} material={neonMaterial} castShadow />
        </group>
      )}
      {selected && (
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={kind === 'big' ? [0.16 * agent.scale, 0.2 * agent.scale, 32] : [0.13, 0.16, 24]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

export const Creature = memo(CreatureImpl);
