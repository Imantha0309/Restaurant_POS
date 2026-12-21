const fs = require('node:fs')
const path = require('node:path')

const { app, BrowserWindow } = require('electron')

const projectRoot = path.resolve(__dirname, '..')
const artifactsDir = path.join(projectRoot, 'artifacts', 'settings-qa')
const userDataDir = path.join(
  app.getPath('temp'),
  `lankserve-settings-qa-${process.pid}-${Date.now()}`,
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
  runSeeds(database, { includeDemo: false })
  registerIpcHandlers()

  const win = new BrowserWindow({
    width: 1600,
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

  try {
    await win.loadFile(path.join(projectRoot, 'dist', 'index.html'))
    await waitFor('Boolean(document.querySelector(".shell-app"))', 'app shell')
    record('App shell renders', true)

    await click('[data-nav-key="settings"]')
    await waitFor('Boolean(document.querySelector(".settings-page"))', 'settings page')
    record('Settings page renders when signed out', true)
    record('Preview panel is shown when signed out', await evaluate(`Boolean(document.querySelector('.settings-preview'))`))
    record('Sign-in button is shown in preview', await evaluate(`Boolean(document.querySelector('.settings-preview .settings-btn'))`))
    record('No settings form inputs are rendered when signed out', (await evaluate(`document.querySelectorAll('.settings-field input, .settings-field select, .settings-toggle input').length`)) === 0)
    record('No phantom tax-rate zero is shown', await evaluate(`!document.body.textContent.includes('Tax rate (%)') || ![...document.querySelectorAll('input[type="number"]')].some(i => i.value === '0' && i.closest('.settings-field')?.textContent?.includes('Tax rate'))`))

    // Open sign-in from the settings page.
    await click('.settings-preview .settings-btn')
    await waitFor('Boolean(document.querySelector(".shell-auth-dialog"))', 'sign-in dialog')
    record('Sign-in dialog opens from settings preview', true)

    // Create owner and sign in through the real IPC/auth path.
    const setup = await evaluate(`(async () => {
      const created = await window.electronAPI.auth.setupOwner({
        username: 'qa_owner', fullName: 'QA Owner', password: 'QaPass123!',
      });
      const signedIn = await window.electronAPI.auth.login('qa_owner', 'QaPass123!');
      if (!created.ok || !signedIn.ok) return { ok: false, created, signedIn };
      localStorage.setItem('restaurant_pos_session', signedIn.data.token);
      return { ok: true };
    })()`)
    record('Owner account and authenticated session are created', setup.ok, setup.ok ? null : JSON.stringify(setup))

    await win.reload()
    await waitFor('Boolean(document.querySelector(".shell-app"))', 'reloaded app shell')
    await click('[data-nav-key="settings"]')
    await waitFor('Boolean(document.querySelector(".settings-page"))', 'settings page after sign-in')
    await waitFor('document.querySelectorAll(".settings-field input, .settings-field select").length > 0', 'settings form fields')

    record('Preview panel is gone after sign-in', await evaluate(`!document.querySelector('.settings-preview')`))
    record('Settings form renders after sign-in', (await evaluate(`document.querySelectorAll('.settings-field').length`)) > 5)

    const values = await evaluate(`(() => {
      const get = (label) => {
        const field = [...document.querySelectorAll('.settings-field, .settings-toggle')]
          .find((item) => item.querySelector('.settings-field-label')?.textContent?.trim() === label);
        if (!field) return null;
        const input = field.querySelector('input, select');
        if (!input) return null;
        if (input.type === 'checkbox') return input.checked;
        return input.value;
      };
      return {
        restaurantName: get('Restaurant name'),
        branchName: get('Branch name'),
        branchCode: get('Branch code'),
        taxEnabled: get('Enable tax'),
        taxRate: get('Tax rate (%)'),
        serviceEnabled: get('Enable service charge'),
        serviceRate: get('Service charge rate (%)'),
        terminal: get('Terminal ID'),
      };
    })()`)

    record('Real restaurant name is loaded (not blank)', values.restaurantName === 'My Restaurant', JSON.stringify(values.restaurantName))
    record('Real branch name is loaded', values.branchName === 'Main Branch', JSON.stringify(values.branchName))
    record('Real branch code is loaded', values.branchCode === 'BR1', JSON.stringify(values.branchCode))
    record('Real tax enabled is loaded', values.taxEnabled === true, String(values.taxEnabled))
    record('Real tax rate is 8 (not phantom 0)', values.taxRate === '8', JSON.stringify(values.taxRate))
    record('Real service charge is enabled', values.serviceEnabled === true, String(values.serviceEnabled))
    record('Real service charge rate is 10 (not phantom 0)', values.serviceRate === '10', JSON.stringify(values.serviceRate))
    record('Terminal ID is loaded', values.terminal === 'TERM-01', JSON.stringify(values.terminal))

    const editableCount = await evaluate(`[...document.querySelectorAll('.settings-field input:not([readonly]), .settings-field select, .settings-toggle input')].filter((el) => !el.disabled).length`)
    record('Editable inputs are enabled after sign-in', editableCount > 5, `${editableCount} enabled`)

    record('Save is disabled before any edit', await evaluate(`document.querySelector('.settings-btn-primary').disabled === true || document.querySelectorAll('.settings-btn-primary')[1]?.disabled === true`))

    // Make one edit and confirm Save enables.
    await evaluate(`(() => {
      const field = [...document.querySelectorAll('.settings-field')]
        .find((item) => item.querySelector('.settings-field-label')?.textContent?.trim() === 'Restaurant name');
      const input = field.querySelector('input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'My Test Restaurant');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await sleep(150)
    record('Save enables after an edit', await evaluate(`(() => {
      const btns = [...document.querySelectorAll('.settings-btn-primary')];
      const save = btns.find((b) => b.textContent.includes('Save changes'));
      return Boolean(save) && !save.disabled;
    })()`))

    await win.webContents.capturePage().then((image) => {
      fs.writeFileSync(path.join(artifactsDir, 'settings-signed-in.png'), image.toPNG())
    })
  } finally {
    fs.writeFileSync(path.join(artifactsDir, 'console.json'), JSON.stringify(consoleMessages, null, 2))
    fs.writeFileSync(path.join(artifactsDir, 'checks.json'), JSON.stringify(checks, null, 2))
    try { win.destroy() } catch { /* window already closed */ }
    closeDatabase()
  }
}

app.whenReady().then(async () => {
  try {
    await run()
    const failed = checks.filter((check) => !check.passed)
    console.log('Settings UI QA results')
    console.log('----------------------')
    for (const check of checks) {
      console.log(`${check.passed ? 'PASS' : 'FAIL'}  ${check.name}${check.detail ? `  (${check.detail})` : ''}`)
    }
    if (consoleMessages.length) {
      console.log(`Console messages captured: ${consoleMessages.length} (artifacts/settings-qa/console.json)`)
    }
    if (failed.length) {
      process.exitCode = 1
    }
  } catch (cause) {
    console.error(cause)
    process.exitCode = 1
  } finally {
    app.exit(process.exitCode ?? 0)
  }
})
