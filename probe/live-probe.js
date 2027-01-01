/* Measures each fix against Binance. Usage: node probe/live-probe.js <checkout with dist/>
   Public production reads, plus signed calls on the demo environment only. No orders. */
const path = require('path')
const { readFileSync } = require('fs')
const dir = path.resolve(process.argv[2])
const Binance = require(path.join(dir, 'dist')).default
const cfg = readFileSync(path.join(dir, 'test/config.js'), 'utf8')
// the repo's own shared demo credentials
const [apiKey, apiSecret] = cfg.match(/'[A-Za-z0-9]{64}'/g).map(s => s.slice(1, -1))
const wait = ms => new Promise(r => setTimeout(r, ms))
const out = {}
const probe = async (name, fn) => {
    try { out[name] = await fn() } catch (e) { out[name] = `ERROR ${e.code || ''} ${String(e.message).slice(0, 160)}` }
    console.log(name, '=>', JSON.stringify(out[name]))
}
const res = p => p.then(r => `OK ${JSON.stringify(r).slice(0, 120)}`, e => `${e.type || ''} ${e.code || ''} ${String(e.message).replace(/\s+/g, ' ').slice(0, 120)} ${e.url || (e.response && e.response.url) || ''}`.trim())
;(async () => {
    const pub = Binance({})
    await probe('ws version', async () => require(path.join(dir, 'node_modules/ws/package.json')).version)
    await probe('allMiniTickers frames in 5 s after clean()', async () => {
        let n = 0, first
        const got = new Promise(r => (first = r))
        const clean = pub.ws.allMiniTickers(() => { n++; first() })
        await Promise.race([got, wait(15000)])
        if (!n) return 'no data'
        clean(); await wait(1000); const before = n; await wait(5000); return n - before
    })
    await probe('spot, futures and delivery streams deliver', async () => {
        const got = {}
        const cleans = [
            pub.ws.trades('BTCUSDT', () => (got.trades = 1)),
            pub.ws.futuresDepth('BTCUSDT', () => (got.futuresDepth = 1)),
            pub.ws.futuresMarkPrice('BTCUSDT', () => (got.futuresMarkPrice = 1)),
            pub.ws.deliveryTicker('BTCUSD_PERP', () => (got.deliveryTicker = 1)),
        ]
        await wait(10000); cleans.forEach(c => c()); return Object.keys(got)
    })
    await probe('useServerTime twice, same payload, clock 10 min slow (demo)', async () => {
        const c = Binance({ apiKey, apiSecret, testnet: true, getTime: () => Date.now() - 600000 })
        const p = { useServerTime: true, recvWindow: 10000 }
        return [await res(c.accountInfo(p)), await res(c.accountInfo(p)), p]
    })
    await probe('spot path containing /futures, no key', () => res(pub.publicRequest('GET', '/sapi/v1/copyTrading/futures/userStatus', {})))
    await probe('fiat endpoints exist, no key', async () => [
        await res(pub.publicRequest('GET', '/sapi/v1/fiat/orders', { transactionType: 0 })),
        await res(pub.publicRequest('GET', '/sapi/v1/fiat/payments', { transactionType: 0 })),
        await res(pub.publicRequest('GET', '/sapi/v1/fiat/doesNotExist', {})),
    ])
    await probe('timeout 1 ms / 15 s / latency without', async () => {
        const t0 = Date.now(); const a = await res(Binance({ timeout: 1 }).time()); const t1 = Date.now()
        const b = await res(Binance({ timeout: 15000 }).time()); const t2 = Date.now()
        return { '1ms': a, '1ms took': t1 - t0, '15s': b, '15s took': t2 - t1 }
    })
    await probe('prices({symbols})', () => pub.prices({ symbols: ['BTCUSDT', 'ETHUSDT'] }))
    await probe('exchangeInfo filter fields not in the types', async () => {
        const types = readFileSync(path.join(dir, 'types/generic.d.ts'), 'utf8'); const d = types.slice(types.indexOf('  exchangeInfo('))
        const { symbols } = await pub.exchangeInfo(); const f = {}
        symbols.forEach(s => s.filters.forEach(x => Object.keys(x).forEach(k => (f[k] = typeof x[k]))))
        return { all: f, missing: Object.keys(f).filter(k => !new RegExp(`\\b${k}\\??: `).test(d)) }
    })
    await probe('futures timeInForce values', async () => [...new Set((await pub.futuresExchangeInfo()).symbols.flatMap(s => s.timeInForce))])
    await probe('orderIdList as numbers vs strings (demo)', async () => {
        const c = Binance({ apiKey, apiSecret, testnet: true })
        return [await res(c.futuresCancelBatchOrders({ symbol: 'BTCUSDT', orderIdList: [1], useServerTime: true })), await res(c.futuresCancelBatchOrders({ symbol: 'BTCUSDT', orderIdList: ['1'], useServerTime: true }))]
    })
    process.exit()
})()
