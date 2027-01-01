import Clang from '../vendor/cpp-compiler/compiler/clang.js';
import LLD from '../vendor/cpp-compiler/compiler/lld.js';

// VI: Giữ bytecode và sysroot trong worker; mỗi lần biên dịch vẫn có bộ nhớ riêng.
// EN: Reuse compiled toolchain modules and archive data, not compiler instances.
const assets = new URL('../vendor/cpp-compiler/compiler/', import.meta.url);
let resources;
let invocation;
let iostreamPch;

function loadIostreamPch() {
  if (typeof DecompressionStream === 'undefined') return Promise.resolve(null);
  if (!iostreamPch) {
    iostreamPch = (async () => {
      const url = new URL('iostream.pch.gz', assets);
      let response;
      if (typeof caches !== 'undefined') {
        try {
          response = await caches.match(url);
          // VI: Để service worker tải nền, tránh chờ thêm khi cache chưa sẵn sàng.
          // EN: Skip the extra download until the offline cache has prepared it.
          if (!response && (await caches.keys()).some(key => key.startsWith('onluyencpp-offline-'))) return null;
        } catch { /* Cache Storage có thể bị trình duyệt chặn. */ }
      }
      response ||= await fetch(url);
      if (!response.ok || !response.body) throw Error('Không tải được header biên dịch sẵn.');
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    })().then(value => { if (!value) iostreamPch = null; return value; })
      .catch(() => { iostreamPch = null; return null; });
  }
  return iostreamPch;
}

async function loadWasm(name) {
  const response = await fetch(new URL(name, assets));
  if (!response.ok) throw new Error(`Không tải được ${name}: ${response.status}`);
  if (WebAssembly.compileStreaming && response.headers.get('content-type')?.includes('application/wasm')) {
    return WebAssembly.compileStreaming(response);
  }
  return WebAssembly.compile(await response.arrayBuffer());
}

function indexArchive(buffer) {
  const bytes = new Uint8Array(buffer), decoder = new TextDecoder();
  const files = [];
  for (let offset = 0; offset + 512 <= bytes.length;) {
    const header = bytes.subarray(offset, offset + 512);
    const name = decoder.decode(header.subarray(0, 100)).split('\0')[0];
    if (!name) break;
    const size = parseInt(decoder.decode(header.subarray(124, 136)).split('\0')[0].trim(), 8) || 0;
    const start = offset + 512;
    if (!name.endsWith('/')) files.push({ name, content: bytes.subarray(start, start + size) });
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

function loadResources() {
  if (!resources) {
    resources = Promise.all([
      loadWasm('clang.wasm'), loadWasm('lld.wasm'),
      fetch(new URL('sysroot.tar', assets)).then(response => {
        if (!response.ok) throw new Error(`Không tải được sysroot: ${response.status}`);
        return response.arrayBuffer();
      }).then(indexArchive),
    ]).catch(error => { resources = null; throw error; });
  }
  return resources;
}

function createTool(factory, wasm, printErr) {
  return factory({
    thisProgram: factory === Clang ? 'clang++' : 'wasm-ld', printErr,
    instantiateWasm(imports, receive) {
      receive(new WebAssembly.Instance(wasm, imports), wasm);
      return {};
    },
  });
}

function mountSysroot(tool, files) {
  const dirs = new Set();
  for (const { name, content } of files) {
    const dir = name.slice(0, name.lastIndexOf('/'));
    if (dir && !dirs.has(dir)) { tool.FS.mkdirTree(dir); dirs.add(dir); }
    // Sysroot chỉ được đọc; dùng view để tránh sao chép toàn bộ thư viện hai lần.
    tool.FS.writeFile(name, content, { canOwn: true });
  }
}

async function getInvocation(wasm, fileName, flags) {
  const key = JSON.stringify([fileName, flags]);
  if (invocation?.key === key) return invocation.value;
  let stderr = '';
  const driver = await createTool(Clang, wasm, line => { stderr += line + '\n'; });
  driver.FS.writeFile(fileName, '');
  driver.FS.mkdirTree('/lib/wasm32-wasi');
  driver.FS.mkdirTree('/include/c++/v1');
  driver.FS.writeFile('/lib/wasm32-wasi/crt1-command.o', new Uint8Array());
  driver.FS.writeFile('/lib/wasm32-wasi/crt1-reactor.o', new Uint8Array());
  if (driver.callMain([fileName, ...flags, '-###']) !== 0) throw new Error(stderr || 'Clang driver thất bại.');
  const argsFor = marker => {
    const line = stderr.split('\n').find(line => line.includes(marker));
    const args = line?.match(/"([^"]*)"/g)?.map(s => s.slice(1, -1)).slice(1);
    const output = args?.[args.indexOf('-o') + 1];
    if (!args || !output || !args.includes('-o')) throw new Error('Không đọc được tham số Clang/LLD.');
    return { args, output };
  };
  const cc = argsFor('-cc1'), ld = argsFor('wasm-ld');
  const value = { compilerArgs: cc.args, compilerArtifact: cc.output, linkerArgs: ld.args, linkerArtifact: ld.output };
  invocation = { key, value };
  return value;
}

export async function compileCpp(source, flags) {
  // VI: Chỉ dùng PCH khi iostream là chỉ thị đầu tiên và cờ khớp bản dựng.
  // EN: Keep the original preprocessing order for sources with earlier directives.
  const usePch = /^\s*#\s*include\s*<iostream>[ \t]*(?:\r?\n|$)/.test(source) &&
    flags.join(' ') === '-std=c++20 -O2 -fno-exceptions -Wl,--max-memory=268435456';
  const [[clangWasm, lldWasm, sysroot], pch] = await Promise.all([
    loadResources(), usePch ? loadIostreamPch() : null,
  ]);
  const args = await getInvocation(clangWasm, '/main.cpp', flags);
  let stderr = '';
  const printErr = line => { stderr += line + '\n'; };
  const lldPromise = createTool(LLD, lldWasm, printErr);
  const compileObject = async header => {
    const clang = await createTool(Clang, clangWasm, printErr);
    clang.FS.writeFile('/main.cpp', source);
    mountSysroot(clang, sysroot);
    const ccArgs = [...args.compilerArgs];
    if (header) {
      clang.FS.writeFile('/__onluyen.pch', header, { canOwn: true });
      ccArgs.splice(1, 0, '-include-pch', '/__onluyen.pch', '-fno-validate-pch');
    }
    if (clang.callMain(ccArgs) !== 0) return null;
    return clang.FS.readFile(args.compilerArtifact, { encoding: 'binary' });
  };
  let object;
  if (pch) {
    try { object = await compileObject(pch); } catch { /* Dùng Clang thường nếu PCH không tương thích. */ }
    if (!object) stderr = '';
  }
  if (!object) object = await compileObject(null);
  if (!object) { await lldPromise; return { compileOutput: stderr, module: null }; }
  const lld = await lldPromise;
  lld.FS.writeFile(args.compilerArtifact, object);
  mountSysroot(lld, sysroot);
  if (lld.callMain([...args.linkerArgs]) !== 0) return { compileOutput: stderr, module: null };
  const output = lld.FS.readFile(args.linkerArtifact, { encoding: 'binary' });
  return { compileOutput: stderr, module: await WebAssembly.compile(output) };
}
