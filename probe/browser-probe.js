/* Bundles the package with esbuild (plus a partial process shim) and runs it in Chromium against Binance demo.
   Usage: node probe/browser-probe.js <checkout>  (needs esbuild, process, playwright resolvable from cwd) */
const path = require('path'), fs = require('fs'), http = require('http')
const req = require('module').createRequire(process.cwd() + '/x.js')
const dir = path.resolve(process.argv[2])
const [k, s] = fs.readFileSync(path.join(dir, 'test/config.js'), 'utf8').match(/'[A-Za-z0-9]{64}'/g)
;(async () => {
    const esbuild = req('esbuild')
    fs.writeFileSync('shim.js', `import process from ${JSON.stringify(req.resolve('process/browser'))}; export { process }`)
    fs.writeFileSync('entry.js', `import B from ${JSON.stringify(dir)}
const c = B({ apiKey: ${k}, apiSecret: ${s}, testnet: true }), p = B({})
const r = x => x.then(v => 'OK ' + JSON.stringify(v).slice(0, 100), e => 'ERR ' + (e.code || '') + ' ' + e.message)
window.result = (async () => ({ time: await r(p.time()), signed: await r(c.accountInfo({ recvWindow: 60000 })),
  stream: await Promise.race([new Promise(ok => { const x = p.ws.trades('BTCUSDT', t => { x(); ok('OK ' + t.symbol) }) }), new Promise(ok => setTimeout(() => ok('no data'), 15000))]) }))()`)
    try { await esbuild.build({ entryPoints: ['entry.js'], bundle: true, platform: 'browser', inject: ['shim.js'], outfile: 'bundle.js', logLevel: 'silent' }) }
    catch (e) { console.log('BUILD FAILED', e.errors.map(x => x.text)); process.exit() }
    const srv = http.createServer((q, r) => { if (q.url === '/bundle.js') return r.end(fs.readFileSync('bundle.js')); r.setHeader('content-type', 'text/html'); r.end('<script src="/bundle.js"></script>') })
    srv.listen(0, async () => {
        const b = await req('playwright').chromium.launch(); const p = await b.newPage()
        p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log('CONSOLE', m.text()))
        await p.goto(`http://localhost:${srv.address().port}/`); console.log(await p.evaluate(() => window.result)); await b.close(); process.exit()
    })
})()
