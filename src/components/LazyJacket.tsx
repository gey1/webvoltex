import React, { useState, useEffect, useRef } from 'react';

interface Props {
  /** Small thumbnail (always shown immediately for fast paint). */
  thumbSrc?: string;
  /** Full-quality source. Loaded only when focused. */
  src?: string;
  alt?: string;
  className?: string;
  /** When true, swap the thumb for the full-res src once it's loaded. */
  focused?: boolean;
}

/**
 * Two-tier jacket renderer:
 *  - Always shows the (small) thumbSrc immediately.
 *  - When `focused`, fetches the full src and swaps in once it has decoded.
 *  - The blur is removed as soon as the visible image actually finishes loading,
 *    so once a jacket is on screen it stays sharp even if the user re-hovers.
 *
 * Falls back to `src` for thumbnail if no thumbSrc is provided.
 */
const LazyJacket: React.FC<Props> = ({ thumbSrc, src, alt = '', className = '', focused = false }) => {
  const initialThumb = thumbSrc || src;
  const [displaySrc, setDisplaySrc] = useState<string | undefined>(initialThumb);
  const [loaded, setLoaded] = useState(false);
  const [hiResLoaded, setHiResLoaded] = useState(false);
  const lastSrcRef = useRef<string | undefined>(initialThumb);

  // Reset when src identity changes (e.g. different chart selected).
  useEffect(() => {
    const next = thumbSrc || src;
    if (next !== lastSrcRef.current) {
      lastSrcRef.current = next;
      setDisplaySrc(next);
      setLoaded(false);
      setHiResLoaded(false);
    }
  }, [thumbSrc, src]);

  // When focused, preload the full-res src in the background then swap.
  useEffect(() => {
    if (!focused || !src || src === thumbSrc || hiResLoaded) return;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      setDisplaySrc(src);
      setHiResLoaded(true);
      setLoaded(true);
    };
    img.src = src;
    return () => { img.onload = null; };
  }, [focused, src, thumbSrc, hiResLoaded]);

  if (!displaySrc) {
    return (
      <div className={`${className} flex items-center justify-center`} style={{ background: '#151528' }}>
        <span style={{ color: '#334' }}>♪</span>
      </div>
    );
  }

  // Blur the thumb only until the bitmap actually paints. After that, never
  // reapply blur — the image is already in memory.
  const showBlur = !loaded && !hiResLoaded;

  return (
    <img
      src={displaySrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      className={`${className} object-cover`}
      style={{
        filter: showBlur ? 'blur(2px) saturate(0.85)' : 'none',
        transition: 'filter 200ms ease-out',
      }}
    />
  );
};

export default LazyJacket;
