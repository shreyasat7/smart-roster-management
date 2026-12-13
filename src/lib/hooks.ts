"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ApiError, api } from "./api";
import { currentMonth } from "./format";

/**
 * Minimal data loading.
 *
 * Deliberately not a caching library: every page here wants to show the state
 * of the world right now, and after a generate or a publish a stale cache is
 * worse than a spinner. `reload` is what the mutating actions call.
 */
export function useFetch<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(path != null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!path) {
      setData(null);
      setLoading(false);
      return;
    }
    const token = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<T>(path);
      if (token === latest.current) setData(result);
    } catch (e) {
      if (token === latest.current) {
        setError(
          e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : "Request failed"),
        );
        setData(null);
      }
    } finally {
      if (token === latest.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, ...deps]);

  return { data, error, loading, reload: load, setData };
}

/** The month the whole app is looking at, kept in the URL so views stay linkable. */
export function useMonth(): [string, (m: string) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const month = params.get("month") ?? currentMonth();

  const setMonth = useCallback(
    (next: string) => {
      const sp = new URLSearchParams(params.toString());
      sp.set("month", next);
      router.replace(`${pathname}?${sp.toString()}`);
    },
    [params, pathname, router],
  );

  return [month, setMonth];
}

/** A query-string value with a default, for filters that should survive a reload. */
export function useParam(key: string, fallback = ""): [string, (v: string) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const value = params.get(key) ?? fallback;

  const set = useCallback(
    (next: string) => {
      const sp = new URLSearchParams(params.toString());
      if (next && next !== fallback) sp.set(key, next);
      else sp.delete(key);
      router.replace(`${pathname}${sp.toString() ? `?${sp}` : ""}`);
    },
    [fallback, key, params, pathname, router],
  );

  return [value, set];
}

/** Wrap a mutating call: tracks a busy flag and surfaces the error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T>(
      fn: () => Promise<T>,
      opts: { onSuccess?: (result: T) => void; onError?: (e: ApiError) => void } = {},
    ): Promise<T | null> => {
      setBusy(true);
      try {
        const result = await fn();
        opts.onSuccess?.(result);
        return result;
      } catch (e) {
        const err =
          e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : "Action failed");
        opts.onError?.(err);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [],
  );
  return { busy, run };
}
