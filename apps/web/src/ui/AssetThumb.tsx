import { useEffect, useRef, useState } from 'react';
import { previewType, type Asset, type AssetKind } from '@asm/shared';
import { fileUrl } from '../data/api.ts';

const KIND_ICON: Record<AssetKind, string> = {
  mesh: '◆',
  texture: '▦',
  audio: '♪',
  animation: '↻',
  material: '◍',
  scene: '⛰',
  prefab: '❒',
  script: '{}',
  doc: '¶',
  data: '≡',
  other: '·',
};

/**
 * Small preview of an inventoried file: images straight from the project (read-only), models drawn
 * locally into a thumbnail, audio playable on click, everything else a kind icon. Demo files have
 * no file on disk and always show the icon.
 */
export function AssetThumb({ asset }: { asset: Asset }) {
  const type = asset.provenance === 'demo' ? null : previewType(asset.ext);
  const url = fileUrl(asset.projectId, asset.path);
  if (type === 'image') return <img className="asset-thumb" src={url} alt="" loading="lazy" />;
  if (type === 'model') return <ModelThumb url={url} ext={asset.ext} kind={asset.kind} />;
  if (type === 'audio') return <AudioThumb url={url} />;
  return <span className={`asset-thumb icon kind-${asset.kind}`} aria-hidden="true">{KIND_ICON[asset.kind]}</span>;
}

function ModelThumb({ url, ext, kind }: { url: string; ext: string; kind: AssetKind }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let alive = true;
    // Draw only when the row scrolls into view.
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void import('./modelThumb.ts')
        .then((m) => m.modelThumbnail(url, ext))
        .then((d) => alive && setSrc(d));
    });
    if (el.current) io.observe(el.current);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [url, ext]);
  if (src) return <img className="asset-thumb" src={src} alt="" />;
  return (
    <span ref={el} className={`asset-thumb icon kind-${kind} ${src === undefined ? 'loading' : ''}`} aria-hidden="true">
      {KIND_ICON[kind]}
    </span>
  );
}

function AudioThumb({ url }: { url: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => audio.current?.pause(), []);
  return (
    <button
      type="button"
      className="asset-thumb icon kind-audio"
      title={playing ? 'Stop' : 'Play'}
      onClick={() => {
        if (!audio.current) {
          audio.current = new Audio(url);
          audio.current.onended = () => setPlaying(false);
        }
        if (playing) {
          audio.current.pause();
          audio.current.currentTime = 0;
          setPlaying(false);
        } else {
          void audio.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
        }
      }}
    >
      {playing ? '■' : '▶'}
    </button>
  );
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
