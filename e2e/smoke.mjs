// Smoke: serve dist, open the offline demo, visit every page, click through core flows, catch console/page errors, screenshot each page.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFileSync, statSync, mkdirSync } from 'node:fs'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../dist', import.meta.url)); mkdirSync('e2e/shots', { recursive: true })   // fileURLToPath: works on Windows too (URL.pathname gives "/C:/…")
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' }
const isFile = f => { try { return statSync(f).isFile() } catch { return false } }   // a directory path must fall back to index.html too (Windows: readFileSync on a dir throws EISDIR)
const srv = createServer((req, res) => { let p = join(root, decodeURIComponent(req.url.split('?')[0].split('#')[0])); if (!isFile(p)) p = join(root, 'index.html'); res.setHeader('Content-Type', types[extname(p)] || 'application/octet-stream'); res.end(readFileSync(p)) }).listen(4173)
let F = 0; const ok = (c, m) => { if (!c) F++; console.log((c ? 'PASS ' : 'FAIL ') + m) }
const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
for (const W of [1400, 390]) {
  const p = await b.newPage({ viewport: { width: W, height: W === 390 ? 844 : 950 }, timezoneId: 'America/New_York' }); const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|fonts.googleapis|Failed to load resource/.test(m.text())) errors.push(m.text()) })
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(600)
  // 0.19.2: show/hide eye on the sign-in password box (hidden by default, toggles both ways, the eye never submits the form)
  if (await p.locator('#pw').count()) { await p.fill('#pw', 'hunter22'); const t0 = await p.getAttribute('#pw', 'type'); await p.click('.pwtoggle'); const t1 = await p.getAttribute('#pw', 'type'); await p.click('.pwtoggle'); const t2 = await p.getAttribute('#pw', 'type'); ok(t0 === 'password' && t1 === 'text' && t2 === 'password' && await p.inputValue('#pw') === 'hunter22', `${W}: password eye toggles hidden → shown → hidden (${t0}/${t1}/${t2})`); ok((await p.locator('.msg.crit').count()) === 0, `${W}: toggling the eye did not submit the form`); await p.fill('#pw', '') }
  await p.click('text=Open the offline demo'); await p.waitForTimeout(1200)
  ok(await p.locator('h1').first().textContent() === 'Dashboard', `${W}: demo opens on the Dashboard`)
  const pages = ['/forecast', '/budget', '/transactions', '/bills', '/income', '/accounts', '/debts', '/investments', '/goals', '/plan', '/protection', '/tax', '/reports', '/insights', '/connections', '/trends', '/hardship', '/email', '/settings', '/']
  for (const path of pages) { await p.goto('http://localhost:4173/#' + path); await p.waitForTimeout(900); const h = await p.locator('h1').first().textContent(); const sw = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); ok(h && sw <= 1, `${W}: ${path} renders "${h}" (sideways overflow ${sw}px)`); await p.screenshot({ path: `e2e/shots/${W}_${path.replace('/', '') || 'home'}.png`, fullPage: true }) }
  // 0.29.2: charts read at a glance — none runs away in height, none is a thin strip across a wide card, and a redraw keeps the size
  { const sizes = []
    for (const path of ['/', '/forecast', '/insights', '/income', '/accounts', '/debts', '/investments', '/trends', '/reports']) {
      await p.goto('http://localhost:4173/#' + path); await p.waitForTimeout(1300)
      if (path === '/forecast') {
        // 0.33.0: the Cash calendar opens with an answer, suggests what would help, lists the weeks, and has a Month view
        const cc = p.locator('.cc'); const answer = await cc.locator('[data-cc=answer]').innerText().catch(() => '')
        const tips = await cc.locator('[data-cc=tips] .cc-tip').count(), weeks = await cc.locator('[data-cc=weeks] details').count(), open = await cc.locator('[data-cc=weeks] details[open]').count()
        ok(/next 60 days/i.test(answer) && /(covered|reserve|runs out)/i.test(answer) && /tightest day|lowest day/i.test(answer) && /\$[\d,]+/.test(answer), `${W}: the Cash calendar opens with a plain answer (${answer.split('\n')[1] || answer.slice(0, 60)})`)
        ok(tips >= 1 && tips <= 3 && weeks >= 6 && open === 2 && await cc.locator('.chart').count() === 2, `${W}: two charts, ${tips} suggestion(s), ${weeks} weeks listed with the first two open`)
        await cc.locator('[data-cc=weeks] details').nth(3).locator('summary').click(); const rows = await cc.locator('[data-cc=weeks] details').nth(3).locator('.cc-row').count()
        await cc.locator('.seg button', { hasText: 'Month' }).click(); await p.waitForTimeout(250)
        const cells = await cc.locator('.cc-cell').count(), low = await cc.locator('.cc-cell.low').count() + 0; const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        const shown = await cc.locator('.cc-mnav b').innerText(); await cc.locator('.cc-mnav button').last().click(); await p.waitForTimeout(200); const later = await cc.locator('.cc-mnav b').innerText()
        ok(rows >= 1 && cells >= 28 && cells <= 31 && low <= 1 && wide <= 1 && await cc.locator('.chart').count() === 0 && /\d{4}/.test(later) && later !== shown, `${W}: a week opens to its ${rows} item(s); Month shows ${cells} days without widening the page, and moves on to ${later}`)
        await cc.locator('.seg button', { hasText: 'Chart' }).click(); await cc.locator('.opts button', { hasText: '120 days' }).click(); await p.waitForTimeout(900)
        ok(/next 120 days/i.test(await cc.locator('[data-cc=answer]').innerText()) && await cc.locator('[data-cc=weeks] details').count() > weeks, `${W}: 120 days re-reads the answer and lists more weeks`)
        await cc.locator('.opts button', { hasText: '60 days' }).click(); await p.waitForTimeout(900)
        // 0.35.0: two tabs, four tiles, "Can I afford it?", a day you can open and plan on, one account on its own, the accuracy check
        const tabs = p.locator('.pgtabs [role=tab]'); ok(await tabs.count() === 2 && /Next 60 days/.test(await tabs.first().innerText()) && await tabs.first().getAttribute('aria-selected') === 'true' && await p.locator('.kpis .kpi').count() === 4, `${W}: Forecast has two tabs and four tiles; it opens on Next 60 days`)
        await cc.locator('[data-cc=afford-amt]').fill('900'); await p.waitForTimeout(700); const yes = await cc.locator('[data-cc=afford-a]').innerText()
        await cc.locator('[data-cc=afford-amt]').fill('20000'); await p.waitForTimeout(700); const no = await cc.locator('[data-cc=afford-a]').innerText()
        ok(/Yes — it fits/.test(yes) && /lowest point would be \$[\d,]+/.test(yes) && /most you could spend that day/.test(yes) && /(Not on that day|dipping into your reserve)/.test(no) && /the most that fits is \$[\d,]+/.test(no), `${W}: Can I afford it? — $900 fits, $20,000 does not, and both say the most that would`)
        await cc.locator('[data-cc=afford] button', { hasText: 'Clear' }).click(); ok(await cc.locator('[data-cc=afford-a]').count() === 0, `${W}: Clear empties the check`)
        const tips2 = await cc.locator('[data-cc=tips] .cc-tip').allInnerTexts(); ok(tips2.length >= 1 && !tips2.some(t => /rises by \$([0-4]?\d)(\D|$)/.test(t)), `${W}: no suggestion is worth less than $50`)
        // a day opens from the month; something planned for it lands in the calendar, and comes out again when deleted on Long range
        await cc.locator('.seg button', { hasText: 'Month' }).click(); await p.waitForTimeout(250)
        const dayBtn = cc.locator('.cc-cellbtn').nth(2); const dayLabel = await dayBtn.getAttribute('aria-label'); await dayBtn.click(); await p.waitForTimeout(200)
        const panel = cc.locator('[data-cc=day]'); const before = await panel.locator('.cc-row').count()
        ok(await panel.count() === 1 && /In the bank that evening: \$[\d,]+/.test(await panel.innerText()) && await panel.locator('button', { hasText: 'Add to this day' }).isDisabled(), `${W}: a day opens (${(dayLabel || '').split(':')[0]}) with what is in the bank that evening`)
        if (W === 1400) {
          await panel.locator('input[aria-label="What it is"]').fill('E2E bike repair'); await panel.locator('input[aria-label="Amount"]').fill('77'); await panel.locator('button', { hasText: 'Add to this day' }).click(); await p.waitForTimeout(700)
          ok(await panel.locator('.cc-row').count() === before + 1 && /E2E bike repair/.test(await panel.innerText()) && /−\$77/.test(await panel.innerText()), `${W}: planning something for that day adds it to the day`)
          await tabs.nth(1).click(); await p.waitForTimeout(1200)
          const row = p.locator('.tbl tr', { has: p.locator('input[value="E2E bike repair"]') }); ok(/view=long/.test(p.url()) && await row.count() === 1, `${W}: it is in Planned one-off items on the Long range tab (the address keeps the tab)`)
          await row.locator('button[aria-label*="Delete"], button:has-text("✕"), button:has-text("×")').last().click(); await p.waitForTimeout(250); await p.click('.modal button:has-text("Delete")'); await p.waitForTimeout(700)
          ok(await p.locator('.tbl input[value="E2E bike repair"]').count() === 0 && await p.locator('.kpis .kpi').count() === 4 && await p.locator('.card-head', { hasText: 'What if' }).count() === 1 && await p.locator('.cc').count() === 0, `${W}: deleted again; Long range holds the projection, What if…, the gauge and planned items`)
          await tabs.first().click(); await p.waitForTimeout(900)
        } else { await panel.locator('button[aria-label="Close this day"]').click(); await cc.locator('.seg button', { hasText: 'Chart' }).click() }
        await p.waitForTimeout(300)
        // one account on its own
        const scope = p.locator('.cc [data-cc=scope]'); const all = await p.locator('.cc [data-cc=answer]').innerText(); await scope.selectOption({ label: 'Huntington Checking only' }); await p.waitForTimeout(900)
        const oneA = await p.locator('.cc [data-cc=answer]').innerText(); ok(/Huntington Checking only/i.test(oneA) && oneA !== all && /on its own/.test(await p.locator('.cc').innerText()) && /Huntington Checking today/i.test(await p.locator('.kpis .kpi').first().innerText()), `${W}: one account on its own re-reads the answer and the first tile (${oneA.split('\n')[1] || ''})`)
        await scope.selectOption({ index: 0 }); await p.waitForTimeout(900)
        // the accuracy check
        const fa = p.locator('[data-fa=card]'); const faA = await fa.locator('[data-fa=answer]').innerText()
        ok(/(% off|right on)/.test(faA) && /expected you to end \w+ with \$[\d,]+/.test(faA) && await fa.locator('[data-fa=rows] tbody tr').count() >= 5 && await fa.locator('[data-fa=history] .fa-h').count() === 1 && /Cresari expected you to end/.test(await fa.locator('[data-fa=running]').innerText()), `${W}: last month's forecast is checked against what happened (${faA.split('\n')[0]}), with an earlier month and this month's saved forecast`)
        const wide2 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(wide2 <= 1, `${W}: none of it widens the page`)
        // 0.36.0: the search is on the phone's top bar as well
        if (W === 390) { await p.locator('[data-gsearch=icon]').click(); await p.waitForTimeout(300); await p.fill('.pal-in', 'kroger'); await p.waitForTimeout(350)
          ok(/Transactions · \d+ match/i.test(await p.locator('.pal-list').innerText()) && await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, `${W}: the search opens from the top bar on a phone and fits the screen`)
          await p.screenshot({ path: 'e2e/shots/search_390.png' }); await p.keyboard.press('Escape'); await p.waitForTimeout(200) }
        await p.screenshot({ path: `e2e/shots/forecast_plus_${W}.png`, fullPage: true })
      }
      if (path === '/reports') { await p.locator('.slicer button', { hasText: 'Everything' }).click(); await p.waitForTimeout(400); await p.selectOption('select.inp', { index: 1 }); await p.waitForTimeout(1300) }
      sizes.push(...(await p.evaluate(() => [...document.querySelectorAll('.chart')].map(e => { const r = e.getBoundingClientRect(); return { name: e.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height) } }))).map(c => ({ ...c, path })))
    }
    const runaway = sizes.filter(c => c.h > 1300 && !/Planned vs spent/.test(c.name))
    ok(sizes.length > 20 && !runaway.length, `${W}: ${sizes.length} charts, none taller than 1300px ${runaway.map(c => c.path + ' ' + c.name + ' ' + c.h).join(', ')}`)
    const hbar = /Income by source|Debt balances|Goal progress|Balances & limits|Tax by type|merchant|Top payees|Planned vs spent/, vh = W === 390 ? 844 : 950
    // 0.29.3 (Gary, Nov 19: "too large… proportional to the device"): sized to the screen — no chart taller than half of it (on a phone 62%,
    // where a chart with many categories needs its legend line by line), long lists 90%
    const share = W === 390 ? 0.62 : 0.5, big = sizes.filter(c => c.h > (hbar.test(c.name) ? 0.9 : share) * vh)
    ok(!big.length, `${W}: every chart fits the screen — none taller than ${Math.round(share * 100)}% of it (long lists 90%) ${big.map(c => `${c.path} ${c.name} ${c.h}px`).join(', ')}`)
    if (W === 1400) {
      const donut = sizes.find(c => c.name === 'Spending by group'), bars = sizes.find(c => c.path === '/reports' && c.name === 'Spending by category')
      ok(donut && donut.h >= 220 && bars && bars.h >= 260, `${W}: Reports — spending bars ${bars?.h}px and the donut ${donut?.h}px tall, readable without opening them`)
      // a chart follows its card's width: Plotly measures once, so before 0.29.3 a card that narrowed after the draw left the chart spilling out
      // every stage must actually measure the Income chart: no chart, or one not drawn yet, is a failure, not "no spill"
      const spill = () => p.evaluate(() => { const els = [...document.querySelectorAll('.chart')]; if (!els.some(e => e.getAttribute('aria-label') === 'Income received by month')) return ['no Income chart']; return els.map(e => { const s = e.querySelector('.main-svg')?.getBoundingClientRect(), c = e.closest('.card')?.getBoundingClientRect(), r = e.getBoundingClientRect(); if (!s || !c || s.width <= 0 || s.height <= 0) return 'not drawn'; return Math.max(Math.round(s.width - r.width), Math.round(s.right - c.right)) }).filter(x => typeof x === 'string' || x > 1) })
      await p.goto('http://localhost:4173/#/income'); await p.waitForTimeout(1300); const before = await spill()
      await p.locator('button[aria-label="Collapse menu"], button[aria-label="Expand menu"]').first().click(); await p.waitForTimeout(900); const toggled = await spill()
      await p.setViewportSize({ width: 1100, height: vh }); await p.waitForTimeout(900); const narrow = await spill()
      await p.locator('button[aria-label="Collapse menu"], button[aria-label="Expand menu"]').first().click(); await p.waitForTimeout(600); await p.setViewportSize({ width: W, height: vh }); await p.waitForTimeout(900)
      ok(!before.length && !toggled.length && !narrow.length, `${W}: Income charts stay inside their cards — drawn, after the sidebar toggles, and in a narrower window (${[before, toggled, narrow].map(x => x.length ? 'spill ' + x.join('/') : 'ok').join(', ')})`)
    }
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(1300); const h1 = await p.evaluate(() => document.querySelector('.chart')?.getBoundingClientRect().height)
    await p.setViewportSize({ width: W + 40, height: W === 390 ? 844 : 950 }); await p.waitForTimeout(700); await p.setViewportSize({ width: W, height: W === 390 ? 844 : 950 }); await p.waitForTimeout(900)
    const h2 = await p.evaluate(() => document.querySelector('.chart')?.getBoundingClientRect().height)
    ok(h1 > 200 && Math.abs(h2 - h1) <= 2, `${W}: the Dashboard chart keeps its size through redraws (${Math.round(h1)} → ${Math.round(h2)}px)`)
  }
  // 0.30.0: drill-down — the transactions behind a figure, adding up to exactly that figure, and re-filed from the panel
  { const money = t => Math.round(parseFloat(String(t).replace(/[^0-9.\-−]/g, '').replace('−', '-')) * 100) / 100
    await p.goto('http://localhost:4173/#/reports'); await p.waitForTimeout(1200); await p.locator('.slicer button', { hasText: 'Everything' }).click(); await p.waitForTimeout(400); await p.selectOption('select.inp', { index: 1 }); await p.waitForTimeout(1300)
    const card = p.locator('.card', { has: p.locator('button.kpi.pick', { hasText: 'Total spending' }) }).first()
    const row = card.locator('table.tbl tbody tr', { hasText: 'Groceries' }).first(), name = (await row.locator('td').nth(1).innerText()).trim(), shown = money(await row.locator('td').nth(2).innerText())
    await row.locator('button.cell-pick').last().click(); const dlg = p.locator('.modal[role=dialog]'); await dlg.waitFor({ timeout: 5000 })
    const total = money(await dlg.locator('[data-dd=total]').innerText()), count = +(await dlg.locator('[data-dd=count]').innerText()), listed = await dlg.locator('.dd-tbl tbody tr').count()
    ok((await dlg.locator('h2').innerText()).startsWith(name) && total === shown && count === listed && count > 0, `${W}: Reports — clicking "${name}" lists its ${count} transactions and they add up to the table's ${shown} (${total})`)
    ok(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), `${W}: the drill-down panel fits the screen`)
    // narrow to one merchant, then back
    const firstM = dlg.locator('button.dd-row').first(); await firstM.click(); await p.waitForTimeout(200); const narrowed = +(await dlg.locator('[data-dd=count]').innerText())
    ok(narrowed > 0 && narrowed <= count && await dlg.locator('.dd-chip').count() === 1, `${W}: tapping a merchant shows only its transactions (${narrowed} of ${count})`)
    await dlg.locator('.dd-chip button').click(); await p.waitForTimeout(200)
    // re-file one: it leaves this category and the total drops by its amount
    const r1 = dlg.locator('.dd-tbl tbody tr').first(), amt = money(await r1.locator('td').last().innerText()), sel = r1.locator('select')
    const other = await sel.evaluate(el => [...el.options].find(o => o.value && o.value !== el.value && !o.selected)?.value)
    await sel.selectOption(other); await p.waitForTimeout(700)
    const after = money(await dlg.locator('[data-dd=total]').innerText()), afterN = +(await dlg.locator('[data-dd=count]').innerText())
    ok(afterN === count - 1 && Math.abs(after - (total - amt)) < 0.011, `${W}: re-filing one transaction moves it out — ${count} → ${afterN}, ${total} → ${after}`)
    // move several at once
    if (afterN >= 2) { await dlg.locator('.dd-all input').check(); await dlg.locator('.dd-move select').selectOption(other); await dlg.locator('.dd-move button').click(); await p.waitForTimeout(900)
      ok(await dlg.locator('.empty').count() === 1, `${W}: "Select all" + Move re-files the rest; nothing is left behind the figure`) }
    await dlg.locator('button', { hasText: 'Done' }).click(); await p.waitForTimeout(400)
    const left = card.locator('table.tbl tbody tr', { hasText: name }); ok(await left.count() === 0 || money(await left.first().locator('td').nth(2).innerText()) === 0, `${W}: the report shows nothing left in "${name}" this period after everything in it was moved`)
    // a tile, and a bar on a chart
    await card.locator('button.kpi.pick', { hasText: 'Total spending' }).click(); await dlg.waitFor(); const tileShown = money(await card.locator('button.kpi.pick', { hasText: 'Total spending' }).locator('.v').innerText())
    ok(Math.round(money(await dlg.locator('[data-dd=total]').innerText())) === tileShown,   // the tile shows whole dollars, the panel cents
      `${W}: the Total spending tile opens every purchase and they add up to it (${tileShown})`)
    await dlg.locator('button', { hasText: 'Open in the ledger' }).click(); await p.waitForTimeout(900)
    ok(/#\/transactions\?ids=/.test(p.url()) && await p.locator('h1', { hasText: 'Transactions' }).count() === 1, `${W}: "Open in the ledger" lands on those transactions`)
    if (W === 1400) { await p.goto('http://localhost:4173/#/trends'); await p.waitForTimeout(1500); const ch = p.locator('.chart.pick[aria-label^="Spending by day of week"]'); await ch.scrollIntoViewIfNeeded()
      const bars = ch.locator('.point'); const n = await bars.count(); let hit = false
      for (let i = 0; i < n && !hit; i++) { const bb = await bars.nth(i).boundingBox(); if (!bb || bb.height < 6) continue; await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); hit = await dlg.waitFor({ timeout: 2500 }).then(() => true, () => false) }
      ok(hit && /days · last 90 days$/.test(await dlg.locator('h2').innerText()) && +(await dlg.locator('[data-dd=count]').innerText()) > 0, `${W}: clicking a bar on a chart opens the transactions behind it (${hit ? await dlg.locator('h2').innerText() : 'no panel'})`)
      if (hit) await dlg.locator('button', { hasText: 'Done' }).click() }
  }
  // 0.32.0: Ask Cresari in the offline demo — the button is on every screen; the panel says what it is and shows exactly what would be sent
  { await p.goto('http://localhost:4173/#/budget'); await p.waitForTimeout(500)
    const btn = p.locator('[data-testid=ask-btn]:visible, [data-testid=ask-icon]:visible').first(); ok(await btn.count() === 1, `${W}: the Ask button is on the page`)
    await btn.click(); const dlg = p.locator('.modal[role=dialog]'); await dlg.waitFor({ timeout: 5000 })
    ok(/not licensed financial/.test(await dlg.innerText()) && /small group/.test(await dlg.innerText()) && await dlg.locator('textarea').count() === 0, `${W}: Ask Cresari says it is guidance, not advice, and that it is in testing — no question box in the demo`)
    await dlg.locator('[data-ask=show]').click(); const sent = await dlg.locator('[data-ask=sent]').innerText(); const c = (() => { try { return JSON.parse(sent) } catch { return null } })()
    ok(!!c && c.accounts.some(a => a.account === 'Checking 1') && c.spendingByCategory.length > 5 && c.transactions === undefined && !/\b(huntington|chase|american express|freedom)\b|@/i.test(sent), `${W}: "See exactly what is sent" shows the summary — accounts by type (${c?.accounts.length}), no bank or account names, no transactions`)
    await dlg.locator('[data-ask=detail]').check(); const more = JSON.parse(await dlg.locator('[data-ask=sent]').innerText())
    ok(Array.isArray(more.transactions) && more.transactions.length > 10 && more.transactions.some(t => t.payee === 'kroger') && !/\b(huntington|chase|american express)\b/i.test(JSON.stringify(more)), `${W}: switching transactions on adds them (${more.transactions?.length}) with business names only`)
    await dlg.locator('[data-ask=detail]').uncheck(); ok(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), `${W}: the Ask panel fits the screen`)
    await p.screenshot({ path: `e2e/shots/ask_${W}.png` }); await dlg.locator('button', { hasText: 'Done' }).click(); await p.waitForTimeout(200)
  }
  // 0.31.0: Review uncategorized — rows that arrive without a category are grouped by merchant with an answer on each; Accept files them and is remembered
  { const before = await p.evaluate(() => localStorage.getItem('wealthpilot.demo'))
    const added = await p.evaluate(() => { const K = 'wealthpilot.demo', j = JSON.parse(localStorage.getItem(K) || 'null'); if (!j) return 0
      const base = j.data.transactions.find(t => t.kind === 'expense' && t.category_id), old = '2026-01-01T00:00:00.000Z', n = new Date(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
      // edited rows (updated later than created), so nothing is filed on arrival and the screen has the whole set to show
      const mk = (id, payee, amount) => ({ ...base, id, ref: null, payee, amount, category_id: null, memo: null, tags: [], date: day, source: 'import', external_id: 'e2e:' + id, created_at: old, updated_at: '2026-01-02T00:00:00.000Z' })
      const rows = [mk('e2e-r1', 'WHOLEFDS MKT #10230 COLUMBUS OH', 86.41), mk('e2e-r2', 'WHOLEFDS MKT #10230 COLUMBUS OH', 52.08), mk('e2e-r3', 'NETFLIX.COM', 15.49), mk('e2e-r4', 'SQ *BLUE DOOR CAFE', 27.6), mk('e2e-r5', 'SAMS CLUB #6321', 143.27), mk('e2e-r6', 'ZELLE TO J MARTINEZ', 60)]
      j.data.transactions.push(...rows); localStorage.setItem(K, JSON.stringify(j)); return rows.length })
    await p.reload(); await p.waitForTimeout(1200); if (await p.locator('text=Open the offline demo').count()) { await p.click('text=Open the offline demo'); await p.waitForTimeout(1200) }
    await p.goto('http://localhost:4173/#/transactions?review=1'); const dlg = p.locator('.modal[role=dialog]'); await dlg.waitFor({ timeout: 6000 })
    const num = async k => +(await dlg.locator(`[data-ru=${k}]`).innerText()).replace(/\D/g, '')
    const left0 = await num('left'), sure0 = await num('sure')
    ok(added === 6 && (await dlg.locator('h2').innerText()) === 'Review uncategorized' && left0 === 6 && sure0 === 3 && await dlg.locator('.ru-item').count() === 5, `${W}: ?review=1 opens Review uncategorized — ${left0} to file in ${await dlg.locator('.ru-item').count()} merchants, ${sure0} the app is sure of`)
    ok(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), `${W}: the review screen fits the screen`)
    const item = n => dlg.locator('.ru-item', { hasText: n }).first(), chosen = async n => await item(n).locator('select').evaluate(el => el.options[el.selectedIndex].text)
    ok(/Groceries/.test(await chosen('WHOLEFDS')) && /sure/i.test(await item('WHOLEFDS').innerText()) && /Subscriptions/.test(await chosen('NETFLIX')) && /likely/i.test(await item('SAMS CLUB').innerText()) && /likely/i.test(await item('BLUE DOOR').innerText()) && /your pick/i.test(await item('ZELLE').innerText()) && await item('ZELLE').locator('button', { hasText: 'Accept' }).isDisabled(),
      `${W}: known merchants are Sure (Whole Foods → Groceries, Netflix → Subscriptions), a warehouse club and a café are Likely, a payment to a person is left to you`)
    // 0.34.0: Ask AI — in the offline demo it is explained, never sent; the one merchant nobody could place is what it would cover
    ok(/Ask AI/.test(await dlg.locator('[data-ru=ai]').innerText()) && /could not place \(1 here\)/.test(await dlg.locator('[data-ru=ai]').innerText()) && await dlg.locator('button', { hasText: 'Ask AI about' }).count() === 0, `${W}: Ask AI is explained in the demo (1 merchant it would cover) and has no send button there`)
    await p.screenshot({ path: `e2e/shots/review_${W}.png` })
    await item('WHOLEFDS').locator('.ru-name').click(); ok(await item('WHOLEFDS').locator('.ru-tx tbody tr').count() === 2, `${W}: tapping a merchant lists its transactions`)
    // a likely one: accept it as suggested
    await item('SAMS CLUB').locator('button', { hasText: 'Accept' }).click(); await p.waitForTimeout(800)
    ok(await num('left') === left0 - 1 && await item('SAMS CLUB').count() === 0, `${W}: Accept files the group — ${left0} → ${left0 - 1} left`)
    // every sure one at once
    await dlg.locator('button', { hasText: /^Accept all 3 sure ones$/ }).click(); await p.waitForTimeout(1200)
    ok(await num('left') === 2 && await num('sure') === 0 && await dlg.locator('button', { hasText: /^Accept all/ }).count() === 0, `${W}: "Accept all sure ones" files the three confident ones; two wait for a pick`)
    // your own pick for the one with no answer
    const z = item('ZELLE'), pickId = await z.locator('select').evaluate(el => [...el.options].find(o => /Gifts/.test(o.text))?.value); await z.locator('select').selectOption(pickId); await z.locator('button', { hasText: 'Accept' }).click(); await p.waitForTimeout(800)
    ok(await num('left') === 1, `${W}: picking a category yourself and accepting files it too`)
    await dlg.locator('button', { hasText: 'Done' }).click(); await p.waitForTimeout(300)
    // remembered: the same merchant, typed into a new transaction, files itself — and so does one only the built-in list knows
    await p.goto('http://localhost:4173/#/transactions?add=1'); await p.waitForTimeout(900); const add = p.locator('.modal[role=dialog]'); await add.waitFor({ timeout: 5000 })
    const pf = add.getByLabel(/^Payee/).first(), catSel = add.getByLabel(/^Category/).first()
    await pf.fill('TRADER JOES #552'); await pf.blur(); await p.waitForTimeout(400); const c1 = await catSel.evaluate(el => el.options[el.selectedIndex].text)
    await pf.fill('COSTCO WHSE #0344'); await pf.blur(); await p.waitForTimeout(400)
    ok(/Groceries/.test(c1), `${W}: Add transaction — a merchant from the built-in list fills in its category (Trader Joe's → ${c1})`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); if (await add.count()) await add.locator('button', { hasText: /Cancel|Close/ }).first().click().catch(() => {})
    // put the demo back as it was, so the rest of the suite sees the household it expects
    await p.evaluate(v => localStorage.setItem('wealthpilot.demo', v), before); await p.reload(); await p.waitForTimeout(1200); if (await p.locator('text=Open the offline demo').count()) { await p.click('text=Open the offline demo'); await p.waitForTimeout(1200) }
  }
  if (W === 390) {
    // 0.25.1: on a phone every value and button of a hand-written table is on screen; the menu is out of reach until opened
    await p.goto('http://localhost:4173/#/bills'); await p.waitForTimeout(900)
    const bc = await p.evaluate(() => { const t = document.querySelector('main table.tbl'); const b = [...document.querySelectorAll('main table.tbl button')].find(x => /Mark paid/.test(x.textContent)); const r = b && b.getBoundingClientRect(); return { cards: !!t && t.hasAttribute('data-cards'), right: r ? Math.round(r.right) : 9999 } })
    ok(bc.cards && bc.right <= 390, `phones: Bills "Coming up" is one card per row with Mark paid on screen (right edge ${bc.right}px)`)
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('.rail')).visibility) === 'hidden', 'phones: the closed menu is hidden from the keyboard and screen readers')
    await p.click('.mbar button[aria-label="Menu"]'); await p.waitForTimeout(300)
    ok(await p.getAttribute('.mbar button[aria-label="Menu"]', 'aria-expanded') === 'true' && await p.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.rail')), 'phones: Menu opens the menu, says so and moves focus into it')
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    ok(await p.evaluate(() => !document.querySelector('.rail.open') && document.activeElement && document.activeElement.getAttribute('aria-label') === 'Menu'), 'phones: Esc closes the menu and focus returns to the Menu button')
  }
  if (W === 1400) {
    // add a transaction
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(700); const before = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.length)
    await p.click('text=+ Add transaction'); await p.waitForTimeout(300); await p.fill('input[placeholder="0.00"]', '42.50'); await p.fill('input[placeholder="Kroger, Landlord, Employer…"]', 'Test grocer'); await p.selectOption('.modal select >> nth=2', { label: 'Food › Groceries' }); await p.click('.modal button:has-text("Save")'); await p.waitForTimeout(600)
    const after = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.length); ok(after === before + 1, 'adding a transaction stores it')
    const chk = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.find(a => a.name === 'Huntington Checking').balance); ok(Math.abs(chk - (3184.22 - 42.5)) < 0.01, `checking balance moved by the expense (${chk})`)
    // 0.27.0: typing the same transaction again warns first; Save again adds it (and the engine then merges the two certain copies into one)
    await p.click('text=+ Add transaction'); await p.waitForTimeout(300); await p.fill('input[placeholder="0.00"]', '42.50'); await p.fill('input[placeholder="Kroger, Landlord, Employer…"]', 'Test grocer'); await p.click('.modal button:has-text("Save")'); await p.waitForTimeout(400)
    ok((await p.locator('.modal .msg.warn').count()) === 1 && /already here/.test(await p.locator('.modal .msg.warn').textContent()), 'typing a transaction that is already here warns before saving')
    await p.click('.modal button:has-text("Add it anyway")'); await p.waitForTimeout(900)
    const dupes = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('wealthpilot.demo')).data; return d.transactions.filter(t => t.payee === 'Test grocer').map(t => !!t.duplicate_of) })
    ok(dupes.length === 2 && dupes.filter(Boolean).length === 1, `the second copy is merged into the first (${JSON.stringify(dupes)})`)
    // budget: plan edit
    await p.goto('http://localhost:4173/#/budget'); await p.waitForTimeout(800); const inp = p.locator('table.tbl input.num').first(); await inp.fill('999'); await inp.blur(); await p.waitForTimeout(500)
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.lines.some(l => l.planned === 999)), 'editing a planned amount saves the budget line')
    // bills: mark paid
    await p.goto('http://localhost:4173/#/bills'); await p.waitForTimeout(800); const nTx = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.length)
    const mp = p.locator('button:has-text("Mark paid")').first(); if (await mp.count()) { await mp.click(); await p.waitForTimeout(300)
      // 0.39.1: Save pressed twice in the same instant (a double click) records the payment once
      await p.evaluate(() => { const b = [...document.querySelectorAll('.modal button')].find(x => /^Save$/.test(x.textContent.trim())); b.click(); b.click() }); await p.waitForTimeout(700)
      ok(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.length) === nTx + 1, 'Mark paid logs one transaction, even when Save is pressed twice'); ok(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.occurrences.some(o => o.status === 'paid')), 'and records the occurrence as paid') }
    // debts: record payment on Chase
    await p.goto('http://localhost:4173/#/debts'); await p.waitForTimeout(800); const bal0 = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.find(a => a.name === 'Chase Freedom').balance)
    const rows = p.locator('table.tbl tr:has-text("Chase Freedom") button:has-text("Record payment")'); await rows.first().click(); await p.waitForTimeout(300); await p.click('.modal button:has-text("Minimum")'); await p.click('.modal button:has-text("Save payment")'); await p.waitForTimeout(600)
    const bal1 = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.find(a => a.name === 'Chase Freedom').balance); ok(Math.abs(bal0 - bal1 - 41) < 0.01, `card balance reduced by the payment (${bal0} → ${bal1})`)
    // email: paste tester → review → apply
    await p.goto('http://localhost:4173/#/email'); await p.waitForTimeout(800); await p.click('text=Paste an email to test'); await p.waitForTimeout(300); await p.click('.modal button:has-text("Parse")'); await p.waitForTimeout(400)
    ok((await p.locator('.modal pre').textContent()).includes('"kind": "bill"'), 'paste tester parses a statement'); await p.click('.modal button:has-text("Close")'); await p.waitForTimeout(300)
    ok(await p.locator('.gm-row').count() === 1, 'review shows the proposal'); await p.click('button:has-text("Apply selected")'); await p.waitForTimeout(800)
    const chase = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.find(a => a.name === 'Chase Freedom')); ok(chase.statement_balance === 1410.2 && chase.minimum_payment === 44, `applying the statement updated the card (${chase.statement_balance} / ${chase.minimum_payment})`)
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.emailItems.length) === 1, 'email item filed')
    // goals: contribute
    await p.goto('http://localhost:4173/#/goals'); await p.waitForTimeout(800); const c0 = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.contributions.length); await p.locator('button:has-text("+ Contribute")').first().click(); await p.waitForTimeout(300); await p.click('.modal button:has-text("Save")'); await p.waitForTimeout(600)
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.contributions.length) === c0 + 1, 'goal contribution recorded')
    // settings: switch to pay periods then budget page follows
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(600); await p.selectOption('select.inp >> nth=0', 'pay'); await p.click('button:has-text("Save settings")'); await p.waitForTimeout(600)
    await p.goto('http://localhost:4173/#/budget'); await p.waitForTimeout(800); ok((await p.locator('.card b').first().textContent()).startsWith('Pay period'), 'budget switches to pay periods'); await p.click('button:has-text("Start Pay period")').catch(() => {}); await p.waitForTimeout(700); ok(await p.locator('text=Spending plan').count() === 1, 'a pay-period budget starts from the previous period')
    await p.screenshot({ path: 'e2e/shots/1400_budget_pay.png', fullPage: true })
    // dark mode + back/forward
    // insights: scores render and the waste table links to transactions
    await p.goto('http://localhost:4173/#/insights'); await p.waitForTimeout(900); ok(/\/ 100/.test(await p.locator('.card', { hasText: 'Cash-flow score' }).first().textContent()), 'insights shows a cash-flow score'); ok((await p.locator('table.tbl').count()) >= 2, 'insights renders merchant and subscription tables')
    // 0.40.0: Insights for you — each finding opens exactly the transactions it stands on, and can be put away and brought back
    { const rows = p.locator('[data-testid=insights] .insight'); const n0 = await rows.count(); ok(n0 >= 2, `insights lists findings from the transactions (${n0})`)
      ok(await p.locator('.card', { hasText: 'Insights for you' }).first().evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'the insights card fits the screen')
      const seeBtn = rows.locator('button', { hasText: /^See the/ }).first(), want = +((await seeBtn.innerText()).match(/\d+/)?.[0] || 1), title = (await rows.filter({ has: p.locator('button', { hasText: /^See the/ }) }).first().locator('.insight-h b').innerText()).trim()
      await seeBtn.click(); const dlg = p.locator('.modal[role=dialog]'); await dlg.waitFor({ timeout: 5000 })
      const got = +(await dlg.locator('[data-dd=count]').innerText()), listed = await dlg.locator('.dd-tbl tbody tr').count()
      ok(got === want && listed === Math.min(got, 200) && (await dlg.locator('h2').innerText()).trim() === title, `an insight opens the ${want} transaction${want === 1 ? '' : 's'} it stands on ("${title}")`)
      await p.keyboard.press('Escape'); await dlg.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
      await rows.first().locator('button', { hasText: 'Hide' }).click(); await p.waitForTimeout(700)
      ok((await rows.count()) === n0 - 1 && (await p.locator('button', { hasText: 'Show 1 hidden' }).count()) === 1, 'Hide puts an insight away')
      await p.locator('button', { hasText: 'Show 1 hidden' }).click(); await p.waitForTimeout(700); ok((await rows.count()) === n0, 'Show hidden brings it back') }
    // connections: import a CSV with one new row and one duplicate of an existing transaction
    const dupTx = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.find(t => t.kind === 'expense' && t.payee && t.account_id))
    const chkId = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.find(a => a.name === 'Huntington Checking').id)
    await p.goto('http://localhost:4173/#/connections'); await p.waitForTimeout(800); await p.selectOption('select.inp', chkId)
    const csv = `Date,Description,Amount\n${dupTx.date},${dupTx.payee},-${dupTx.amount}\n2026-10-02,SMOKE TEST GROCER,-12.34\n`
    await p.setInputFiles('input[type=file]', { name: 'stmt.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }); await p.waitForTimeout(600)
    ok((await p.locator('button:has-text("Review")').count()) === 1, 'csv columns auto-detected'); await p.click('button:has-text("Review")'); await p.waitForTimeout(400)
    ok(/Duplicates[^0-9]*1/.test(await p.locator('.kpis').last().textContent()), 'import review flags the duplicate'); const nBefore = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.length)
    const chkBefore = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.find(a => a.name === 'Huntington Checking').balance)
    await p.click('button:has-text("Import 1 transaction")'); await p.waitForTimeout(900)
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.length) === nBefore + 1, 'import adds only the new row')
    ok(Math.abs(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.find(a => a.name === 'Huntington Checking').balance) - (chkBefore - 12.34)) < 0.01, 'imported expense moved the checking balance')
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.some(t => t.source === 'import' && t.external_id && t.external_id.startsWith('csv:'))), 'imported row carries a csv external id')
    // rules: adding a categorised transaction learns a rule; the Settings tab lists it; Auto-categorize applies it to an uncategorised row
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(700)
    await p.click('text=+ Add transaction'); await p.waitForTimeout(300); await p.fill('input[placeholder="0.00"]', '9.99'); await p.fill('input[placeholder="Kroger, Landlord, Employer…"]', 'Smoke Rule Mart'); await p.selectOption('.modal select >> nth=2', { label: 'Food › Groceries' }); await p.click('.modal button:has-text("Save")'); await p.waitForTimeout(600)
    const learned = await p.evaluate(() => (JSON.parse(localStorage.getItem('wealthpilot.demo')).household.settings.rules || []).find(r => r.pattern === 'smoke rule mart')); ok(!!learned && learned.source === 'learned', 'setting a category learns a payee rule')
    await p.click('text=+ Add transaction'); await p.waitForTimeout(300); await p.fill('input[placeholder="0.00"]', '4.44'); await p.fill('input[placeholder="Kroger, Landlord, Employer…"]', 'SMOKE RULE MART #2'); await p.locator('input[placeholder="Kroger, Landlord, Employer…"]').blur(); await p.waitForTimeout(200)
    ok((await p.locator('.modal').textContent()).includes('category set by your rule'), 'the add form applies the learned rule on payee blur'); await p.click('.modal button:has-text("Save")'); await p.waitForTimeout(500)
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(500); await p.click('button:has-text("Payee rules")'); await p.waitForTimeout(400); ok((await p.locator('table.tbl input').evaluateAll(els => els.map(e => e.value))).includes('smoke rule mart'), 'Settings → Payee rules lists the learned rule')
    // table extras: export buttons + column picker exist on the ledger
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(700); ok((await p.locator('.tblhead button:has-text("CSV")').count()) >= 1 && (await p.locator('.tblhead button:has-text("Excel")').count()) >= 1, 'tables offer CSV and Excel export')
    await p.click('.tblhead button:has-text("Columns")'); await p.waitForTimeout(200); ok((await p.locator('.colpicker input[type=checkbox]').count()) > 3, 'column picker opens'); await p.click('.colpicker label:has-text("Memo") input'); await p.waitForTimeout(200); ok(!(await p.locator('table.tbl thead').textContent()).includes('Memo'), 'hiding a column removes it from the header'); await p.click('.tblhead button:has-text("Columns")')
    const [dlCsv] = await Promise.all([p.waitForEvent('download'), p.click('.tblhead button:has-text("CSV")')]); ok(/\.csv$/.test(dlCsv.suggestedFilename()), 'CSV export downloads a .csv')
    const [dlX] = await Promise.all([p.waitForEvent('download'), p.click('.tblhead button:has-text("Excel")')]); ok(/\.xlsx$/.test(dlX.suggestedFilename()), 'Excel export downloads a .xlsx')
    // 0.6.0: investments — holdings table, allocation pies, planner, Monte Carlo in a worker
    await p.goto('http://localhost:4173/#/investments'); await p.waitForTimeout(1500); const inv = await p.locator('main').textContent()
    ok(/Portfolio value/.test(inv) && /Retirement planner/.test(inv) && /Safe withdrawal/.test(inv), 'investments page renders portfolio, planner and SWR'); ok((await p.locator('.js-plotly-plot').count()) >= 4, 'allocation pies and projection chart render')
    ok((await p.locator('table.tbl input').evaluateAll(els => els.map(e => e.value))).some(v => /^(VTI|AAPL|FFFHX)$/.test(v)), 'holdings table lists demo positions')
    await p.click('button:has-text("Run simulation")'); await p.waitForFunction(() => /Success rate/.test(document.querySelector('main').textContent), null, { timeout: 20000 }); ok(/Success rate/.test(await p.locator('main').textContent()), 'Monte Carlo runs in a worker and reports a success rate')
    // 0.5.0: liquidity + allocation on Accounts; milestones + what-if on Goals
    await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(900); const acctText = await p.locator('main').textContent(); ok(/Months of essentials/.test(acctText) && /Goal allocation/i.test(acctText), 'Accounts shows liquidity and goal allocation'); ok(/Available/.test(await p.locator('table.tbl thead:has-text("Balance owed")').first().textContent()), 'cards table has an Available column')
    await p.goto('http://localhost:4173/#/goals'); await p.waitForTimeout(900); ok((await p.locator('.milestones').count()) >= 1, 'goal cards show milestones'); await p.click('button:has-text("What if")'); await p.waitForTimeout(300); ok((await p.locator('.modal input[type=range]').count()) === 2, 'what-if opens with two sliders'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); const m = p.locator('.modal button:has-text("Close")'); if (await m.count()) await m.click()
    // 0.7.0 tax: estimate renders from the demo pay schedule; provisioning slider changes the projection
    await p.goto('http://localhost:4173/#/tax'); await p.waitForTimeout(900); const tx0 = await p.locator('.kpis').first().textContent(); ok(/Totaltax20\d\d\$[\d,]+/i.test(tx0.replace(/\s+/g, '')), 'tax page shows a total tax estimate')
    ok((await p.locator('main').textContent()).includes('Underpayment risk monitor'), 'tax page shows the risk monitor'); const after0 = await p.locator('.kpi:has-text("After changes") .v').textContent()
    const sl = p.locator('input[type=range]').nth(1); await sl.evaluate(el => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, '600'); el.dispatchEvent(new Event('input', { bubbles: true })) }); await p.locator('input[type=range]').nth(0).evaluate(el => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, '10'); el.dispatchEvent(new Event('input', { bubbles: true })) }); await p.waitForTimeout(300)
    ok((await p.locator('.kpi:has-text("After changes") .v').textContent()) !== after0, 'withholding slider changes the projected balance')
    // 0.39.0: the paycheck breakdown feeds the estimate; balances for each government; tax moves priced by the estimate
    await p.goto('http://localhost:4173/#/tax'); await p.waitForTimeout(900)
    { const pc = (await p.locator('[data-tax=paychecks]').innerText()).replace(/\s+/g, ' '); ok(/Meridian/.test(pc) && /\$330\.00/.test(pc) && /adds up/i.test(pc) && /over the \d+ left/.test(pc), 'the Tax page lists the paycheck breakdown with tax withheld so far and to come: ' + pc.slice(0, 200))
      const rowsTxt = (await p.locator('main').textContent()) + ' ' + (await p.locator('main input').evaluateAll(els => els.map(e => e.value))).join(' | '); ok(/Federal tax withheld · Paycheck/.test(rowsTxt) && /401\(k\), pre-tax · Paycheck/.test(rowsTxt) && /still to come over/.test(rowsTxt), 'the breakdown writes the withholding and pre-tax rows on its own')
      const bal = (await p.locator('[data-tax=balances]').innerText()).replace(/\s+/g, ' '); ok(/Federal .*(refund|due) \$/.test(bal) && /Ohio .*(refund|due) \$/.test(bal) && /City and school district .*(refund|due) \$/.test(bal) && /All three/.test(bal), 'state and city tax are compared with what was withheld, each on its own row')
      ok(/federal [+−]\$[\d,]+ · state [+−]\$[\d,]+ · city [+−]\$[\d,]+/.test(await p.locator('.kpis').first().innerText()), 'the refund / due tile gives the three governments separately')
      const mv = (await p.locator('[data-tax=moves]').innerText()).replace(/\s+/g, ' '); ok(/Collect the full employer match/.test(mv) && /more into your 401\(k\)/.test(mv) && /into an IRA/.test(mv) && /from your employer/i.test(mv) && /less tax this year/i.test(mv), 'tax moves lists the match, 401(k) and IRA moves with what each is worth')
      const total0 = await p.locator('.kpi:has-text("Total tax") .v').textContent()
      // raise the 401(k) to the full match in the editor: the match move goes, the tax falls, and the breakdown no longer adds up to the old take-home
      await p.click('[data-tax=paychecks] button:has-text("Edit")'); await p.waitForSelector('.modal'); ok(/Paycheck breakdown · Paycheck/.test(await p.locator('.modal').textContent()) && /adds up/.test(await p.locator('[data-pc=check]').textContent()), 'the editor opens with a breakdown that adds up to take-home')
      const k = p.locator('.modal .field:has(label:has-text("401(k) / 403(b), pre-tax")) input'); await k.fill('196.15'); await k.blur(); await p.waitForTimeout(150); ok(/more comes out|too much entered/.test(await p.locator('[data-pc=check]').textContent()), 'changing an amount shows at once that it no longer matches take-home')
      await p.click('.modal button:has-text("Save breakdown")'); await p.waitForTimeout(700)
      const mv2 = (await p.locator('[data-tax=moves]').innerText()).replace(/\s+/g, ' '); ok(!/Collect the full employer match/.test(mv2), 'with 6% going in, the employer match move is gone'); ok((await p.locator('.kpi:has-text("Total tax") .v').textContent()) !== total0, 'and the tax estimate moved with the paycheck')
      ok(/off take-home/i.test(await p.locator('[data-tax=paychecks]').innerText()), 'the Tax page says the breakdown is off the take-home on file')
      await p.goto('http://localhost:4173/#/investments'); await p.waitForTimeout(1600)
      const lim = (await p.locator('[data-inv=limits]').innerText()).replace(/\s+/g, ' '); ok(/Workplace plan/.test(lim) && /\$2\d,\d00/.test(lim) && /IRA/.test(lim) && /\$[78],\d00/.test(lim), 'contributions are measured against the year\'s IRS limits (whatever year the check runs in): ' + lim.slice(0, 160))
      ok(/collecting the full employer match/.test(await p.locator('[data-inv=match]').innerText()), 'the match line follows the paycheck'); ok((await p.locator('[data-inv=accounts] select').first().inputValue()) === 'k401' && (await p.locator('[data-inv=accounts] select').nth(1).inputValue()) === 'taxable', 'each account gets a tax type from its name and kind')
      const f = p.locator('[data-ret=follows]'); ok(await f.locator('input[type=checkbox]').first().isChecked() && /from pay/.test(await f.innerText()), 'the planner follows the paychecks by default')
      const contrib = p.locator('.card:has-text("Retirement planner") .field:has(label:has-text("Contribution / yr")) input'); ok(await contrib.isDisabled() && +(await contrib.inputValue()) > 5000, 'the contribution is filled in from the paychecks: ' + await contrib.inputValue())
      await f.locator('input[type=checkbox]').first().uncheck(); await p.waitForTimeout(300); ok(!(await contrib.isDisabled()), 'unticking brings the typed contribution back'); await f.locator('input[type=checkbox]').first().check(); await p.waitForTimeout(300)
      const inv9 = await p.locator('main').textContent(); ok(/Retirement income after tax/.test(inv9) && /Required distributions/.test(inv9) && /(from )?age 7[35]/.test(inv9) && /Tax in retirement/.test(inv9), 'the planner shows retirement income after tax and when required distributions start')
      ok(/Investments earned/.test(inv9) && /You put in/.test(inv9), 'performance separates money in from what the investments earned')
      await p.click('button:has-text("Use my current mix")'); await p.waitForTimeout(200); await p.click('button:has-text("Save target")'); await p.waitForTimeout(600); ok(/within 5 points/.test(await p.locator('[data-inv=drift]').innerText()), 'a saved target mix is compared with the actual mix')
      const st = p.locator('[data-inv=target] input').first(); await st.fill('50'); await st.blur(); await p.waitForTimeout(200); ok(/must add up to 100/.test(await p.locator('[data-inv=target]').innerText()) && await p.locator('button:has-text("Save target")').isDisabled(), 'a target that does not add up to 100 cannot be saved'); await p.click('.card:has-text("Target mix") button:has-text("Cancel")')
      await p.screenshot({ path: 'e2e/shots/invest_auto.png', fullPage: true })
      // put the sample paycheck back as it was, so later checks see the original figures
      await p.goto('http://localhost:4173/#/income'); await p.waitForTimeout(900); ok((await p.locator('button:has-text("Breakdown ✓")').count()) >= 1, 'the pay schedule row carries its breakdown'); await p.click('button:has-text("Breakdown ✓")'); await p.waitForSelector('.modal')
      const k2 = p.locator('.modal .field:has(label:has-text("401(k) / 403(b), pre-tax")) input'); await k2.fill('130.77'); await k2.blur(); await p.waitForTimeout(150); await p.click('.modal button:has-text("Save breakdown")'); await p.waitForTimeout(600); await p.evaluate(() => document.activeElement?.blur?.()) }
    // 0.8.0 reports + navigation
    await p.goto('http://localhost:4173/#/reports'); await p.waitForTimeout(1200); const rp = await p.locator('main').textContent(); ok(/monthly report/i.test(rp) && /Spending by category/.test(rp) && /Net worth/.test(rp), 'reports page builds a monthly report with every section')
    // 0.18.0: report packs, custom ranges and the ten new sections
    await p.click('.noprint .opts button:has-text("Everything")'); await p.waitForTimeout(900); const rpAll = await p.locator('main').textContent()
    ok(['Cash flow statement', 'Income', 'Top payees', 'Budget vs actual', 'Bills & subscriptions', '12-month trend', 'Account activity', 'Debt', 'Savings goals', 'Transaction detail'].every(t => rpAll.includes(t)) && (await p.locator('.report .card').count()) === 16, 'the "Everything" pack builds all 16 sections')
    await p.click('.seg button:has-text("Custom range")'); await p.waitForTimeout(300); await p.click('.noprint button:has-text("Last 90 days")'); await p.waitForTimeout(900)
    ok(/custom-range report/i.test(await p.locator('main').textContent()) && (await p.locator('input[type=date]').count()) === 2, 'a custom date range with quick picks builds a custom-range report')
    await p.click('.noprint .opts button:has-text("Monthly review")'); await p.waitForTimeout(600); ok((await p.locator('.report .card').count()) === 7, 'the "Monthly review" pack picks seven sections')
    const [dlR] = await Promise.all([p.waitForEvent('download'), p.click('.noprint button:has-text("CSV")')]); ok(/\.csv$/.test(dlR.suggestedFilename()), 'report CSV downloads'); const [dlRx] = await Promise.all([p.waitForEvent('download'), p.click('.noprint button:has-text("Excel")')]); ok(/\.xlsx$/.test(dlRx.suggestedFilename()), 'report Excel downloads')
    await p.click('button:has-text("Annual")'); await p.waitForTimeout(500); ok(/annual report/i.test(await p.locator('main').textContent()), 'switching to an annual report rebuilds it')
    const zones = (await p.locator('.nav .zone .zt').allTextContents()); ok(['Spending Intelligence', 'Account Balances', 'Cash & Account Operations', 'Investments & Retirement', 'Tax Planning & Compliance', 'Goals & Financial Planning', 'Reports & Analytics', 'Security & Settings'].every(z => zones.map(x => x.toLowerCase()).includes(z.toLowerCase())), 'navigation has the eight primary sections')
    await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(800); ok((await p.locator('main').textContent()).includes('Account balances as last updated'), 'accounts page lists balances as last updated')
    // 0.9.0: treemap + heat map on Trends; sinking funds on Budget; manifest + service worker shipped
    await p.goto('http://localhost:4173/#/trends'); await p.waitForTimeout(900); ok((await p.locator('svg[aria-label="Treemap of spending by category"] rect').count()) >= 5, 'trends shows a category treemap'); ok((await p.locator('svg[aria-label="Heat map of daily spending"] rect').count()) > 100, 'trends shows a daily spending heat map')
    await p.goto('http://localhost:4173/#/budget'); await p.waitForTimeout(900); ok(/Sinking funds/.test(await p.locator('main').textContent()) && /Home maintenance/.test(await p.locator('main').textContent()), 'budget shows sinking funds')
    ok((await (await p.request.get('http://localhost:4173/manifest.webmanifest')).json()).name === 'Cresari', 'web app manifest is served'); ok((await (await p.request.get('http://localhost:4173/sw.js')).text()).includes('cresari-v'), 'service worker is served')
    // 0.11.0: bank sync card on Bank Connections explains itself in the demo (no real connection possible there)
    await p.goto('http://localhost:4173/#/connections'); await p.waitForTimeout(700); const cx = await p.locator('main').textContent()
    ok(/Automatic bank sync/.test(cx) && /not available in the offline demo/.test(cx), 'Bank Connections shows the automatic-sync card with the demo notice')
    // 0.11.1: full bank-sync screen against the pretend bank — connect, auto-prefilled matching (existing accounts matched, the rest created), enabled combined button, sync adds items once
    await p.evaluate(() => localStorage.setItem('wealthpilot.simSync', '1')); await p.goto('http://localhost:4173/#/settings'); await p.goto('http://localhost:4173/#/connections'); await p.reload(); await p.waitForTimeout(900)
    ok(await p.locator('button:has-text("Connect")').isDisabled(), 'Connect stays disabled until a token is pasted'); await p.fill('input[placeholder^="aHR0"]', 'aHR0cHM6Ly9icmlkZ2Uuc2ltcGxlZmluLm9yZy9zaW1wbGVmaW4vY2xhaW0vVEVTVA=='); await p.click('button:has-text("Connect")'); await p.waitForTimeout(800)
    const syncBtn = p.locator('button:has-text("Save matching & sync now")'); ok(await syncBtn.isEnabled(), 'sync button is enabled right after connecting (matching is pre-filled)')
    const picks = await p.locator('table.tbl select.inp').evaluateAll(els => els.map(e => e.options[e.selectedIndex].text)); ok(picks.length === 4 && picks.filter(t => /Create a new account/.test(t)).length >= 1 && picks.filter(t => !/Create a new account|don't import/.test(t)).length >= 2, 'existing accounts are auto-matched and the rest are set to be created')
    // 0.38.1: an account's last four digits are said once, at the end, in brackets — the bank wrote them as "(x4821)" and "...7710"
    const bankCells = await p.locator('table.tbl tbody tr td:first-child').evaluateAll(els => els.map(e => e.textContent.trim()))
    ok(bankCells.includes('Chase · Total Checking (4821)') && bankCells.includes('Chase · Freedom Card (7710)') && bankCells.includes('Ally · Online Savings') && !bankCells.some(t => /x4821|\.\.\.7710|…\d{4}|(\d{4}).*\1/.test(t)), 'the bank list names each account once with its last four digits in brackets at the end: ' + bankCells.join(' | '))
    const tickNames = await p.locator('.ticker .tk-n').evaluateAll(els => els.map(e => e.textContent.trim()))
    ok(tickNames.includes('Huntington Checking (4410)') && !tickNames.some(t => /··/.test(t)), 'the account ticker shows the digits the same way: ' + tickNames.slice(0, 4).join(' | '))
    const acctsBefore = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.length), importedBefore = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.filter(t => t.source === 'import').length)
    await syncBtn.click(); await p.waitForTimeout(1200); const afterSync = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('wealthpilot.demo')).data; return { a: d.accounts.length, i: d.transactions.filter(t => t.source === 'import').length } })
    ok(afterSync.a > acctsBefore && afterSync.i === importedBefore + 8, 'Save matching & sync creates the missing accounts and adds the bank transactions')
    ok(/Sync history/.test(await p.locator('main').textContent()) && (await p.locator('button:has-text("Sync now")').isEnabled()), 'after syncing, history shows and plain "Sync now" is available')
    await p.click('button:has-text("Sync now")'); await p.waitForTimeout(900); ok((await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.transactions.filter(t => t.source === 'import').length)) === importedBefore + 8, 'syncing again adds nothing twice')
    // 0.25.0: the on-demand sync limit (simulated in the demo only when asked): after a sync, Sync now waits 15 minutes and says until when
    await p.evaluate(() => localStorage.setItem('wealthpilot.simSyncLimit', '1')); await p.click('button:has-text("Sync now")'); await p.waitForTimeout(1200)
    ok(/you can sync again at/.test(await p.locator('[data-testid="sync-limit"]').textContent().catch(() => '')) && !(await p.locator('button:has-text("Sync now")').isEnabled()), 'after an on-demand sync, Sync now waits 15 minutes and says until when')
    await p.evaluate(() => { localStorage.removeItem('wealthpilot.simSync'); localStorage.removeItem('wealthpilot.simSyncLimit') }); await p.reload(); await p.waitForTimeout(600)
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(500); await p.click('.seg button:has-text("Security")'); await p.waitForTimeout(300); ok((await p.locator('.card').first().textContent()).includes('offline demo'), 'Security tab renders (demo notice)')
    // 0.10.0, 0.25.1: members — inviting with limited access records the invitation and drafts the email; no password is made any more (the
    // person joins by signing in or signing up with that address) and they wait under "Waiting to sign up"; a member's access can be changed
    await p.click('button:has-text("Members")'); await p.waitForTimeout(300); const members0 = await p.locator('table.tbl tbody tr').count()
    await p.fill('input[placeholder="name@example.com"]', 'pat.smoke@example.com'); await p.fill('input[placeholder="how the email greets them"]', 'Pat'); await p.click('.seg button:has-text("Limited")'); await p.waitForTimeout(100)
    ok(await p.locator('button:has-text("Invite & draft email")').isDisabled(), 'limited access needs at least one section before inviting')
    await p.click('label:has-text("Budget") input'); await p.click('label:has-text("Savings goals") input'); await p.waitForTimeout(100); ok(/Limited — Budget, Savings goals & plan \(read-only\)/.test(await p.locator('main').textContent()), 'access summary describes the limited grant')
    await p.click('button:has-text("Invite & draft email")'); await p.waitForTimeout(600); const invM = await p.locator('.modal').textContent()
    ok(/Invitation ready/.test(invM) && !/Temporary password|WP-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}/.test(invM), 'the invitation makes no password — they join by signing in with that address'); ok(/Hi Pat,/.test(invM) && /Limited — Budget, Savings goals/.test(invM) && /pat\.smoke@example\.com/.test(invM), 'drafted email greets by name and states the access')
    ok((await p.locator('.modal a:has-text("Open in email app")').getAttribute('href')).startsWith('mailto:pat.smoke%40example.com?subject='), 'Open in email app is a mailto link'); await p.click('.modal button:has-text("Done")'); await p.waitForTimeout(300)
    ok((await p.locator('table.tbl tbody tr').count()) === members0 && /Waiting to sign up:.*pat\.smoke@example\.com \(Limited\)/s.test(await p.locator('main').textContent()), 'the invitation waits under "Waiting to sign up" as Limited')
    await p.click('table.tbl tr:has-text("sam@example.com") button:has-text("Change")'); await p.waitForTimeout(300); await p.click('.modal .seg button:has-text("Read-only")'); await p.click('.modal button:has-text("Save")'); await p.waitForTimeout(500)
    ok(/Read-only/.test(await p.locator('table.tbl tr:has-text("sam@example.com")').textContent()), 'changing a member\'s access to Read-only updates the member row')
    await p.click('table.tbl tr:has-text("sam@example.com") button:has-text("Change")'); await p.waitForTimeout(300); await p.click('.modal .seg button:has-text("Full")'); await p.click('.modal button:has-text("Save")'); await p.waitForTimeout(500)
    ok(/Full access/.test(await p.locator('table.tbl tr:has-text("sam@example.com")').textContent()), 'changing it back to Full updates the member row')
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(500); ok(!/as you last updated them/.test(await p.locator('main').textContent()), 'Dashboard overview no longer buries the account balances at the bottom')
    await p.click('.seg button:has-text("Account balances")'); await p.waitForTimeout(300); ok(/Account balances/.test(await p.locator('main .card').first().textContent()) && /as you last updated them/.test(await p.locator('main').textContent()) && await p.locator('main .kpi').count() > 0, 'Dashboard has an Account balances tab at the top with every account')
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(500)
    await p.goto('http://localhost:4173/#/email'); await p.waitForTimeout(500); await p.click('button:has-text("Set up Gmail")'); await p.waitForTimeout(300)
    ok(await p.locator('.modal :text("Google OAuth client ID")').count() > 0, 'Set up Gmail opens the email capture settings instead of an error'); await p.click('.modal button:has-text("Cancel")'); await p.waitForTimeout(200)
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(500)
    // 0.15.0: collapsible navigation, click-through highlight
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(500); if (await p.locator('.app.rail-collapsed').count()) { await p.click('.railToggle'); await p.waitForTimeout(200) }
    const zoneBtn = p.locator('.nav .zone', { hasText: 'Goals & Financial Planning' }); const navBefore = await p.locator('.nav a:has-text("Savings Goals")').count(); await zoneBtn.click(); await p.waitForTimeout(200)
    ok(navBefore === 1 && (await p.locator('.nav a:has-text("Savings Goals")').count()) === 0, 'a navigation section collapses when its heading is clicked'); await zoneBtn.click(); await p.waitForTimeout(200); ok((await p.locator('.nav a:has-text("Savings Goals")').count()) === 1, 'and expands again')
    await p.click('.navtools button'); await p.waitForTimeout(200); ok((await p.locator('.nav a').count()) === 0, 'Collapse all folds every section'); await p.click('.navtools button'); await p.waitForTimeout(200); ok((await p.locator('.nav a').count()) >= 15, 'Expand all opens every section')
    { const zname = await p.locator('.nav .zoneblock:has(a.active) .zone .zt').first().textContent(); const cur = p.locator('.nav .zone', { hasText: zname }); const inCur = await p.locator('.nav .zoneblock:has(a.active) a').count(); await cur.click(); await p.waitForTimeout(200); ok(inCur > 0 && (await p.locator('.nav a.active').count()) === 0 && (await cur.getAttribute('aria-expanded')) === 'false', 'the section holding the current page can be folded too'); await cur.click(); await p.waitForTimeout(200) }
    // 0.26.0: every "Needs attention" item lands on the record it is about and the mark stays
    { await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(900); const n = await p.locator('.card:has-text("Needs attention") .alist a').count(); let hit = 0, stayed = 0, miss = []
      for (let i = 0; i < n; i++) { await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(700); const a = p.locator('.card:has-text("Needs attention") .alist a').nth(i); const label = (await a.textContent()) || ''; await a.click(); await p.waitForTimeout(1600)
        const marked = await p.locator('.focus-hit').count(); if (marked >= 1) hit++; else miss.push(label); await p.waitForTimeout(1500); if (marked >= 1 && (await p.locator('.focus-hit').count()) >= 1) stayed++ }
      ok(n > 0 && hit === n, `every Needs-attention item highlights its record (${hit}/${n}${miss.length ? ' — missed: ' + miss.join('; ') : ''})`); ok(stayed === hit, 'the mark stays after the pulse') }
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(700)
    await p.click('.seg button:has-text("Account balances")'); await p.waitForTimeout(300); await p.click('.kpi .l a'); await p.waitForTimeout(900); ok(/focus=/.test(p.url()) && (await p.locator('.focus-hit').count()) === 1, 'clicking an account on the Dashboard opens Accounts with that row highlighted')
    // 0.14.0: Cash & Account Operations + Checkbook Reconciliation
    await p.goto('http://localhost:4173/#/connections'); await p.waitForTimeout(500); ok((await p.locator('h1').first().textContent()) === 'Cash & Account Operations' && /Data sources/.test(await p.locator('main').textContent()), 'Bank Connections is now Cash & Account Operations with a data-sources card')
    await p.goto('http://localhost:4173/#/reconcile'); await p.waitForTimeout(600); const rc = await p.locator('main').textContent()
    ok(/Book balance/.test(rc) && /Bank balance/.test(rc) && /Reconciled balance/.test(rc) && /Variance/.test(rc) && /Outstanding checks/.test(rc) && /Deposits in transit/.test(rc) && /Last reconciliation/.test(rc), 'Checkbook Reconciliation shows the dashboard figures')
    await p.fill('form input[inputmode="numeric"]', '4101'); await p.locator('form .field:has(label:text-is("Payee")) input').fill('Smoke Plumbing'); await p.locator('form .field:has(label:text-is("Amount")) input').fill('123.45'); await p.click('form button:has-text("Record")'); await p.waitForTimeout(500)
    ok(/#4101/.test(await p.locator('main').textContent()) && /Smoke Plumbing/.test(await p.locator('main').textContent()), 'a check recorded in the register is listed as outstanding with its number')
    await p.click('.seg button:has-text("Reconcile a statement")'); await p.waitForTimeout(300); ok(/Cleared balance/.test(await p.locator('main').textContent()) && /Tick what appears/.test(await p.locator('main').textContent()), 'the statement reconciliation worksheet opens')
    await p.click('.seg button:has-text("History")'); await p.waitForTimeout(300); ok(/Audit trail/.test(await p.locator('main').textContent()) && /register/.test(await p.locator('main').textContent()), 'the audit trail records the register entry')
    // 0.13.0: duplicates review + year-to-date coverage
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(500); await p.click('button:has-text("Duplicates")'); await p.waitForTimeout(300)
    ok(/Needs your decision/.test(await p.locator('.modal').textContent()) && /Merged — hidden from every total/.test(await p.locator('.modal').textContent()), 'Transactions → Duplicates opens the review with decisions and undo'); await p.click('.modal button:has-text("Close")'); await p.waitForTimeout(200)
    // 0.19.0: splits, tags, bulk edit, undo, saved views, safe to spend, command palette
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(600); await p.click('.opts button:has-text("All")'); await p.waitForTimeout(300)
    ok((await p.locator('button:has-text("Split (2)")').count()) >= 1, 'the demo\'s split Target run shows "Split (2)" on its row')
    await p.locator('button:has-text("Split (2)")').first().click(); await p.waitForTimeout(400); ok(/Adds up/.test(await p.locator('.modal').textContent()) && (await p.locator('.modal select').count()) === 2, 'the split editor opens with two lines that add up')
    await p.locator('.modal input[aria-label="Amount for line 1"]').fill('1.00'); await p.waitForTimeout(200); ok(/still to assign/.test(await p.locator('.modal').textContent()) && (await p.locator('.modal button:has-text("Save split")').isDisabled()), 'a split that does not add up cannot be saved'); await p.click('.modal button:has-text("Cancel")'); await p.waitForTimeout(200)
    await p.goto('http://localhost:4173/#/budget'); await p.waitForTimeout(800); const bud = await p.locator('main').textContent(); ok(/Groceries/.test(bud), 'the budget page renders with the split counted (Groceries line present)')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(600); await p.click('.opts button:has-text("All")'); await p.waitForTimeout(300)
    const boxes = p.locator('tbody input[type=checkbox][aria-label^="Select "]'); ok(/^Select (?!row )\S.*\$[\d,.]+, \w{3} \d+$/.test(await boxes.nth(0).getAttribute('aria-label')), `a row's checkbox says which transaction it selects (${await boxes.nth(0).getAttribute('aria-label')})`); await boxes.nth(0).check(); await boxes.nth(1).check(); await p.waitForTimeout(200)
    ok(/2 selected/.test(await p.locator('[aria-label="Bulk edit"]').textContent()), 'selecting two rows shows the bulk-edit bar')
    await p.fill('[aria-label="Tag to add or remove"]', 'smoke'); await p.click('button:has-text("+ Tag")'); await p.waitForTimeout(500)
    ok((await p.locator('.opts button:has-text("#smoke")').count()) === 1, 'bulk tagging adds the tag and it appears as a filter'); await p.click('.opts button:has-text("#smoke")'); await p.waitForTimeout(300); ok((await p.locator('tbody tr').count()) === 2, 'the tag filter shows exactly the two tagged rows')
    await p.keyboard.press('Escape'); await p.locator('body').click({ position: { x: 5, y: 5 } }); await p.keyboard.press('Control+z'); await p.waitForTimeout(700)
    ok((await p.locator('.opts button:has-text("#smoke")').count()) === 0, 'Ctrl-Z undoes the bulk tag')
    p.once('dialog', d => d.accept('Smoke view')); await p.click('.opts button:has-text("★ Save this view")'); await p.waitForTimeout(600)
    ok((await p.locator('.opts button:has-text("Smoke view")').count()) === 1, 'a saved view is pinned above the ledger')
    await p.keyboard.press('Control+k'); await p.waitForTimeout(300); ok((await p.locator('.modal.palette').count()) === 1, 'Ctrl-K opens the search')
    await p.fill('.pal-in', 'kroger'); await p.waitForTimeout(300); ok(/Transactions · \d+ match/i.test(await p.locator('.pal-list').textContent()) && /Kroger/.test(await p.locator('.pal-list').textContent()), 'the search finds transactions by payee'); await p.keyboard.press('Enter'); await p.waitForTimeout(700)
    ok(/#\/transactions/.test(p.url()) && (await p.locator('.focus-hit').count()) >= 1, 'opening a search hit lands on the row and highlights it')
    // 0.36.0: the global search box — every transaction and the activity log, from any page
    {
      await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(700)
      const box = p.locator('[data-gsearch=box]'); ok(await box.isVisible() && /Search transactions, activity/.test(await box.innerText()), 'a search box sits at the top of every page')
      await box.click(); await p.waitForTimeout(300); ok(await p.locator('.modal.palette .pal-in').evaluate(el => el === document.activeElement), 'clicking it opens the search with the cursor in it')
      await p.fill('.pal-in', 'kroger'); await p.waitForTimeout(350)
      const list = await p.locator('.pal-list').innerText(); const nT = +(list.match(/Transactions · (\d+) match/i) || [])[1] || 0
      ok(nT >= 2 && /Activity log · \d+ match/i.test(list) && /Groceries/.test(list) && /\$[\d,]+\.\d\d/.test(list), `"kroger" finds ${nT} transactions (with date, amount, account and category) and the activity log`)
      await p.fill('.pal-in', 'kroger 68.40'); await p.waitForTimeout(350); ok(/Transactions · 1 match(?!es)/i.test(await p.locator('.pal-list').innerText()), 'a second word narrows it, and a number finds the amount: "kroger 68.40" is one transaction')
      await p.fill('.pal-in', 'zzqqxx'); await p.waitForTimeout(300); ok(/Nothing matches/.test(await p.locator('.pal-list').innerText()), 'nothing found is said plainly')
      await p.fill('.pal-in', 'kroger'); await p.waitForTimeout(350); await p.locator('.pal-hit.more').first().click(); await p.waitForTimeout(1200)
      const ban = await p.locator('[data-ledger-set=search]').innerText().catch(() => '')
      ok(/from=search/.test(p.url()) && new RegExp(`Showing ${nT} transactions matching`).test(ban) && /kroger/.test(ban), `"See all" opens the ledger on exactly those ${nT}, from every date and account`)
      const shown = await p.locator('.tblhead .n').first().innerText().catch(() => ''); ok(new RegExp(`^${nT} row`).test(shown.trim()), `the ledger lists ${nT} rows (${shown.trim()})`)
      await p.locator('[data-ledger-set] button', { hasText: 'Show all' }).click(); await p.waitForTimeout(500)
      // the activity log, searched the same way
      await p.keyboard.press('Control+k'); await p.waitForTimeout(250); await p.fill('.pal-in', 'kroger'); await p.waitForTimeout(350); await p.locator('.pal-hit', { hasText: 'Activity' }).first().click(); await p.waitForTimeout(1000)
      const cnt = await p.locator('[data-activity=count]').innerText().catch(() => '')
      ok(/tab=activity/.test(p.url()) && /\d+ of \d+ entries match/.test(cnt) && await p.locator('[data-activity=search]').inputValue() === 'kroger', `an activity hit opens the activity log filtered the same way (${cnt})`)
      await p.locator('[data-activity=search]').fill('zzqqxx'); await p.waitForTimeout(300); ok(/Nothing in the activity log matches/.test(await p.locator('.card', { hasText: 'Activity log' }).innerText()), 'the activity log has its own search')
    }
    // 0.36.0: my default account — set once, and the pages that start from an account open on it
    {
      await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(1200)
      const row = p.locator('tr', { hasText: 'Huntington Checking' }).first(); const star = row.locator('[data-default-account]')
      ok(await star.getAttribute('data-default-account') === 'off', 'no account is the default to begin with')
      await star.click(); await p.waitForTimeout(900); ok(await row.locator('[data-default-account=on]').count() === 1 && await p.locator('[data-default-account=on]').count() === 1, 'one click makes Huntington Checking my default — and only that one')
      await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(1300)
      const onBtn = p.locator('.slicer', { hasText: 'Account' }).locator('.opts button.on'); ok(/★ Huntington Checking/.test(await onBtn.innerText()), 'the ledger opens on the default account, starred')
      const nDef = await p.locator('.tblhead .n').first().innerText()
      await p.locator('.slicer', { hasText: 'Account' }).locator('.opts button', { hasText: /^All$/ }).click(); await p.waitForTimeout(400); const nAll = await p.locator('.tblhead .n').first().innerText()
      ok(parseInt(nAll, 10) > parseInt(nDef, 10), `"All" is one click away (${nDef.trim()} → ${nAll.trim()})`)
      await p.goto('http://localhost:4173/#/transactions?kind=uncat'); await p.waitForTimeout(1000); ok(/^All$/.test((await p.locator('.slicer', { hasText: 'Account' }).locator('.opts button.on').innerText()).trim()), 'a link that names what to show is not narrowed to the default account')
      await p.goto('http://localhost:4173/#/forecast'); await p.waitForTimeout(2200)
      ok(await p.locator('.cc [data-cc=scope]').evaluate(el => el.options[el.selectedIndex].text) === '★ Huntington Checking only' && /Huntington Checking only/i.test(await p.locator('.cc [data-cc=answer]').innerText()), 'the cash calendar opens on the default account')
      await p.locator('.cc [data-cc=scope]').selectOption({ index: 0 }); await p.waitForTimeout(700); ok(/^next 60 days$/i.test((await p.locator('.cc [data-cc=answer] .cc-eyebrow').innerText()).trim()), 'and "All cash together" is still one pick away')
      await p.goto('http://localhost:4173/#/reconcile'); await p.waitForTimeout(1200); ok(/Huntington Checking/.test(await p.locator('select.inp').first().evaluate(el => el.options[el.selectedIndex].text)), 'Reconcile opens on it too')
      await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(1200); await p.locator('.slicer', { hasText: 'Account' }).locator('[data-default-account=on]').click(); await p.waitForTimeout(900)
      await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(900); await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(1200)
      ok(/^All$/.test((await p.locator('.slicer', { hasText: 'Account' }).locator('.opts button.on').innerText()).trim()) && await p.locator('[data-default-account=on]').count() === 0, 'clearing the default puts every page back to how it opened before')
    }
    // 0.36.0: categories — a copy edited before it is saved, and groups that keep a person's categories together
    {
      await p.goto('http://localhost:4173/#/settings?tab=categories'); await p.waitForTimeout(1300)
      const groups = () => p.locator('[data-cat=groups] li').evaluateAll(els => els.map(e => e.getAttribute('data-group')))
      const rowsIn = async g => (await p.locator('.tbl-grid tbody tr').evaluateAll((trs, g) => trs.filter(tr => tr.querySelector('select[aria-label="Group"]')?.value === g).map(tr => tr.querySelector('input[aria-label="Category"]')?.value || ''), g))
      const count = async () => parseInt(await p.locator('.tblhead .n').first().innerText(), 10)
      const g0 = await groups(), n0 = await count()
      ok(g0.length >= 8 && g0[0] === 'Income' && g0.includes('Housing'), `the groups are listed in order (${g0.length}: ${g0.slice(0, 4).join(', ')}…)`)
      const tbl = p.locator('.tbl-grid'); await p.locator('.tblhead input[type=search], .tblhead input').first().fill('Rent'); await p.waitForTimeout(400)
      const rent = tbl.locator('tbody tr', { has: p.locator('input[value="Rent / mortgage"]') }); await rent.locator('[data-cat=duplicate]').click(); await p.waitForTimeout(350)
      const ed = p.locator('[data-cat=editor]')
      ok(await ed.locator('[data-cat=name]').inputValue() === 'Rent / mortgage (copy)' && await ed.locator('[data-cat=group]').inputValue() === 'Housing' && await ed.locator('[data-cat=budget]').inputValue() === '1850', 'Duplicate opens a copy to edit: same group and budget, a name that is free')
      await p.locator('.modal button', { hasText: 'Cancel' }).click(); await p.waitForTimeout(300); ok(await count() === 1 && (await rowsIn('Housing')).length === 1, 'Cancel leaves nothing behind')
      await rent.locator('[data-cat=duplicate]').click(); await p.waitForTimeout(300)
      await ed.locator('[data-cat=name]').fill('Rent / mortgage'); await p.locator('.modal button[type=submit]').click(); await p.waitForTimeout(300)
      ok(/Housing already has an expense category called Rent \/ mortgage/.test(await ed.innerText()) && await ed.count() === 1, 'the same name in the same group is refused, and the dialog stays')
      await ed.locator('[data-cat=name]').fill('Rent'); await ed.locator('[data-cat=group]').fill('Gavionne'); await p.waitForTimeout(150)
      ok(/New group/.test(await ed.innerText()), 'typing a group that does not exist says it will be new')
      await p.locator('.modal button[type=submit]').click(); await p.waitForTimeout(900); await p.locator('.tblhead input').first().fill(''); await p.waitForTimeout(400)
      const g1 = await groups(); ok(await p.locator('.modal').count() === 0 && g1[g1.length - 1] === 'Gavionne' && await count() === n0 + 1 && (await rowsIn('Gavionne')).join() === 'Rent', `saved: Rent is under a new group, Gavionne, last of ${g1.length}`)
      // a second category joins the group from its Group cell — through "New group…" for a group that already exists
      await p.locator('.tblhead input').first().fill('Fuel'); await p.waitForTimeout(400)
      const fuel = tbl.locator('tbody tr', { has: p.locator('input[value="Fuel"]') }); await fuel.locator('select[aria-label="Group"]').selectOption('＋ New group…'); await p.waitForTimeout(300)
      await p.locator('[data-cat=group-input]').fill('Gavionne'); await p.waitForTimeout(150); ok(/already exists — the category will join it/.test(await p.locator('[data-cat=group-name]').innerText()), 'naming a group that exists says the category will join it')
      await p.locator('.modal button[type=submit]').click(); await p.waitForTimeout(900); await p.locator('.tblhead input').first().fill(''); await p.waitForTimeout(400)
      ok((await rowsIn('Gavionne')).join() === 'Rent,Fuel' && !(await rowsIn('Transport')).includes('Fuel'), 'Fuel moved out of Transport to the end of Gavionne')
      // inside the group: Fuel above Rent, and it stops there
      const fuelRow = tbl.locator('tbody tr', { has: p.locator('input[value="Fuel"]') }); await fuelRow.locator('button[aria-label="Move Fuel up in Gavionne"]').click(); await p.waitForTimeout(800)
      ok((await rowsIn('Gavionne')).join() === 'Fuel,Rent' && await tbl.locator('tbody tr', { has: p.locator('input[value="Fuel"]') }).locator('button[aria-label="Move Fuel up in Gavionne"]').isDisabled(), 'a category moves up inside its group and stops at the top of it')
      // the whole group moves, and everything in it moves with it
      await p.locator('[data-cat=groups] li[data-group="Gavionne"] button[aria-label="Move the Gavionne group up"]').click(); await p.waitForTimeout(900)
      const g2 = await groups(), order = await p.locator('.tbl-grid tbody tr select[aria-label="Group"]').evaluateAll(els => els.map(e => e.value))
      ok(g2.indexOf('Gavionne') === g1.length - 2 && order.lastIndexOf('Gavionne') < order.indexOf(g2[g2.length - 1]) && order.filter(x => x === 'Gavionne').length === 2 && order.lastIndexOf('Gavionne') - order.indexOf('Gavionne') === 1, 'the group moves up a place and its two categories go with it, side by side')
      // the pickers follow: on the ledger's add form the group's categories sit together
      await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(1200)
      const picker = await p.locator('select').evaluateAll(sels => { const s = sels.find(x => [...x.options].some(o => /Gavionne › Fuel/.test(o.text))); return s ? [...s.options].map(o => o.text) : [] })
      ok(picker.indexOf('Gavionne › Rent') - picker.indexOf('Gavionne › Fuel') === 1, 'a category picker lists Gavionne › Fuel and Gavionne › Rent together')
      // rename = merge when the name exists; then put everything back
      await p.goto('http://localhost:4173/#/settings?tab=categories'); await p.waitForTimeout(1200)
      await p.locator('[data-cat=groups] li[data-group="Gavionne"] button', { hasText: 'Rename' }).click(); await p.waitForTimeout(300); await p.locator('[data-cat=group-input]').fill('Transport'); await p.waitForTimeout(150)
      ok(/puts the two groups together/.test(await p.locator('[data-cat=group-name]').innerText()) && /Merge the groups/.test(await p.locator('.modal button[type=submit]').innerText()), 'renaming a group to one that exists offers to merge them')
      await p.locator('.modal button[type=submit]').click(); await p.waitForTimeout(1000)
      const g3 = await groups(), tr = await rowsIn('Transport'); ok(!g3.includes('Gavionne') && g3.length === g0.length && tr.slice(-2).join() === 'Fuel,Rent', 'merged: Gavionne is gone and its categories follow Transport\'s own')
      const copy = tbl.locator('tbody tr', { has: p.locator('input[value="Rent"]') }); await copy.locator('button.del').click(); await p.waitForTimeout(250); await p.click('.modal button:has-text("Delete")'); await p.waitForTimeout(700)
      ok(await count() === n0 && (await groups()).join() === g0.join(), 'the copy is deleted and the groups are as they were')
      await p.screenshot({ path: 'e2e/shots/categories_groups.png' })
    }
    // 0.37.0: Leave out, and "Check your money in and out" — income and spending that is only money moving are found, and fixed in a press
    { const before = await p.evaluate(() => localStorage.getItem('wealthpilot.demo'))
      await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(1200)
      ok(await p.locator('[data-mc=banner]').count() === 0, 'the sample household has nothing to check: no banner')
      const tile = async l => (await p.locator('.kpis .kpi', { hasText: l }).first().locator('.v').innerText()).replace(/[^0-9.]/g, '')
      const inc0 = +(await tile('Income')), sp0 = +(await tile('Spending'))
      const added = await p.evaluate(() => { const K = 'wealthpilot.demo', j = JSON.parse(localStorage.getItem(K) || 'null'); if (!j) return 0
        const base = j.data.transactions.find(t => t.kind === 'expense' && t.category_id), old = '2026-01-01T00:00:00.000Z', n = new Date(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
        const acct = name => j.data.accounts.find(a => a.name === name).id, CHK = acct('Huntington Checking'), CHK2 = acct('Chase Total Checking'), SAV = acct('Ally Savings')
        const mk = (id, kind, payee, amount, account_id, category_id = null) => ({ ...base, id, ref: null, kind, payee, amount, account_id, to_account_id: null, category_id, memo: null, tags: [], date: day, source: 'import', external_id: 'e2e:' + id, exclude_from_budget: false, duplicate_of: null, dedupe_ok: false, created_at: old, updated_at: '2026-01-02T00:00:00.000Z' })
        const rows = [mk('e2e-m1', 'expense', 'Zelle payment to Pat Lee Conf# a1x9', 200, CHK, base.category_id), mk('e2e-m2', 'income', 'Zelle payment from Pat Lee Conf# b2y8', 200, CHK),
          mk('e2e-m3', 'income', 'INTERNET TFR FRM CHECKING', 18, CHK),
          // two like amounts left two accounts the same day: the app will not guess which one reached savings, so they wait to be checked
          mk('e2e-m4', 'expense', 'ONLINE TRANSFER TO SAVINGS', 77, CHK), mk('e2e-m5', 'expense', 'ONLINE TRANSFER TO SAVINGS', 77, CHK2), mk('e2e-m6', 'income', 'ONLINE TRANSFER FROM CHECKING', 77, SAV)]
        j.data.transactions.push(...rows); localStorage.setItem(K, JSON.stringify(j)); return rows.length })
      await p.reload(); await p.waitForTimeout(1200); if (await p.locator('text=Open the offline demo').count()) { await p.click('text=Open the offline demo'); await p.waitForTimeout(1200) }
      await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(1500)
      const inc1 = +(await tile('Income')), sp1 = +(await tile('Spending')), ban = await p.locator('[data-mc=banner]').innerText().catch(() => '')
      ok(added === 6 && Math.abs(inc1 - inc0 - 295) < 0.01 && Math.abs(sp1 - sp0 - 354) < 0.01 && /4 things to check/.test(ban) && /\$295/.test(ban) && /\$354/.test(ban), `money that only moved is counted at first (+$295 income, +$354 spending) and the ledger says so: "${ban.replace(/\s+/g, ' ').slice(0, 90)}…"`)
      await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(1200); ok(/4 things to check in your income and spending/.test(await p.locator('.card', { hasText: 'Needs attention' }).innerText()), 'the Dashboard lists it under Needs attention')
      await p.locator('.card', { hasText: 'Needs attention' }).locator('a', { hasText: 'things to check' }).click(); const dlg = p.locator('.modal[role=dialog]'); await dlg.waitFor({ timeout: 6000 })
      const kindsNow = () => dlg.locator('[data-mc-item]').evaluateAll(els => els.map(e => e.getAttribute('data-mc-item')))
      ok(/#\/transactions/.test(p.url()) && (await dlg.locator('h2').innerText()) === 'Check your money in and out' && (await kindsNow()).join() === 'roundtrip,pair,move,move', `its link opens the check: ${(await kindsNow()).join(', ')}`)
      ok(/Sent to Pat Lee and received back/.test(await dlg.locator('[data-mc-item=roundtrip]').innerText()) && /One move from (Huntington Checking|Chase Total Checking) to Ally Savings/.test(await dlg.locator('[data-mc-item=pair]').innerText()), 'each one says what it is: sent to Pat Lee and received back; one move from checking to savings')
      ok(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'the check fits the screen'); await p.screenshot({ path: 'e2e/shots/money_check.png' })
      await dlg.locator('[data-mc-item=roundtrip] button', { hasText: 'Leave both out' }).click(); await p.waitForTimeout(900)
      ok((await kindsNow()).join() === 'pair,move,move', 'Leave both out takes the out-and-back off the list')
      await dlg.locator('[data-mc-item=pair] button', { hasText: 'Make it one transfer' }).click(); await p.waitForTimeout(1100)
      ok((await kindsNow()).join() === 'move,move', 'Make it one transfer joins the two rows')
      await dlg.locator('[data-mc-item=move]', { hasText: 'INTERNET TFR FRM CHECKING' }).locator('button', { hasText: /^Leave out$/ }).click(); await p.waitForTimeout(900)
      const act = p.locator('.toast button', { hasText: 'Always leave out ones like this' }); const offered = await act.count(); if (offered) { await act.click(); await p.waitForTimeout(900) }
      await dlg.locator('[data-mc-item=move] button', { hasText: /^Keep$/ }).click(); await p.waitForTimeout(900)
      ok(offered === 1 && await dlg.locator('[data-mc=clear]').count() === 1, 'Leave out offers "Always leave out ones like this"; Keep settles the last one — nothing left to check')
      await dlg.locator('button', { hasText: 'Done' }).click(); await p.waitForTimeout(500)
      const inc2 = +(await tile('Income')), sp2 = +(await tile('Spending'))
      ok(Math.abs(inc2 - inc0) < 0.01 && Math.abs(sp2 - sp0 - 77) < 0.01 && await p.locator('[data-mc=banner]').count() === 0, `income is back to what was earned, and spending keeps only the $77 that was kept (${inc2.toFixed(2)}, ${sp2.toFixed(2)})`)
      // the ledger: what is left out is one filter away, dimmed, and one tick from counting again
      await p.locator('.slicer', { hasText: 'Type' }).locator('button', { hasText: 'Left out' }).click(); await p.waitForTimeout(700)
      const outRows = p.locator('.tbl-grid tbody tr'); const nOut = await outRows.count()
      ok(nOut === 3 && await p.locator('.tbl-grid tbody tr.ex-off').count() === 3, `the Left out view lists the ${nOut} rows that were left out, dimmed`)
      const box = outRows.filter({ has: p.locator('input[value*="Zelle payment from Pat Lee"]') }).locator('input[type=checkbox][aria-label="Leave out"]'); ok(await box.isChecked(), 'each has its Leave out box ticked')
      await box.click(); await p.waitForTimeout(900); ok(await outRows.count() === 2 && Math.abs(+(await tile('Income')) - 0) < 0.01, 'unticking it counts the row again and it leaves the view')
      await p.locator('.slicer', { hasText: 'Type' }).locator('button', { hasText: /^All$/ }).click(); await p.waitForTimeout(700)
      ok(Math.abs(+(await tile('Income')) - inc0 - 200) < 0.01, 'and the Income tile has it back')
      // a rule was written for the description left out "always": a later row like it arrives left out
      await p.goto('http://localhost:4173/#/settings?tab=rules'); await p.waitForTimeout(1200)
      const rule = p.locator('.tbl-grid tbody tr', { has: p.locator('input[value="internet tfr frm checking"]') }); ok(await rule.count() === 1 && await rule.locator('input[type=checkbox][aria-label="Leave out"]').isChecked(), 'Settings → Payee rules shows the rule, with Leave out ticked')
      await p.evaluate(v => localStorage.setItem('wealthpilot.demo', v), before); await p.reload(); await p.waitForTimeout(1200); if (await p.locator('text=Open the offline demo').count()) { await p.click('text=Open the offline demo'); await p.waitForTimeout(1200) }
    }
    // 0.38.0: Leave out on a bill — someone else pays it: it stays on the list and drops out of what is due and what is counted
    { await p.goto('http://localhost:4173/#/bills'); await p.waitForTimeout(1300)
      const card = p.locator('.card', { hasText: 'Recurring items' }); const of = async () => +((await p.locator('.kpis .kpi', { hasText: 'On autopay' }).locator('.v').innerText()).match(/of (\d+)/) || [])[1]
      const row = card.locator('.tbl-grid tbody tr', { has: p.locator('select[aria-label="Status"]') }).filter({ has: p.locator('input[aria-label="Name"]') }).first()
      const name = await row.locator('input[aria-label="Name"]').inputValue(); const box = row.locator('input[type=checkbox][aria-label="Leave out"]'); const n0 = await of()
      const st = () => p.evaluate(n => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.recurring.find(r => r.name === n)?.status, name)
      ok(!(await box.isChecked()) && await st() === 'Active', `Bills: ${name} counts to begin with`)
      await box.click(); await p.waitForTimeout(900)
      const same = card.locator('.tbl-grid tbody tr', { has: p.locator(`input[aria-label="Name"][value="${name}"]`) }).first()
      ok(await st() === 'Paused' && await of() === n0 - 1 && await same.locator('input[type=checkbox][aria-label="Leave out"]').isChecked() && /ex-off/.test(await same.getAttribute('class') || ''), `ticking Leave out keeps ${name} on the list, dimmed, and takes it out of the count (${n0} → ${n0 - 1} active)`)
      await same.locator('input[type=checkbox][aria-label="Leave out"]').click(); await p.waitForTimeout(900)
      ok(await st() === 'Active' && await of() === n0, 'unticking it counts the bill again')
      await p.evaluate(() => document.activeElement?.blur?.())   // the box keeps the focus, and the keyboard shortcuts below do not fire from inside a field
    }
    await p.keyboard.press('g'); await p.keyboard.press('d'); await p.waitForTimeout(500); ok(p.url().endsWith('#/'), 'G then D jumps to the Dashboard')
    ok(/Safe to spend/.test(await p.locator('.kpis').first().textContent()) && /\/day for \d+ day/.test(await p.locator('.kpis').first().textContent()), 'the Dashboard shows Safe to spend with a per-day figure')
    await p.keyboard.press('?'); await p.waitForTimeout(300); ok(/Keyboard shortcuts/.test(await p.locator('.modal').textContent()), '? opens the shortcut list'); await p.keyboard.press('Escape'); await p.waitForTimeout(200)
    // 0.19.0 phase 3: notifications tab, receipts dialog, add-to-bills
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(600); await p.click('.seg button:has-text("Notifications")'); await p.waitForTimeout(400)
    const nt = await p.locator('main').textContent(); ok(/Push notifications/.test(nt) && /What to alert on/.test(nt) && /Monday digest/.test(nt), 'Settings → Notifications shows push, email, rules and the digest')
    await p.click('button:has-text("Preview today\'s alerts")'); await p.waitForTimeout(500); ok(/Nothing would be sent right now|is due|overdue|Large charge|paycheck/.test(await p.locator('main').textContent()), 'previewing today\'s alerts runs the rules in the browser')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(600); await p.locator('button[title="Receipts and documents"]').first().click(); await p.waitForTimeout(400)
    ok(/Receipts/.test(await p.locator('.modal').textContent()) && /private storage/.test(await p.locator('.modal').textContent()), 'the receipts dialog opens (demo explains it needs a signed-in household)'); await p.click('.modal button:has-text("Close")'); await p.waitForTimeout(200)
    await p.goto('http://localhost:4173/#/insights'); await p.waitForTimeout(1200); const ins = await p.locator('main').textContent()
    if (/\+ Add to Bills/.test(ins)) { const before = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.recurring.length); await p.locator('button:has-text("+ Add to Bills")').first().click(); await p.waitForTimeout(600); const after = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.recurring.length); ok(after === before + 1, 'Add to Bills creates a recurring item from a detected charge') } else ok(true, 'no detected charges outside Bills in the demo (Add to Bills not exercised)')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(500)
    // 0.20.0 phase 4: the unified plan, saved scenarios, promotional APRs, guaranteed retirement income, price freshness, idle lock
    await p.goto('http://localhost:4173/#/plan'); await p.waitForTimeout(900); const pl = await p.locator('main').textContent()
    ok(/Where this month's extra goes/.test(pl) && /One timeline/.test(pl) && /Month by month/.test(pl), 'the Plan page shows the allocation, the timeline and the monthly table')
    await p.locator('input[aria-label="Extra per month"]').fill('400'); await p.waitForTimeout(400)
    ok(/\$400/.test(await p.locator('.plan-alloc .b').first().textContent()) && /to /.test(await p.locator('.plan-alloc .b').first().textContent()), 'debt first: $400 extra goes to the focus debt account')
    await p.click('.scenbar button:has-text("Save as scenario")'); await p.fill('.scenbar input[aria-label="Scenario name"]', 'Smoke plan'); await p.click('.schip.naming button:has-text("Save")'); await p.waitForTimeout(500)
    ok((await p.locator('.schip.on:has-text("Smoke plan")').count()) === 1, 'saving the sliders as a scenario pins a chip that is marked active')
    await p.locator('input[aria-label="Extra per month"]').fill('0'); await p.waitForTimeout(300); ok((await p.locator('.schip.on').count()) === 0, 'moving a slider leaves the saved scenario')
    await p.click('.schip button.go:has-text("Smoke plan")'); await p.waitForTimeout(400); ok(await p.locator('input[aria-label="Extra per month"]').inputValue() === '400' && (await p.locator('.schip.on').count()) === 1, 'loading the scenario puts the sliders back')
    await p.locator('input[aria-label="Extra per month"]').fill('150'); await p.waitForTimeout(300); await p.click('.scenbar button:has-text("Compare")'); await p.waitForTimeout(500)
    ok(/Sliders now/.test(await p.locator('.modal').textContent()) && /Smoke plan/.test(await p.locator('.modal').textContent()) && (await p.locator('.modal td.best').count()) >= 1, 'Compare shows the sliders against the saved scenario with the winners marked'); await p.click('.modal .mfoot button:has-text("Close")'); await p.waitForTimeout(200)
    await p.click('button:has-text("Apply this plan")'); await p.waitForTimeout(300); ok(/Debts page starts its extra-payment slider/.test(await p.locator('.modal').textContent()), 'Apply previews what it changes'); await p.click('.modal .mfoot button:has-text("Apply")'); await p.waitForTimeout(800)
    ok(/This plan is applied/.test(await p.locator('main').textContent()), 'the applied plan is flagged on the Plan page')
    await p.goto('http://localhost:4173/#/debts'); await p.waitForTimeout(900); const dbt = await p.locator('main').textContent()
    ok(/promotional rate ends/.test(dbt) && /Discover it/.test(dbt), 'Debts warns before the 0% promotion ends')
    ok(/Your applied plan sends \$150\.00\/mo/.test(dbt), 'Debts starts from the plan\'s extra payment — the pages agree')
    await p.goto('http://localhost:4173/#/investments'); await p.waitForTimeout(1000); const inv4 = await p.locator('main').textContent()
    ok(/Guaranteed income/.test(inv4) && /Claim at age/.test(inv4) && /Retirement income, year by year/.test(inv4) && /Bridge to Social Security|Portfolio money lasts/.test(inv4), 'the retirement planner models Social Security at a claiming age, pensions and a year-by-year drawdown')
    ok((await p.locator('.fresh').count()) >= 5, 'every holding shows how fresh its price is')
    await p.click('button:has-text("+ Add a pension")'); await p.waitForTimeout(300); ok((await p.locator('input[aria-label="Pension name"]').count()) === 1, 'a pension line can be added')
    await p.click('button[aria-label="Lock now"]'); await p.waitForTimeout(400)
    ok((await p.locator('.lockscreen').count()) === 1 && (await p.locator('main').count()) === 0, 'Lock now hides every figure behind the lock screen')
    await p.reload(); await p.waitForTimeout(900); ok((await p.locator('.lockscreen').count()) === 1, 'the lock survives a reload')
    await p.click('.lockscreen button:has-text("Unlock")'); await p.waitForTimeout(600); ok((await p.locator('main').count()) === 1 && (await p.locator('.lockscreen').count()) === 0, 'unlocking brings the page back')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(500)
    // 0.21.0: comment threads, "apply to earlier", rule review flags, paycheck allocation, per-member alert routing, statement PDFs
    const LS = () => p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data)
    await p.click('.slicer:has(.l:text-is("Range")) button:text-is("All")'); await p.waitForTimeout(500)
    await p.locator('button[aria-label="2 comments"]').first().click(); await p.waitForTimeout(400)
    ok(/Sam/.test(await p.locator('.modal').textContent()) && (await p.locator('.modal .thread li').count()) === 2, 'a transaction shows its comment thread with who said what')
    await p.fill('#wp-comment', 'Smoke: confirmed with the receipt.'); await p.click('.modal button:has-text("Post")'); await p.waitForTimeout(500)
    ok((await p.locator('.modal .thread li').count()) === 3 && (await LS()).comments.length === 3, 'posting a comment adds it to the thread and stores it'); await p.click('.modal .mfoot button:has-text("Close")'); await p.waitForTimeout(200)
    ok((await p.locator('button[aria-label="3 comments"]').count()) === 1, 'the ledger button counts the comments')
    const shellN = (await LS()).transactions.filter(t => t.payee === 'Shell').length
    // the ledger shows a page of rows at a time, and late in the month the sample's Shell purchase is past the first page: find it by searching
    await p.locator('input[aria-label="Search this table"]').first().fill('Shell'); await p.waitForTimeout(400)
    const sh = p.locator('input[aria-label="Payee"][value="Shell"]').first(); await sh.fill('Shell Oil'); await sh.press('Tab'); await p.waitForTimeout(600)
    const act = p.locator('.toast-act:has-text("Apply to")'); ok((await act.count()) === 1 && new RegExp(`Apply to ${shellN - 1}`).test(await act.textContent()), `renaming a payee offers to rename the ${shellN - 1} earlier ones`)
    if (await act.count()) { await act.click(); await p.waitForTimeout(800) }
    ok((await LS()).transactions.filter(t => t.payee === 'Shell Oil').length === shellN, 'one tap renames every earlier Shell transaction')
    await p.locator('input[aria-label="Search this table"]').first().fill('').catch(() => {}); await p.waitForTimeout(300)
    await p.evaluate(() => { const k = 'wealthpilot.demo'; const j = JSON.parse(localStorage.getItem(k)); j.household.settings.rules = [...(j.household.settings.rules || []), { id: 'smoke-r', pattern: 'chipotle', match: 'contains', enabled: true, review: true, tags: ['lunch'], source: 'manual' }]; localStorage.setItem(k, JSON.stringify(j)) })
    await p.goto('http://localhost:4173/#/settings'); await p.reload(); await p.waitForTimeout(900); await p.click('.seg button:has-text("Payee rules")'); await p.waitForTimeout(400)
    ok((await p.locator('th:has-text("Flag for review")').count()) === 1 && (await p.locator('th:has-text("Count toward goal")').count()) === 1, 'payee rules can add tags, flag for review and count toward a goal')
    await p.click('button:has-text("Apply to")'); await p.waitForTimeout(700)
    const chip = (await LS()).transactions.filter(t => t.payee === 'Chipotle'); ok(chip.length > 0 && chip.every(t => t.tags.includes('review') && t.tags.includes('lunch')), 'applying the rule tags every match and flags it for review')
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(800); const flag = p.locator('a:has-text("flagged for review")'); ok((await flag.count()) === 1, 'the Dashboard lists the flagged transactions under Needs attention')
    if (await flag.count()) { await flag.click(); await p.waitForTimeout(800) }
    ok(/flagged for review by your payee rules/.test(await p.locator('main').textContent()), 'the link opens the ledger filtered to #review')
    await p.click('button:has-text("Mark all reviewed")'); await p.waitForTimeout(700); ok((await LS()).transactions.every(t => !(t.tags || []).includes('review')), '"Mark all reviewed" clears the flags')
    await p.goto('http://localhost:4173/#/income'); await p.waitForTimeout(800); const contrib0 = (await LS()).contributions.length
    await p.click('button:has-text("Allocate…") >> nth=0'); await p.waitForTimeout(500); const am = await p.locator('.modal').textContent()
    ok(/Plan this paycheck/.test(am) && /Bills & subscriptions|Card & loan payments/.test(am) && /Goals/.test(am) && /Everyday spending/.test(am) && /(unassigned|short)/.test(am), 'allocating a paycheck splits it into bills, payments, goals and everyday spending with what is left')
    await p.click('.modal button:has-text("to goals")'); await p.waitForTimeout(800); ok((await LS()).contributions.length >= contrib0 + 2, 'logging the goal transfers records a contribution per goal')
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(600); await p.click('.seg button:has-text("Notifications")'); await p.waitForTimeout(500); const notif = await p.locator('main').textContent()
    ok(/Who gets what/.test(notif) && /Sam/.test(notif) && /charged more than usual/.test(notif) && /new repeating charge/i.test(notif) && /due for reconciling/.test(notif), 'Notifications has per-member routing and the three new alert rules')
    await p.locator('input[aria-label="Monday digest for Sam"]').uncheck(); await p.waitForTimeout(500)
    ok(await p.evaluate(() => { const j = JSON.parse(localStorage.getItem('wealthpilot.demo')); return j.household.settings.notify.members['demo-partner'].digest === false }), 'a member can be taken off the Monday digest')
    await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(700); ok((await p.locator('th:has-text("PDF")').count()) === 1, 'statement history has a PDF column for statements filed from email')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(500)
    // 0.22.0: tax lots + loss harvesting, insurance & estate, zero-based / envelope budgets, inflation-grown goals
    await p.goto('http://localhost:4173/#/investments'); await p.waitForTimeout(1000); const inv5 = await p.locator('main').textContent()
    ok(/Tax-loss harvesting/.test(inv5) && /VTI/.test(await p.locator('.card:has-text("Tax-loss harvesting")').textContent()), 'tax-loss harvesting lists the VTI lot bought near the high')
    await p.click('button[aria-label^="Tax lots for VTI"]'); await p.waitForTimeout(400); const lm = await p.locator('.modal').textContent()
    ok(/long-term/.test(lm) && /short · long on/.test(lm), 'the lots dialog splits VTI into a long-term and a short-term lot')
    await p.fill('.modal input[placeholder="10"]', '1'); await p.fill('.modal input[placeholder="0.00"]', '270'); await p.click('.modal button:has-text("Add lot")'); await p.waitForTimeout(600)
    ok((await LS()).holdings.find(h => h.symbol === 'VTI').quantity === 23 && Math.abs((await LS()).holdings.find(h => h.symbol === 'VTI').cost_basis - 5370) < 0.01, 'adding a lot updates the holding\'s quantity and cost basis')
    await p.click('.modal .mfoot button:has-text("Close")'); await p.waitForTimeout(300)
    ok(/wash sale/.test(await p.locator('.card:has-text("Tax-loss harvesting")').textContent()), 'buying VTI again today flags the wash-sale rule on the harvest')
    await p.goto('http://localhost:4173/#/protection'); await p.waitForTimeout(1000); const pr = await p.locator('main').textContent()
    ok(/Insurance & Estate/.test(await p.locator('h1').first().textContent()) && /No renters insurance/.test(pr) && /No disability insurance/.test(pr) && /Life insurance need/.test(pr), 'Insurance & Estate shows policies, the life-insurance need and the coverage gaps')
    const r0 = (await LS()).recurring.length; await p.click('button:has-text("Add to Bills") >> nth=0'); await p.waitForTimeout(600)
    ok((await LS()).recurring.length === r0 + 1 && (await LS()).insurance.some(x => x.recurring_id), 'a premium can be added to Bills from the register')
    await p.click('button:has-text("Start the checklist")'); await p.waitForTimeout(900); const est0 = (await LS()).estate
    ok(est0.length >= 12 && est0.some(e => e.key === 'will'), `starting the estate checklist adds the template (${est0.length} items)`)
    await p.selectOption('select[aria-label="Status of Will"]', 'done'); await p.waitForTimeout(500)
    ok((await LS()).estate.find(e => e.key === 'will').done_on != null, 'marking the will done records the date')
    await p.goto('http://localhost:4173/#/budget'); await p.waitForTimeout(900); await p.click('.seg button:has-text("Zero-based")'); await p.waitForTimeout(600)
    ok(/To assign/.test(await p.locator('main').textContent()) && (await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).household.settings.budgetMode)) === 'zero', 'zero-based budgeting shows what is left to assign')
    await p.click('.seg button:has-text("Envelopes")'); await p.waitForTimeout(600); ok(/each line is an envelope/.test(await p.locator('main').textContent()), 'envelope budgeting explains how envelopes carry over')
    await p.click('.seg button:has-text("Standard")'); await p.waitForTimeout(400)
    await p.goto('http://localhost:4173/#/goals'); await p.waitForTimeout(800); ok(/in today's dollars, grown 3%\/yr/.test(await p.locator('main').textContent()), 'a goal with inflation shows its target grown to the target date')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(500)
    // 0.23.0: help drawer, privacy mode, number format, arrangeable dashboard, home-screen shortcuts
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(900)
    await p.click('.topbar button[title="Help for this page (F1)"]'); await p.waitForTimeout(300); const hd = await p.locator('.helpdrawer').textContent()
    ok(/Help · Dashboard/.test(hd) && /Safe to spend/.test(hd) && /Each card on this page/.test(hd) && /Keyboard/.test(hd), 'the help drawer explains the page it was opened on')
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); ok((await p.locator('.helpdrawer').count()) === 0, 'Esc closes the help drawer')
    await p.goto('http://localhost:4173/#/budget'); await p.waitForTimeout(700); await p.keyboard.press('F1'); await p.waitForTimeout(300); ok(/Zero-based/.test(await p.locator('.helpdrawer').textContent()), 'F1 opens the Budget help with the budgeting methods'); await p.keyboard.press('Escape')
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(800); await p.keyboard.press('h'); await p.waitForTimeout(500)
    const kv = await p.locator('.kpi .v').allTextContents(); ok(kv.filter(v => /•••/.test(v)).length >= 5 && (await p.locator('.privacy-note').count()) === 1, 'H hides the amounts on screen')
    await p.keyboard.press('h'); await p.waitForTimeout(500); ok(!(await p.locator('.kpi .v').allTextContents()).some(v => /•••/.test(v)), 'H again shows them')
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(700); await p.click('.seg button:has-text("General")'); await p.waitForTimeout(300); await p.selectOption('select[aria-label="Number and date format"]', 'de-DE'); await p.waitForTimeout(400)
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(800); const deKpi = (await p.locator('.kpi .v').allTextContents()).join(' ')
    ok(/\d\.\d{3}\s\$/.test(deKpi), `a German number format writes 1.234 $ (${deKpi.slice(0, 40)})`)
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(700); await p.click('.seg button:has-text("General")'); await p.waitForTimeout(300); await p.selectOption('select[aria-label="Number and date format"]', 'auto'); await p.waitForTimeout(400)
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(800); await p.click('button:has-text("Arrange dashboard")'); await p.waitForTimeout(300)
    await p.locator('.modal .arrange li:has-text("Runway") input[type=checkbox]').uncheck(); await p.click('.modal button:has-text("Done")'); await p.waitForTimeout(400)
    ok((await p.locator('.card:has-text("months to zero")').count()) === 0, 'a dashboard card can be hidden')
    await p.click('button:has-text("Arrange dashboard")'); await p.waitForTimeout(300); await p.click('.modal button[aria-label="Move Goals up"]'); await p.click('.modal button:has-text("Reset to default")'); await p.click('.modal button:has-text("Done")'); await p.waitForTimeout(400)
    ok((await p.locator('.card:has-text("months to zero")').count()) === 1, 'Reset brings the default dashboard back')
    const mf = await p.evaluate(() => fetch('manifest.webmanifest').then(r => r.json())); ok(mf.shortcuts?.length === 4 && mf.shortcuts[0].url.includes('add=1'), 'the installed app offers home-screen shortcuts')
    await p.goto('http://localhost:4173/#/transactions?add=1'); await p.waitForTimeout(900); ok(/Add transaction/.test(await p.locator('.modal').textContent().catch(() => '')), 'the "Add a transaction" shortcut opens the add form'); await p.keyboard.press('Escape'); await p.waitForTimeout(200)
    // 0.24.0: property & vehicles with the quarterly reminder, balance history and balance-on-date, the credit-score trend, moving in from Mint
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(900); ok(/Update the value of 2021 Honda CR-V/.test(await p.locator('main').textContent()), 'the dashboard asks for a new value once a car\'s is a quarter old')
    await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(900); const pv = p.locator('.card:has(.card-head h2:has-text("Property & vehicles"))').first()
    const pvt = await pv.textContent(); ok(/2021 Honda CR-V/.test(pvt) && /update due/.test(pvt) && /Auto loan/.test(pvt) && /Kelley Blue Book/.test(pvt), 'Property & vehicles lists the car with its loan, its source and the update-due flag')
    await pv.locator('button:has-text("Update value")').first().click(); await p.waitForTimeout(300); await p.fill('.modal input[aria-label="Value"]', '21900'); await p.click('.modal button:has-text("Save value")'); await p.waitForTimeout(600)
    const pvt2 = await pv.textContent(); ok(/21,900/.test(pvt2) && !/update due/.test(pvt2), 'typing a new value clears the reminder')
    await pv.locator('button:has-text("History")').first().click(); await p.waitForTimeout(700); const hm = await p.locator('.modal').textContent()
    ok(/Balance history — 2021 Honda CR-V/.test(hm) && /typed value/.test(hm) && /26,900/.test(hm) && (await p.locator('.modal .js-plotly-plot').count()) === 1, 'an asset\'s history keeps every value it has had')
    await p.click('.modal button:has-text("Done")'); await p.waitForTimeout(200)
    await p.click('button[aria-label="Balance history for Huntington Checking"]'); await p.waitForTimeout(700); await p.fill('.modal input[aria-label="Balance on date"]', '2020-01-01'); await p.waitForTimeout(300)
    ok(/today's balance with later transactions undone|last recorded/.test(await p.locator('.modal [data-testid="balance-on"]').textContent()), 'any account shows its balance on a past date'); await p.click('.modal button:has-text("Done")'); await p.waitForTimeout(200)
    await p.goto('http://localhost:4173/#/debts'); await p.waitForTimeout(900); const cs = await p.locator('main').textContent()
    ok(/Your score/.test(cs) && /716/.test(cs) && /\+4 since/.test(cs) && /Sam/.test(cs) && /never pulls your credit/.test(cs), 'Debts shows the credit-score trend per person, compared like with like')
    await p.fill('input[aria-label="Score"]', '731'); await p.click('button:has-text("Save score")'); await p.waitForTimeout(500); ok(/731/.test(await p.locator('.kpis').first().textContent().catch(() => '')) || /731 Good|731/.test(await p.locator('main').textContent()), 'a new score is saved and becomes the latest')
    await p.goto('http://localhost:4173/#/connections'); await p.waitForTimeout(800)
    const mint = ['"Date","Description","Original Description","Amount","Transaction Type","Category","Account Name","Labels","Notes"', '"09/14/2024","Kroger","KROGER","61.20","debit","Groceries","Old Checking","",""', '"09/13/2024","Paycheck","ACME","1500.00","credit","Paycheck","Old Checking","",""', '"09/12/2024","Payment","PAYMENT","200.00","debit","Credit Card Payment","Old Checking","",""', '"09/12/2024","Payment","PAYMENT","200.00","credit","Credit Card Payment","Old Visa","",""', '"09/10/2024","Shell","SHELL","40.00","debit","Gas & Fuel","Old Visa","",""'].join('\n')
    await p.setInputFiles('input[aria-label="Export file from Mint, YNAB, Quicken or Monarch"]', { name: 'transactions.csv', mimeType: 'text/csv', buffer: Buffer.from(mint) }); await p.waitForTimeout(600)
    const mg = await p.locator('.card:has-text("Move from Mint")').first().textContent(); ok(/Mint/.test(mg) && /Willbeadded4/.test(mg.replace(/\s+/g, '')) && /Transferspaired1/.test(mg.replace(/\s+/g, '')), 'a Mint export is recognized: 5 rows, the card payment paired into one transfer')
    await p.click('button:has-text("Import 4 transactions")'); await p.waitForTimeout(1200); const mg2 = await p.locator('.card:has-text("Move from Mint")').first().textContent()
    ok(/4 transactions added across 2 accounts/.test(mg2) && /start at a zero balance/.test(mg2), 'importing creates the two accounts and adds the history')
    await p.click('button:has-text("Import another file")'); await p.waitForTimeout(300); await p.setInputFiles('input[aria-label="Export file from Mint, YNAB, Quicken or Monarch"]', { name: 'transactions.csv', mimeType: 'text/csv', buffer: Buffer.from(mint) }); await p.waitForTimeout(600)
    ok(/Alreadyhere4/.test((await p.locator('.card:has-text("Move from Mint")').first().textContent()).replace(/\s+/g, '')), 'the same file again adds nothing'); await p.click('.card:has-text("Move from Mint") button:has-text("Cancel")').catch(() => {})
    // 0.24.1: the guide — a ? beside every card heading opens help at that card; one search across all help; the Help Center
    await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(900)
    ok((await p.locator('.cardhelp').count()) >= 8, `every card on Account Balances has a ? (${await p.locator('.cardhelp').count()})`)
    await p.click('button[aria-label="Help: Property & vehicles"]'); await p.waitForTimeout(900)
    const foc = await p.locator('.helpdrawer .g-card.g-focus').textContent().catch(() => '')
    ok(/Property & vehicles/.test(foc) && /Loan-to-value/.test(foc) && /How to use it/.test(foc) && (await p.locator('.helpdrawer .g-card.g-focus[open]').count()) === 1, 'a card\'s ? opens the guide at that card: how to use it and what every number means')
    await p.fill('.helpdrawer input[aria-label="Search all help"]', 'avalanche snowball'); await p.waitForTimeout(400)
    const hits = await p.locator('.helpdrawer .g-hits li').count(); ok(hits > 0, `one search looks through all the help (${hits} results)`)
    await p.locator('.helpdrawer .g-hits button:has(.g-where:text-is("Debt Payoff"))').first().click(); await p.waitForTimeout(1200)
    ok(/#\/debts/.test(p.url()) && (await p.locator('.helpdrawer').count()) === 1 && /Help · Debt Payoff/.test(await p.locator('.helpdrawer h2').textContent()), 'a result on another page goes there with the help still open')
    await p.locator('.helpdrawer .seg button:has-text("Glossary")').click(); await p.waitForTimeout(300); ok((await p.locator('.helpdrawer .g-gloss dt').count()) > 40, 'the glossary lists every term A–Z')
    await p.keyboard.press('Escape'); await p.waitForTimeout(200)
    { const bad = []; for (const path of ['/', '/start', '/forecast', '/insights', '/transactions', '/budget', '/bills', '/income', '/accounts', '/debts', '/connections', '/reconcile', '/email', '/investments', '/tax', '/plan', '/goals', '/protection', '/hardship', '/reports', '/trends', '/settings']) {
      await p.goto('http://localhost:4173/#' + path); await p.waitForTimeout(700); const qs = p.locator('.cardhelp'); const n = await qs.count(); if (!n) { bad.push(path + ' (no ?)'); continue }
      await qs.nth(n - 1).click(); await p.waitForTimeout(500); if ((await p.locator('.helpdrawer .g-card.g-focus').count()) !== 1) bad.push(path + ': ' + await qs.nth(n - 1).getAttribute('aria-label'))
      await p.keyboard.press('Escape'); await p.waitForTimeout(150) }
      ok(!bad.length, 'on every page a card\'s ? finds its own help ' + bad.join(', ')) }
    await p.goto('http://localhost:4173/#/help'); await p.waitForTimeout(1000)
    ok(/Start here/.test(await p.locator('main').textContent()) && (await p.locator('.hc-tile').count()) === 22, 'the Help Center starts with getting started and a tile for every page')
    await p.fill('input[aria-label="Search the Help Center"]', 'sync failed'); await p.waitForTimeout(400); ok((await p.locator('.g-kind.k-faq').count()) > 0, 'Help Center search finds troubleshooting answers')
    await p.fill('input[aria-label="Search the Help Center"]', ''); await p.click('.hc-index button:has-text("Account Balances")'); await p.waitForTimeout(500)
    await p.click('button:has-text("Expand all cards")'); await p.waitForTimeout(300); ok((await p.locator('.hc-main details.g-card[open]').count()) >= 8, 'a page\'s guide in the Help Center opens every card at once')
    await p.click('.hc-index button:has-text("Troubleshooting")'); await p.waitForTimeout(300); ok(/does not match my bank/.test(await p.locator('.hc-main').textContent()), 'troubleshooting answers the common problems')
    await p.goto('http://localhost:4173/#/help?topic=%2Freconcile&card=Statement'); await p.waitForTimeout(900); ok((await p.locator('.hc-main .g-card.g-focus[open]').count()) === 1, 'a link straight to one card of the guide opens it')
    // 0.25.0: deleting a household — type the name, 7 days read-only with a banner every member sees, any owner can cancel
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(900); await p.click('button:has-text("Delete this household…")'); await p.waitForTimeout(400)
    const hhName = (await p.locator('.modal .mhead h2').first().textContent()).replace(/^Delete\s+/, '').replace(/\?\s*$/, '').trim()
    ok(!(await p.locator('.modal button:has-text("Schedule deletion")').isEnabled()), 'deletion stays locked until the name is typed and the box ticked')
    await p.fill('.modal input[aria-label="Type the household\'s name to confirm"]', hhName); await p.check('.modal input[type=checkbox]'); await p.click('.modal button:has-text("Schedule deletion")'); await p.waitForTimeout(900)
    ok(/permanently deleted on/.test(await p.locator('[data-testid="deletion-banner"]').textContent().catch(() => '')), 'a scheduled deletion shows its date to everyone')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(800); ok((await p.locator('.ro').count()) > 0, 'while a deletion is pending the household is read-only')
    await p.click('[data-testid="deletion-banner"] button:has-text("Cancel the deletion")'); await p.waitForTimeout(800); ok((await p.locator('[data-testid="deletion-banner"]').count()) === 0 && (await p.locator('.ro').count()) === 0, 'an owner cancels it from the banner and editing comes back')
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(500)
    // 0.18.0: a review pair renders a router link inside the dialog (this used to crash the page with "basename of null" and look like a hang)
    await p.evaluate(() => { const k = 'wealthpilot.demo'; const j = JSON.parse(localStorage.getItem(k)); const t = j.data.transactions.find(x => x.kind === 'expense' && x.account_id); const a = { ...t, id: 'dup-a-' + Date.now(), external_id: 'sfin:a1', payee: 'Twin Coffee', amount: 4.25, duplicate_of: null, dedupe_ok: false }; const b = { ...a, id: 'dup-b-' + Date.now(), external_id: 'sfin:b1' }; j.data.transactions.push(a, b); localStorage.setItem(k, JSON.stringify(j)) })
    await p.reload(); await p.waitForTimeout(900); await p.click('button:has-text("Review")'); await p.waitForTimeout(400)
    ok(/Needs your decision \(1\)/.test(await p.locator('.modal').textContent()) && (await p.locator('.modal a[href*="focus="]').count()) >= 2, 'a possible duplicate shows in the dialog with links to both rows'); await p.click('.modal button:has-text("Two different transactions")'); await p.waitForTimeout(400)
    ok(/Needs your decision \(0\)/.test(await p.locator('.modal').textContent()), '"Two different transactions" settles the pair'); await p.click('.modal button:has-text("Close")'); await p.waitForTimeout(200)
    // 0.40.0: a payment recorded by hand that the bank shows as its own row nine days later — offered under "not confirmed by the bank", linked with one press
    await p.evaluate(() => { const k = 'wealthpilot.demo'; const j = JSON.parse(localStorage.getItem(k)); const t = j.data.transactions.find(x => x.external_id === 'sfin:a1'); const iso = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)
      const e = { ...t, id: 'loose-e', external_id: null, source: 'manual', status: 'cleared', payee: 'E2E cable bill', amount: 82.4, date: iso(20), dedupe_ok: false, duplicate_of: null }
      j.data.transactions.push(e, { ...t, id: 'loose-b', external_id: 'sfin:loose1', source: 'import', payee: 'CABLE CO 800-555', amount: 82.4, date: iso(11), category_id: null }, { ...t, id: 'loose-n', external_id: 'sfin:loose2', source: 'import', payee: 'Feed marker', amount: 3.33, date: iso(1) }); localStorage.setItem(k, JSON.stringify(j)) })
    await p.reload(); await p.waitForTimeout(900); ok(/recorded not confirmed by the bank/.test(await p.locator('.banner').allTextContents().then(a => a.join(' '))), 'the ledger says a recorded payment has no bank row behind it')
    await p.click('button[data-id="dups"]'); await p.waitForTimeout(400); const looseCard = p.locator('.modal [data-loose="loose-e"]')
    ok((await looseCard.count()) === 1 && /CABLE CO/.test(await looseCard.textContent()) && /the same amount, 9 days later/.test(await looseCard.textContent()), 'the review offers the bank row the entry could be, and says why')
    await looseCard.locator('button', { hasText: 'Same payment' }).click(); await p.waitForTimeout(700)
    ok((await p.locator('.modal [data-loose="loose-e"]').count()) === 0 && await p.evaluate(() => { const j = JSON.parse(localStorage.getItem('wealthpilot.demo')); const e = j.data.transactions.find(x => x.id === 'loose-e'), b = j.data.transactions.find(x => x.id === 'loose-b'); return e.duplicate_of === 'loose-b' && b.kind === 'expense' && !!b.category_id }), '"Same payment" hides the entry behind the bank row, which takes its category')
    await p.click('.modal button:has-text("Close")'); await p.waitForTimeout(200)
    await p.goto('http://localhost:4173/#/connections'); await p.waitForTimeout(500); ok(/Year-to-date coverage \(\d{4}\)/.test(await p.locator('main').textContent()) && /90 days/.test(await p.locator('main').textContent()), 'Bank Connections shows year-to-date coverage per account and month')
    await p.goto('http://localhost:4173/#/settings'); await p.waitForTimeout(500)
    // 0.11.2: email-capture settings live in Settings → General, and dialogs/toasts stay readable in both themes
    await p.click('.seg button:has-text("General")'); await p.waitForTimeout(300)
    ok(/Email capture \(Gmail \/ Outlook\)/.test(await p.locator('main').textContent()), 'Settings → General has the Email capture card')
    await p.click('button:has-text("Open email capture settings")'); await p.waitForTimeout(300)
    ok((await p.locator('.modal details.techsetup:not([open])').count()) === 1 && /never kept/.test(await p.locator('.modal .mbody').textContent()), 'email capture settings lead with plain language; the technical steps are in a closed "Technical setup" section')
    await p.click('.modal summary:has-text("Technical setup")'); await p.waitForTimeout(200)
    ok(await p.locator('.modal :text("Google OAuth client ID")').count() > 0 && await p.locator('.modal :text("Application (client) ID")').count() > 0, 'the card opens the Gmail and Outlook client-ID fields')
    const contrast = async () => p.evaluate(() => { const rgb = c => c.match(/[\d.]+/g).map(Number); const L = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b) }
      const one = el => { const cs = getComputedStyle(el); const a = L(rgb(cs.color)), b = L(rgb(cs.backgroundColor)); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05) }
      document.body.insertAdjacentHTML('beforeend', '<div id="_t" class="toasts"><div class="toast">x</div><div class="toast err">x</div></div><div id="_b"><div class="banner">x</div><div class="msg warn">x</div><div class="msg crit">x</div></div>')
      const r = [...document.querySelectorAll('#_t .toast, #_b > div, .modal')].map(one); document.getElementById('_t').remove(); document.getElementById('_b').remove(); return Math.min(...r) })
    const cLight = await contrast(); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark' }); const cDark = await contrast(); await p.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    ok(cLight >= 4.5 && cDark >= 4.5, `dialog, toast, banner and message text meet 4.5:1 in light (${cLight.toFixed(1)}) and dark (${cDark.toFixed(1)})`)
    await p.click('.modal button:has-text("Cancel")'); await p.waitForTimeout(200)
    // 0.25.1: a cleared required date or a negative amount is refused and the page keeps working; Enter saves; a confirmation opened from
    // a dialog returns to it as it was; Skip to content stays on the page
    const demo = () => p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data)
    await p.goto('http://localhost:4173/#/transactions'); await p.waitForTimeout(700); await p.click('.slicer:has(.l:text-is("Range")) button:text-is("All")'); await p.waitForTimeout(300)
    const dIn = p.locator('table.tbl tbody tr').first().locator('input[type=date]'); const d0 = await dIn.inputValue(); await dIn.focus(); await dIn.evaluate(el => { el.value = '' }); await p.click('h1'); await p.waitForTimeout(400)
    ok(await p.locator('table.tbl tbody tr').first().locator('input[type=date]').inputValue() === d0 && (await demo()).transactions.every(t => !!t.date) && (await p.locator('h1').first().textContent()) === 'Transactions', 'clearing a transaction date puts the date back, saves nothing and the page keeps working')
    const amtIn = p.locator('table.tbl tbody tr').first().locator('input[aria-label="Amount"]'); const a0 = await amtIn.inputValue(); await amtIn.fill('-25'); await amtIn.press('Tab'); await p.waitForTimeout(300)
    ok(await p.locator('table.tbl tbody tr').first().locator('input[aria-label="Amount"]').inputValue() === a0 && (await demo()).transactions.every(t => t.amount >= 0) && /cannot be negative/.test(await p.locator('.toasts').textContent()), 'a negative ledger amount is refused with a message')
    const nE = (await demo()).transactions.length
    await p.click('text=+ Add transaction'); await p.waitForTimeout(300); await p.fill('input[placeholder="0.00"]', 'abc'); await p.press('input[placeholder="0.00"]', 'Enter'); await p.waitForTimeout(200)
    ok((await p.locator('.modal').count()) === 1 && /is not an amount/.test(await p.locator('.modal .field-err').textContent().catch(() => '')), 'Add transaction says why "abc" cannot be saved and stays open')
    await p.fill('input[placeholder="0.00"]', '7.25'); await p.press('input[placeholder="0.00"]', 'Enter'); await p.waitForTimeout(600)
    ok((await p.locator('.modal').count()) === 0 && (await demo()).transactions.length === nE + 1, 'Enter in Add transaction saves it')
    await p.locator('button[aria-label="3 comments"]').first().click(); await p.waitForTimeout(300); await p.fill('#wp-comment', 'unsent reply')
    await p.locator('.modal button[aria-label="Delete comment"]').first().click(); await p.waitForTimeout(300)
    ok((await p.locator('.modal').count()) === 2 && (await p.locator('.modal[role=alertdialog][aria-modal=true]').count()) === 1, 'a confirmation opens on top of the comments dialog')
    await p.click('.modal[role=alertdialog] button:has-text("Cancel")'); await p.waitForTimeout(300)
    ok((await p.locator('.modal').count()) === 1 && await p.inputValue('#wp-comment') === 'unsent reply', 'cancelling it returns to the comments with the unsent reply still there')
    await p.keyboard.press('Escape'); await p.waitForTimeout(200)
    await p.goto('http://localhost:4173/#/budget'); await p.reload(); await p.waitForTimeout(1200); await p.keyboard.press('Tab')
    ok(await p.evaluate(() => !!document.activeElement && document.activeElement.classList.contains('skip')), 'on a freshly opened page the first Tab stop is Skip to content')
    await p.keyboard.press('Enter'); await p.waitForTimeout(300)
    ok(/#\/budget$/.test(p.url()) && await p.evaluate(() => document.activeElement && document.activeElement.id) === 'main', 'Skip to content moves focus to the page without leaving it')
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(500)
    // 0.19.0: accessibility gate — axe-core WCAG 2.0/2.1 A + AA on eight pages; any serious or critical violation fails the run
    const axeSrc = readFileSync(fileURLToPath(new URL('../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8')
    for (const route of ['/', '/transactions', '/budget', '/reports', '/plan', '/debts', '/investments', '/income', '/protection', '/settings']) {
      await p.goto('http://localhost:4173/#' + route); await p.waitForTimeout(900); await p.evaluate(axeSrc)
      const res = await p.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] }))
      const bad = res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
      ok(bad.length === 0, `axe: no serious/critical WCAG violations on ${route}` + (bad.length ? ' — ' + bad.map(v => `${v.id} (${v.nodes.length}: ${v.nodes.slice(0, 3).map(n => n.target[0]).join(' | ')})`).join('; ') : ''))
    }
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(500)
    const tickBefore = await p.evaluate(() => getComputedStyle(document.querySelector('.js-plotly-plot .ytick text')).fill)
    await p.click('.asof button[aria-label^="Theme"]'); await p.waitForTimeout(900); ok(await p.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark mode toggles (system → dark)'); await p.screenshot({ path: 'e2e/shots/1400_dark.png', fullPage: false })
    const tickAfter = await p.evaluate(() => getComputedStyle(document.querySelector('.js-plotly-plot .ytick text')).fill); ok(tickBefore !== tickAfter, 'charts redraw in the new theme\'s colours when the theme changes (axis text ' + tickBefore + ' → ' + tickAfter + ')')
    await p.goBack(); await p.waitForTimeout(500); ok((await p.locator('h1').first().textContent()) === 'Settings', 'browser back returns to the previous page')
    // 0.28.0: an account can be left out of the figures and brought back — nothing is deleted either way
    { await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(900)
      const cash = async () => (await p.locator('.kpis .kpi').first().textContent()).replace(/\s+/g, ' '); const st = () => p.evaluate(() => { const d = JSON.parse(localStorage.getItem('wealthpilot.demo')).data; return { off: d.accounts.filter(a => a.excluded).map(a => a.name).join(), n: d.accounts.length, tx: d.transactions.length } })
      const c0 = await cash(), s0 = await st()
      await p.locator('input[aria-label^="Ally Savings is counted"]').first().click(); await p.waitForTimeout(300); const ask = (await p.locator('.modal').last().textContent()) || ''; await p.click('.modal button:has-text("Leave it out")'); await p.waitForTimeout(1200)
      const c1 = await cash(), s1 = await st(); const card = p.locator('.card:has-text("Left out of your figures")')
      ok(/Nothing is deleted/.test(ask) && s1.off === 'Ally Savings' && s1.n === s0.n && s1.tx === s0.tx && c1 !== c0, `leaving an account out keeps every row and changes the figures (${c0} → ${c1})`)
      ok((await card.count()) === 1 && /Ally Savings/.test(await card.textContent()) && (await p.locator('input[aria-label^="Ally Savings is counted"]').count()) === 0, 'it moves to "Left out of your figures" and leaves the account tables')
      await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(900); const tick = (await p.locator('.ticker').count()) ? await p.locator('.ticker').textContent() : ''; const dash = await p.locator('#main').textContent()
      ok(!/Ally Savings/.test(tick || '') && !/Ally Savings/.test(dash || ''), 'the dashboard no longer shows or counts it')
      await p.goto('http://localhost:4173/#/accounts'); await p.waitForTimeout(900); await p.locator('input[aria-label^="Ally Savings is left out"]').click(); await p.waitForTimeout(1200)
      const c2 = await cash(), s2 = await st(); ok(c2 === c0 && s2.off === '' && s2.tx === s0.tx && (await p.locator('.card:has-text("Left out of your figures")').count()) === 0, `ticking it again brings everything back (${c2})`)
      // the same account listed twice folds into one: the dashboard points at it, Merge keeps one copy
      for (let i = 0; i < 2; i++) { await p.click('button:has-text("+ Credit card")'); await p.waitForTimeout(700); const nameBox = (await p.evaluateHandle(() => [...document.querySelectorAll('input[aria-label="Account"]')].filter(i => i.value === 'New card').pop())).asElement(); await nameBox.fill('Twin Card'); await nameBox.evaluate(e => e.blur()); await p.waitForTimeout(700) }
      const tw = p.locator('.card:has-text("Listed more than once")'); ok((await tw.count()) === 1 && /Twin Card/.test(await tw.textContent()) && (await st()).n === s0.n + 2, 'an account on file twice is listed under "Listed more than once"')
      await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(900); await p.locator('.alist a:has-text("listed more than once")').click(); await p.waitForTimeout(1200)
      ok(await p.evaluate(() => location.hash === '#/accounts?focus=twins' && !!document.querySelector('[data-id="twins"].focus-hit')), 'the dashboard notice opens the repeated accounts and marks them')
      await p.locator('button:has-text("Merge into one")').first().click(); await p.waitForTimeout(300); await p.click('.modal button:has-text("Merge into one")'); await p.waitForTimeout(1300)
      const s3 = await st(); const left = await p.evaluate(() => JSON.parse(localStorage.getItem('wealthpilot.demo')).data.accounts.filter(a => a.name === 'Twin Card').length)
      ok(s3.n === s0.n + 1 && left === 1 && (await p.locator('.card:has-text("Listed more than once")').count()) === 0, `Merge into one leaves a single copy (${left})`) }
  }
  ok(!errors.length, `${W}: no page errors ${errors.slice(0, 3).join(' | ')}`); await p.close()
}
// 0.11.1: a password-reset link must open the "choose a new password" screen, never sign straight in (an unusable token shows the expired-link message)
{ const rp = await b.newPage(); await rp.goto('http://localhost:4173/#access_token=not-a-real-token&refresh_token=x&expires_in=3600&token_type=bearer&type=recovery'); await rp.waitForSelector('text=/reset link has expired|Choose a new password/', { timeout: 8000 }).catch(() => {})
  const rt = await rp.locator('body').textContent(); ok(/reset link has expired|Choose a new password/.test(rt) && !/Dashboard/.test(rt), 'a password-reset link opens the reset screen instead of signing in'); await rp.close() }
// 0.20.1: a page file missing after a deploy (a tab opened before the release) reloads the tab once to the new version instead of showing "Something went wrong"
{ const sp = await b.newPage(); await sp.goto('http://localhost:4173/'); await sp.waitForTimeout(800); await sp.click('text=Open the offline demo'); await sp.waitForTimeout(1200)
  let hits = 0; await sp.route(/\/assets\/Insights-[^/]+\.js$/, r => { hits++; return hits === 1 ? r.fulfill({ status: 404, contentType: 'text/html', body: 'gone' }) : r.continue() })
  await sp.goto('http://localhost:4173/#/insights'); await sp.waitForTimeout(3500)
  const h = await sp.locator('h1').first().textContent().catch(() => ''); const body = await sp.locator('body').textContent()
  ok(hits >= 2 && h === 'Spending Intelligence' && !/Something went wrong/.test(body), `a missing page file after a deploy reloads once and the page opens (requests ${hits}, heading "${h}")`); await sp.close() }
// 0.23.0: phones — swipe a ledger card left to categorize it
{ const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const mp = await ctx.newPage()
  await mp.goto('http://localhost:4173/'); await mp.waitForTimeout(700); await mp.evaluate(() => localStorage.clear()); await mp.reload(); await mp.waitForTimeout(600); await mp.click('text=Open the offline demo'); await mp.waitForTimeout(1200)
  await mp.goto('http://localhost:4173/#/help?topic=%2Faccounts'); await mp.waitForTimeout(900); ok((await mp.evaluate(() => document.documentElement.scrollWidth)) <= 392 && await mp.locator('select[aria-label="Help topic"]').isVisible(), 'the Help Center fits a phone, with a topic picker in place of the index')
  await mp.goto('http://localhost:4173/#/transactions'); await mp.waitForTimeout(1000)
  const swiped = await mp.evaluate(() => { const el = [...document.querySelectorAll('.stack .card')].find(c => c.querySelector('select[aria-label="Type"]')?.value === 'expense'); if (!el) return false; const r = el.getBoundingClientRect()
    const fire = (type, x) => { const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: r.top + 30 }); el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true })) }
    fire('touchstart', r.right - 20); fire('touchend', r.left + 20); return true })
  await mp.waitForTimeout(500); ok(swiped && /Categorize ·/.test(await mp.locator('.modal').textContent().catch(() => '')) && (await mp.locator('.modal .quickcats button').count()) >= 3, 'swiping a ledger card left opens one-tap categories')
  await mp.locator('.modal .quickcats button').first().click(); await mp.waitForTimeout(500); ok((await mp.locator('.modal').count()) === 0, 'one tap files it'); await ctx.close() }
// 0.23.0: empty-state audit — a household with nothing in it renders every page with guidance, no errors and no NaN / undefined / Invalid Date
{ const ep = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = []; ep.on('pageerror', e => errs.push(e.message))
  await ep.goto('http://localhost:4173/'); await ep.waitForTimeout(600)
  await ep.evaluate(() => { localStorage.clear(); localStorage.setItem('wealthpilot.demo', JSON.stringify({ household: { id: 'demo-household', name: 'Empty household', currency: 'USD', settings: {} }, data: {} })) })
  await ep.reload(); await ep.waitForTimeout(600); await ep.click('text=Open the offline demo'); await ep.waitForTimeout(1000)
  ok(/Get set up/.test(await ep.locator('main').textContent()) && /0 of 7 steps/.test(await ep.locator('main').textContent()), 'an empty household sees the getting-started checklist')
  const badPages = []
  for (const path of ['/', '/start', '/forecast', '/insights', '/transactions', '/budget', '/bills', '/income', '/accounts', '/debts', '/connections', '/reconcile', '/email', '/investments', '/tax', '/plan', '/goals', '/protection', '/hardship', '/reports', '/trends', '/settings']) {
    await ep.goto('http://localhost:4173/#' + path); await ep.waitForTimeout(700); const txt = await ep.locator('main').textContent().catch(() => '')
    if (/NaN|undefined|Infinity|Invalid Date|\[object Object\]/.test(txt) || /Something went wrong/.test(await ep.locator('body').textContent())) badPages.push(path) }
  ok(!badPages.length && !errs.length, `every page renders for an empty household${badPages.length ? ' — bad: ' + badPages.join(', ') : ''}${errs.length ? ' — errors: ' + errs.slice(0, 2).join(' | ') : ''}`)
  await ep.close() }
// 0.29.0: testers — an invite link opens the public Try page, the demo goes to Start here, and the Feedback dialog sends what was typed.
// The send is caught here and answered locally: the smoke build points at production, and a test note must never land there.
for (const W of [390, 1400]) {
  const tp = await b.newPage({ viewport: { width: W, height: W === 390 ? 844 : 950 } }); const errs = []; tp.on('pageerror', e => errs.push(e.message))
  let sent = null; await tp.route('**/rest/v1/rpc/submit_feedback', r => { sent = JSON.parse(r.request().postData() || '{}'); return r.fulfill({ status: 200, contentType: 'application/json', body: '"00000000-0000-4000-8000-000000000001"' }) })
  await tp.goto('http://localhost:4173/'); await tp.waitForTimeout(600); await tp.evaluate(() => localStorage.clear())
  await tp.goto('http://localhost:4173/#/try?t=church'); await tp.waitForTimeout(900)
  const tsw = await tp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ok(await tp.locator('[data-testid="try-page"]').count() === 1 && await tp.evaluate(() => localStorage.getItem('cresari.tester')) === 'church' && tsw <= 1, `${W}: an invite link opens the Try page without signing in, remembers the invite code and fits the screen (${tsw}px)`)
  await tp.screenshot({ path: `e2e/shots/${W}_try.png`, fullPage: true })
  await tp.click('button:has-text("Open the demo")'); await tp.waitForTimeout(1400)
  const sh = await tp.locator('h1').first().textContent(), ssw = await tp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ok(await tp.evaluate(() => location.hash) === '#/start' && sh === 'Start here' && (await tp.locator('[id^="start-"]').count()) >= 8 && ssw <= 1, `${W}: Open the demo goes to Start here with every setup step (${sh}, ${ssw}px)`)
  await tp.screenshot({ path: `e2e/shots/${W}_start.png`, fullPage: true })
  await tp.click('button:has-text("Go to step")'); await tp.waitForTimeout(600)
  ok(await tp.evaluate(() => location.hash) === '#/start' && await tp.locator('h1').first().textContent() === 'Start here', `${W}: Go to step scrolls to the step and stays on Start here`)
  await tp.goto('http://localhost:4173/#/budget'); await tp.waitForTimeout(900)
  await tp.locator('[data-testid="feedback-icon"]:visible, [data-testid="feedback-btn"]:visible').first().click(); await tp.waitForTimeout(300)
  await tp.click('.modal button:has-text("Send feedback")'); await tp.waitForTimeout(200)
  ok(/few words/.test(await tp.locator('.modal [role="alert"]').textContent().catch(() => '')) && sent === null, `${W}: an empty note is stopped before it is sent`)
  await tp.fill('#fb-msg', 'Smoke test note'); await tp.screenshot({ path: `e2e/shots/${W}_feedback.png` }); await tp.click('.modal button:has-text("Send feedback")'); await tp.waitForTimeout(800)
  ok(sent?.p_message === 'Smoke test note' && sent.p_tester === 'church' && sent.p_demo === true && sent.p_page === '/budget' && /Thank you/.test(await tp.locator('.modal').textContent().catch(() => '')), `${W}: the note goes out with the invite code and the page it came from (${sent?.p_page})`)
  await tp.keyboard.press('Escape'); await tp.goto('http://localhost:4173/#/feedback'); await tp.waitForTimeout(800)
  const fh = await tp.locator('h1').first().textContent()
  ok(fh === 'Dashboard' && (await tp.locator('a[href="#/feedback"]').count()) === 0, `${W}: Feedback & testers is out of the menu in the demo, and its address opens the Dashboard (${fh})`)
  // Spending Intelligence: Subscriptions & recurring charges is as tall as Merchants beside it, and its chart reaches the bottom edge
  if (W === 1400) { await tp.goto('http://localhost:4173/#/insights'); await tp.locator('.subs-card .subs-chart svg.main-svg').first().waitFor({ timeout: 15000 }).catch(() => {}); await tp.waitForTimeout(300)   // Plotly drawn, then one resize pass
    const g = await tp.evaluate(() => { const c = document.querySelector('.card.subs-card'), ch = c?.querySelector('.subs-chart'), m = [...document.querySelectorAll('.card')].find(x => x.querySelector('h2')?.textContent?.includes('Merchants')); if (!c || !ch || !m) return null
      const parts = [...c.querySelectorAll('.subs-part')].map(x => Math.round(x.getBoundingClientRect().height)), cb = c.getBoundingClientRect(), hb = ch.getBoundingClientRect(), mb = m.getBoundingClientRect()
      return { same: Math.abs(cb.height - mb.height) < 2, parts, equal: parts.length >= 2 && Math.max(...parts) - Math.min(...parts) <= 2, gap: Math.round(cb.bottom - hb.bottom) } })
    ok(!!g && g.same && g.equal && g.gap >= 0 && g.gap <= 30, `Subscriptions & recurring charges is as tall as Merchants and split into equal parts, the chart at the bottom (${g?.parts?.join('/')}px, gap ${g?.gap}px)`)
    await tp.goto('http://localhost:4173/#/bills'); await tp.locator('.cash-day-card svg.main-svg').first().waitFor({ timeout: 15000 }).catch(() => {}); await tp.waitForTimeout(300)
    const cd = await tp.evaluate(() => { const c = document.querySelector('.card.cash-day-card'), ch = c?.querySelector('.cash-day-chart'), n = [...document.querySelectorAll('.card')].find(x => x.querySelector('h2')?.textContent?.includes('Coming up')); if (!c || !ch || !n) return null
      const cb = c.getBoundingClientRect(); return { same: Math.abs(cb.height - n.getBoundingClientRect().height) < 2, gap: Math.round(cb.bottom - ch.getBoundingClientRect().bottom) } })
    ok(!!cd && cd.same && cd.gap >= 0 && cd.gap <= 30, `Cash needed by day fills its card, the chart down to the bottom edge (gap ${cd?.gap}px)`) }
  // from the demo, back on the invitation: Create my account leaves the demo for the sign-up form
  await tp.goto('http://localhost:4173/#/try'); await tp.click('button:has-text("Create my account")'); await tp.locator('h2:has-text("Create account")').waitFor({ timeout: 10000 }).catch(() => {})
  ok((await tp.locator('h2:has-text("Create account")').count()) === 1 && await tp.evaluate(() => !localStorage.getItem('wealthpilot.mode')), `${W}: someone in the demo can go on to create an account from the invitation`)
  ok(!errs.length, `${W}: no page errors on the tester pages ${errs.slice(0, 2).join(' | ')}`); await tp.close()
}
// 0.39.4: a release is stored whole when it installs, so the app opens offline straight after an update. (The app registers its service
// worker only over https; here it is registered by hand on localhost, where browsers allow one.)
{ const octx = await b.newContext(); const op = await octx.newPage(); const lost = []; op.on('requestfailed', r => lost.push(r.url().replace('http://localhost:4173/', '')))
  try {
    await op.goto('http://localhost:4173/'); await op.evaluate(() => navigator.serviceWorker.register('./sw.js'))
    // a failed install never becomes ready, so the wait has an end: 20 seconds, then it is a failed check, not a hung run
    const ready = await op.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(r => setTimeout(() => r(false), 20000))]))
    ok(ready, 'the service worker installs')
    if (ready) {
      const st = await op.evaluate(async () => { const list = await (await fetch('./asset-manifest.json')).json(); const name = (await caches.keys())[0]; const c = await caches.open(name)
        const missing = []; for (const u of list) if (!(await c.match(new URL(u, location.href).href))) missing.push(u); return { n: list.length, missing, name } })
      ok(st.n > 20 && !st.missing.length, `the build lists every file (${st.n}) and installing stores them all in ${st.name} ${st.missing.slice(0, 3).join(' ')}`)
      await op.reload(); await op.waitForTimeout(600); lost.length = 0; await octx.setOffline(true); await op.reload().catch(() => {})
      let up = true; try { await op.waitForSelector('text=Open the offline demo', { timeout: 8000 }) } catch { up = false }
      ok(up && !lost.length, `with no connection the app still opens, and nothing it asks for is missing ${[...new Set(lost)].slice(0, 3).join(' ')}`)
      if (up) { await op.click('text=Open the offline demo'); await op.waitForTimeout(900); await op.goto('http://localhost:4173/#/investments').catch(() => {})
        // a card only the Investments page draws — the page title alone is there before the page's own script has loaded
        let page2 = true; try { await op.waitForSelector('[data-inv=accounts]', { timeout: 8000 }) } catch { page2 = false }
        ok(page2 && !lost.length, `and a page not opened before loads offline too ${[...new Set(lost)].slice(0, 3).join(' ')}`) } }
  } catch (e) { ok(false, 'the offline check ran to the end: ' + (e?.message || e)) }
  finally { await octx.close() } }
console.log('smoke fails', F); await b.close(); srv.close()
process.exit(F ? 1 : 0)   // a failed check fails CI (before 0.25.0's follow-up it only printed the count)
