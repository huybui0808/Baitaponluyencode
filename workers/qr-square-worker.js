// VI: Dò QR ngoài luồng giao diện. Ảnh chỉ được xử lý trên thiết bị.
importScripts('../vendor/qr/jsQR-1.4.0-onlscan1.js');

self.onmessage = ({ data }) => {
  try {
    const result = self.onlQrDecoder.scanFrame(new Uint8ClampedArray(data.pixels), data.width, data.height,
      { decode: true, invert: data.invert });
    self.postMessage({ result });
  } catch {
    self.postMessage({ error: true });
  }
};
