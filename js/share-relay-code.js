// VI: Ưu tiên bảng chia sẻ của thiết bị, dùng clipboard khi trình duyệt không hỗ trợ.
export async function shareRelayCode(code, field) {
  if (!code) throw Error('Hãy tạo mã trước.');
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ text: code }); return 'shared'; }
    catch (error) { if (error.name === 'AbortError') return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(code); return 'copied'; }
  catch {
    if (field?.select) { field.focus(); field.select(); return 'selected'; }
    if (field) {
      const range = document.createRange(), selection = window.getSelection();
      if (selection) { range.selectNodeContents(field); selection.removeAllRanges(); selection.addRange(range); return 'selected'; }
    }
    throw Error('Không chia sẻ được mã. Hãy chọn và sao chép mã đang hiển thị.');
  }
}

export function shareStatus(result) {
  return result === 'shared' ? 'Đã mở bảng chia sẻ mã.' : result === 'copied' ? 'Thiết bị không chia sẻ trực tiếp được. Đã sao chép mã.'
    : result === 'selected' ? 'Hãy sao chép mã đang được chọn.' : '';
}
