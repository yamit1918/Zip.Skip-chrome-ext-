#Requires AutoHotkey v2.0
#SingleInstance Force
#MaxThreadsPerHotkey 1
Persistent

; ============================================================================
;  Skip to ZIP - AutoHotkey edition (Windows, system-wide)
;
;  Click in the ZIP field, type the ZIP, press Alt+Z. The script reads the ZIP,
;  looks up City / State / Country in zips.tsv (same folder) and types them
;  into the neighbouring fields by Tabbing. Works in any app, not just browsers.
;
;  Prefer the browser extension for web forms: it reads the page, so it does not
;  depend on field ORDER. This script is a keystroke macro: fast, but it only
;  works if your form's field order matches settings.ini [Layout] Order.
;
;  Hotkeys (change them in settings.ini):
;      Alt+Z         fill City/State/Country from the ZIP you just typed
;      Ctrl+Alt+Z    turn the script on/off (also in the tray icon menu)
;      Ctrl+Alt+R    panic button: release any stuck Alt/Ctrl/Shift/Win key
; ============================================================================

SetWorkingDir(A_ScriptDir)

iniFile := A_ScriptDir "\settings.ini"
tsvFile := A_ScriptDir "\zips.tsv"

; ---- settings ---------------------------------------------------------------
orderRaw    := IniRead(iniFile, "Layout", "Order", "city,state,zip,country")
stateFormat := StrLower(IniRead(iniFile, "Layout", "StateFormat", "abbr"))   ; abbr | name
countryText := IniRead(iniFile, "Layout", "CountryText", "United States")
keyDelay    := Integer(IniRead(iniFile, "Timing", "KeyDelayMs", "90"))
fillKey     := IniRead(iniFile, "Hotkeys", "Fill",   "!z")
toggleKey   := IniRead(iniFile, "Hotkeys", "Toggle", "^!z")
panicKey    := IniRead(iniFile, "Hotkeys", "Panic",  "^!r")

order := StrSplit(StrLower(RegExReplace(orderRaw, "\s+")), ",")
zipPos := 0
for i, item in order
    if (item = "zip")
        zipPos := i
if (zipPos = 0) {
    MsgBox("settings.ini: [Layout] Order must contain 'zip'.`n`nCurrent value: " orderRaw, "Skip to ZIP", "Iconx")
    ExitApp
}

; ---- load ZIP table ---------------------------------------------------------
zips := Map()
if !FileExist(tsvFile) {
    MsgBox("Could not find zips.tsv next to SkipZip.ahk.`n`nKeep all files from the ahk folder together.", "Skip to ZIP", "Iconx")
    ExitApp
}
Loop Parse FileRead(tsvFile, "UTF-8"), "`n", "`r" {
    if (A_LoopField = "")
        continue
    f := StrSplit(A_LoopField, "`t")
    if (f.Length >= 4 && RegExMatch(f[1], "^\d{5}$"))
        zips[f[1]] := [f[2], f[3], f[4]]          ; city, state abbr, state name
}
if (zips.Count < 1000) {
    MsgBox("zips.tsv looks empty or damaged (" zips.Count " rows).", "Skip to ZIP", "Iconx")
    ExitApp
}

; ---- state, tray menu, hotkeys ---------------------------------------------
enabled := true

A_IconTip := "Skip to ZIP (on)"
A_TrayMenu.Delete()
A_TrayMenu.Add("Enabled", (*) => Toggle())
A_TrayMenu.Check("Enabled")
A_TrayMenu.Add("Release stuck keys", (*) => PanicRelease())
A_TrayMenu.Add()
A_TrayMenu.Add("Exit", (*) => ExitApp())

Hotkey(fillKey,   (*) => FillFromZip())
Hotkey(toggleKey, (*) => Toggle())
Hotkey(panicKey,  (*) => PanicRelease())

Note(text, ms := 1400) {
    ToolTip(text)
    SetTimer(() => ToolTip(), -ms)
}

Toggle() {
    global enabled
    enabled := !enabled
    if enabled
        A_TrayMenu.Check("Enabled")
    else
        A_TrayMenu.Uncheck("Enabled")
    A_IconTip := "Skip to ZIP (" (enabled ? "on" : "off") ")"
    Note("Skip to ZIP: " (enabled ? "ON" : "OFF"))
}

; Anything that might still be logically held down after a hotkey fires.
PanicRelease() {
    for key in ["LAlt", "RAlt", "LCtrl", "RCtrl", "LShift", "RShift", "LWin", "RWin"] {
        if GetKeyState(key)
            Send("{Blind}{" key " up}")
    }
    Note("Modifier keys released")
}

; Wait until the physical hotkey modifiers are let go, so our synthetic Tabs
; and text do not get mixed with a still-held Alt/Ctrl.
WaitForModifiersUp() {
    for key in ["Alt", "Ctrl", "Shift", "LWin", "RWin"]
        KeyWait(key, "T2")
}

FillFromZip() {
    global enabled, zips, order, zipPos, stateFormat, countryText, keyDelay
    if !enabled
        return

    WaitForModifiersUp()
    savedClip := ClipboardAll()          ; never destroy what the user had copied
    try {
        A_Clipboard := ""
        Send("^a^c")                     ; the ZIP field is focused: grab its text
        if !ClipWait(0.7) {
            Note("Click in the ZIP field first")
            return
        }
        if !RegExMatch(Trim(A_Clipboard), "^(\d{5})(?:[-\s]?\d{4})?$", &m) {
            Note("Not a 5-digit ZIP: " SubStr(A_Clipboard, 1, 12), 1800)
            return
        }
        zip := m[1]
        if !zips.Has(zip) {
            Note("ZIP not found: " zip, 1800)
            return
        }
        info := zips[zip]
        city := info[1]
        state := (stateFormat = "name") ? info[3] : info[2]

        ; Walk back to the first field of the address block, then fill forward.
        if (zipPos > 1)
            Send("+{Tab " (zipPos - 1) "}")
        Sleep(keyDelay)

        count := order.Length
        for i, item in order {
            ; "zip" is already filled and "skip" just tabs over an unused field.
            text := ""
            if (item = "city")
                text := city
            else if (item = "state")
                text := state
            else if (item = "country")
                text := countryText
            if (text != "") {
                Send("^a")               ; replace whatever is in the field
                SendText(text)
            }
            if (i < count) {
                Send("{Tab}")
                Sleep(keyDelay)
            }
        }
    } finally {
        A_Clipboard := savedClip         ; always restore the clipboard
        PanicRelease_Silent()
    }
}

PanicRelease_Silent() {
    for key in ["LAlt", "RAlt", "LCtrl", "RCtrl", "LShift", "RShift", "LWin", "RWin"] {
        if GetKeyState(key) && !GetKeyState(key, "P")   ; logically down but not physically held
            Send("{Blind}{" key " up}")
    }
}
