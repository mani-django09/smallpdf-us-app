// Decodes HEIC off the main thread (used by heicDecodeInWorker in server.js).
// heic-decode is WebAssembly and runs synchronously: on the main thread a
// 12 MP photo froze every other request for ~0.5 s, a 48 MP one for ~2 s,
// and a 10-photo batch for ~20 s.
const { parentPort } = require("worker_threads")
const heicDecode = require("heic-decode")

parentPort.on("message", async ({ id, buf }) => {
  try {
    const img = await heicDecode({ buffer: Buffer.from(buf) })
    let data = img.data
    // Only a buffer the array owns whole can be transferred (not a view into
    // the decoder's memory).
    if (data.byteOffset !== 0 || data.byteLength !== data.buffer.byteLength) data = new Uint8Array(data)
    parentPort.postMessage({ id, width: img.width, height: img.height, data }, [data.buffer])
  } catch (e) {
    parentPort.postMessage({ id, error: String((e && e.message) || e) })
  }
})
