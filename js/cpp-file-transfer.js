import { safeCppName } from './gmail-message.js';
import { createFileRelayDialog } from './file-relay.js';
import { initFeedback } from './feedback.js';

export function downloadCppFile(file) {
  const url = URL.createObjectURL(new Blob([file.code], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = safeCppName(file.name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function initCppFileTransfer(button, readFile, acceptFiles, listFiles = () => [readFile()]) {
  initFeedback();
  let relay;
  button.addEventListener('click', () => {
    if (!relay) relay = createFileRelayDialog({ readFile, listFiles, acceptFiles, downloadFile: downloadCppFile });
    relay.open();
  });
}
