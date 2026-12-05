export function sqliteAdapter(database) {
  return {
    prepare(sql) {
      // Node SQLite uses positional arguments; D1 uses numbered placeholders.
      const statement = database.prepare(sql.replace(/\?\d+/g, "?"));
      return {
        bind(...parameters) {
          return {
            async first() { return statement.get(...parameters) || null; },
            async run() { return statement.run(...parameters); }
          };
        }
      };
    }
  };
}
