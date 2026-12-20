$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class AstrogildoWin32 {
    public const int SM_XVIRTUALSCREEN = 76;
    public const int SM_YVIRTUALSCREEN = 77;
    public const int SM_CXVIRTUALSCREEN = 78;
    public const int SM_CYVIRTUALSCREEN = 79;

    public const uint INPUT_MOUSE = 0;
    public const uint INPUT_KEYBOARD = 1;

    public const uint MOUSEEVENTF_MOVE = 0x0001;
    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;
    public const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    public const uint MOUSEEVENTF_ABSOLUTE = 0x8000;

    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint KEYEVENTF_UNICODE = 0x0004;

    public const ushort VK_RETURN = 0x0D;
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    private const uint TOKEN_QUERY = 0x0008;
    private const int TokenElevation = 20;

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct TOKEN_ELEVATION {
        public uint TokenIsElevated;
    }

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int nIndex);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(
        IntPtr TokenHandle,
        int TokenInformationClass,
        out TOKEN_ELEVATION TokenInformation,
        int TokenInformationLength,
        out int ReturnLength
    );

    public static void EnablePerMonitorDpi() {
        try {
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch { }
        }
    }

    public static bool IsForegroundWindowElevated() {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return false;
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        if (pid == 0) return false;
        IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (hProc == IntPtr.Zero) return false;
        try {
            IntPtr hToken;
            if (!OpenProcessToken(hProc, TOKEN_QUERY, out hToken)) return false;
            try {
                TOKEN_ELEVATION elevation;
                int retLen;
                if (GetTokenInformation(hToken, TokenElevation, out elevation, Marshal.SizeOf(typeof(TOKEN_ELEVATION)), out retLen)) {
                    return elevation.TokenIsElevated != 0;
                }
            } finally {
                CloseHandle(hToken);
            }
        } finally {
            CloseHandle(hProc);
        }
        return false;
    }

    public static void MoveMouseAbsolute(int absX, int absY) {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].U.mi.dx = absX;
        inputs[0].U.mi.dy = absY;
        inputs[0].U.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void ClickAbsolute(int absX, int absY, bool rightButton, bool doubleClick) {
        MoveMouseAbsolute(absX, absY);
        uint downFlag = rightButton ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_LEFTDOWN;
        uint upFlag = rightButton ? MOUSEEVENTF_RIGHTUP : MOUSEEVENTF_LEFTUP;

        int clicks = doubleClick ? 2 : 1;
        for (int i = 0; i < clicks; i++) {
            INPUT[] inputs = new INPUT[2];
            inputs[0].type = INPUT_MOUSE;
            inputs[0].U.mi.dx = absX;
            inputs[0].U.mi.dy = absY;
            inputs[0].U.mi.dwFlags = downFlag | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;

            inputs[1].type = INPUT_MOUSE;
            inputs[1].U.mi.dx = absX;
            inputs[1].U.mi.dy = absY;
            inputs[1].U.mi.dwFlags = upFlag | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;

            SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
        }
    }

    public static void ScrollWheel(int deltaY, bool hasPoint, int absX, int absY) {
        if (hasPoint) {
            MoveMouseAbsolute(absX, absY);
        }
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].U.mi.mouseData = unchecked((uint)deltaY);
        inputs[0].U.mi.dwFlags = MOUSEEVENTF_WHEEL;
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void TypeUnicodeText(string text) {
        if (string.IsNullOrEmpty(text)) return;
        foreach (char ch in text) {
            INPUT[] inputs = new INPUT[2];
            inputs[0].type = INPUT_KEYBOARD;
            inputs[0].U.ki.wScan = ch;
            inputs[0].U.ki.dwFlags = KEYEVENTF_UNICODE;

            inputs[1].type = INPUT_KEYBOARD;
            inputs[1].U.ki.wScan = ch;
            inputs[1].U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;

            SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
        }
    }

    public static void PressVirtualKey(ushort vk) {
        INPUT[] inputs = new INPUT[2];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].U.ki.wVk = vk;
        inputs[0].U.ki.dwFlags = 0;

        inputs[1].type = INPUT_KEYBOARD;
        inputs[1].U.ki.wVk = vk;
        inputs[1].U.ki.dwFlags = KEYEVENTF_KEYUP;

        SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
    }
}
"@

[AstrogildoWin32]::EnablePerMonitorDpi()

function Write-JsonResponse {
    param(
        [string]$Id,
        [bool]$Ok,
        $Data = $null,
        [string]$ErrorMessage = $null,
        [string]$Code = $null
    )
    $payload = [ordered]@{
        id = $Id
        ok = $Ok
    }
    if ($null -ne $Data) { $payload['data'] = $Data }
    if ($null -ne $ErrorMessage) { $payload['error'] = $ErrorMessage }
    if ($null -ne $Code) { $payload['code'] = $Code }
    $json = $payload | ConvertTo-Json -Compress -Depth 10
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
}

function Get-UiaElements {
    param(
        [int]$MaxDepth = 4,
        [int]$MaxElements = 120
    )
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $root = $null
    try {
        $root = [System.Windows.Automation.AutomationElement]::FocusedElement
    } catch {
        $root = $null
    }
    if ($null -eq $root) {
        $root = [System.Windows.Automation.AutomationElement]::RootElement
    }

    $results = New-Object System.Collections.Generic.List[object]
    $queue = New-Object System.Collections.Generic.Queue[object]
    $queue.Enqueue(@{ el = $root; depth = 0 })

    while ($queue.Count -gt 0 -and $results.Count -lt $MaxElements) {
        $item = $queue.Dequeue()
        $el = $item.el
        $depth = [int]$item.depth

        try {
            $cur = $el.Current
            $rect = $cur.BoundingRectangle
            $bounds = if ([double]::IsInfinity($rect.Width) -or [double]::IsInfinity($rect.Height)) {
                $null
            } else {
                @{
                    x = [math]::Round($rect.X)
                    y = [math]::Round($rect.Y)
                    width = [math]::Round($rect.Width)
                    height = [math]::Round($rect.Height)
                }
            }

            $results.Add([ordered]@{
                name = $cur.Name
                controlType = $cur.ControlType.ProgrammaticName
                automationId = $cur.AutomationId
                className = $cur.ClassName
                isEnabled = $cur.IsEnabled
                depth = $depth
                bounds = $bounds
            })
        } catch {
            # Ignore transient UIA element access failures
        }

        if ($depth -lt $MaxDepth) {
            try {
                $child = $walker.GetFirstChild($el)
                while ($null -ne $child -and ($results.Count + $queue.Count) -lt ($MaxElements * 2)) {
                    $queue.Enqueue(@{ el = $child; depth = $depth + 1 })
                    $child = $walker.GetNextSibling($child)
                }
            } catch {
                # Ignore UIA traversal failures on protected elements
            }
        }
    }

    return $results
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) {
        break
    }
    $trimmed = $line.Trim()
    if (-not $trimmed) {
        continue
    }

    $cmdId = ''
    try {
        $cmd = $trimmed | ConvertFrom-Json
        $cmdId = [string]$cmd.id
        $action = [string]$cmd.action
        $params = $cmd.params

        switch ($action) {
            'ping' {
                $root = [System.Windows.Automation.AutomationElement]::RootElement
                $vx = [AstrogildoWin32]::GetSystemMetrics([AstrogildoWin32]::SM_XVIRTUALSCREEN)
                $vy = [AstrogildoWin32]::GetSystemMetrics([AstrogildoWin32]::SM_YVIRTUALSCREEN)
                $vw = [AstrogildoWin32]::GetSystemMetrics([AstrogildoWin32]::SM_CXVIRTUALSCREEN)
                $vh = [AstrogildoWin32]::GetSystemMetrics([AstrogildoWin32]::SM_CYVIRTUALSCREEN)
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{
                    status = 'ready'
                    uiaAvailable = ($null -ne $root)
                    pid = $PID
                    virtualScreen = @{
                        x = $vx
                        y = $vy
                        width = $vw
                        height = $vh
                    }
                }
            }
            'inspect_ui' {
                $maxDepth = if ($null -ne $params.maxDepth) { [int]$params.maxDepth } else { 4 }
                $maxElements = if ($null -ne $params.maxElements) { [int]$params.maxElements } else { 120 }
                $elements = Get-UiaElements -MaxDepth $maxDepth -MaxElements $maxElements
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{
                    elements = $elements
                    count = $elements.Count
                }
            }
            'click' {
                $absX = [int]$params.absX
                $absY = [int]$params.absY
                $right = ([string]$params.button -eq 'right')
                [AstrogildoWin32]::ClickAbsolute($absX, $absY, $right, $false)
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{ clicked = $true; absX = $absX; absY = $absY }
            }
            'double_click' {
                $absX = [int]$params.absX
                $absY = [int]$params.absY
                [AstrogildoWin32]::ClickAbsolute($absX, $absY, $false, $true)
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{ doubleClicked = $true; absX = $absX; absY = $absY }
            }
            'type_text' {
                $text = [string]$params.text
                [AstrogildoWin32]::TypeUnicodeText($text)
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{ typed = $text.Length }
            }
            'press_enter' {
                [AstrogildoWin32]::PressVirtualKey([AstrogildoWin32]::VK_RETURN)
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{ pressed = 'enter' }
            }
            'scroll' {
                $deltaY = [int]$params.deltaY
                $hasPoint = ($null -ne $params.absX -and $null -ne $params.absY)
                $absX = if ($hasPoint) { [int]$params.absX } else { 0 }
                $absY = if ($hasPoint) { [int]$params.absY } else { 0 }
                [AstrogildoWin32]::ScrollWheel($deltaY, $hasPoint, $absX, $absY)
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{ scrolled = $deltaY }
            }
            'shutdown' {
                Write-JsonResponse -Id $cmdId -Ok $true -Data @{ shuttingDown = $true }
                break
            }
            default {
                Write-JsonResponse -Id $cmdId -Ok $false -ErrorMessage "Unknown action: $action"
            }
        }
    } catch {
        Write-JsonResponse -Id $cmdId -Ok $false -ErrorMessage $_.Exception.Message
    }
}
