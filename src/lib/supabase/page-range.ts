export type CountedResult = {
  data: unknown;
  error: { code?: string } | null;
  count: number | null;
};

/** PostgREST's answer when a page starts after the last matching row. */
const PAST_THE_END = "PGRST103";

/**
 * Loads one page of an exactly counted query. A page past the end, such as the
 * last page after its only item was removed, comes back empty with the real
 * total so the caller can move to the last page instead of showing an error.
 */
export async function loadPage<Result extends CountedResult>(
  query: { range(from: number, to: number): PromiseLike<Result> },
  page: number,
  pageSize: number,
): Promise<Result> {
  const from = (page - 1) * pageSize;
  const result = await query.range(from, from + pageSize - 1);
  if (result.error?.code !== PAST_THE_END) return result;

  const firstRow = await query.range(0, 0);
  return firstRow.error ? firstRow : { ...firstRow, data: [] };
}
