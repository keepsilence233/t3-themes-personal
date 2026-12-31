import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { test } from 'node:test'

// Reuse the gallery's browser test dependency when the two repos are siblings.
const require = createRequire(import.meta.url)
const { chromium } = require(require.resolve('playwright', {
  paths: [import.meta.dirname, resolve(import.meta.dirname, '../../../t3-themes')],
}))
const css = JSON.parse(readFileSync(new URL('../../themes/t3-macos-liquid.json', import.meta.url), 'utf8')).css

// T3 paints the ticks outside the scroller and portals the buttons inside it.
// Move the mouse to the painted tick. Targeting the button would hide a broken offset.
test('timeline hit area follows the tick as the details inset changes', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1465, height: 974 } })
  await page.setContent(`<!doctype html>
    <style>
      body { margin: 0 }
      [data-assistant-citation-viewport] { position: relative; container-type: size; height: 700px }
      .messages-timeline-scroll {
        --pad: .75rem;
        height: 100%; overflow: auto;
        padding-inline: calc(var(--pad) + var(--chat-lane-inset-start)) calc(var(--pad) + var(--chat-lane-inset-end));
      }
      @media (min-width: 640px) { .messages-timeline-scroll { --pad: 3rem } }
      .sticky { pointer-events: none; position: sticky; bottom: 0; height: 0 }
      [data-testid="timeline-minimap"] {
        position: absolute; bottom: 0; height: 100cqh;
        left: calc(50% - 50cqw + (var(--chat-lane-inset-end) - var(--chat-lane-inset-start)) / 2);
      }
      button, [data-minimap-strip] { position: absolute; left: 32px; top: 50% }
      button { pointer-events: auto; width: 16px; height: 112px; transform: translateY(-50%) }
      [data-minimap-strip] { width: 8px; height: 2px; background: currentColor; pointer-events: none }
    </style>
    <div data-chat-canvas><div data-workspace-area="conversation"><div data-assistant-citation-viewport>
      <div class="messages-timeline-scroll">
        <div class="chat-markdown" style="height: 1400px"></div>
        <div class="sticky pointer-events-none"><div data-testid="timeline-minimap"><button></button></div></div>
      </div>
      <span data-minimap-strip></span>
    </div></div></div>`)
  await page.addStyleTag({ content: css })
  const tick = page.locator('[data-minimap-strip]')
  const hit = page.locator('[data-testid="timeline-minimap"] button')
  await hit.evaluate((el: HTMLElement) => {
    el.addEventListener('click', () => el.toggleAttribute('data-clicked'))
  })
  const cases = [
    [1465, '0px', '276px'], [1465, '0px', '0px'], [1465, '0px', '276px'],
    [1465, '18px', '25%'], [640, '0px', 'calc(30% - 8px)'], [560, '0px', '0px'],
  ] as const
  for (const [width, start, end] of cases) {
    await page.setViewportSize({ width, height: 974 })
    await page.mouse.move(width / 2, 100)
    await page.locator('[data-chat-canvas]').evaluate((el: HTMLElement, v: { start: string, end: string }) => {
      el.style.setProperty('--chat-lane-inset-start', v.start)
      el.style.setProperty('--chat-lane-inset-end', v.end)
    }, { start, end })
    const inset = [width, start, end].join(' / ')
    const a = await tick.boundingBox()
    const b = await hit.boundingBox()
    assert.ok(a && b && Math.abs(a.x - b.x) < 1, `inset ${inset}, tick ${a?.x}, button ${b?.x}`)
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    assert.ok(await hit.evaluate((el: Element) => el.matches(':hover')), inset)
    await page.mouse.down()
    assert.ok(await hit.evaluate((el: Element) => el.matches(':active')), inset)
    const previous = await hit.getAttribute('data-clicked')
    await page.mouse.up()
    assert.notEqual(await hit.getAttribute('data-clicked'), previous, inset)
    const inherited = await page.locator('.chat-markdown').evaluate((el: Element) =>
      getComputedStyle(el).getPropertyValue('--chat-lane-inset-end').trim())
    assert.equal(inherited, '0px', 'keep the inset out of message bodies')
  }
})

test('the live status and reply buttons share space without covering the message', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  for (const width of [560, 640, 1465]) {
    await page.setViewportSize({ width, height: 770 })
    for (const body of ['text', '<table style="margin-bottom:16px"><tr><td>table</td></tr></table>']) {
      await page.setContent(`<!doctype html>
        <style>
          :root { --spacing: .25rem }
          .pb-2 { padding-bottom: 8px }
          .pb-4 { padding-bottom: 16px }
          .tabular-nums { margin-top: 6px }
          button { display: block; height: 28px }
          @media (min-width: 40rem) { button { height: 24px } }
          .rows > div { position: absolute; inset-inline: 0; contain: layout style paint }
        </style>
        <div class="legend-list-content-container"><div class="rows">
          <div><div class="messages-timeline-row-frame"><div data-timeline-root>
            <div class="pb-2" data-message-role="assistant"><div style="padding-block:2px">
              <div data-thread-find-text><div class="chat-markdown" data-streaming>${body}</div></div>
            </div></div>
          </div></div></div>
        </div></div>`)
      await page.addStyleTag({ content: css })
      const sizes = await page.evaluate(() => {
        const rows = document.querySelector('.rows')!
        const msg = document.querySelector('[data-message-role]')!
        const text = document.querySelector('.chat-markdown')!
        const live = msg.getBoundingClientRect()
        text.removeAttribute('data-streaming')
        const status = document.createElement('div')
        status.style.top = live.bottom + 'px'
        status.innerHTML = `<div class="messages-timeline-row-frame"><div data-timeline-root>
          <div data-timeline-row-id="live-activity-row" data-timeline-row-kind="thinking" style="height:36px">Thinking</div>
        </div></div>`
        rows.append(status)
        const label = status.querySelector<HTMLElement>('[data-timeline-row-kind]')!
        const rect = label.getBoundingClientRect()
        const visible = status.contains(document.elementFromPoint(rect.x + 4, rect.y + 4))
        const gap = rect.top - text.getBoundingClientRect().bottom
        const thinking = msg.getBoundingClientRect().height + status.getBoundingClientRect().height
        label.style.height = '94px'
        const tall = status.getBoundingClientRect().height
        const unclipped = Math.abs(label.getBoundingClientRect().bottom - status.getBoundingClientRect().bottom) < 1
        status.remove()
        const history = msg.getBoundingClientRect().height
        msg.className = 'pb-4'
        msg.firstElementChild!.insertAdjacentHTML('beforeend', '<div class="tabular-nums"></div>')
        const actions = msg.querySelector('.tabular-nums')!
        actions.innerHTML = '<button>Copy</button>'
        const done = msg.getBoundingClientRect().height
        actions.replaceChildren()
        text.setAttribute('data-streaming', '')
        return { live: live.height, thinking, done, tall, unclipped, history, empty: msg.getBoundingClientRect().height, visible, gap }
      })
      const info = JSON.stringify({ width, body, sizes })
      assert.ok(sizes.visible && sizes.gap >= 0, info)
      assert.ok(sizes.unclipped && sizes.tall > 0, info)
      assert.ok(sizes.history < sizes.live, info)
      assert.equal(sizes.live, sizes.done, info)
      assert.equal(sizes.thinking, sizes.done, info)
      assert.equal(sizes.empty, sizes.done, info)
    }
  }
})

// Seek the transitions, so slow CI frames cannot skip a bad intermediate state.
test('inline details open from the right without resizing the layout or the text', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'no-preference' })
  await page.setContent(`<!doctype html><style>
    aside { position:absolute; top:12px; right:12px; width:300px }
    [data-thread-details-card] { height:694px; overflow:hidden; contain:paint }
    .min-h-0 { width:100%; height:100% }
    button { margin:20px; width:110px }
  </style>`)
  await page.addStyleTag({ content: css })
  for (const mode of ['ready', 'partial', 'focus', 'reduce', 'popover']) {
    await page.emulateMedia({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' })
    const result = await page.evaluate((mode: string) => {
      const panel = document.createElement('aside')
      panel.dataset.threadDetailsPanel = mode === 'popover' ? 'popover' : 'inline'
      panel.dataset.density = 'full'
      panel.innerHTML = `<div data-thread-details-card><div role="presentation" class="size-full min-h-0">
        <div data-slot="scroll-area-viewport">
          <button>Open in Finder</button>
          <div data-thread-details-block-id="relationships"><div data-thread-details-block><span>Lineage</span></div></div>
          <div data-thread-details-block-id="servers"><div data-thread-details-block></div></div>
        </div>
      </div></div>`
      const card = panel.firstElementChild as HTMLElement
      const label = panel.querySelector('button')!
      const servers = panel.querySelector('[data-thread-details-block-id="servers"] > div')!
      if (mode !== 'partial' && mode !== 'focus') servers.append(document.createElement('span'))
      document.body.append(panel)
      const read = () => {
        const r = card.getBoundingClientRect()
        const box = label.getBoundingClientRect()
        const viewport = card.querySelector('[data-slot="scroll-area-viewport"]')!
        const alpha = Number(getComputedStyle(card).opacity) * Number(getComputedStyle(viewport).opacity)
        return { top: r.top, right: r.right, width: r.width, height: r.height, layout: card.offsetWidth,
          alpha, label: box.width, gap: box.left - r.left, hit: getComputedStyle(card).pointerEvents }
      }
      const initial = read()
      if (mode === 'focus') label.focus()
      if (mode === 'partial') servers.append(document.createElement('span'))
      const animations = panel.getAnimations({ subtree: true })
      for (const a of animations) a.pause()
      const frames = [0, 40, 80, 120, 180, 240, 320].map(ms => {
        for (const a of animations) a.currentTime = ms
        return read()
      })
      panel.remove()
      return { initial, frames }
    }, mode)
    const { initial, frames } = result
    const last = frames.at(-1)!
    assert.equal(last.alpha, 1, mode)
    assert.equal(last.width, 300, mode)
    for (const frame of frames) {
      assert.equal(frame.top, last.top, mode)
      assert.equal(frame.right, last.right, mode)
      assert.equal(frame.height, 694, mode)
      assert.equal(frame.layout, 300, mode)
      if (frame.alpha >= .1) {
        assert.ok(frame.gap >= 0, mode)
        assert.ok(Math.abs(frame.label - last.label) < .2, mode)
      }
    }
    if (mode === 'ready' || mode === 'partial') {
      if (mode === 'partial') assert.equal(initial.hit, 'none')
      assert.ok(frames[0].width < 280, mode)
      assert.ok(frames[2].alpha > 0 && frames[2].alpha < 1, mode)
      assert.ok(frames.slice(1).every((f, i) => f.width > frames[i].width && f.alpha >= frames[i].alpha), mode)
    } else {
      assert.ok(frames.every(f => f.width === 300 && f.alpha === 1 && f.hit !== 'none'), mode)
    }
  }
})

test('late side chats fade once without intercepting input or re-opening the card', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'no-preference' })
  await page.setContent(`<!doctype html>
    <style>
      aside { position: absolute; width: 300px }
      [data-thread-details-card] { contain: paint }
    </style>`)
  await page.addStyleTag({ content: css })
  const result = await page.evaluate(() => {
    const panel = document.createElement('aside')
    panel.dataset.threadDetailsPanel = 'inline'
    panel.dataset.density = 'full'
    panel.innerHTML = `<div data-thread-details-card>
      <div data-thread-details-block-id="servers"><div data-thread-details-block><div style="height:280px"></div></div></div>
      <div data-thread-details-block-id="relationships"><div data-thread-details-block><div style="height:150px"></div></div></div>
    </div>`
    document.body.append(panel)
    const card = panel.firstElementChild!
    const group = card.querySelector('[data-thread-details-block-id="relationships"] > div')!
    const finish = () => panel.getAnimations({ subtree: true }).forEach(a => a.finish())
    finish()
    const side = document.createElement('section')
    side.setAttribute('data-thread-side-chats-panel', 'true')
    side.style.height = '87px'
    group.append(side)
    const read = () => {
      const mask = getComputedStyle(card, '::after')
      return { row: Number(getComputedStyle(side).opacity), cover: Number(mask.opacity),
        height: parseFloat(mask.height), hit: mask.pointerEvents, width: card.getBoundingClientRect().width }
    }
    const start = read()
    finish()
    return { start, end: read() }
  })
  assert.equal(result.start.row, 0)
  assert.equal(result.start.cover, 1)
  assert.ok(result.start.height >= 87)
  assert.equal(result.start.hit, 'none')
  assert.equal(result.end.cover, 0)
  assert.equal(result.end.height, 0)
  assert.equal(result.end.row, 1)
  assert.equal(result.start.width, result.end.width)
})

test('the update dialog gives Cancel and Update the same pill shape', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  // The machine list separates the header and footer, unlike a compact alert.
  await page.setContent(`<!doctype html>
    <style>button { --control-radius: 8px; border-radius: var(--control-radius); height: 32px }</style>
    <div data-slot="alert-dialog-popup">
      <div data-slot="alert-dialog-header">Update 1 machine?</div>
      <div><button data-slot="alert-dialog-close" class="border-input">Outside footer</button></div>
      <div data-slot="alert-dialog-footer">
        <p>One running thread will be interrupted.</p>
        <button data-slot="alert-dialog-close" class="border-input">Cancel</button>
        <button data-slot="button" class="bg-primary">Update</button>
      </div>
    </div>`)
  await page.addStyleTag({ content: css })
  const [outside, cancel, update] = await page.locator('button').evaluateAll((buttons: HTMLElement[]) =>
    buttons.map(b => {
      const style = getComputedStyle(b)
      return [style.borderRadius, style.getPropertyValue('--control-radius').trim(), b.offsetHeight]
    }))
  assert.deepEqual(outside, ['8px', '8px', 32])
  assert.deepEqual(update, ['999px', '999px', 32])
  assert.deepEqual(cancel, update)
})

test('a maximized file hides chat but keeps the composer laid out for Quote', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(`<!doctype html>
    <style>[data-chat-column][inert] { width: 0 }</style>
    <div data-chat-column data-chat-column-maximized-away="true" inert>
      <div data-testid="composer-editor" contenteditable="true"></div>
    </div>`)
  await page.addStyleTag({ content: css })
  const column = page.locator('[data-chat-column]')
  const editor = page.getByTestId('composer-editor')
  // Quote writes to the editor before T3 restores the split.
  await editor.evaluate((el: HTMLElement) => { el.textContent = 'SKILL.md L6 to L9' })
  assert.equal(await column.evaluate((el: Element) => getComputedStyle(el).contentVisibility), 'visible')
  assert.equal(await editor.isVisible(), false)
  assert.ok(await editor.evaluate((el: HTMLElement) => el.offsetWidth > 0 && el.offsetHeight > 0))
  await column.evaluate((el: HTMLElement) => {
    el.inert = false
    el.dataset.chatColumnMaximizedAway = 'false'
  })
  assert.equal(await editor.isVisible(), true)
  assert.equal(await editor.innerText(), 'SKILL.md L6 to L9')
})

test('file preview split toolbar aligns as a concentric capsule with circular sibling buttons and transparent inline divider', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(`<!doctype html>
    <style>
      [data-surface-subheader] { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid #ccc }
      [data-slot="group"] { display: inline-flex; box-sizing: border-box }
      button { box-sizing: border-box }
    </style>
    <div data-slot="dialog-popup">
      <div data-preview-panel-mode="inline">
        <div data-right-panel-surface-content>
          <div data-surface-subheader>
            <div data-file-breadcrumbs>SKILL.md</div>
            <div data-slot="group">
              <button data-slot="button" data-toolbar-control class="border-input">Open</button>
              <span data-slot="separator"></span>
              <button data-slot="menu-trigger" data-toolbar-control class="border-input"><svg></svg></button>
            </div>
            <button data-slot="button" class="border-transparent">Wrap</button>
          </div>
        </div>
      </div>
    </div>`)
  await page.addStyleTag({ content: css })
  const metrics = await page.evaluate(() => {
    const subheader = document.querySelector('[data-surface-subheader]')!
    const group = document.querySelector<HTMLElement>('[data-slot="group"]')!
    const open = group.querySelector<HTMLElement>('[data-slot="button"]')!
    const trigger = group.querySelector<HTMLElement>('[data-slot="menu-trigger"]')!
    const sep = group.querySelector<HTMLElement>('[data-slot="separator"]')!
    const wrap = document.querySelector<HTMLElement>('[data-surface-subheader] > button.border-transparent')!
    const restOpacity = Number(getComputedStyle(sep).opacity)
    trigger.setAttribute('data-popup-open', '')
    sep.getAnimations().forEach(a => a.finish())
    const openOpacity = Number(getComputedStyle(sep).opacity)
    return {
      inlineBorder: getComputedStyle(subheader).borderBottomColor,
      groupHeight: group.offsetHeight,
      groupRadius: getComputedStyle(group).borderRadius,
      openHeight: open.offsetHeight,
      triggerHeight: trigger.offsetHeight,
      openRadius: getComputedStyle(open).borderRadius,
      triggerRadius: getComputedStyle(trigger).borderRadius,
      wrapSize: [wrap.offsetWidth, wrap.offsetHeight, getComputedStyle(wrap).borderRadius],
      restOpacity,
      openOpacity,
    }
  })
  assert.equal(metrics.inlineBorder, 'rgba(0, 0, 0, 0)')
  assert.equal(metrics.groupHeight, 26)
  assert.equal(metrics.groupRadius, '999px')
  assert.equal(metrics.openHeight, 22)
  assert.equal(metrics.triggerHeight, 22)
  assert.equal(metrics.openRadius, '999px')
  assert.equal(metrics.triggerRadius, '999px')
  assert.deepEqual(metrics.wrapSize, [26, 26, '999px'])
  assert.equal(metrics.restOpacity, 1)
  assert.equal(metrics.openOpacity, 0)
})

test('closing a floating browser preview does not resize canvas measuring elements', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1412, height: 1007 } })
  await page.setContent(`<!doctype html>
    <style>
      :root { --chat-content-max-width: 72rem; --thread-details-panel-width: 17.5rem; }
      .w-\\(--chat-content-max-width\\) { width: var(--chat-content-max-width); min-width: 40rem; }
      .w-\\(--thread-details-panel-width\\) { width: var(--thread-details-panel-width); }
    </style>
    <div data-chat-canvas>
      <div aria-hidden="true" class="w-(--chat-content-max-width)"></div>
      <div aria-hidden="true" class="w-(--thread-details-panel-width)"></div>
      <div class="pointer-events-none absolute inset-0">
        <section data-preview-mini-player="browser:tab-1"></section>
      </div>
      <aside data-thread-details-panel="inline"></aside>
    </div>`)
  await page.addStyleTag({ content: css })
  const read = () => page.evaluate(() => {
    const chat = document.querySelector('[data-chat-canvas] > .w-\\(--chat-content-max-width\\)')!
    const details = document.querySelector('[data-chat-canvas] > .w-\\(--thread-details-panel-width\\)')!
    return {
      detailsWidth: Number.parseFloat(getComputedStyle(details).width),
      chatMinWidth: Number.parseFloat(getComputedStyle(chat).minWidth),
    }
  })
  const withPreview = await read()
  await page.evaluate(() => document.querySelector('[data-preview-mini-player]')?.remove())
  const withoutPreview = await read()
  assert.deepEqual(withPreview, { detailsWidth: 280, chatMinWidth: 640 })
  assert.deepEqual(withoutPreview, withPreview)
})

test('window-edge scrollers use inset pill scrollbars without leaking width into nested content', async t => {
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.setContent(`<!doctype html>
    <style>
      :root { --app-scrollbar-width: 6px; }
      .messages-timeline-scroll { width: 400px; height: 240px; overflow-y: scroll; scrollbar-gutter: stable both-edges; }
      .legend-list-content-container { height: 1200px; }
      [data-settings-page-scroll] { width: 400px; height: 240px; overflow-y: scroll; }
      [data-settings-page-scroll] > div { height: 1200px; }
    </style>
    <div class="messages-timeline-scroll">
      <div class="legend-list-content-container"><pre class="code"></pre></div>
    </div>
    <div data-settings-page-scroll><div></div></div>`)
  await page.addStyleTag({ content: css })
  const metrics = await page.evaluate(() => {
    const timeline = document.querySelector<HTMLElement>('.messages-timeline-scroll')!
    const list = timeline.querySelector<HTMLElement>('.legend-list-content-container')!
    const code = list.querySelector<HTMLElement>('.code')!
    const settings = document.querySelector<HTMLElement>('[data-settings-page-scroll]')!
    const settingsBody = settings.firstElementChild as HTMLElement
    const track = getComputedStyle(timeline, '::-webkit-scrollbar-track')
    const thumb = getComputedStyle(timeline, '::-webkit-scrollbar-thumb')
    return {
      timelineGutter: (timeline.offsetWidth - timeline.clientWidth) / 2,
      timelineSbVar: getComputedStyle(timeline).getPropertyValue('--app-scrollbar-width').trim(),
      codeSbVar: getComputedStyle(code).getPropertyValue('--app-scrollbar-width').trim(),
      settingsSbVar: getComputedStyle(settings).getPropertyValue('--app-scrollbar-width').trim(),
      settingsBodySbVar: getComputedStyle(settingsBody).getPropertyValue('--app-scrollbar-width').trim(),
      trackMarginBottom: Number.parseFloat(track.marginBottom),
      thumbBorderRight: Number.parseFloat(thumb.borderRightWidth),
      thumbRadius: thumb.borderRadius,
      thumbClip: thumb.backgroundClip,
      thumbBg: thumb.backgroundColor,
    }
  })
  assert.equal(metrics.timelineGutter, 12)
  assert.equal(metrics.timelineSbVar, '12px')
  assert.equal(metrics.codeSbVar, '6px')
  assert.equal(metrics.settingsSbVar, '12px')
  assert.equal(metrics.settingsBodySbVar, '6px')
  assert.equal(metrics.trackMarginBottom, 10)
  assert.equal(metrics.thumbBorderRight, 3)
  assert.equal(metrics.thumbRadius, '999px')
  assert.equal(metrics.thumbClip, 'content-box')
  assert.equal(metrics.thumbBg, 'rgba(0, 0, 0, 0.42)')
  await page.emulateMedia({ contrast: 'more' })
  const hcBg = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.messages-timeline-scroll')!, '::-webkit-scrollbar-thumb').backgroundColor)
  assert.equal(hcBg, 'rgba(0, 0, 0, 0.56)')
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  const hcDarkBg = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.messages-timeline-scroll')!, '::-webkit-scrollbar-thumb').backgroundColor)
  assert.equal(hcDarkBg, 'rgba(255, 255, 255, 0.58)')
  await page.emulateMedia({ contrast: 'no-preference' })
  const darkBg = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.messages-timeline-scroll')!, '::-webkit-scrollbar-thumb').backgroundColor)
  assert.equal(darkBg, 'rgba(255, 255, 255, 0.42)')
})
