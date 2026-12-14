/**
 * CSV 数据表。
 *
 * 手写一个够用的 CSV 解析：支持引号包裹、字段内逗号与换行、`""` 转义。
 * 不引入 papaparse 这类库——聊天里出现的 CSV 都是模型现写的规整小表，
 * 一个几十行的解析器足够，还能少一个依赖。
 */

/** 解析一段 CSV，返回二维字符串数组；引号内的换行不会被当成行分隔 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  // 去掉 BOM，否则第一格会带上不可见字符
  const source = text.replace(/^\uFEFF/, "");

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        // `""` 是转义出来的引号，不是字段结束
        if (source[index + 1] === '"') { field += '"'; index += 1; }
        else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === ",") { row.push(field); field = ""; continue; }
    if (char === "\n" || char === "\r") {
      // `\r\n` 只算一个换行
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field); field = "";
      rows.push(row); row = [];
      continue;
    }
    field += char;
  }
  // 末尾没换行的最后一行也要收进来
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  // 结尾的空行是文件换行留下的，不是数据
  return rows.filter((item) => item.length > 1 || item[0]?.trim() !== "");
}

/** 单元格内容短、数字对齐，文本左对齐 */
function cellClass(value: string): string {
  return /^-?\d+(\.\d+)?%?$/.test(value.trim()) ? "rc-cell-number" : "";
}

export function DataTable({ text }: { text: string }) {
  const rows = parseCsv(text);
  if (!rows.length) return <div className="rc-notice">没有可显示的数据。</div>;

  const [header, ...body] = rows;
  // 列数不齐时按最宽的补齐，避免表格塌掉
  const columns = Math.max(...rows.map((row) => row.length));

  return (
    <div className="rc-table-scroll">
      <table className="rc-table">
        <thead>
          <tr>
            {Array.from({ length: columns }, (_, index) => (
              <th key={index} scope="col">{header[index] ?? ""}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {Array.from({ length: columns }, (_, index) => (
                <td key={index} className={cellClass(row[index] ?? "")}>{row[index] ?? ""}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="rc-table-foot">{body.length} 行 · {columns} 列</div>
    </div>
  );
}
