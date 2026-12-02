/** Temporary runtime check. Do not commit API tokens: all responses here are a local mock. */
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createServer } from 'vite'

const port = 4191
const server = await createServer({ root: process.cwd(), server: { port, strictPort: true }, logLevel: 'error' })
await server.listen()
const profile = `${tmpdir()}\\suab-reports-probe-${Date.now()}`
const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--remote-debugging-port=9248', `--user-data-dir=${profile}`,
  '--no-first-run', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let socket
try {
  await sleep(1500)
  const pages = await (await fetch('http://127.0.0.1:9248/json')).json()
  socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve) => socket.addEventListener('open', resolve))
  const pending = new Map()
  let nextId = 0
  const exceptions = []
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
    if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails?.exception?.description)
  }
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, (msg) => msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result))
    socket.send(JSON.stringify({ id, method, params }))
  })
  await call('Runtime.enable')
  await call('Page.navigate', { url: `http://localhost:${port}/Suab-deploy/` })
  await sleep(2300)
  const expression = `(async () => {
    const source = await (await fetch('/Suab-deploy/src/main.jsx')).text()
    const domUrl = source.split('"').find((part) => part.includes('react-dom_client'))
    const domMod = await import(domUrl)
    const dom = domMod.createRoot ? domMod : domMod.default
    const reactMod = await import('/Suab-deploy/node_modules/.vite/deps/react.js')
    const react = reactMod.createElement ? reactMod : reactMod.default
    const { I18nProvider } = await import('/Suab-deploy/src/i18n.jsx')
    const screens = [
      ['/Suab-deploy/src/screens/InputErrorScreen.jsx', 'input_error'],
      ['/Suab-deploy/src/screens/MachineDefectScreen.jsx', 'machine_defect'],
      ['/Suab-deploy/src/screens/OutputErrorScreen.jsx', 'output_error'],
    ]
    localStorage.setItem('suab.supabaseAuth', JSON.stringify({ accessToken: 'runtime-labour-token', refreshToken: 'refresh-token' }))
    let requests = []
    let failNext = false
    window.fetch = async (url, options = {}) => {
      if (String(url).endsWith('/functions/v1/reports')) {
        requests.push({ url, method: options.method, headers: options.headers, body: JSON.parse(options.body) })
        if (failNext) { failNext = false; return { ok: false, status: 500, json: async () => ({ error: 'mock failure' }) } }
        return { ok: true, status: 201, json: async () => ({ data: { id: 'new-report' } }) }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = dom.createRoot(host)
    const setter = (input, value) => {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set
      set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const results = []
    const check = (name, value) => results.push((value ? 'PASS ' : 'FAIL ') + name)
    for (const [url, type] of screens) {
      const Screen = (await import(url)).default
      root.render(react.createElement(I18nProvider, null, react.createElement(Screen, { onBack: () => {} })))
      await wait(100)
      setter(host.querySelector('#report-description'), 'Runtime report description')
      setter(host.querySelector('#report-machine-number'), 'M-03')
      const fileInput = host.querySelector('input[type=file]')
      const transfer = new DataTransfer()
      transfer.items.add(new File(['photo'], 'photo.png', { type: 'image/png' }))
      fileInput.files = transfer.files
      fileInput.dispatchEvent(new Event('change', { bubbles: true }))
      await wait(50)
      const button = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Submit Report')
      if (type === 'input_error') {
        failNext = true
        button.click()
        await wait(100)
        check('failure is visible', host.textContent.includes('Report could not be submitted'))
        check('failure has no success screen', !host.textContent.includes('Report submitted!'))
        check('failure shows retry', Array.from(host.querySelectorAll('button')).some((b) => b.textContent === 'Retry'))
        Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Retry').click()
      } else {
        button.click()
        button.click()
      }
      await wait(200)
      check(type + ' sends exactly one successful POST after retry', requests.filter((r) => r.body.report_type === type).length === (type === 'input_error' ? 2 : 1))
      check(type + ' shows success only after response', host.textContent.includes('Report submitted!'))
    }
    const r = requests[2]
    check('correct endpoint', r.url.endsWith('/functions/v1/reports'))
    check('POST method', r.method === 'POST')
    check('Bearer and JSON headers', r.headers.Authorization === 'Bearer runtime-labour-token' && r.headers['Content-Type'] === 'application/json' && !!r.headers.apikey)
    check('exact field mapping', r.body.title === 'Machine Defect' && r.body.description === 'Runtime report description' && r.body.machine_number === 'M-03' && JSON.stringify(r.body.media) === JSON.stringify({ photos: [], videos: [], audio: [] }))
    return JSON.stringify({ results, requests })
  })()`
  const out = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description)
  const result = JSON.parse(out.result.value)
  result.results.forEach((line) => console.log(line))
  console.log(JSON.stringify(result.requests, null, 2))
  console.log('Exceptions:', JSON.stringify(exceptions))
  if (result.results.some((line) => line.startsWith('FAIL')) || exceptions.length) process.exitCode = 1
} finally {
  socket?.close()
  chrome.kill()
  await server.close()
}
