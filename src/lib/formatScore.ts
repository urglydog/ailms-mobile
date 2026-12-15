/** Điểm thang 10 với 2 chữ số thập phân, dấu phẩy kiểu Việt (8,50) — cùng cách hiển thị với web (`fe/lib/format.ts` formatScore). Nơi hiển thị tự thêm "/10". */
export function formatScore(score: number): string {
  return score.toFixed(2).replace('.', ',');
}
