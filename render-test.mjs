/**
 * render-test.mjs — server-side render smoke test.
 *
 * Uses Vite's own module loader (already a dev dependency) so the JSX
 * files can be imported under plain node. Every screen is rendered to a
 * string to catch render-time crashes without needing a browser.
 * Run with:  node render-test.mjs
 */

import { createServer } from 'vite'
// react / react-dom load natively in node (only the app's JSX needs Vite).
const { renderToString } = await import('react-dom/server')
const { createElement } = await import('react')

// Minimal localStorage shim BEFORE the app modules load (node has none).
const memoryStore = new Map()
globalThis.window = {
  localStorage: {
    getItem: (k) => (memoryStore.has(k) ? memoryStore.get(k) : null),
    setItem: (k, v) => memoryStore.set(k, String(v)),
    removeItem: (k) => memoryStore.delete(k),
  },
}

// Start Vite in middleware mode — no browser, just module transformation.
const vite = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})

const { default: App } = await vite.ssrLoadModule('/src/App.jsx')
const { default: LoginScreen } = await vite.ssrLoadModule('/src/screens/LoginScreen.jsx')
const { default: AttendanceScreen } = await vite.ssrLoadModule('/src/screens/AttendanceScreen.jsx')
const { I18nProvider } = await vite.ssrLoadModule('/src/i18n.jsx')
const { default: HomeScreen } = await vite.ssrLoadModule('/src/screens/HomeScreen.jsx')
const { default: InputErrorScreen } = await vite.ssrLoadModule('/src/screens/InputErrorScreen.jsx')
const { default: MachineDefectScreen } = await vite.ssrLoadModule('/src/screens/MachineDefectScreen.jsx')
const { default: OutputErrorScreen } = await vite.ssrLoadModule('/src/screens/OutputErrorScreen.jsx')
const { default: ProductSubmissionScreen } = await vite.ssrLoadModule('/src/screens/ProductSubmissionScreen.jsx')
const { default: SupervisorSosScreen } = await vite.ssrLoadModule('/src/screens/SupervisorSosScreen.jsx')
const { default: ProductDimensionsScreen } = await vite.ssrLoadModule('/src/screens/ProductDimensionsScreen.jsx')
const { default: MachineAllotmentScreen } = await vite.ssrLoadModule('/src/screens/MachineAllotmentScreen.jsx')
const { saveRegisteredUser } = await vite.ssrLoadModule('/src/utils/storage.js')

let failures = 0

function renderCase(label, element, mustContain = []) {
  try {
    const raw = renderToString(element)
    // SSR inserts <!-- --> between adjacent text expressions (so
    // "00:00:00" becomes 00<!-- -->:<!-- -->00...) and escapes entities
    // (& → &amp;). Normalise both so expectations read naturally.
    const html = raw
      .replace(/<!--.*?-->/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
    const missing = mustContain.filter((text) => !html.includes(text))
    if (missing.length > 0) {
      failures += 1
      console.log('FAIL', label, '— missing:', missing.join(' | '))
    } else {
      console.log('PASS', label, `(${raw.length} chars)`)
    }
  } catch (error) {
    failures += 1
    console.log('FAIL', label, '— threw:', error.message)
  }
}

// 1. Full app, fresh visitor → login screen first.
//    (The "Demo: any Employee ID works" chip is commented out in the
//    LoginScreen markup, so it is no longer part of the render.)
renderCase('App fresh → login', createElement(App), [
  'Welcome Back,',
  'Use the ID your supervisor gave you',
  'Phone Number',
  'Employee ID',
  'Login',
  'SUAB',
])

// 2. Each screen rendered directly with representative props.
//    LoginScreen and AttendanceScreen call useI18n, so they need the
//    I18nProvider wrapper just like the homepage does.
renderCase(
  'LoginScreen (no registered user)',
  createElement(I18nProvider, null, createElement(LoginScreen, {
    registeredUser: null,
    onLogin: () => {},
  })),
  [
    'Welcome Back,',
    'Use the ID your supervisor gave you',
    'Phone Number',
    'Employee ID',
    'Login',
    'Use Fingerprint',
    'Forgot Password?',
    'Help',
  ],
)

renderCase(
  'LoginScreen (registered user greeting)',
  createElement(I18nProvider, null, createElement(LoginScreen, {
    registeredUser: { name: 'Anmol Bajpai', phone: '9876543210' },
    onLogin: () => {},
  })),
  ['Welcome Back,', 'Anmol Bajpai'],
)

// Part 2 screens: attendance (default simulated GPS = at location) and the
// Machine Allotment screen that follows a successful check-in.
renderCase(
  'AttendanceScreen (at location)',
  createElement(I18nProvider, null, createElement(AttendanceScreen, {
    attendanceRecord: null,
    onCheckIn: () => {},
    onContinue: () => {},
  })),
  // Note: renderToString escapes the apostrophe (&#x27;), so match a
  // substring without one.
  ['Mark Attendance', 'at the location', 'Check In', 'SUAB Factory', 'At location'],
)

renderCase(
  'AttendanceScreen (already checked in)',
  createElement(I18nProvider, null, createElement(AttendanceScreen, {
    attendanceRecord: { date: '2026-10-28', checkInAt: '2026-10-28T09:42:11.000Z' },
    onCheckIn: () => {},
    onContinue: () => {},
  })),
  ['Attendance Marked', 'checked in at', 'Continue'],
)

// Machine Allotment — the screen after check-in. It must render the shared
// back chip (App passes onBack → attendance) next to the assignment cards.
renderCase(
  'MachineAllotmentScreen (assignment ready)',
  createElement(I18nProvider, null, createElement(MachineAllotmentScreen, {
    assignment: {
      status: 'ready',
      data: {
        work_assignment_id: 'demo-assignment-id',
        machine_number: 'MC-07',
        product_type: 'Stainless Steel Coils',
        quantity_target: 500,
      },
    },
    onRetryAssignment: () => {},
    onBack: () => {},
    onConfirm: () => {},
    onOpenScreen: () => {},
  })),
  [
    'Machine No.', 'MC-07', // the machine card
    'Job', 'Stainless Steel Coils', // the job card
    'Next', // the accept action
    'back-button home__back', // the shared back chip …
    'Back to Check-in', // … with its label
  ],
)

// Part 3 screens: the labour homepage and its report / product screens.
// The homepage (and every screen using translations) needs the I18nProvider.
renderCase(
  'HomeScreen',
  createElement(I18nProvider, null, createElement(HomeScreen, {
    onShiftEnd: () => {},
    onOpenScreen: () => {},
    onResetDemo: () => {},
  })),
  [
    'SUAB',
    '00:00:0', // fresh shift timer starts at 00:00:00 (hh:mm:ss)
    'Raw Material Issue',
    'Machine Breakdown',
    'Output Defect',
    'SOS',
    'EMERGENCY',
    'Reset demo data',
  ],
)

renderCase(
  'InputErrorScreen (report form)',
  createElement(I18nProvider, null, createElement(InputErrorScreen, { onBack: () => {} })),
  ['Input Errors', 'raw material', 'Add a photo or video', 'Choose photo / video', 'Submit Report', 'Cancel', 'back-button home__back', 'Back to Home'],
)

renderCase(
  'MachineDefectScreen (report form)',
  createElement(I18nProvider, null, createElement(MachineDefectScreen, { onBack: () => {} })),
  ['Machine Defect', 'fault', 'Add a photo or video', 'Choose photo / video', 'Submit Report', 'Cancel', 'back-button home__back', 'Back to Home'],
)

renderCase(
  'OutputErrorScreen (report form)',
  createElement(I18nProvider, null, createElement(OutputErrorScreen, { onBack: () => {} })),
  ['Output Errors', 'defective pieces', 'Add a photo or video', 'Choose photo / video', 'Submit Report', 'Cancel', 'back-button home__back', 'Back to Home'],
)

renderCase(
  'ProductSubmissionScreen (keypad form)',
  createElement(I18nProvider, null, createElement(ProductSubmissionScreen, {
    onStartNewShift: () => {},
    onLogout: () => {},
    onBack: () => {},
  })),
  ['Product Submission', 'Assigned quantity', '>500<', 'Confirm', 'End Shift & Submit', 'back-button home__back', 'Back to Home'],
)

// Supervisor SOS screen — the "get emergency alerts" screen. SSR renders
// the initial state (loading): the screen must never crash at render time
// (a ReferenceError here is what blanked it before the fix) and must show
// the loading state, never a silent blank.
renderCase(
  'SupervisorSosScreen (loading state)',
  createElement(I18nProvider, null, createElement(SupervisorSosScreen, {
    onBack: () => {},
  })),
  ['SOS Alerts', 'Emergency alerts raised by your labourers', 'Back', 'Loading SOS alerts'],
)

// Product Dimensions screen — redesigned (v3) around the pipe-section
// diagram graphic: the graphic renders as the centred full-screen
// background and the API-fetched dimensions are listed UNDER it as a
// vertical list (Length / Diameter / Thickness rows). With no
// assignment at all it must still render the diagram and the list with
// em-dash placeholders (never a blank panel).
const DEMO_ASSIGNMENT = {
  finished_products: [
    {
      product_name: 'Stainless Steel Pipe',
      grade: '304',
      dimensions: [
        { dimension_name: 'length', dimension_value: 6000, unit: 'mm' },
        { dimension_name: 'diameter', dimension_value: 50, unit: 'mm' },
        { dimension_name: 'thickness', dimension_value: 3, unit: 'mm' },
        { dimension_name: 'coil_weight', dimension_value: 2500, unit: 'kg' },
      ],
    },
  ],
}
renderCase(
  'ProductDimensionsScreen (assignment from the API)',
  createElement(I18nProvider, null, createElement(ProductDimensionsScreen, {
    assignment: DEMO_ASSIGNMENT,
    onBack: () => {},
  })),
  [
    'Product Dimensions',
    'Finished output of this machine',
    'pd-diagram', // the diagram stage with the graphic as its background
    'pd-dims', // the dimension list card
    'pd-dims__item', // one row per dimension (vertical list)
    'Stainless Steel Pipe', // product_name from the API
    'Grade', '304', // grade from the API
    'Length', 'Diameter', 'Thickness', // the three row labels
    // Each value renders as a number span + a unit span (SSR puts no
    // text between them, so the test asserts the two spans directly).
    'pd-dims__num">6000<', 'pd-dims__unit"> mm<', // length row from the API
    'pd-dims__num">50<', // diameter row from the API
    'pd-dims__num">3<', // thickness row from the API
    // On-diagram callouts: the artwork's blank boxes filled with ONLY the
    // value, each chip positioned at its measured box centre (% of canvas).
    // React SSR serialises styles without spaces: left:20.47%;top:62.46%.
    'pd-callout',
    'left:20.47%', // length box (mid-left, in the axis dimension line)
    'left:82.49%', // diameter box (top-right, on the end face)
    'left:73.15%', // thickness box (bottom-right, on the wall rim)
    '>6000<span class="pd-callout__unit"', // length value on the diagram
    '>50<span class="pd-callout__unit"', // diameter value on the diagram
    '>3<span class="pd-callout__unit"', // thickness value on the diagram
  ],
)

renderCase(
  'ProductDimensionsScreen (no assignment — em-dash fallback)',
  createElement(I18nProvider, null, createElement(ProductDimensionsScreen, {
    assignment: null,
    onBack: () => {},
  })),
  ['Product Dimensions', 'pd-diagram', 'pd-dims', 'pd-dims__item', 'Length', 'Diameter', 'Thickness',
    'pd-callout', 'left:20.47%', 'left:82.49%', 'left:73.15%', '%">—</span>'], // callouts still render, with em dashes
)

// 3. Full app with a registered user in localStorage → starts on login.
saveRegisteredUser({ name: 'Anmol Bajpai', phone: '9876543210' })
renderCase('App returning visitor → login', createElement(App), [
  'Welcome Back,',
  'Anmol Bajpai',
  'Use Fingerprint',
])

// 4. Full app with a LIVE session + today's attendance + today's accepted
//    machine allotment → resumes on the Labour Homepage (the flow's last
//    step). Without the allotment the app would stop at the Machine
//    Allotment screen instead.
const { saveSession, saveAttendance, saveAllotment, clearSession, clearAttendance, clearAllotment } =
  await vite.ssrLoadModule('/src/utils/storage.js')
saveSession({ mobile: '9876543210', employeeId: 'SUAB-1024' })
saveAttendance({ checkInAt: new Date().toISOString() })
saveAllotment({
  machineId: 'M-04',
  machineName: 'Tile Press #4',
  machineType: 'Pressing',
  targetQuantity: 500,
  acceptedAt: new Date().toISOString(),
})
renderCase('App live session + attendance + allotment → home', createElement(App), [
  'Raw Material Issue',
  'Machine Breakdown',
  'Output Defect',
  'SOS',
])
clearSession()
clearAttendance()
clearAllotment()

await vite.close()

if (failures > 0) {
  console.log(`\n${failures} render test(s) FAILED`)
  process.exit(1)
}
console.log('\nAll render tests passed')
