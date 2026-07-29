import { useEffect, useRef } from "react";
import { useRequestSize } from "skybridge/web";

/**
 * Keeps the host's iframe sized to the view's actual content. Attach the
 * returned ref to a single stable wrapper element around a view's entire
 * render output — a `ResizeObserver` on that element then reports height
 * changes regardless of what caused them (switching between the list and
 * detail card, an image finishing loading, etc.), so the host never leaves
 * the iframe cropped or with stale empty space after content changes size.
 */
export function useAutoResize<T extends HTMLElement>() {
  const requestSize = useRequestSize();
  const rootRef = useRef<T>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { void requestSize({ height: root.scrollHeight }); });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    resize();
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [requestSize]);

  return rootRef;
}
