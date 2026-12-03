!macro applyShortcutIcon linkPath
  ${if} ${FileExists} "${linkPath}"
    CreateShortCut "${linkPath}" "$appExe" "" "$INSTDIR\resources\xldf-shortcut.ico" 0 "" "" "${APP_DESCRIPTION}"
    ${ifNot} ${Errors}
      WinShell::SetLnkAUMI "${linkPath}" "${APP_ID}"
    ${endIf}
    ClearErrors
  ${endIf}
!macroend

!macro customInstall
  !insertmacro applyShortcutIcon "$newDesktopLink"
  !insertmacro applyShortcutIcon "$newStartMenuLink"
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, p 0, p 0)'
!macroend
