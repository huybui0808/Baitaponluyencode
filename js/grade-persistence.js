// VI: Lưu lịch sử trước điểm để lượt đầu đạt 10/10 không bị máy chủ bỏ qua.
// EN: Save history before the score so the first perfect submission is retained.
export async function persistCompletedGrade({ saveHistory, saveScore }) {
  let historyNote = "";
  let cloudNote = "";
  try {
    historyNote = await saveHistory();
  } catch (error) {
    console.warn("Không lưu được lịch sử bài nộp:", error);
    historyNote = "\nChưa lưu được mã nguồn vào lịch sử bài nộp.";
  }
  try {
    cloudNote = await saveScore();
  } catch (error) {
    console.warn("Không đồng bộ được điểm:", error);
    cloudNote = "\nChưa đồng bộ được điểm; điểm đã được giữ trên thiết bị nếu bộ nhớ khả dụng.";
  }
  return [historyNote || "", cloudNote || ""];
}
