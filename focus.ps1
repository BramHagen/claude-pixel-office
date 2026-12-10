# Brengt het venster van de terminal waarin een Claude Code-sessie draait naar voren.
# Gebruik: focus.ps1 -SessionPid 1234 [-Hint dashboard] [-ListOnly]
# Loopt vanaf het claude-proces omhoog tot een proces met zichtbare vensters (PhpStorm, Windows Terminal, ...).
# In Windows Terminal kiest het ook het juiste tabblad (via UI Automation): eerst op naam (-Name),
# anders op de volgorde waarin de tabbladen geopend zijn. PhpStorm stelt zijn tabbladen niet open.
param([Parameter(Mandatory)][int]$SessionPid, [string]$Hint = '', [string]$Name = '', [switch]$ListOnly)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class PixelWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static List<KeyValuePair<IntPtr, string>> Windows(uint pid) {
    var list = new List<KeyValuePair<IntPtr, string>>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p == pid && IsWindowVisible(h)) {
        var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
        if (sb.Length > 0) list.Add(new KeyValuePair<IntPtr, string>(h, sb.ToString()));
      }
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@

$procs = @{}
Get-CimInstance Win32_Process | ForEach-Object { $procs[[int]$_.ProcessId] = $_ }

$id = $SessionPid; $prev = $null
$host_ = $null; $wins = @()
for ($i = 0; $i -lt 8 -and $procs.ContainsKey($id); $i++) {
  $wins = @([PixelWin]::Windows([uint32]$id))
  if ($wins.Count -gt 0) { $host_ = $procs[$id]; break }
  $parent = [int]$procs[$id].ParentProcessId
  $prev = $id
  # Een ouder die na het kind gestart is, is een hergebruikt pid: stoppen.
  if (-not $procs.ContainsKey($parent) -or $procs[$parent].CreationDate -gt $procs[$id].CreationDate) { break }
  $id = $parent
}
if (-not $host_) { @{ ok = $false; error = 'geen venster gevonden' } | ConvertTo-Json -Compress; exit }

if ($ListOnly) { @{ ok = $true; host = $host_.Name; windows = @($wins | ForEach-Object { $_.Value }) } | ConvertTo-Json -Compress; exit }

# Kies het venster van het project: JetBrains-titels beginnen met de projectnaam.
$pick = $null
if ($Hint) {
  $pick = $wins | Where-Object { $_.Value -eq $Hint -or $_.Value -like "$Hint *" -or $_.Value -like ($Hint + ' ' + [char]0x2013 + '*') } | Select-Object -First 1
  if (-not $pick) { $pick = $wins | Where-Object { $_.Value -like "*$Hint*" } | Select-Object -First 1 }
}
if (-not $pick) { $pick = $wins[0] }

$h = $pick.Key
$title = $pick.Value
$tabNote = 'tabblad niet te kiezen'

if ($host_.Name -eq 'WindowsTerminal.exe') {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $AE = [System.Windows.Automation.AutomationElement]
  $byPid = New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty, [int]$host_.ProcessId)
  $isTab = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
  $uiWins = @($AE::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $byPid))
  $tabs = @()
  foreach ($w in $uiWins) { foreach ($t in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $isTab)) { $tabs += [pscustomobject]@{ win = $w; tab = $t; name = $t.Current.Name } } }

  # Tabtitels beginnen met een statusteken (ster, spinner); dat strippen we.
  $norm = { param($s) ($s -replace '^[^\p{L}\p{N}]+', '').Trim().ToLowerInvariant() }
  $target = $null; $how = ''
  if ($Name) {
    $n = & $norm $Name
    $hits = @($tabs | Where-Object { $t = & $norm $_.name; $t -eq $n -or ($t.Length -ge 8 -and ($n.StartsWith($t) -or $t.StartsWith($n))) })
    if ($hits.Count -eq 1) { $target = $hits[0]; $how = 'op naam' }
  }
  if (-not $target -and $uiWins.Count -eq 1 -and $prev) {
    # Elke tab heeft één shell als direct kind van Windows Terminal; hun startvolgorde is de tabvolgorde.
    $shells = @($procs.Values | Where-Object { [int]$_.ParentProcessId -eq [int]$host_.ProcessId -and $_.Name -ne 'OpenConsole.exe' -and $_.CreationDate -gt $host_.CreationDate } | Sort-Object CreationDate)
    if ($shells.Count -eq $tabs.Count) {
      $idx = [array]::IndexOf(@($shells | ForEach-Object { [int]$_.ProcessId }), [int]$prev)
      if ($idx -ge 0) { $target = $tabs[$idx]; $how = 'op volgorde' }
    }
  }
  if ($target) {
    $target.tab.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
    $h = [IntPtr]$target.win.Current.NativeWindowHandle
    $title = $target.name
    $tabNote = "tabblad gekozen ($how)"
  } else { $tabNote = 'tabblad niet gevonden' }
}

if ([PixelWin]::IsIconic($h)) { [void][PixelWin]::ShowWindow($h, 9) }
# Windows geeft alleen het voorgrondproces het recht om te wisselen; een korte Alt-tik ontgrendelt dat.
[PixelWin]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [PixelWin]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
$ok = [PixelWin]::SetForegroundWindow($h)
@{ ok = $ok; host = $host_.Name; title = $title; tab = $tabNote } | ConvertTo-Json -Compress
