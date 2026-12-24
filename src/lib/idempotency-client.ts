"use client";

import { useMemo, useRef } from "react";

export interface IdempotencyKeyTracker {
  /**
   * Returns a stable UUID for repeated attempts with the same `fingerprint`.
   * Rotates to a fresh UUID automatically whenever `fingerprint` changes or after `reset()`.
   */
  getKey(fingerprint: string): string;
  /** Clears the active key so the next submission generates a brand-new UUID. */
  reset(): void;
}

export function createIdempotencyKeyTracker(
  generateKey: () => string = () => crypto.randomUUID(),
): IdempotencyKeyTracker {
  let activeFingerprint: string | null = null;
  let activeKey: string | null = null;

  return {
    getKey(fingerprint: string): string {
      if (activeFingerprint === fingerprint && activeKey !== null) {
        return activeKey;
      }
      activeFingerprint = fingerprint;
      activeKey = generateKey();
      return activeKey;
    },
    reset(): void {
      activeFingerprint = null;
      activeKey = null;
    },
  };
}

/**
 * React hook wrapping `createIdempotencyKeyTracker()` in a ref so manual retries
 * after network timeouts or 5xx errors reuse the exact same `Idempotency-Key`
 * until the payload changes or `reset()` is called on confirmed success.
 */
export function useIdempotencyKey(): IdempotencyKeyTracker {
  const trackerRef = useRef<IdempotencyKeyTracker | null>(null);
  return useMemo<IdempotencyKeyTracker>(
    () => ({
      getKey(fingerprint: string): string {
        if (trackerRef.current === null) {
          trackerRef.current = createIdempotencyKeyTracker();
        }
        return trackerRef.current.getKey(fingerprint);
      },
      reset(): void {
        trackerRef.current?.reset();
      },
    }),
    [],
  );
}
