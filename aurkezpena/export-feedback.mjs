import { DatabaseSync } from "node:sqlite";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("./", import.meta.url);
const database = new DatabaseSync(fileURLToPath(new URL(".data/feedback.sqlite", root)), { readOnly: true });
try {
  const rows = database.prepare("SELECT created_at, kind, subject, message, email, language FROM feedback ORDER BY created_at DESC").all();
  const quote = value => {
    let text = String(value ?? "");
    if (/^[=+@\-\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const columns = ["Data (UTC)", "Mota", "Gaia", "Mezua", "Emaila", "Hizkuntza"];
  const lines = rows.map(row => [new Date(row.created_at * 1000).toISOString(), row.kind, row.subject, row.message, row.email, row.language].map(quote).join(","));
  const output = new URL(".data/mezuak.csv", root);
  await writeFile(output, `\uFEFF${[columns.map(quote).join(","), ...lines].join("\r\n")}\r\n`, "utf8");
  console.log(`${rows.length} mezu / mensajes: ${fileURLToPath(output)}`);
} finally {
  database.close();
}
