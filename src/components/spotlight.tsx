"use client";

import type { PointerEvent, ReactNode } from "react";

/**
 * A wrapper that lights up softly under the mouse (styles: `.spotlight` in globals.css).
 * The position is written straight to the element, so moving the mouse never re-renders React.
 * Touch screens have no pointer to follow: there the card just looks like a card.
 */
export function Spotlight({ children, className = "" }: { children: ReactNode; className?: string }) {
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--spot-x", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--spot-y", `${e.clientY - box.top}px`);
  };
  return (
    <div onPointerMove={move} className={`spotlight ${className}`}>
      {children}
    </div>
  );
}
