const fs = require('node:fs')
const path = require('node:path')

const { app, BrowserWindow } = require('electron')

const projectRoot = path.resolve(__dirname, '..')
const artifactsDir = path.join(projectRoot, 'artifacts', 'tables-qa')
const userDataDir = path.join(
  app.getPath('temp'),
  `lankserve-tables-qa-${process.pid}-${Date.now()}`,
)
const dbPath = path.join(userDataDir, 'restaurant_pos.db')

fs.mkdirSync(artifactsDir, { recursive: true })
fs.mkdirSync(userDataDir, { recursive: true })
app.setPath('userData', userDataDir)

const checks = []
const consoleMessages = []

function record(name, passed, detail) {
  checks.push({ name, passed: Boolean(passed), detail: detail ?? null })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function quote(value) {
  return JSON.stringify(value)
}

async function run() {
  const { openDatabase, runMigrations, runSeeds, closeDatabase } = require(
    path.join(projectRoot, 'dist-electron', 'database', 'index.js'),
  )
  const { registerIpcHandlers } = require(
    path.join(projectRoot, 'dist-electron', 'ipc', 'index.js'),
  )

  const database = openDatabase(dbPath)
  runMigrations(database)
  runSeeds(database, { includeDemo: true })
  registerIpcHandlers()

  const win = new BrowserWindow({
    width: 1920,
    height: 900,
    show: false,
    webPreferences: {
      preload: path.join(projectRoot, 'dist-electron', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  win.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    consoleMessages.push({
      level: String(level ?? 'info'),
      message: String(message ?? ''),
      source: `${sourceId ?? ''}:${lineNumber ?? 0}`,
    })
  })
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    consoleMessages.push({ level: 'error', message: `Preload ${preloadPath}: ${error}` })
  })
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    consoleMessages.push({ level: 'error', message: `${errorCode}: ${errorDescription}` })
  })

  const evaluate = (expression) => win.webContents.executeJavaScript(expression, true)

  async function waitFor(expression, label, timeout = 15000) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      try {
        if (await evaluate(expression)) return true
      } catch {
        // The document is still loading.
      }
      await sleep(120)
    }
    throw new Error(`Timed out waiting for ${label}`)
  }

  async function click(selector) {
    return evaluate(`(() => {
      const element = document.querySelector(${quote(selector)});
      if (!element) throw new Error('Missing element: ' + ${quote(selector)});
      element.click();
      return true;
    })()`)
  }

  async function clickTab(label) {
    return evaluate(`(() => {
      const tab = [...document.querySelectorAll('[role="tab"]')]
        .find((element) => element.textContent.trim() === ${quote(label)});
      if (!tab) throw new Error('Missing tab: ' + ${quote(label)});
      tab.click();
      return true;
    })()`)
  }

  async function count(selector) {
    return evaluate(`document.querySelectorAll(${quote(selector)}).length`)
  }

  try {
    await win.loadFile(path.join(projectRoot, 'dist', 'index.html'))
    await waitFor('Boolean(document.querySelector(".shell-app"))', 'app shell')
    record('App shell renders from the production bundle', true)
    record('Dashboard still renders', (await count('.dash-page')) === 1)

    await click('[data-nav-key="pos"]')
    await waitFor('Boolean(document.querySelector(".pos-shell"))', 'POS billing page')
    record('POS Billing still renders', true)
    await click('[data-nav-key="dashboard"]')
    await waitFor('Boolean(document.querySelector(".dash-page"))', 'dashboard')

    await click('[data-nav-key="orders"]')
    await waitFor('Boolean(document.querySelector(".orders-page"))', 'Orders page')
    record('Orders still render', true)
    await click('[data-nav-key="dashboard"]')
    await waitFor('Boolean(document.querySelector(".dash-page"))', 'dashboard')

    await click('[data-nav-key="tables"]')
    await waitFor('Boolean(document.querySelector(".tables-workspace"))', 'tables workspace')
    await waitFor('document.querySelectorAll(".tables-card").length > 0', 'floor tables')
    const previewTables = await count('.tables-card')
    const previewReservations = await count('.tables-res-row')
    record('Tables page renders the persisted floor plan', previewTables >= 1, `${previewTables} tables in the active zone`)
    record('Reservations panel renders persisted reservations', previewReservations >= 1, `${previewReservations} reservations`)
    record('Preview mode blocks write controls', await evaluate(`Boolean(document.querySelector('.tables-notice')) && document.querySelector('.tables-floor-header .tables-primary-button').disabled`))

    const zoneCount = await count('.tables-zone-tabs button')
    if (zoneCount > 1) {
      await evaluate(`document.querySelectorAll('.tables-zone-tabs button')[1].click()`)
      await sleep(250)
      record('Zone switching updates the active zone', await evaluate(`document.querySelectorAll('.tables-zone-tabs button')[1].getAttribute('aria-selected') === 'true'`))
      await evaluate(`document.querySelectorAll('.tables-zone-tabs button')[0].click()`)
      await sleep(200)
    }

    await click('.tables-status-filter.is-occupied')
    await sleep(200)
    record('Status filter is applied', await evaluate(`document.querySelector('.tables-status-filter.is-occupied').getAttribute('aria-pressed') === 'true'`))
    await click('.tables-clear-filter')

    await click('[aria-label="List view"]')
    await sleep(200)
    record('List view renders table rows', (await count('.tables-list-row')) > 0)
    await click('[aria-label="Floor view"]')
    await sleep(200)

    await clickTab('Details')
    await sleep(150)
    record('Details tab renders table metadata', (await count('.tables-detail-grid')) > 0)
    await clickTab('History')
    await sleep(150)
    record('History tab renders activity or empty state', (await count('.tables-details-body > *')) > 0)
    await clickTab('Current Order')

    const zoomBefore = await evaluate(`document.querySelector('.tables-zoom span').textContent`)
    await click('[aria-label="Zoom in"]')
    await sleep(150)
    const zoomAfter = await evaluate(`document.querySelector('.tables-zoom span').textContent`)
    record('Zoom control changes the floor scale', zoomBefore !== zoomAfter, `${zoomBefore} → ${zoomAfter}`)

    await click('.tables-header-actions .tables-secondary-button')
    await waitFor('Boolean(document.querySelector(".shell-auth-dialog"))', 'sign-in dialog')
    record('Sign-in dialog opens from the tables page', true)
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await sleep(150)

    const setup = await evaluate(`(async () => {
      const created = await window.electronAPI.auth.setupOwner({
        username: 'qa_owner', fullName: 'QA Owner', password: 'QaPass123!',
      });
      const signedIn = await window.electronAPI.auth.login('qa_owner', 'QaPass123!');
      if (!created.ok || !signedIn.ok) return { ok: false, created, signedIn };
      localStorage.setItem('restaurant_pos_session', signedIn.data.token);
      return { ok: true };
    })()`)
    record('Owner account and authenticated session are created', setup.ok, setup.ok ? null : setup)

    await win.reload()
    await waitFor('Boolean(document.querySelector(".shell-app"))', 'reloaded app shell')
    await click('[data-nav-key="tables"]')
    await waitFor('Boolean(document.querySelector(".tables-workspace"))', 'authenticated tables page')
    record('Authenticated session enables write controls', await evaluate(`!document.querySelector('.tables-notice') && !document.querySelector('.tables-floor-header .tables-primary-button').disabled`))

    await click('.tables-reservations .tables-primary-button')
    await waitFor('Boolean(document.querySelector("#tables-reservation-form"))', 'reservation dialog')
    await evaluate(`(() => {
      const label = [...document.querySelectorAll('.tables-form-grid label')]
        .find((item) => item.querySelector('span')?.textContent === 'Customer');
      const input = label.querySelector('input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'QA Guest');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`)
    await click('button[form="tables-reservation-form"]')
    await waitFor(`[...document.querySelectorAll('.tables-res-row')].some((card) => card.textContent.includes('QA Guest'))`, 'new reservation')
    record('New reservation is persisted and rendered', true)

    await click('.tables-floor-header-actions .tables-tool-button:first-child')
    await waitFor('Boolean(document.querySelector("#tables-zone-form"))', 'area manager')
    record('Area manager opens for authenticated managers', (await count('.tables-zone-list > button')) >= 2)
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await sleep(150)

    const sizes = [
      { width: 1920, height: 900 },
      { width: 1600, height: 800 },
      { width: 1366, height: 768 },
    ]
    const screenshots = []
    for (const size of sizes) {
      await win.setContentSize(size.width, size.height)
      await sleep(400)
      for (const theme of ['light', 'dark']) {
        const current = await evaluate(`document.documentElement.dataset.theme || (document.documentElement.classList.contains('dark') ? 'dark' : 'light')`)
        if (current !== theme) {
          await click('.shell-theme-toggle')
          await sleep(300)
        }
        const file = path.join(artifactsDir, `tables-${size.width}x${size.height}-${theme}.png`)
        const image = await win.webContents.capturePage()
        fs.writeFileSync(file, image.toPNG())
        screenshots.push(path.relative(projectRoot, file).replace(/\\/g, '/'))
      }
    }
    record('Screenshots captured at all required sizes in both themes', screenshots.length === 6, screenshots.join(', '))

    const errorMessages = consoleMessages.filter(
      (message) => message.level === 'error' || /uncaught|exception/i.test(message.message),
    )
    record('No renderer console errors', errorMessages.length === 0, errorMessages)

    const report = {
      generatedAt: new Date().toISOString(),
      passed: checks.every((check) => check.passed),
      checks,
      screenshots,
      consoleMessages,
    }
    fs.writeFileSync(path.join(artifactsDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)

    for (const check of checks) {
      console.log(`${check.passed ? 'PASS' : 'FAIL'}  ${check.name}${check.detail ? ` — ${JSON.stringify(check.detail)}` : ''}`)
    }
    console.log(`${checks.filter((check) => check.passed).length}/${checks.length} tables UI checks passed`)

    closeDatabase()
    win.destroy()
    app.exit(report.passed ? 0 : 1)
  } catch (error) {
    let snapshot = null
    try {
      snapshot = await win.webContents.executeJavaScript(`({
        url: location.href,
        readyState: document.readyState,
        rootHtml: document.getElementById('root')?.innerHTML.slice(0, 1200) ?? null,
        bodyText: document.body?.innerText.slice(0, 500) ?? null,
        apiType: typeof window.electronAPI,
      })`, true)
    } catch (snapshotError) {
      snapshot = { error: String(snapshotError) }
    }
    closeDatabase()
    win.destroy()
    const report = {
      generatedAt: new Date().toISOString(),
      passed: false,
      checks,
      error: error instanceof Error ? error.stack : String(error),
      snapshot,
      consoleMessages,
    }
    fs.writeFileSync(path.join(artifactsDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
    console.error(error)
    app.exit(1)
  }
}

app.whenReady().then(run)
