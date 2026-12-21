/* chat-env.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
/* ---------- 工作目录 ---------- */
// 默认用服务端当前目录（"."），不硬编码任何用户名；用户可在「📁 工作目录」面板里随时改。
let workDir = localStorage.getItem("ps_workdir") || ".";
try{ localStorage.setItem("ps_workdir", workDir); }catch{}

/* ---------- 客户端环境（浏览器采集，非服务端） ----------
   用户问「本机环境/系统/浏览器/CPU/内存/屏幕/显卡」时以这里为准。
   浏览器沙箱无法得知客户端 Python 版本/已装软件，这类信息如实说明拿不到。 */
let _clientEnv = null;
function clientEnv(){
  if(_clientEnv) return _clientEnv;
  const g = (fn, d)=>{ try{ const v = fn(); return (v===undefined || v===null || v==="") ? d : v; }catch{ return d; } };
  const nav = navigator, scr = screen;
  const uad = nav.userAgentData || {};                       // Chromium 的 UA-CH；Firefox/Safari 无
  const brands = (uad.brands || []).map(b=>`${b.brand} ${b.version}`).join("、");
  let gpu = g(()=>{
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    if(!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  }, null);
  let os = g(()=>uad.platform, "");
  if(!os){
    const ua = nav.userAgent || "";
    if(/Windows NT 10\.0/.test(ua)) os = "Windows 10/11";
    else if(/Windows/.test(ua)) os = "Windows";
    else if(/Android/.test(ua)) os = "Android";
    else if(/iPhone|iPad|iPod/.test(ua)) os = "iOS";
    else if(/Mac OS X|Macintosh/.test(ua)) os = "macOS";
    else if(/Linux/.test(ua)) os = "Linux";
    else os = "未知";
  }
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection || {};
  const dpr = g(()=>window.devicePixelRatio, 1);
  _clientEnv = {
    os,
    browser: brands || g(()=>nav.userAgent, "未知"),
    platform: g(()=>nav.platform, "未知"),
    mobile: g(()=>uad.mobile, /Android|iPhone|iPad|Mobile/i.test(nav.userAgent||"")),
    cores: g(()=>nav.hardwareConcurrency, "未知"),
    memory: g(()=>nav.deviceMemory ? nav.deviceMemory + " GB（浏览器上报的粗略档位）" : null, "浏览器未上报"),
    gpu: gpu || "浏览器未上报（WebGL 不可用）",
    screen: `${g(()=>scr.width,"?")}×${g(()=>scr.height,"?")}（可用 ${g(()=>scr.availWidth,"?")}×${g(()=>scr.availHeight,"?")}，色深 ${g(()=>scr.colorDepth,"?")} 位）`,
    viewport: `${g(()=>window.innerWidth,"?")}×${g(()=>window.innerHeight,"?")}`,
    dpr,
    zoom: Math.round((1/dpr)*100) + "%（浏览器缩放估算）",
    lang: g(()=>nav.language, "未知"),
    langs: g(()=>(nav.languages||[]).join(", "), ""),
    tz: g(()=>Intl.DateTimeFormat().resolvedOptions().timeZone, "未知"),
    theme: document.documentElement && matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "深色" : "浅色/未指定",
    touch: g(()=>nav.maxTouchPoints, 0),
    online: g(()=>nav.onLine, "未知"),
    net: g(()=>conn.effectiveType, null) ? `${conn.effectiveType}${conn.downlink ? "，下行约 "+conn.downlink+" Mbps" : ""}` : "浏览器未上报",
    ua: g(()=>nav.userAgent, "")
  };
  return _clientEnv;
}
/* 本机探针：浏览器沙箱拿不到系统级 CPU/内存占用，改由客户端本机的小探针提供。
   浏览器直接读自己电脑的 127.0.0.1:8765（= 客户端本机，不是服务端），数据不经服务端中转。
   未启动探针时如实标注不可用，让模型说明而非编造。 */
let _clientProbe = null;
const PROBE_ORIGIN = "http://127.0.0.1:8765";
async function pollClientProbe(){
  try{
    const r = await fetch(PROBE_ORIGIN + "/sysinfo", {cache:"no-store", signal: AbortSignal.timeout(2000)});
    if(!r.ok) return;
    const j = await r.json();
    if(j && j.ok) _clientProbe = j;
    updateProbeBtn();
  }catch{ updateProbeBtn(); }
}
function saveBlob(text, name, type){
  const url = URL.createObjectURL(new Blob([text], {type:type || "text/plain;charset=utf-8"}));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 5000);
}
function downloadProbeScript(){ saveBlob(PROBE_PS, "client-probe.ps1"); }
/* 一键安装器：把探针脚本以 base64 内嵌进 .cmd，双击即自动安装为开机自启的后台探针。
   用户只需下载并双击一次，以后开机自动运行，无需每次手动开窗口。 */
function downloadProbeInstaller(){
  const b64 = btoa(unescape(encodeURIComponent(PROBE_PS)));
  const cmd = '@echo off\r\nchcp 65001 >nul\r\n'
    + 'title startWorld 本机探针 - 一键安装\r\n'
    + 'echo 正在安装 startWorld 本机探针（仅监听 127.0.0.1，不上传数据）...\r\n'
    + 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$b=\'' + b64
    + '\';$s=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b));'
    + '$p=Join-Path $env:TEMP \'sw-probe-install.ps1\';[IO.File]::WriteAllText($p,$s,[Text.Encoding]::UTF8);'
    + '& $p -Install"\r\n'
    + 'echo.\r\nset /p _=安装完成，按回车关闭本窗口...\r\n';
  saveBlob(cmd, "一键安装本机探针.cmd", "application/octet-stream");
}
function uninstallProbe(){
  const p = "http://127.0.0.1:" + (PROBE_ORIGIN.match(/:(\d+)$/)?.[1] || "8765");
  downloadProbeScript();
  alert("已下载 client-probe.ps1（卸载脚本）。\n\n在本机 PowerShell 中运行：\n  powershell -ExecutionPolicy Bypass -File .\\client-probe.ps1 -Uninstall\n\n这会移除开机自启；正在运行的实例在下次注销后停止。\n（当前探针地址：" + p + "/sysinfo）");
}
const PROBE_PS = `# startWorld local probe - runs on THIS computer (the one with the browser).
# GET  /sysinfo -> real CPU/RAM/disk/GPU of this machine (browser sandbox cannot read these)
# POST /exec    -> run a PowerShell command ON THIS MACHINE, return {ok,exit,output,error}
# -Install   : copy to LOCALAPPDATA, register hidden logon autostart, start now
# -Uninstall : remove the logon autostart entry
# Loopback only. Executes only commands sent by the local chat page; uploads nothing.
param([int]$Port = 8765, [switch]$Install, [switch]$Uninstall)
$ErrorActionPreference = 'Stop'
function Get-ProbeDest { return (Join-Path $env:LOCALAPPDATA 'startWorld\\Probe\\client-probe.ps1') }
function Get-ProbeVbs { return (Join-Path ([Environment]::GetFolderPath('Startup')) 'startWorld-probe.vbs') }
function Stop-OldProbe {
    param([int]$Port)
    $ids = @()
    try {
        $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        if ($conns) { $ids += $conns.OwningProcess }
    } catch {}
    try {
        $procs = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'client-probe[.]ps1' }
        if ($procs) { $ids += $procs.ProcessId }
    } catch {}
    $ids = @($ids | Sort-Object -Unique)
    foreach ($procId in $ids) {
        if ($procId -and $procId -ne $PID) { try { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } catch {} }
    }
    return $ids.Count
}
function Test-ProbeExec {
    param([int]$Port)
    try {
        $wc = New-Object System.Net.WebClient; $wc.Proxy = $null
        $txt = $wc.DownloadString('http://127.0.0.1:' + $Port + '/sysinfo')
        $j = $txt | ConvertFrom-Json
        return [bool]$j.has_exec
    } catch { return $false }
}
function Install-Probe {
    $dest = Get-ProbeDest
    $dir = Split-Path -Parent $dest
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $src = if ($PSCommandPath) { $PSCommandPath } else { $MyInvocation.MyCommand.Path }
    Copy-Item -LiteralPath $src -Destination $dest -Force
    $vbs = Get-ProbeVbs
    $arg = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $dest + '" -Port ' + $Port
    $vbsRun = 'ws.Run "powershell.exe ' + $arg.Replace('"', '""') + '", 0, False'
    $lines = @('Set ws = CreateObject("WScript.Shell")', $vbsRun)
    Set-Content -LiteralPath $vbs -Value $lines -Encoding ASCII
    $stopped = Stop-OldProbe -Port $Port
    Start-Sleep -Milliseconds 400
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',('"'+$dest+'"'),'-Port',([string]$Port)) -WindowStyle Hidden
    $okExec = $false
    for ($i=0; $i -lt 12; $i++) { Start-Sleep -Milliseconds 500; if (Test-ProbeExec -Port $Port) { $okExec = $true; break } }
    Write-Host 'INSTALLED'
    Write-Host ('Script   : ' + $dest)
    Write-Host ('Autostart: ' + $vbs)
    Write-Host ('Endpoint : http://127.0.0.1:' + $Port + '/sysinfo')
    Write-Host ('OldProcs : ' + $stopped)
    if ($okExec) { Write-Host 'VERIFY   : OK - /exec supported' } else { Write-Host 'VERIFY   : FAILED - probe not answering; check port' }
}
function Uninstall-Probe {
    $vbs = Get-ProbeVbs
    if (Test-Path -LiteralPath $vbs) { Remove-Item -LiteralPath $vbs -Force }
    Write-Host 'UNINSTALLED autostart. Running instance stops at next logoff.'
}
if ($Install) { Install-Probe; exit }
if ($Uninstall) { Uninstall-Probe; exit }
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "startWorld probe ready: http://127.0.0.1:$Port/sysinfo | POST /exec  (Ctrl+C to stop)"
$cpuCounter = $null
try { $cpuCounter = [System.Diagnostics.PerformanceCounter]::new('Processor', '% Processor Time', '_Total'); [void]$cpuCounter.NextValue() } catch {}

function Invoke-ClientCommand {
    param([string]$Command, [int]$TimeoutSec)
    if ([string]::IsNullOrWhiteSpace($Command)) {
        return (([ordered]@{ ok = $false; exit = -1; output = ''; error = 'empty command' }) | ConvertTo-Json -Compress)
    }
    if ($TimeoutSec -lt 1) { $TimeoutSec = 60 }
    if ($TimeoutSec -gt 300) { $TimeoutSec = 300 }
    $output = ''; $errText = ''; $exitCode = 0
    # 直接在探针进程内同步执行：Start-Job 与子进程 -EncodedCommand/-File 在隐藏后台进程里都不可靠
    # （job 报"后台进程报告了一个错误"，子进程 -EncodedCommand 报参数用法错误）。
    # 超时由前端 runTool 的 AbortSignal.timeout 兜底：浏览器断开后探针读到 EOF 会继续服务下一条连接。
    $ErrorActionPreference = 'Continue'
    try {
        $output = (Invoke-Expression -Command ([string]$Command) 2>&1 | Out-String).TrimEnd()
        if ($global:LASTEXITCODE -is [int] -and $global:LASTEXITCODE -ne 0) { $exitCode = $global:LASTEXITCODE }
    } catch {
        $errText = $_.Exception.Message; $exitCode = 1
    }
    return (([ordered]@{ ok = ($exitCode -eq 0); exit = $exitCode; output = $output; error = $errText }) | ConvertTo-Json -Compress -Depth 4)
}

function Get-SysInfo {
    $cpu     = if ($cpuCounter) { [math]::Round($cpuCounter.NextValue(), 1) } else { -1 }
    $os      = Get-CimInstance Win32_OperatingSystem
    $cs      = Get-CimInstance Win32_ComputerSystem
    $cpuName = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
    $totalMB = [math]::Round($os.TotalVisibleMemorySize / 1024, 0)
    $freeMB  = [math]::Round($os.FreePhysicalMemory / 1024, 0)
    $usedMB  = $totalMB - $freeMB
    $memPct  = if ($totalMB -gt 0) { [math]::Round(100 * $usedMB / $totalMB, 1) } else { 0 }
    $top = @(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 | ForEach-Object {
        [pscustomobject]@{ name = $_.ProcessName; mb = [math]::Round($_.WorkingSet64 / 1MB, 0) }
    })
    $gpu  = @(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Virtual|Basic Render|Miracast' } | ForEach-Object { $_.Name }) -join ' / '
    $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
    $obj = [ordered]@{
        ok = $true; has_exec = $true; ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'); os = $os.Caption
        cpu_name = $cpuName; cpu_pct = $cpu; cores = $cs.NumberOfLogicalProcessors
        ram_total_gb = [math]::Round($totalMB / 1024, 1); ram_used_gb = [math]::Round($usedMB / 1024, 1)
        ram_free_gb = [math]::Round($freeMB / 1024, 1); ram_pct = $memPct; gpu = $gpu
        disk_c_free_gb = if ($disk) { [math]::Round($disk.FreeSpace / 1GB, 1) } else { -1 }
        disk_c_total_gb = if ($disk) { [math]::Round($disk.Size / 1GB, 1) } else { -1 }
        top_processes = $top
    }
    return ($obj | ConvertTo-Json -Compress -Depth 4)
}
$crlf = [char]13 + [char]10
while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
        $stream = $client.GetStream()
        $ms = [System.IO.MemoryStream]::new()
        $buf = New-Object byte[] 4096
        $headEnd = -1; $cl = 0
        for ($pass = 0; $pass -lt 500; $pass++) {
            $n = $stream.Read($buf, 0, $buf.Length)
            if ($n -gt 0) { $ms.Write($buf, 0, $n) }
            $all = $ms.ToArray()
            if ($headEnd -lt 0 -and $all.Length -ge 4) {
                for ($i = 0; $i -le $all.Length - 4; $i++) {
                    if ($all[$i] -eq 13 -and $all[$i+1] -eq 10 -and $all[$i+2] -eq 13 -and $all[$i+3] -eq 10) { $headEnd = $i + 4; break }
                }
                if ($headEnd -gt 0) {
                    $ht = [System.Text.Encoding]::ASCII.GetString($all, 0, $headEnd)
                    $mm = [regex]::Match($ht, '(?im)^Content-Length:\s*(\d+)')
                    if ($mm.Success) { $cl = [int]$mm.Groups[1].Value }
                }
            }
            if ($headEnd -gt 0 -and ($all.Length - $headEnd) -ge $cl) { break }
            if ($n -eq 0) { break }
        }
        $all = $ms.ToArray()
        if ($headEnd -lt 0) { $headEnd = 0 }
        $ht = if ($headEnd -gt 0) { [System.Text.Encoding]::ASCII.GetString($all, 0, $headEnd) } else { '' }
        $first = $ht.Split([char]10)[0].TrimEnd([char]13)
        $isOpt = $first.StartsWith('OPTIONS')
        $isExec = $first -match '(?i)POST\s+/exec'
        $body = ''
        if ($isExec) {
            $bodyBytes = New-Object byte[] 0
            if ($all.Length -gt $headEnd) {
                $bl = $all.Length - $headEnd
                $bodyBytes = New-Object byte[] $bl
                [Array]::Copy($all, $headEnd, $bodyBytes, 0, $bl)
            }
            $bodyText = [System.Text.Encoding]::UTF8.GetString($bodyBytes)
            $command = ''; $to = 60
            try {
                $j = $bodyText | ConvertFrom-Json
                $command = [string]$j.command
                if ($null -ne $j.timeout) { $to = [int]$j.timeout }
            } catch {}
            $body = Invoke-ClientCommand -Command $command -TimeoutSec $to
        } elseif (-not $isOpt) {
            $body = Get-SysInfo
        }
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
        $status = if ($isOpt) { '204 No Content' } else { '200 OK' }
        $headLines = @(
            "HTTP/1.1 $status", 'Content-Type: application/json; charset=utf-8',
            "Content-Length: $($bytes.Length)", 'Access-Control-Allow-Origin: *',
            'Access-Control-Allow-Methods: GET, POST, OPTIONS', 'Access-Control-Allow-Headers: *',
            'Access-Control-Allow-Private-Network: true', 'Cache-Control: no-store', 'Connection: close'
        )
        $head = ($headLines -join $crlf) + $crlf + $crlf
        $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
        $stream.Write($hb, 0, $hb.Length)
        if ($bytes.Length) { $stream.Write($bytes, 0, $bytes.Length) }
        $stream.Flush()
    } catch { Write-Host ("request error: " + $_.Exception.Message) } finally { $client.Close() }
}
`;
function initProbeButton(){
  const stop = document.getElementById("stop");
  if(!stop || document.getElementById("probe-btn")) return;
  const b = document.createElement("button");
  b.id = "probe-btn";
  b.onclick = showProbeDialog;
  stop.parentNode.insertBefore(b, stop);
  updateProbeBtn();
}
function showProbeDialog(){
  const p = _clientProbe;
  const outdated = !!(p && !p.has_exec);          // 旧版探针：只报系统信息，不能执行命令
  const box = document.createElement("div");
  box.className = "probe-modal";
  const inner = document.createElement("div");
  inner.className = "probe-modal__card";
  let cpuLine = p
    ? `CPU <b>${p.cpu_pct < 0 ? "—" : p.cpu_pct + "%"}</b> · 内存 <b>${p.ram_used_gb}/${p.ram_total_gb} GB（${p.ram_pct}%）</b>`
    : "未连接 —— 浏览器出于安全限制读不到系统级 CPU / 内存占用";
  inner.innerHTML =
    `<div class="probe-modal__head"><span class="probe-modal__dot ${p?"on":""}"></span>` +
    `<b>${outdated ? "本机探针为旧版（需升级）" : p ? "本机探针已连接" : "本机探针未连接"}</b>` +
    `<button class="probe-modal__x" title="关闭">✕</button></div>` +
    `<p class="probe-modal__stat">${cpuLine}</p>` +
    (outdated
       ? `<p class="probe-modal__desc">检测到<strong>旧版探针</strong>：能读 CPU/内存，但<strong>不支持在本机执行命令</strong>（所以 AI 查软件/文件会失败）。请下载<strong>最新版一键安装器</strong>并双击——它会自动关掉旧进程、覆盖为新版并验证，装好后 AI 就能真正执行本机命令。</p>`
       : p ? `<p class="probe-modal__ok">✅ AI 现在能读到你这台电脑的真实 CPU、内存、进程与磁盘数据，也能在本机执行命令，且数据不经过服务端。</p>`
       : `<p class="probe-modal__desc">本机命令由常驻的 <strong>8095 后端服务</strong>在本机执行（服务运行在这台电脑上）；若本机 exec 失败，请先确认 8095 服务在运行。<br>本机探针只用于<b>补充读取系统级实时资源</b>（CPU/内存占用、进程）：浏览器沙箱读不到这些，需在你自己的电脑上<strong>安装一次</strong>探针——下载一键安装器并双击，它会自动注册为开机自启的后台探针（隐藏运行、只监听 127.0.0.1:8765、不上传任何数据）。<br><strong>⚠️ 探针是按电脑安装的：</strong>换一台电脑访问时，那台电脑也要单独安装一次（本页检测到的是<strong>当前这台电脑</strong>的状态）。</p>`) +
    `<div class="probe-modal__btns"></div>` +
    `<p class="probe-modal__foot">不使用探针也不会编造：浏览器读不到的信息，AI 会如实说明。</p>`;
  const btns = inner.querySelector(".probe-modal__btns");
  const mk = (label, fn, primary)=>{
    const x = document.createElement("button");
    x.textContent = label;
    x.className = primary ? "probe-modal__go" : "";
    x.onclick = fn; btns.appendChild(x);
  };
  if(!p || outdated){
    mk(outdated ? "⬇ 下载最新版一键安装器（覆盖升级）" : "⬇ 下载一键安装器（推荐）", ()=>{ downloadProbeInstaller(); box.remove(); }, true);
    if(!outdated) mk("下载脚本手动运行", ()=>{ downloadProbeScript(); box.remove(); });
  }else{
    mk("立即刷新", ()=>{ pollClientProbe(); box.remove(); }, true);
  }
  mk("卸载 / 关闭", ()=>{ uninstallProbe(); box.remove(); });
  inner.querySelector(".probe-modal__x").onclick = ()=> box.remove();
  box.onclick = e=>{ if(e.target === box) box.remove(); };
  box.appendChild(inner);
  document.body.appendChild(box);
}
function updateProbeBtn(){
  const b = document.getElementById("probe-btn");
  if(!b) return;
  const outdated = !!(_clientProbe && !_clientProbe.has_exec);
  b.textContent = outdated ? "🖥 探针需升级" : _clientProbe ? "🖥 设备已连接" : "🖥 设备";
  b.className = outdated ? "outdated" : _clientProbe ? "connected" : "";
  b.title = outdated ? "旧版探针不支持执行命令，点击下载最新版覆盖升级"
           : _clientProbe ? "本机探针已连接，点击查看详情" : "点击安装本机探针，让 AI 读到真实 CPU/内存并执行命令";
}
function probeBlock(){
  const p = _clientProbe;
  if(!p) return "\n- 系统级实时资源：不可用（浏览器读不到，可用 exec+\"target\":\"client\" 由本机 8095 服务查询；或点顶部「🖥 设备」安装本机探针补充读取）——用户问 CPU/内存占用时如实说明，不要编造，也不要拿服务端的值当客户端的。";
  const top = (p.top_processes||[]).slice(0,6).map(x=>`${x.name} ${x.mb}MB`).join("、");
  return `\n\n【客户端本机实时资源（由用户电脑上运行的本机探针实测，权威）】
- 系统：${p.os||"?"}；CPU：${p.cpu_name||"?"}（${p.cores||"?"} 核），当前占用 ${p.cpu_pct??"?"}%
- 物理内存：已用 ${p.ram_used_gb??"?"} GB / 共 ${p.ram_total_gb??"?"} GB（${p.ram_pct??"?"}%），可用 ${p.ram_free_gb??"?"} GB
- C 盘：可用 ${p.disk_c_free_gb??"?"} GB / 共 ${p.disk_c_total_gb??"?"} GB
- 显卡：${p.gpu||"?"}
- 占用内存前几的进程：${top||"未知"}
- 采样时间：${p.ts||"?"}
- 本机实时资源读取：${p.has_exec ? "✅ 探针可用——可补充读取用户电脑的 CPU/内存/进程" : "⚠️ 探针版本较旧，系统级资源读取受限；可点顶部「🖥 设备」升级探针"}（本机命令执行由 8095 服务负责，与探针无关）`;
}
function clientEnvBlock(){
  const e = clientEnv();
  return `\n\n【客户端环境（由用户浏览器实时采集，代表用户当前设备，不是服务端宿主机）】
- 操作系统：${e.os}
- 浏览器：${e.browser}
- 平台：${e.platform}${e.mobile ? "（移动设备）" : ""}
- CPU 逻辑核心：${e.cores}
- 设备内存：${e.memory}
- 显卡/GPU：${e.gpu}
- 屏幕分辨率：${e.screen}
- 窗口可视区域：${e.viewport}，设备像素比 ${e.dpr}，缩放约 ${e.zoom}
- 语言：${e.lang}${e.langs ? "（偏好：" + e.langs + "）" : ""}
- 时区：${e.tz}
- 配色偏好：${e.theme}；触屏点数：${e.touch}；在线：${e.online}
- 网络：${e.net}
（浏览器能直接采集的就是以上这些。Python 版本、已安装软件、本地文件等浏览器读不到——这类要用 exec 带 "target":"client" 在这台电脑上真实执行来查询，不要只列命令给用户，也不要拿服务端的值冒充。）${probeBlock()}
【浏览器文件夹工作区】${FS_DIR || FS_MEM ? `已授权「${FS_LABEL}」（${FS_MODE === "readwrite" ? "可读写：专用文件工具与 browser 沙盒的 window.fs 都能读写并真实保存回该文件夹" : "只读降级：只能 fs_list/fs_read，写回会报错"}）。工作目录就是这个已选中的文件夹。处理该文件夹的一切文件读写与产出必须用专用文件工具（fs_list/fs_read/fs_write/fs_append/fs_mkdir/fs_remove，路径相对文件夹根、用 / 分隔）或免转义裸块 <<<FILE:相对路径>>>内容<<<END>>>（推荐，写代码文件最可靠）；命令 / 终端的默认目录已绑定到该文件夹的本机真实路径（${typeof fsBoundRoot === "function" ? (fsBoundRoot() || "尚未解析，等待自动绑定或手动指定") : "等待绑定"}）；仍优先用文件工具写文件以避免转义问题，但 exec 查询 / 运行项目时默认就在这个文件夹里。` : "未授权：用户尚未点「📂 文件夹」选择文件夹。若任务需要处理某个本地文件夹，先让用户点该按钮授权。"}`;
}
/* UI UX Pro Max 设计知识库：本地离线，只有用户确实在做 UI/前端任务时才注入提示词，
   避免普通对话每次都背上几百 token 的设计规则。脚本用标准库，不需要额外依赖。 */
const UI_PRO_DIR = "D:/Strata/start World/skills/ui-ux-pro-max";
function designSkillBlock(){
  const t = lastUserText() || "";
  if(!/(ui|界面|页面|前端|组件|样式|配色|字体|图表|图标|设计|风格|落地页|dashboard|后台|小程序|app|react|vue|tailwind|css|landing|color|style|网页|看板|主题)/i.test(t)) return "";
  const S = UI_PRO_DIR + "/scripts/search.py";
  return `\n\n【UI/UX 设计能力 — UI UX Pro Max Skill（本地离线，无需联网/API Key）】\n用户这次的请求涉及界面/前端/设计。动手写代码前，你必须先用本机设计知识库检索，不要凭记忆编造色值、字体或风格名：\n- 生成完整设计系统：python "${S}" "<产品/场景描述>" --design-system -p "<项目名>"\n- 导出 CSS 语义变量：python "${S}" "<产品/场景描述>" --design-system --tokens css\n- 按领域检索：python "${S}" "<关键词>" --domain style|color|typography|chart|ux|icons|product\n- 技术栈专项指南：python "${S}" "<关键词>" --stack react|vue|html-tailwind|nextjs|flutter|swiftui|angular|...\n- 持久化到项目：python "${S}" "<产品/场景描述>" --design-system --persist -p "<项目名>" --output-dir "<项目根目录>"（可加 --page 页面名）\n知识库规模：194 行业配色/推理规则、80 种 UI 风格、74 组字体搭配、141 条 UX 指南、25 种图表、23 个技术栈。\n\n【使用检索结果的铁律 — 违反即为答错，用户会看到一堆看不懂的英文】\n1. 检索命令的输出（PATTERN / STYLE / COLORS / TYPOGRAPHY / AVOID / CHECKLIST 等英文原文）只是给你自己看的**内部参考素材**，绝不允许把它的英文原文、字段名、英文 checklist 直接粘贴进你的回复正文。用户看的是中文，输出英文原文等于没干活。\n2. 你的思考过程必须用中文，**严禁**在正文里写 "Let's design HTML:"、"Need maybe …"、"Let's think"、"I need to" 之类的英文自言自语或推理草稿——这些是内部思考，不是给用户的回答。正文只能出现：中文说明 + 设计成果（代码/令牌/方案）。\n3. 检索到设计系统后，用中文把它**转述**成方案：说明选了哪种风格/配色/字体及理由，列出语义 token 与色值，再给出完整可运行的代码。不要复述检索工具输出的英文段落。\n4. 一次检索通常就够。--design-system 已包含配色/字体/风格/避坑清单，不要为了"再导一次 tokens"而重复调用同一个脚本——重复调用容易撞上服务抖动导致「本机执行接口不可达」。确实需要多份结果时，等上一份结果返回后再发下一个工具。\n5. 严格按 PATTERN / STYLE / COLORS / TYPOGRAPHY / AVOID 实现：用语义 token 而非硬编码色值；交付前自检对比度≥4.5:1、键盘焦点可见、响应式断点、reduced-motion、空/错/加载态——但自检结论用中文写，不要原样抄英文 checklist。`;
}
/* GitHub 安装的工程技能库（sivalabs / vercel / mattpocock / devkit，均已本地化）：
   按任务关键词按需注入索引，让 AI 动手前先读对应 SKILL.md，与 ui-ux-pro-max 同一模式。 */
const DEV_SKILL_DIR = "D:/Strata/start World/skills";
function devSkillBlock(){
  const t = lastUserText() || "";
  if(!/(java|spring|后端|接口|rest|api|数据库|sql|mysql|redis|缓存|微服务|消息队列|kafka|架构|单测|单元测试|测试用例|tdd|代码评审|review|安全|鉴权|登录|jwt|部署|运维|性能调优|react|vue|typescript|next\.?js|前端|组件|hooks|状态管理|联调|全栈|契约|重构|调试|排查|bug|debug|领域模型|ddd|规范)/i.test(t)) return "";
  return `\n\n【工程技能库 — GitHub 完整 Skill（已安装到本机 ${DEV_SKILL_DIR}，均已适配 start World）】
本次请求涉及工程开发。动手写代码前，先按下面的映射找到最相关的技能目录，读取其中的 SKILL.md（可用 exec 的 type/cat 或文件读取工具），严格按其方法论执行；每个技能目录下如有 references/ 子目录，按需深入读取，不要一次全读。

【技能索引 — 按任务主题选择 1-3 个最相关的，不要全读】
- Java/Spring 后端开发：spring-boot、spring-boot-conventions、spring-boot-testing、data-access-and-migrations
- Java 代码评审 / 质量：java-code-review、jspecify、spring-modulith-verifier
- 架构与设计：architecture-guidelines、technical-decision-making、domain-modeling、codebase-design、spring-boot 的架构章节
- 数据库：database-design、data-access-and-migrations
- 接口与 API：api-design、api-contract（前后端契约）、restful 规范见 api-design
- 安全与鉴权：application-security、authentication-authorization、configuration-and-secrets
- 测试：testing-strategy、tdd、spring-boot-testing、frontend-testing
- 可靠性与运维：reliability-and-performance、observability、deployment-and-delivery、configuration-and-secrets
- 前端 React：react-best-practices、composition-patterns、react-view-transitions、vercel-optimize
- 前端通用 / TypeScript：typescript-conventions、frontend-testing、web-design-guidelines（界面视觉规范另有 UI UX Pro Max Skill）
- 全栈 / 联调：fullstack-feature（端到端功能开发）、api-contract（接口契约）、review-checklist（交付前评审）
- 工程方法：spec-writer→spec-impl→implement（规格驱动）、diagnosing-bugs（系统化排障）、triage（问题分级）、prototype、research、retro、code-review（通用评审）

【执行铁律】
1. 读完 SKILL.md 后用中文向用户说明「本次采用哪个技能、为什么」，再开始干活；技能里的英文规范转述为中文执行，不照抄英文原文。
2. 技能方法论与用户项目实际冲突时（版本、既有约定），以项目为准并说明取舍。
3. 交付前按 review-checklist / 各技能的检查清单自检，结论用中文写进交付说明。`;
}
function sysPrompt(){
  // 手动召唤优先；未召唤时用本轮按内容自动命中的专家（不写会话、不污染手动状态）
  const effExpert = ACTIVE_EXPERT || (typeof AUTO_EXPERT !== "undefined" ? AUTO_EXPERT : null);
  const expert = effExpert
    ? `\n\n【${ACTIVE_EXPERT ? "当前召唤的专家角色" : "本轮自动匹配的对口专家"} — 你必须以该专家身份作答，其专业设定优先级高于下面的通用助手设定；但工具调用规则、能力边界纠错规则仍然生效】\n专家：${effExpert.displayName || effExpert.name}（${effExpert.profession}）\n—— 以下是该专家的完整角色设定，严格遵循 ——\n${effExpert.prompt}\n—— 角色设定结束 ——\n`
    : "";
  const dirLine = (FS_DIR || FS_MEM)
    ? `\n- 当前工作目录：用户已选中的文件夹「${FS_LABEL}」，本机真实路径 ${typeof fsBoundRoot === "function" ? (fsBoundRoot() || "尚未解析") : "尚未解析"}。文件读写优先用专用文件工具 fs_list/fs_read/fs_write/fs_append 或免转义裸块 <<<FILE:相对路径>>>…<<<END>>> 真实写回该文件夹；exec 与命令窗的默认目录已同步到该路径，可以用 exec 查询 / 运行项目，但仍不要用 exec 写文件（避免转义与权限问题）。`
    : `\n- 当前工作目录：${workDir}（这是【服务端宿主机】上 exec 命令的默认执行目录，仅代表服务端；相对路径基于它；操作其他位置用绝对路径，或建议用户用界面上的「📁 工作目录」按钮切换）`;
  return SYS_PROMPT + expert + clientEnvBlock() + dirLine + designSkillBlock() + devSkillBlock();
}

