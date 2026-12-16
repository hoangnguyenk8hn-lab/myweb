"use client";
import { useCallback, useLayoutEffect, useRef } from "react";

/** Keep memoized rows and SVG objects subscribed to the latest handler
 * without changing every child's props when a pointer moves. */
export function useStableEvent<A extends unknown[], R>(
  handler: (...args: A) => R,
) {
  const current = useRef(handler);
  useLayoutEffect(() => {
    current.current = handler;
  }, [handler]);
  return useCallback((...args: A) => current.current(...args), []);
}
