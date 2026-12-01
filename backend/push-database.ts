export function pushDatabase(execute: (query: string, values: unknown[]) => Promise<any[]>) {
  return {
    async rpc(name: string, args: Record<string, unknown> = {}) {
      const operations: Record<string, [string, unknown[]]> = {
        push_consume_wake: ["select public.push_consume_wake($1::uuid,$2::bigint) as data", [args.p_nonce, args.p_timestamp]],
        push_claim: ["select public.push_claim($1::integer) as data", [args.p_limit]],
        push_finish: ["select public.push_finish($1::bigint,$2::uuid,$3::integer) as data", [args.p_id, args.p_lease, args.p_status]],
      };
      const operation = Object.hasOwn(operations, name) ? operations[name] : null;
      if (!operation) return { error: { code: "42501", message: "Operation denied" }, data: null };
      try { return { data: (await execute(operation[0], operation[1]))[0]?.data ?? null, error: null }; }
      catch { return { data: null, error: { code: "XX000", message: "Worker database unavailable" } }; }
    },
  };
}
