/**
 * 界面快照：驱动真实应用走到每个主要界面，逐个截窗口，存进 docs/snapshots/。
 *
 * 为什么用「截窗口」而不是 CDP 截图：插件页是独立的 WebContentsView，叠在宿主页面之上，
 * `Page.captureScreenshot` 只能拿到宿主那一层，插件内容会缺一块。截窗口是唯一能同时拍到
 * 宿主 + 插件视图的办法。
 *
 * 前置：
 *   1. pnpm build && pnpm build:plugins
 *   2. npx electron . --remote-debugging-port=9222
 * 用法：
 *   node scripts/ui-snapshot.mjs [--out docs/snapshots]
 *
 * 只在 Windows 上可用（依赖 user32 的窗口找位与 CopyFromScreen）。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const CDP = process.env.QL_CDP || 'http://127.0.0.1:9222'
const outIdx = process.argv.indexOf('--out')
const OUT = resolve(outIdx > 0 ? process.argv[outIdx + 1] : 'docs/snapshots')

const PS = join(tmpdir(), 'ql-win-shot.ps1')
const HOTKEY_PS = join(tmpdir(), 'ql-send-hotkey.ps1')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 找窗口 + 截图。同一份脚本既当探针（-Probe）也当快门。 */
const SHOT_PS = String.raw`
param([string]$Out, [switch]$Probe)
Add-Type -AssemblyName System.Drawing
if (-not ('Shot.Native' -as [type])) {
Add-Type -Namespace Shot -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
'@
}
[void][Shot.Native]::SetProcessDPIAware()
$procs = Get-Process -Name electron -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
if (-not $procs) { exit 2 }
$best = $null; $bestArea = 0
foreach ($p in $procs) {
  $r = New-Object Shot.Native+RECT
  [void][Shot.Native]::GetWindowRect($p.MainWindowHandle, [ref]$r)
  $area = ($r.Right - $r.Left) * ($r.Bottom - $r.Top)
  if ($area -gt $bestArea) { $bestArea = $area; $best = @{ Proc = $p; Rect = $r } }
}
$h = $best.Proc.MainWindowHandle
if ($Probe) {
  $r0 = New-Object Shot.Native+RECT
  [void][Shot.Native]::GetWindowRect($h, [ref]$r0)
  Write-Output "$($r0.Right - $r0.Left)x$($r0.Bottom - $r0.Top)"
  exit 0
}
[void][Shot.Native]::ShowWindow($h, 9)
[void][Shot.Native]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 320
$r = New-Object Shot.Native+RECT
[void][Shot.Native]::GetWindowRect($h, [ref]$r)
$w = $r.Right - $r.Left; $hh = $r.Bottom - $r.Top
if ($w -le 0 -or $hh -le 0) { exit 3 }
$bmp = New-Object System.Drawing.Bitmap($w, $hh)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.CopyFromScreen($r.Left, $r.Top, 0, 0, (New-Object System.Drawing.Size($w, $hh)))
$dir = Split-Path -Parent $Out
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output "$w x $hh"
`

const HOTKEY_SRC = String.raw`
if (-not ('Hot.Native' -as [type])) {
Add-Type -Namespace Hot -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);
'@
}
$vks = @(0x11, 0x10, 0x20)   # Ctrl + Shift + Space
foreach ($v in $vks) { [Hot.Native]::keybd_event([byte]$v, 0, 0, [System.UIntPtr]::Zero) }
Start-Sleep -Milliseconds 60
for ($i = $vks.Count - 1; $i -ge 0; $i--) { [Hot.Native]::keybd_event([byte]$vks[$i], 0, 2, [System.UIntPtr]::Zero) }
`

function ps(file, args) {
  return execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
}

function winVisible() {
  try {
    return ps(PS, ['-Probe'])
  } catch {
    return ''
  }
}

/** 面板默认不显示，得按唤起热键（Ctrl+Shift+Space） */
async function ensurePanel() {
  if (winVisible()) return
  writeFileSync(HOTKEY_PS, HOTKEY_SRC)
  for (let i = 0; i < 4; i++) {
    ps(HOTKEY_PS, [])
    await sleep(1200)
    if (winVisible()) return
  }
  throw new Error('面板没起来：确认应用正在运行且热键是默认的 Ctrl+Shift+Space')
}

const shots = []

function capture(name, note) {
  const file = join(OUT, `${name}.png`)
  const size = ps(PS, ['-Out', file])
  const [w, h] = size.split('x').map((s) => Number(s.trim()))
  shots.push({ name, file, w, h, note })
  console.log(`  ✓ ${name}.png  ${w}×${h}  ${note}`)
  return file
}

// ---------------------------------------------------------------- CDP

async function openHostTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`${CDP}/json/list`)).json()
      const page = list.find((t) => t.type === 'page' && t.url.includes('renderer/index.html'))
      if (page) return page
    } catch {
      /* 还没起来 */
    }
    await sleep(500)
  }
  throw new Error('找不到宿主页面调试目标：应用是否带 --remote-debugging-port=9222 启动？')
}

function connect(target) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    let id = 0
    const pending = new Map()
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result)
    })
    ws.addEventListener('error', rej)
    ws.addEventListener('open', () =>
      res({
        ws,
        send(method, params = {}) {
          const mid = ++id
          return new Promise((resolve, reject) => {
            pending.set(mid, { resolve, reject })
            ws.send(JSON.stringify({ id: mid, method, params }))
            setTimeout(() => {
              if (pending.delete(mid)) reject(new Error(`CDP 超时：${method}`))
            }, 10_000)
          })
        },
        async eval(expression) {
          const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
          if (r.exceptionDetails) throw new Error(`页面报错：${JSON.stringify(r.exceptionDetails).slice(0, 240)}`)
          return r.result.value
        },
        close: () => ws.close()
      })
    )
  })
}

// ---------------------------------------------------------------- 动作

const clickText = (sel, text) => `(() => {
  const needle = ${JSON.stringify(text)}.replace(/\\s+/g, '')
  const el = [...document.querySelectorAll(${JSON.stringify(sel)})]
    .find((n) => n.textContent.replace(/\\s+/g, '').startsWith(needle))
  if (!el) throw new Error('找不到 ' + needle)
  el.click(); return true
})()`

const click = (sel) => `(() => {
  const el = document.querySelector(${JSON.stringify(sel)})
  if (!el) throw new Error('找不到 ' + ${JSON.stringify(sel)})
  el.click(); return true
})()`

const typeSearch = (text) => `(() => {
  const el = document.querySelector('.search')
  el.focus()
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  set.call(el, ${JSON.stringify(text)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
})()`

const esc = `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`

async function main() {
  mkdirSync(OUT, { recursive: true })
  writeFileSync(PS, SHOT_PS)
  await ensurePanel()

  const page = await openHostTarget()
  const cdp = await connect(page)
  const ev = (e) => cdp.eval(e)
  /** 点击类操作要等界面切换完：窗口换尺寸、插件页卸载都有几十到几百毫秒的延迟 */
  const evClick = async (e, tries = 20) => {
    let last
    for (let i = 0; i < tries; i++) {
      try {
        return await cdp.eval(e)
      } catch (err) {
        last = err
        await sleep(250)
      }
    }
    throw last
  }
  console.log(`快照输出：${OUT}`)

  // 复位到主页：脚本可以反复跑，从任何残留状态（插件页/设置/弹层）开始都行
  for (let i = 0; i < 4; i++) {
    if (await ev(`!!document.querySelector('.frame .back')`)) {
      await evClick(click('.frame .back'))
      await sleep(1200)
      continue
    }
    if (await ev(`!!document.querySelector('.modal')`)) {
      await ev(esc)
      await sleep(400)
      continue
    }
    if (await ev(`!!document.querySelector('.settings')`)) {
      await evClick(click('.settings .back'))
      await sleep(600)
      continue
    }
    if (await ev(`!!document.querySelector('.manage')`)) {
      await evClick(click('.manage .head .back'))
      await sleep(600)
      continue
    }
    if (await ev(`!!document.querySelector('.pop-menu')`)) {
      await ev(esc)
      await sleep(300)
      continue
    }
    if (await ev(`!!document.querySelector('.search')`)) {
      await ev(typeSearch(''))
      await sleep(300)
    }
    break
  }

  // 1. 主页（空闲）。不发 Esc——主页的 Esc 是「隐藏面板」，会把窗口收走
  await sleep(600)
  capture('01-home', '主页：已固定 / 全部应用')

  // 2. 搜索命中应用（只有应用格，没有条目时布局会塌）
  await ev(typeSearch('剪贴板'))
  await sleep(600)
  capture('02-search-app', '搜索结果：命中的应用')

  // 3. 内联结果（输入即得：2+3 直接出答案，右侧提示可直接复制）
  await ev(typeSearch('2+3'))
  await sleep(700)
  capture('03-search-inline', '搜索结果：内联结果（输入即得 / 回车复制）')

  await ev(typeSearch(''))
  await sleep(300)

  // 4. 全部应用
  await evClick(click('.manage-link'))
  await sleep(600)
  capture('04-apps', '全部应用：列表 + 过滤 + 从目录/ZIP 安装')

  // 5. 行菜单
  await evClick(click('.item .more'))
  await sleep(400)
  capture('05-apps-menu', '应用行 ··· 菜单（右缘贴按钮）')
  await ev(esc)
  await sleep(300)

  // 6. 应用详情（内置插件没有「卸载」，所以危险操作示例走详情页的「清除数据」）
  await evClick(click('.item .more'))
  await sleep(350)
  await evClick(clickText('.pop-item', '应用详情'))
  await sleep(700)
  capture('06-plugin-detail', '应用详情：版本 / 来源 / 目录 / 权限 / 数据')

  // 7. 详情页 ··· 里的「清除插件数据…」→ 自绘确认框
  await evClick(click('.modal .more'))
  await sleep(350)
  await evClick(clickText('.pop-item', '清除插件数据'))
  await sleep(700)
  capture('07-confirm', '清除数据确认：危险操作默认焦点在「取消」')

  await ev(esc) // 关确认框
  await sleep(400)
  if (await ev(`!!document.querySelector('.modal')`)) {
    await ev(esc) // 关详情
    await sleep(500)
  }
  // 回到主页：设置图标只在主页有
  if (await ev(`!!document.querySelector('.manage')`)) {
    await evClick(click('.manage .head .back'))
    await sleep(600)
  }

  // 8-12. 设置五页
  await evClick(click('.icon-btn[title="设置"]'))
  await sleep(800)
  capture('08-settings-hotkeys', '设置 · 快捷键')
  for (const [label, name, note] of [
    ['面板', '09-settings-panel', '设置 · 面板'],
    ['AI', '10-settings-ai', '设置 · AI（默认模型 / 模型服务 / AI 工具 / MCP）'],
    ['应用', '11-settings-apps', '设置 · 应用'],
    ['关于', '12-settings-about', '设置 · 关于']
  ]) {
    await evClick(clickText('.nav-item', label))
    await sleep(650)
    capture(name, note)
  }

  // 13-14. 插件页（窗口会连尺寸一起换成插件尺寸）
  await evClick(click('.settings .back'))
  await sleep(800)
  await evClick(clickText('.tile', '计算器'))
  await sleep(1800)
  capture('13-calculator', '计算器：键位 / 历史 / 复制')
  await evClick(click('.frame .back'))
  await sleep(1400)

  await evClick(clickText('.tile', 'AI 助手'))
  await sleep(2200)
  capture('14-ai-chat', 'AI 助手：会话列表 + 对话区')
  await evClick(click('.frame .back'))
  await sleep(800)

  cdp.close()

  writeFileSync(join(OUT, 'shots.json'), `${JSON.stringify(shots, null, 2)}\n`)
  console.log(`\n共 ${shots.length} 张，清单写入 ${join(OUT, 'shots.json')}`)
}

main().catch((e) => {
  console.error('快照失败：', e.message)
  process.exit(1)
})
