# Opens the real window on Windows and makes a picture of it:
#     tools/window.ps1 grads.exe file.look picture.png
param($Program, $Look, $Picture)
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace W -Name U -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct R { public int l, t, r, b; }
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
'@
[void][W.U]::SetProcessDPIAware()
Set-DisplayResolution -Width 1920 -Height 1080 -Force -ErrorAction SilentlyContinue
$p = Start-Process (Resolve-Path $Program) "`"$(Resolve-Path $Look)`"" -PassThru
Start-Sleep 25
$p.Refresh()
if ($p.HasExited -or $p.MainWindowTitle -ne 'Grads') { "there is no window"; exit 1 }
[void][W.U]::SetForegroundWindow($p.MainWindowHandle); Start-Sleep 2
$r = New-Object W.U+R; [void][W.U]::GetWindowRect($p.MainWindowHandle, [ref]$r)
"$($r.l),$($r.t) $($r.r - $r.l)x$($r.b - $r.t)"
$b = New-Object Drawing.Bitmap ($r.r - $r.l), ($r.b - $r.t)
$g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($r.l, $r.t, 0, 0, $b.Size)
$b.Save((Join-Path (Get-Location) $Picture))
[void]$p.CloseMainWindow()
if (!$p.WaitForExit(20000)) { $p.Kill(); "it didn't close"; exit 1 }
"the window works"
