import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { paginate, searchTerms, type SortState } from "@/lib/list-utils";

interface Options<F extends Record<string, string>> {
  defaultSort: SortState;
  /** Every filter is a string; "" or "ALL" means "not filtering". */
  defaultFilters: F;
  pageSizes?: number[];
  defaultPageSize?: number;
}

const isInactive = (v: string) => v === "" || v === "ALL";

/**
 * One place for everything a list page needs: search, sort, filters, paging.
 * State lives in the URL (?q=…&sort=date&dir=desc&page=2&f.kind=LOCATION) so refresh, back-button
 * and "copy link" all return you to exactly the same view.
 */
export function useListView<F extends Record<string, string>>({
  defaultSort,
  defaultFilters,
  pageSizes = [10, 25, 50, 100],
  defaultPageSize = 25,
}: Options<F>) {
  const initial = useMemo(() => {
    const p = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
    const filters = { ...defaultFilters } as Record<string, string>;
    for (const k of Object.keys(defaultFilters)) {
      const v = p.get(`f.${k}`);
      if (v !== null) filters[k] = v;
    }
    const size = Number(p.get("size"));
    return {
      search: p.get("q") ?? "",
      sort: { key: p.get("sort") ?? defaultSort.key, dir: p.get("dir") === "asc" ? "asc" : p.get("dir") === "desc" ? "desc" : defaultSort.dir } as SortState,
      filters: filters as F,
      page: Math.max(1, Number(p.get("page")) || 1),
      pageSize: pageSizes.includes(size) ? size : defaultPageSize,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [search, setSearchRaw] = useState(initial.search);
  const [sort, setSortRaw] = useState<SortState>(initial.sort);
  const [filters, setFilters] = useState<F>(initial.filters);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSizeRaw] = useState(initial.pageSize);

  // The input stays instant; the (possibly heavy) filtering runs on the deferred copy.
  const deferredSearch = useDeferredValue(search);
  const terms = useMemo(() => searchTerms(deferredSearch), [deferredSearch]);

  const setSearch = useCallback((v: string) => { setSearchRaw(v); setPage(1); }, []);
  const setFilter = useCallback(<K extends keyof F>(key: K, value: F[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }, []);
  const setPageSize = useCallback((n: number) => { setPageSizeRaw(n); setPage(1); }, []);

  /** Click a header: same column flips direction; a new column starts at `firstDir`. */
  const toggleSort = useCallback((key: string, firstDir: "asc" | "desc" = "asc") => {
    setSortRaw((prev) => (prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: firstDir }));
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => { setFilters({ ...defaultFilters }); setPage(1); }, [defaultFilters]);
  const clearAll = useCallback(() => { setSearchRaw(""); setFilters({ ...defaultFilters }); setPage(1); }, [defaultFilters]);

  const activeFilterKeys = (Object.keys(filters) as Array<keyof F & string>).filter(
    (k) => !isInactive(filters[k]) && filters[k] !== defaultFilters[k],
  );
  const hasActive = activeFilterKeys.length > 0 || search.trim() !== "";

  // ── URL sync (replaceState: no history spam while typing) ──
  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams();
    if (search.trim()) p.set("q", search);
    if (sort.key !== defaultSort.key || sort.dir !== defaultSort.dir) { p.set("sort", sort.key); p.set("dir", sort.dir); }
    if (page > 1) p.set("page", String(page));
    if (pageSize !== defaultPageSize) p.set("size", String(pageSize));
    for (const k of Object.keys(filters)) if (filters[k] !== defaultFilters[k]) p.set(`f.${k}`, filters[k]);
    const qs = p.toString();
    const url = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", url);
  }, [search, sort, page, pageSize, filters, defaultSort, defaultFilters, defaultPageSize]);

  const paginateRows = useCallback(<T,>(rows: T[]) => paginate(rows, page, pageSize), [page, pageSize]);

  return {
    search, setSearch, terms,
    sort, toggleSort,
    filters, setFilter, clearFilters, clearAll, activeFilterKeys, hasActive,
    page, setPage, pageSize, setPageSize, pageSizes,
    paginateRows,
  };
}