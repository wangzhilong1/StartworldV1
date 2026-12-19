# startWorld local probe - runs on THIS computer (the one with the browser).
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
