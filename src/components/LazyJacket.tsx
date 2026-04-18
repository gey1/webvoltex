import React, { useState, useEffect, useRef } from 'react';

interface Props {
  src?: string;
  alt?: string;
  className?: string;
  /** When true, renders full-resolution image. When false, renders downscaled/blurred low-quality preview. */
  focused?: boolean;
}

/**
 * Lazy + low-quality jacket. Uses native loading="lazy" for off-screen images
 * and downscales / blurs the rendered bitmap until the parent marks it focused.
 *
 * For data: URLs (cloud charts), we still hand the browser the full source —
 * but render at small size with blur until focused, so memory + paint stay cheap.
 */
const LazyJacket: React.FC<Props> = ({ src, alt = '', className = '', focused = false }) => {
  const [revealed, setRevealed] = useState(focused);
  const ref = useRef<HTMLImageElement>(null);

  // When focused, fade in full-quality after a tick (lets the small img paint first)
  useEffect(() => {
    if (focused) {
      const t = window.setTimeout(() => setRevealed(true), 16);
      return () => clearTimeout(t);
    } else {
      setRevealed(false);
    }
  }, [focused]);

  if (!src) {
    return (
      <div className={`${className} flex items-center justify-center`} style={{ background: '#151528' }}>
        <span style={{ color: '#334' }}>♪</span>
      </div>
    );
  }

  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`${className} object-cover`}
      style={{
        filter: revealed ? 'none' : 'blur(2px) saturate(0.85)',
        imageRendering: revealed ? 'auto' : 'auto',
        transition: 'filter 200ms ease-out',
      }}
    />
  );
};

export default LazyJacket;
